"""Typed access to ``shared/sim_params.json``, the single source of truth.

The file is validated against :class:`sim.schema.SimParams` every time it is
loaded; a malformed file raises with every problem listed. ``src/sim/params.ts``
reads the same document. Neither side may hard-code a physics constant that
lives in it.
"""

from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .schema import SimParams

REPO_ROOT = Path(__file__).resolve().parents[2]
PARAMS_PATH = REPO_ROOT / "shared" / "sim_params.json"
SCHEMA_PATH = REPO_ROOT / "shared" / "sim_params.schema.json"


@dataclass(frozen=True)
class FieldParams:
    decay: float
    diffusion: float
    max: float


@dataclass(frozen=True)
class FieldsParams:
    food: FieldParams
    home: FieldParams
    zero_below: float
    norm_scale: float


@dataclass(frozen=True)
class DepositParams:
    return_food: float
    return_home: float
    trail_falloff: float
    nest_emit: float


@dataclass(frozen=True)
class RobotParams:
    speed: float
    sensor_angle: float
    sensor_dist: float
    turn_rate: float
    wander: float
    homing_turn: float
    sense_floor: float
    detour_ticks: int
    spawn_radius_factor: float
    bounce_turn_base: float
    detour_jitter: float


@dataclass(frozen=True)
class CommsParams:
    comms_radius: float
    patch_size: int
    quant_bits: int
    msg_hz: float
    model_version: int
    recruit_turn: float
    recruit_threshold: float


@dataclass(frozen=True)
class Units:
    tick_seconds: float
    tick_hz: int
    """Simulation ticks per second of real time, rounded to an integer."""
    cell_size_m: float
    channel_efficiency: float
    header_bits: float
    sender_bearing_known: bool


@dataclass(frozen=True)
class Rect:
    x: int
    y: int
    w: int
    h: int


@dataclass(frozen=True)
class FoodSource:
    x: float
    y: float
    radius: float
    per_cell: int


@dataclass(frozen=True)
class Nest:
    x: float
    y: float
    radius: float


@dataclass(frozen=True)
class WorldDef:
    label: str
    description: str
    robots: int
    nest: Nest
    food: tuple[FoodSource, ...]
    obstacles: tuple[Rect, ...]


@dataclass(frozen=True)
class SimConfig:
    """A fully resolved configuration: physics plus one world layout."""

    preset: str
    width: int
    height: int
    fields: FieldsParams
    deposit: DepositParams
    robot: RobotParams
    comms: CommsParams
    bitrate_kbps: float | None
    units: Units
    world: WorldDef
    raw: dict[str, Any]
    """The resolved config in the JSON (camelCase) schema, for logging with results."""

    @property
    def tick_hz(self) -> int:
        return self.units.tick_hz


