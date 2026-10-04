"""Interactive runs: registration, telemetry ingest, finalisation, reads.

The browser simulates; the backend persists. ``POST /api/runs`` registers a
run (preset, seed, overrides, platform); the browser then streams batches of
per-tick rows, checkpoints and arena events over ``/api/stream``; a
``run_state: finished`` message (or ``PATCH``) finalises it.
"""

from __future__ import annotations

import copy
import json
import time
import uuid
from functools import lru_cache
from typing import Any

from pydantic import ValidationError

from sim.params import make_config
from sim.schema import SimParams
from sim.world import build_world

from .catalogue import ParamsStore
from .db import Database, utcnow
from .errors import ApiError, not_found
from .models import (
    TELEMETRY_COLUMNS,
    Run,
    RunCreate,
    RunDetail,
    RunEvent,
    RunKeyframe,
    RunList,
    RunPatch,
    RunSeries,
    RunSummary,
    WsTelemetry,
)
from .narrate import Timer, narrate

ALLOWED_OVERRIDE_GROUPS = ("fields", "deposit", "robot", "comms", "radio")
STATS_EVERY = 500
"""Ticks between STATS milestone lines in the terminal."""
DB_LOG_EVERY_S = 10.0


def new_run_id() -> str:
    return f"run_{uuid.uuid4().hex[:6]}"


def validate_overrides(params: dict[str, Any], overrides: dict[str, Any]) -> None:
    """Merge overrides into the parameter document and validate the result."""
    if "robots" in overrides:
        raise ApiError(
            422, "validation_error", "the swarm size goes in the top-level `robots` field, not in overrides"
        )
    bad = [k for k in overrides if k not in ALLOWED_OVERRIDE_GROUPS]
    if bad:
        raise ApiError(
            422,
            "validation_error",
            f"overrides may only touch {', '.join(ALLOWED_OVERRIDE_GROUPS)}; got {bad}",
        )
    merged = copy.deepcopy(params)
    for group, values in overrides.items():
        if not isinstance(values, dict):
            raise ApiError(422, "validation_error", f"overrides.{group} must be an object")
        unknown = [k for k in values if k not in merged[group]]
        if unknown:
            raise ApiError(422, "validation_error", f"overrides.{group} has unknown keys {unknown}")
        merged[group].update(values)
    try:
        SimParams.model_validate(merged)
    except ValidationError as exc:
        details = [{"loc": [str(p) for p in e["loc"]], "msg": e["msg"]} for e in exc.errors()]
        first = details[0]
        raise ApiError(
            422, "validation_error", f"Invalid overrides.{'.'.join(first['loc'])}: {first['msg']}", details
        ) from exc


@lru_cache(maxsize=64)
def _initial_food(preset: str, overrides_json: str) -> int:
    ov = json.loads(overrides_json)
    return int(build_world(make_config(preset, ov)).food_stock.sum())


