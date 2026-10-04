"""SwarmEngine: Python port of ``src/sim/engine.ts``.

Tick order (identical on both sides):
    0. apply queued arena events for this tick
    1. neighbour discovery on current positions
    2. communication: build frames, share the radio channel, deliver
    3. robots sense, steer (using what they received), move, pick up /
       deliver / deposit, in id order
    4. nest emits home scent
    5. both fields diffuse and decay
    6. stats

A run is fully reproduced by (sim_params.json, overrides, seed, event log).
"""

from __future__ import annotations

import copy
import math
import struct
import zlib
from dataclasses import asdict, dataclass
from typing import Any

import numpy as np

from .baseline import CommsTick, comms_tick
from .field import PheromoneField
from .neighbours import SpatialHash
from .params import SimConfig, make_config, with_setting
from .patches import PatchExtractor
from .rng import Mulberry32
from .robots import Recruit, Robot, spawn_robots, step_robot
from .world import build_world, disc_cells

CHANNEL_SEED_XOR = 0x9E3779B9
"""Seed offset for the channel RNG, so radio losses never perturb behaviour draws."""

LIVE_SETTINGS = (
    "comms.commsRadius",
    "comms.quantBits",
    "comms.msgHz",
    "comms.patchSize",
    "robot.speed",
    "radio.bitrateKbps",
)
"""Settings that may change during a run (recorded as ``set`` events)."""


@dataclass
class Stats:
    tick: int
    collected: int
    trips: int
    avg_trip: float
    """Mean round-trip length in ticks over completed trips."""
    coverage: float
    """Fraction of free cells visited by at least one robot."""
    trail_mass: float
    home_mass: float
    food_remaining: int
    efficiency: float
    """Food delivered per robot per 1000 ticks."""
    returning: int
    recruited: int
    """Searching robots that turned toward a neighbour's food report this tick."""
    msgs: int
    tx_bytes: int
    rx_bytes: int
    dropped_bytes: int
    fp32_rx_bytes: int
    avg_degree: float
    kbps: float
    cum_tx_bytes: int
    cum_rx_bytes: int
    cum_dropped_bytes: int
    digest: int

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