def load_params(path: Path | None = None) -> dict[str, Any]:
    """Load and validate the parameter file. Raises ``pydantic.ValidationError``."""
    with open(path or PARAMS_PATH, encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    SimParams.model_validate(data)
    return data


def params_sha256(path: Path | None = None) -> str:
    """SHA-256 of the parameter file, stored with every result for provenance."""
    return hashlib.sha256((path or PARAMS_PATH).read_bytes()).hexdigest()


def _merge(target: dict[str, Any], src: dict[str, Any]) -> None:
    for k, v in src.items():
        cur = target.get(k)
        if isinstance(v, dict) and isinstance(cur, dict):
            _merge(cur, v)
        else:
            target[k] = v


def make_config(
    preset: str | None = None,
    overrides: dict[str, Any] | None = None,
    params: dict[str, Any] | None = None,
) -> SimConfig:
    """Resolve a preset plus optional overrides (camelCase, same shape as the
    JSON file; ``robots`` overrides the swarm size) into a ``SimConfig``."""
    p = params if params is not None else load_params()
    name = preset or p["defaultPreset"]
    if name not in p["presets"]:
        raise KeyError(f"Unknown preset {name!r}. Known: {', '.join(p['presets'])}")
    raw: dict[str, Any] = {
        "preset": name,
        "grid": copy.deepcopy(p["grid"]),
        "fields": copy.deepcopy(p["fields"]),
        "deposit": copy.deepcopy(p["deposit"]),
        "robot": copy.deepcopy(p["robot"]),
        "comms": copy.deepcopy(p["comms"]),
        "radio": copy.deepcopy(p["radio"]),
        "assumptions": copy.deepcopy(p["assumptions"]),
        "world": copy.deepcopy(p["presets"][name]),
    }
    ov = copy.deepcopy(overrides or {})
    robots = ov.pop("robots", None)
    _merge(raw, ov)
    if robots is not None:
        raw["world"]["robots"] = int(robots)
    return config_from_raw(raw)


def units_from(assumptions: dict[str, Any]) -> Units:
    tick_seconds = float(assumptions["tickSeconds"]["value"])
    return Units(
        tick_seconds=tick_seconds,
        tick_hz=round(1 / tick_seconds),
        cell_size_m=float(assumptions["cellSizeM"]["value"]),
        channel_efficiency=float(assumptions["channelEfficiency"]["value"]),
        header_bits=float(assumptions["headerBits"]["value"]),
        sender_bearing_known=float(assumptions["senderBearingKnown"]["value"]) != 0,
    )


def config_from_raw(raw: dict[str, Any]) -> SimConfig:
    f, d, r, c, w = raw["fields"], raw["deposit"], raw["robot"], raw["comms"], raw["world"]
    bitrate = raw["radio"]["bitrateKbps"]
    return SimConfig(
        preset=raw["preset"],
        width=int(raw["grid"]["width"]),
        height=int(raw["grid"]["height"]),
        fields=FieldsParams(
            food=FieldParams(
                float(f["food"]["decay"]), float(f["food"]["diffusion"]), float(f["food"]["max"])
            ),
            home=FieldParams(
                float(f["home"]["decay"]), float(f["home"]["diffusion"]), float(f["home"]["max"])
            ),
            zero_below=float(f["zeroBelow"]),
            norm_scale=float(f["normScale"]),
        ),
        deposit=DepositParams(
            return_food=float(d["returnFood"]),
            return_home=float(d["returnHome"]),
            trail_falloff=float(d["trailFalloff"]),
            nest_emit=float(d["nestEmit"]),
        ),
        robot=RobotParams(
            speed=float(r["speed"]),
            sensor_angle=float(r["sensorAngle"]),
            sensor_dist=float(r["sensorDist"]),
            turn_rate=float(r["turnRate"]),
            wander=float(r["wander"]),
            homing_turn=float(r["homingTurn"]),
            sense_floor=float(r["senseFloor"]),
            detour_ticks=int(r["detourTicks"]),
            spawn_radius_factor=float(r["spawnRadiusFactor"]),
            bounce_turn_base=float(r["bounceTurnBase"]),
            detour_jitter=float(r["detourJitter"]),
        ),
        comms=CommsParams(
            comms_radius=float(c["commsRadius"]),
            patch_size=int(c["patchSize"]),
            quant_bits=int(c["quantBits"]),
            msg_hz=float(c["msgHz"]),
            model_version=int(c["modelVersion"]),
            recruit_turn=float(c["recruitTurn"]),
            recruit_threshold=float(c["recruitThreshold"]),
        ),
        bitrate_kbps=None if bitrate is None else float(bitrate),
        units=units_from(raw["assumptions"]),
        world=WorldDef(
            label=str(w["label"]),
            description=str(w["description"]),
            robots=int(w["robots"]),
            nest=Nest(float(w["nest"]["x"]), float(w["nest"]["y"]), float(w["nest"]["radius"])),
            food=tuple(
                FoodSource(float(s["x"]), float(s["y"]), float(s["radius"]), int(s["perCell"]))
                for s in w["food"]
            ),
            obstacles=tuple(Rect(int(o["x"]), int(o["y"]), int(o["w"]), int(o["h"])) for o in w["obstacles"]),
        ),
        raw=raw,
    )


def with_setting(cfg: SimConfig, path: str, value: float | None) -> SimConfig:
    """Return a copy of ``cfg`` with one live setting changed (``group.key``)."""
    raw = copy.deepcopy(cfg.raw)
    group, key = path.split(".")
    raw[group][key] = value
    return config_from_raw(raw)