class RunService:
    def __init__(self, db: Database, params: ParamsStore) -> None:
        self.db = db
        self.params = params
        self._last_db_log: dict[str, float] = {}
        self._rows_since_log: dict[str, int] = {}
        self._max_tick: dict[str, int] = {}

    # ------------------------------------------------------------ create / read

    def create(self, body: RunCreate, session_id: str | None, platform_name: str | None) -> str:
        p = self.params.data
        if body.preset not in p["presets"]:
            raise ApiError(
                422, "validation_error", f"Unknown preset {body.preset!r}", {"known": list(p["presets"])}
            )
        validate_overrides(p, body.overrides)
        lo, hi = p["ui"]["robots"]["min"], p["ui"]["robots"]["max"]
        if not lo <= body.robots <= hi:
            raise ApiError(
                422, "validation_error", f"robots must be between {lo} and {hi}; got {body.robots}"
            )
        run_id = new_run_id()
        with Timer() as t, self.db.write() as c:
            if (
                body.platform_id is not None
                and not c.execute("SELECT 1 FROM robots WHERE id = ?", (body.platform_id,)).fetchone()
            ):
                raise ApiError(422, "validation_error", f"Unknown robot platform {body.platform_id!r}")
            c.execute(
                "INSERT INTO runs (id, created_at, status, saved, name, preset, seed, robots, platform_id, overrides, "
                "params_sha256, params_version, session_id) VALUES (?, ?, 'running', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (run_id, utcnow(), body.name, body.preset, body.seed, body.robots, body.platform_id,
                 json.dumps(body.overrides), self.params.sha256, self.params.schema_version, session_id),
            )  # fmt: skip
        comms = body.overrides.get("comms", {})
        bits = comms.get("quantBits", p["comms"]["quantBits"])
        narrate(
            "SIM",
            f"{run_id} started",
            run_id=run_id,
            arena=p["presets"][body.preset]["label"],
            robots=body.robots,
            seed=body.seed,
            bits="float32" if bits == 32 else f"{bits}-bit",
            platform=platform_name or "ideal channel",
        )
        narrate("DB", f"registered {run_id}", run_id=run_id, ms=round(t.ms, 1))
        return run_id

    def _row_to_run(self, r: Any) -> Run:
        summary = RunSummary.model_validate(json.loads(r["summary"])) if r["summary"] else None
        return Run(
            id=r["id"],
            created_at=r["created_at"],
            finished_at=r["finished_at"],
            status=r["status"],
            saved=bool(r["saved"]),
            name=r["name"],
            preset=r["preset"],
            seed=r["seed"],
            robots=r["robots"],
            platform_id=r["platform_id"],
            overrides=json.loads(r["overrides"]),
            params_sha256=r["params_sha256"],
            params_version=r["params_version"],
            params_current=r["params_sha256"] == self.params.sha256,
            ticks=r["ticks"],
            summary=summary,
        )

    def list(self, limit: int, offset: int, sort: str, saved_only: bool) -> RunList:
        order = {
            "-created_at": "created_at DESC",
            "created_at": "created_at ASC",
            "-ticks": "ticks DESC",
            "ticks": "ticks ASC",
            "name": "COALESCE(name, id) ASC",
        }.get(sort)
        if order is None:
            raise ApiError(
                422,
                "validation_error",
                f"sort must be one of -created_at, created_at, -ticks, ticks, name; got {sort!r}",
            )
        where = "WHERE ticks > 0" + (" AND saved = 1" if saved_only else "")
        with self.db.read() as c:
            total = c.execute(f"SELECT COUNT(*) AS n FROM runs {where}").fetchone()["n"]
            rows = c.execute(
                f"SELECT * FROM runs {where} ORDER BY {order} LIMIT ? OFFSET ?", (limit, offset)
            ).fetchall()
        return RunList(items=[self._row_to_run(r) for r in rows], total=total, limit=limit, offset=offset)

    def get(self, run_id: str, max_points: int) -> RunDetail:
        with self.db.read() as c:
            r = c.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
            if r is None:
                raise not_found("Run", run_id)
            n = c.execute(
                "SELECT COUNT(*) AS n, MAX(tick) AS last FROM run_metrics WHERE run_id = ?", (run_id,)
            ).fetchone()
            stride = max(1, -(-int(n["n"] or 0) // max_points))
            rows = c.execute(
                f"SELECT {', '.join(TELEMETRY_COLUMNS)} FROM run_metrics WHERE run_id = ? AND (tick % ? = 0 OR tick = ?) ORDER BY tick",
                (run_id, stride, n["last"] or 0),
            ).fetchall()
            events = c.execute(
                "SELECT seq, tick, payload FROM run_events WHERE run_id = ? ORDER BY seq", (run_id,)
            ).fetchall()
            keys = c.execute(
                "SELECT tick, state_crc, collected FROM run_keyframes WHERE run_id = ? ORDER BY tick",
                (run_id,),
            ).fetchall()
        base = self._row_to_run(r)
        cols = {k: [row[k] for row in rows] for k in TELEMETRY_COLUMNS}
        series = RunSeries(stride=stride, **cols)
        return RunDetail(
            **base.model_dump(),
            series=series,
            events=[RunEvent(seq=e["seq"], tick=e["tick"], event=json.loads(e["payload"])) for e in events],
            keyframes=[
                RunKeyframe(tick=k["tick"], crc=k["state_crc"], collected=k["collected"]) for k in keys
            ],
        )

    def delete(self, run_id: str) -> None:
        with Timer() as t, self.db.write() as c:
            cur = c.execute("DELETE FROM runs WHERE id = ?", (run_id,))
            if cur.rowcount == 0:
                raise not_found("Run", run_id)
        narrate("DB", f"deleted {run_id} and its telemetry", run_id=run_id, ms=round(t.ms, 1))

    def patch(self, run_id: str, body: RunPatch) -> Run:
        with self.db.write() as c:
            r = c.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
            if r is None:
                raise not_found("Run", run_id)
            if body.name is not None:
                c.execute("UPDATE runs SET name = ? WHERE id = ?", (body.name, run_id))
            if body.saved is not None:
                c.execute("UPDATE runs SET saved = ? WHERE id = ?", (1 if body.saved else 0, run_id))
            r = c.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
        run = self._row_to_run(r)
        if body.saved:
            narrate("SIM", f'saved {run_id} as "{run.name or run_id}"', run_id=run_id, ticks=run.ticks)
        return run

    # ------------------------------------------------------------ streaming

    def ingest(self, msg: WsTelemetry) -> int:
        """Persist one telemetry batch. Returns the highest tick stored."""
        ncol = len(TELEMETRY_COLUMNS)
        for row in msg.rows:
            if len(row) != ncol:
                raise ApiError(
                    422,
                    "validation_error",
                    f"telemetry rows need {ncol} columns ({', '.join(TELEMETRY_COLUMNS)})",
                )
        with Timer() as t, self.db.write() as c:
            run = c.execute(
                "SELECT status, preset, overrides, robots FROM runs WHERE id = ?", (msg.run_id,)
            ).fetchone()
            if run is None:
                raise not_found("Run", msg.run_id)
            if run["status"] != "running":
                raise ApiError(
                    409, "run_closed", f"{msg.run_id} is {run['status']}; it no longer accepts telemetry"
                )
            c.executemany(
                f"INSERT OR REPLACE INTO run_metrics (run_id, {', '.join(TELEMETRY_COLUMNS)}) VALUES (?{', ?' * ncol})",
                [(msg.run_id, int(r[0]), int(r[1]), int(r[2]), int(r[3]), int(r[4]), int(r[5]), float(r[6]), float(r[7]), int(r[8]))
                 for r in msg.rows],
            )  # fmt: skip
            c.executemany(
                "INSERT OR REPLACE INTO run_keyframes (run_id, tick, state_crc, collected) VALUES (?, ?, ?, ?)",
                [(msg.run_id, k.tick, k.crc, k.collected) for k in msg.keyframes],
            )
            c.executemany(
                "INSERT OR IGNORE INTO run_events (run_id, seq, tick, kind, payload) VALUES (?, ?, ?, ?, ?)",
                [
                    (msg.run_id, e.seq, e.tick, str(e.event.get("kind", "?")), json.dumps(e.event))
                    for e in msg.events
                ],
            )
            last = max((int(r[0]) for r in msg.rows), default=0)
            if msg.rows:
                tail = msg.rows[-1]
                summary = RunSummary(
                    ticks=last, collected=int(tail[5]), coverage=float(tail[6]),
                    tx_bytes=0, rx_bytes=0, dropped_bytes=0,
                )  # fmt: skip
                sums = c.execute(
                    "SELECT SUM(tx_bytes) AS tx, SUM(rx_bytes) AS rx, SUM(dropped_bytes) AS dr FROM run_metrics WHERE run_id = ?",
                    (msg.run_id,),
                ).fetchone()
                summary.tx_bytes, summary.rx_bytes, summary.dropped_bytes = (
                    int(sums["tx"]),
                    int(sums["rx"]),
                    int(sums["dr"]),
                )
                c.execute(
                    "UPDATE runs SET ticks = MAX(ticks, ?), summary = ? WHERE id = ?",
                    (last, summary.model_dump_json(), msg.run_id),
                )
        self._narrate_batch(msg, run, last, t.ms)
        return last

    def _narrate_batch(self, msg: WsTelemetry, run: Any, last: int, ms: float) -> None:
        rid = msg.run_id
        prev = self._max_tick.get(rid, 0)
        self._max_tick[rid] = max(prev, last)
        tick_hz = round(1 / float(self.params.data["assumptions"]["tickSeconds"]["value"]))
        for row in msg.rows:
            tick = int(row[0])
            if tick > prev and tick % STATS_EVERY == 0:
                total = _initial_food(run["preset"], json.dumps(_with_robots(run)))
                kbps = row[2] * tick_hz * 8 / 1000
                narrate(
                    "STATS",
                    f"{rid} at tick {tick:,}: {int(row[5])} of {total} food delivered, "
                    f"{row[6] * 100:.0f}% of the arena explored, {row[7]:.1f} neighbours on average, "
                    f"radio delivering {kbps:,.0f} kbit/s across the swarm",
                    run_id=rid,
                )
        for e in msg.events:
            narrate("SIM", f"{rid} arena event at tick {e.tick}: {_describe_event(e.event)}", run_id=rid)
        self._rows_since_log[rid] = self._rows_since_log.get(rid, 0) + len(msg.rows)
        now = time.monotonic()
        if now - self._last_db_log.get(rid, 0.0) >= DB_LOG_EVERY_S:
            n = self._rows_since_log.pop(rid, 0)
            self._last_db_log[rid] = now
            narrate(
                "DB",
                f"stored {n} telemetry rows for {rid} (through tick {last})",
                run_id=rid,
                ms=round(ms, 1),
            )

    def set_state(self, run_id: str, state: str, tick: int) -> str:
        if state == "finished":
            with Timer() as t, self.db.write() as c:
                r = c.execute("SELECT status FROM runs WHERE id = ?", (run_id,)).fetchone()
                if r is None:
                    raise not_found("Run", run_id)
                c.execute(
                    "UPDATE runs SET status = 'finished', finished_at = ? WHERE id = ? AND status = 'running'",
                    (utcnow(), run_id),
                )
                n = c.execute("SELECT COUNT(*) AS n FROM run_metrics WHERE run_id = ?", (run_id,)).fetchone()[
                    "n"
                ]
                if n == 0:
                    c.execute("DELETE FROM runs WHERE id = ?", (run_id,))
            if n == 0:
                narrate("SIM", f"{run_id} closed before its first tick; not kept", run_id=run_id)
                return "finished"
            narrate("SIM", f"{run_id} finished at tick {tick}", run_id=run_id)
            narrate("DB", f"saved {run_id} (metrics {n} rows)", run_id=run_id, ms=round(t.ms, 1))
            self._max_tick.pop(run_id, None)
            return "finished"
        narrate("SIM", f"{run_id} {state} at tick {tick}", run_id=run_id)
        return "running"

    def close_abandoned(self, run_id: str) -> None:
        """Finish a run whose browser tab went away: the simulation lived there, so it cannot continue."""
        with self.db.read() as c:
            r = c.execute("SELECT status, ticks FROM runs WHERE id = ?", (run_id,)).fetchone()
        if r is None or r["status"] != "running":
            return
        tick = self._max_tick.get(run_id, int(r["ticks"]))
        narrate("SIM", f"{run_id}: its browser tab closed, so the run ends at tick {tick}", run_id=run_id)
        self.set_state(run_id, "finished", tick)

    def recover(self) -> int:
        with self.db.write() as c:
            cur = c.execute(
                "UPDATE runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'",
                (utcnow(),),
            )
            c.execute("DELETE FROM runs WHERE status = 'interrupted' AND ticks = 0")
            n = cur.rowcount
        if n:
            narrate("DB", f"marked {n} run(s) left open by the last session as interrupted")
        return n


def _with_robots(run: Any) -> dict[str, Any]:
    ov: dict[str, Any] = json.loads(run["overrides"])
    ov["robots"] = run["robots"]
    return ov


def _describe_event(ev: dict[str, Any]) -> str:
    kind = ev.get("kind")
    if kind == "set":
        return f"{ev.get('path')} -> {ev.get('value')}"
    if kind == "food":
        return f"dropped {ev.get('units')} food per cell at ({ev.get('x'):.0f}, {ev.get('y'):.0f})"
    if kind == "obstacle":
        return f"added an obstacle at ({ev.get('x'):.0f}, {ev.get('y'):.0f})"
    if kind == "clear":
        return f"cleared scent around ({ev.get('x'):.0f}, {ev.get('y'):.0f})"
    if kind == "spawn":
        return f"spawned a robot at ({ev.get('x'):.0f}, {ev.get('y'):.0f})"
    return str(kind)