class SwarmEngine:
    def __init__(self, cfg: SimConfig, seed: int, keep_messages: bool = False) -> None:
        self.cfg = cfg
        self.seed = seed & 0xFFFFFFFF
        self.rng = Mulberry32(self.seed)
        self.channel_rng = Mulberry32((self.seed ^ CHANNEL_SEED_XOR) & 0xFFFFFFFF)
        self.world = build_world(cfg)
        self.field = PheromoneField(cfg.width, cfg.height)
        self.visited = np.zeros(cfg.width * cfg.height, dtype=np.uint8)
        self.robots: list[Robot] = spawn_robots(cfg, self.rng)
        self.hash = SpatialHash(cfg.width, cfg.height, cfg.comms.comms_radius)
        self.extractor = PatchExtractor(self.field, cfg.comms.patch_size)
        self.keep_messages = keep_messages
        self.tick = 0
        self.comms = CommsTick()
        self.neighbours: list[list[int]] = []
        self.collected = 0
        self.trips = 0
        self.trip_ticks = 0
        self.cum_tx = 0
        self.cum_rx = 0
        self.cum_dropped = 0
        self.recruited_now = 0
        for r in self.robots:
            self.visited[math.floor(r.y) * cfg.width + math.floor(r.x)] = 1
        self.stats = self._compute_stats()

    @classmethod
    def from_preset(
        cls, preset: str | None = None, seed: int = 1, overrides: dict[str, Any] | None = None
    ) -> SwarmEngine:
        return cls(make_config(preset, overrides), seed)

    def apply(self, ev: dict[str, Any]) -> None:
        """Apply one arena event now (at the boundary before the next tick)."""
        W, H = self.world.width, self.world.height
        kind = ev["kind"]
        if kind == "set":
            path = str(ev["path"])
            if path not in LIVE_SETTINGS:
                raise ValueError(f"{path!r} cannot change during a run")
            old_radius = self.cfg.comms.comms_radius
            old_patch = self.cfg.comms.patch_size
            value = ev["value"]
            self.cfg = with_setting(self.cfg, path, None if value is None else value)
            if self.cfg.comms.comms_radius != old_radius:
                self.hash = SpatialHash(W, H, self.cfg.comms.comms_radius)
            if self.cfg.comms.patch_size != old_patch:
                self.extractor = PatchExtractor(self.field, self.cfg.comms.patch_size)
        elif kind == "food":
            for i in disc_cells(W, H, ev["x"], ev["y"], ev["radius"]):
                if not self.world.obstacle[i]:
                    self.world.food_stock[i] += int(ev["units"])
        elif kind == "obstacle":
            occupied = {math.floor(r.y) * W + math.floor(r.x) for r in self.robots}
            nest = {int(i) for i in self.world.nest_cells}
            for i in disc_cells(W, H, ev["x"], ev["y"], ev["radius"]):
                if self.world.obstacle[i] or i in occupied or i in nest:
                    continue
                self.world.obstacle[i] = 1
                self.world.food_stock[i] = 0
                self.field.food[i] = 0.0
                self.field.home[i] = 0.0
                self.visited[i] = 0
                self.world.free_cells -= 1
        elif kind == "clear":
            for i in disc_cells(W, H, ev["x"], ev["y"], ev["radius"]):
                self.field.food[i] = 0.0
                self.field.home[i] = 0.0
        elif kind == "spawn":
            x = min(W - 1e-6, max(0.0, float(ev["x"])))
            y = min(H - 1e-6, max(0.0, float(ev["y"])))
            cell = math.floor(y) * W + math.floor(x)
            if not self.world.obstacle[cell]:
                self.robots.append(
                    Robot(id=len(self.robots), x=x, y=y, heading=float(ev["heading"]), trip_start=self.tick)
                )
                self.visited[cell] = 1
        else:
            raise ValueError(f"unknown event kind {kind!r}")
        self.stats = self._compute_stats()

    def step(self) -> Stats:
        cfg = self.cfg
        t = self.tick

        self.neighbours = self.hash.neighbours(self.robots, cfg.comms.comms_radius)
        self.extractor.field = self.field
        self.comms = comms_tick(
            cfg,
            self.extractor,
            self.robots,
            self.neighbours,
            t,
            self.channel_rng,
            keep_messages=self.keep_messages,
        )
        self.cum_tx += self.comms.tx_bytes
        self.cum_rx += self.comms.rx_bytes
        self.cum_dropped += self.comms.dropped_bytes

        c = self.comms
        recruited = 0
        for i, r in enumerate(self.robots):
            ev = step_robot(
                r, cfg, self.world, self.field, self.visited, self.rng, t,
                Recruit(c.recruit_mean[i], c.recruit_x[i], c.recruit_y[i]),
            )  # fmt: skip
            recruited += ev.recruited
            if ev.delivered:
                self.collected += ev.delivered
                self.trips += 1
                self.trip_ticks += ev.trip_ticks
        self.recruited_now = recruited

        self.field.emit_nest(self.world, cfg.deposit.nest_emit, cfg.fields.home.max)
        self.field.step(cfg, self.world)

        self.tick = t + 1
        self.stats = self._compute_stats()
        return self.stats

    def run(self, ticks: int) -> list[Stats]:
        return [self.step() for _ in range(ticks)]

    def _compute_stats(self) -> Stats:
        n = len(self.robots)
        c = self.comms
        degree = sum(len(x) for x in self.neighbours)
        free = self.world.free_cells
        return Stats(
            tick=self.tick,
            collected=self.collected,
            trips=self.trips,
            avg_trip=self.trip_ticks / self.trips if self.trips > 0 else 0.0,
            coverage=int(self.visited.sum()) / free if free > 0 else 0.0,
            trail_mass=float(self.field.food.sum()),
            home_mass=float(self.field.home.sum()),
            food_remaining=int(self.world.food_stock.sum()),
            efficiency=(self.collected / (n * self.tick)) * 1000 if self.tick > 0 and n > 0 else 0.0,
            returning=sum(1 for r in self.robots if r.state == "RETURN"),
            recruited=self.recruited_now,
            msgs=c.msgs,
            tx_bytes=c.tx_bytes,
            rx_bytes=c.rx_bytes,
            dropped_bytes=c.dropped_bytes,
            fp32_rx_bytes=c.fp32_rx_bytes,
            avg_degree=degree / n if n > 0 else 0.0,
            kbps=(c.rx_bytes * self.cfg.units.tick_hz * 8) / 1000,
            cum_tx_bytes=self.cum_tx,
            cum_rx_bytes=self.cum_rx,
            cum_dropped_bytes=self.cum_dropped,
            digest=c.digest,
        )

    def state_digest(self) -> int:
        """CRC-32 of the complete state (fields, food stock, robots).

        Same bytes, same order as ``SwarmEngine.stateDigest`` in TypeScript.
        """
        crc = zlib.crc32(self.field.food.astype("<f8").tobytes())
        crc = zlib.crc32(self.field.home.astype("<f8").tobytes(), crc)
        crc = zlib.crc32(self.world.food_stock.astype("<i4").tobytes(), crc)
        rb = b"".join(
            struct.pack("<dddB", r.x, r.y, r.heading, 1 if r.state == "RETURN" else 0) for r in self.robots
        )
        return zlib.crc32(rb, crc) & 0xFFFFFFFF

    def snapshot(self) -> dict[str, Any]:
        """Full engine state, enough to resume the run exactly."""
        return {
            "tick": self.tick,
            "cfg": self.cfg,
            "rng": self.rng.get_state(),
            "channel_rng": self.channel_rng.get_state(),
            "food": self.field.food.copy(),
            "home": self.field.home.copy(),
            "food_stock": self.world.food_stock.copy(),
            "obstacle": self.world.obstacle.copy(),
            "free_cells": self.world.free_cells,
            "visited": self.visited.copy(),
            "robots": copy.deepcopy(self.robots),
            "counters": (
                self.collected,
                self.trips,
                self.trip_ticks,
                self.cum_tx,
                self.cum_rx,
                self.cum_dropped,
            ),
        }

    def restore(self, s: dict[str, Any]) -> None:
        self.tick = int(s["tick"])
        self.cfg = s["cfg"]
        self.hash = SpatialHash(self.cfg.width, self.cfg.height, self.cfg.comms.comms_radius)
        self.extractor = PatchExtractor(self.field, self.cfg.comms.patch_size)
        self.rng.set_state(int(s["rng"]))
        self.channel_rng.set_state(int(s["channel_rng"]))
        self.field.food = s["food"].copy()
        self.field.home = s["home"].copy()
        self.world.food_stock[:] = s["food_stock"]
        self.world.obstacle[:] = s["obstacle"]
        self.world.free_cells = int(s["free_cells"])
        self.visited = s["visited"].copy()
        self.robots = copy.deepcopy(s["robots"])
        self.collected, self.trips, self.trip_ticks, self.cum_tx, self.cum_rx, self.cum_dropped = s[
            "counters"
        ]
        self.comms = CommsTick()
        self.neighbours = []
        self.recruited_now = 0
        self.stats = self._compute_stats()


def run_headless(cfg: SimConfig, seed: int, ticks: int) -> list[Stats]:
    """Run without rendering and return the per-tick stats history."""
    return SwarmEngine(cfg, seed).run(ticks)


def replay(
    preset: str,
    seed: int,
    overrides: dict[str, Any],
    ticks: int,
    events: list[dict[str, Any]],
    keyframes: dict[int, int] | None = None,
) -> tuple[SwarmEngine, list[tuple[int, int, int]]]:
    """Re-simulate a recorded run. ``events`` are ``{"tick", "seq", "event"}``.

    Returns the engine at the final tick and a list of checkpoint results
    ``(tick, expected_crc, actual_crc)`` for every keyframe given.
    """
    engine = SwarmEngine(make_config(preset, overrides), seed)
    by_tick: dict[int, list[dict[str, Any]]] = {}
    for e in sorted(events, key=lambda e: (int(e["tick"]), int(e["seq"]))):
        by_tick.setdefault(int(e["tick"]), []).append(e["event"])
    checks: list[tuple[int, int, int]] = []
    for _ in range(ticks):
        for ev in by_tick.get(engine.tick, []):
            engine.apply(ev)
        engine.step()
        if keyframes and engine.tick in keyframes:
            checks.append((engine.tick, keyframes[engine.tick], engine.state_digest()))
    return engine, checks
