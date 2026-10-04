"""Robot catalogue, derived presets and the parameters document.

The catalogue is ``data/robots.json`` (produced and verified by
``scripts/fetch_robots.py``). It is validated with Pydantic on boot and seeded
idempotently into the ``robots`` table; arena presets come from
``sim_params.json`` and comms presets are derived from each robot's primary
link, both stored in ``presets``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict

from sim.params import PARAMS_PATH, load_params, params_sha256

from .db import Database, utcnow
from .models import ArenaPreset, CommsPreset, RobotSpec
from .narrate import Timer, narrate


class CatalogueFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: int
    generated_at: str
    robots: list[RobotSpec]


@dataclass
class Catalogue:
    robots: list[RobotSpec]
    generated_at: str | None

    def get(self, robot_id: str) -> RobotSpec | None:
        return next((r for r in self.robots if r.id == robot_id), None)

    def gaps(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for r in self.robots:
            missing = [
                name
                for name in (
                    "year",
                    "diameter_mm",
                    "mass_g",
                    "max_speed_m_s",
                    "battery_min",
                    "maker",
                    "onboard_compute",
                )
                if getattr(r, name).status == "unavailable"
            ]
            for radio in r.radios:
                for name in ("nominal_bitrate_kbps", "range_m"):
                    if getattr(radio, name).status == "unavailable":
                        missing.append(f"{radio.name}.{name}")
            if missing:
                out[r.id] = missing
        return out


def load_catalogue(path: Path) -> Catalogue:
    if not path.exists():
        narrate("DATA", f"no robot catalogue at {path.name}; the Robots page will be empty until it exists")
        return Catalogue([], None)
    data = CatalogueFile.model_validate_json(path.read_text(encoding="utf-8"))
    return Catalogue(data.robots, data.generated_at)


def primary_radio(robot: RobotSpec) -> Any:
    return next((r for r in robot.radios if r.primary), robot.radios[0] if robot.radios else None)


def derive_comms_presets(cat: Catalogue, params: dict[str, Any]) -> list[CommsPreset]:
    """One comms preset per robot, from its primary link and top speed."""
    a = params["assumptions"]
    cell = float(a["cellSizeM"]["value"])
    tick_s = float(a["tickSeconds"]["value"])
    rmin, rmax = float(params["ui"]["commsRadius"]["min"]), float(params["ui"]["commsRadius"]["max"])
    smin, smax = float(params["ui"]["robotSpeed"]["min"]), float(params["ui"]["robotSpeed"]["max"])
    default_radius = float(params["comms"]["commsRadius"])
    default_speed = float(params["robot"]["speed"])
    out: list[CommsPreset] = []
    for robot in cat.robots:
        radio = primary_radio(robot)
        if radio is None:
            continue
        notes: list[str] = []
        range_m = radio.range_m.value if radio.range_m.status != "unavailable" else None
        if range_m is None:
            radius = default_radius
            clamped_r = False
            notes.append(
                f"{radio.name} range is not published; using the default radius of {default_radius:g} cells."
            )
        else:
            raw = range_m / cell
            radius = min(rmax, max(rmin, raw))
            clamped_r = radius != raw
            if clamped_r:
                notes.append(
                    f"Range {range_m:g} m is {raw:.0f} cells at {cell:g} m per cell; clamped to {radius:g} cells "
                    "so neighbourhoods stay local in a 6 m arena."
                )
        speed_ms = robot.max_speed_m_s.value if robot.max_speed_m_s.status != "unavailable" else None
        if speed_ms is None:
            speed = default_speed
            clamped_s = False
            notes.append(f"Top speed is not published; using the default {default_speed:g} cells per tick.")
        else:
            raw_s = speed_ms * tick_s / cell
            speed = min(smax, max(smin, raw_s))
            clamped_s = speed != raw_s
            if clamped_s:
                notes.append(
                    f"Top speed {speed_ms:g} m/s is {raw_s:.3g} cells per tick; clamped to {speed:g}."
                )
        bitrate = (
            radio.nominal_bitrate_kbps.value if radio.nominal_bitrate_kbps.status != "unavailable" else None
        )
        if bitrate is None:
            notes.append(
                f"{radio.name} bitrate is not published, so this preset uses an ideal (unlimited) channel."
            )
        out.append(
            CommsPreset(
                id=f"comms:{robot.id}",
                robot_id=robot.id,
                label=robot.name,
                radio_name=radio.name,
                medium=radio.medium,
                bitrate_kbps=bitrate,
                range_m=range_m,
                comms_radius_cells=round(radius, 3),
                comms_radius_clamped=clamped_r,
                max_speed_m_s=speed_ms,
                speed_cells_per_tick=round(speed, 4),
                speed_clamped=clamped_s,
                notes=notes,
                source="robots.json",
            )
        )
    return out


def arena_presets(params: dict[str, Any]) -> list[ArenaPreset]:
    return [
        ArenaPreset(
            id=f"arena:{k}",
            label=v["label"],
            description=v["description"],
            robots=v["robots"],
            source="sim_params.json",
        )
        for k, v in params["presets"].items()
    ]


class ParamsStore:
    """The validated parameters document, loaded once at boot."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or PARAMS_PATH
        self.reload()

    def reload(self) -> None:
        self.data = load_params(self.path)  # validates; raises on any problem
        self.sha256 = params_sha256(self.path)
        self.schema_version = int(self.data["schemaVersion"])


def seed_database(db: Database, cat: Catalogue, params: dict[str, Any]) -> tuple[int, int]:
    """Upsert robots and presets. Idempotent; returns (robots, presets) written."""
    comms = derive_comms_presets(cat, params)
    arenas = arena_presets(params)
    now = utcnow()
    with Timer() as t, db.write() as c:
        for r in cat.robots:
            c.execute(
                "INSERT INTO robots (id, name, data, retrieved_at, updated_at) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, "
                "retrieved_at = excluded.retrieved_at, updated_at = excluded.updated_at",
                (r.id, r.name, r.model_dump_json(by_alias=True), r.retrieved_at, now),
            )
        ids = [r.id for r in cat.robots]
        if ids:
            c.execute(f"DELETE FROM robots WHERE id NOT IN ({','.join('?' * len(ids))}) "
                      "AND id NOT IN (SELECT platform_id FROM runs WHERE platform_id IS NOT NULL)", ids)  # fmt: skip
        c.execute("DELETE FROM presets")
        for a in arenas:
            c.execute(
                "INSERT INTO presets (id, kind, label, data, source) VALUES (?, 'arena', ?, ?, ?)",
                (a.id, a.label, a.model_dump_json(), a.source),
            )
        for p in comms:
            c.execute(
                "INSERT INTO presets (id, kind, label, data, source) VALUES (?, 'comms', ?, ?, ?)",
                (p.id, p.label, p.model_dump_json(), p.source),
            )
    narrate(
        "DB", f"seeded {len(cat.robots)} robots and {len(arenas) + len(comms)} presets", ms=round(t.ms, 1)
    )
    return len(cat.robots), len(arenas) + len(comms)


def presets_from_db(db: Database) -> tuple[list[ArenaPreset], list[CommsPreset]]:
    with db.read() as c:
        rows = c.execute("SELECT kind, data FROM presets ORDER BY kind, label").fetchall()
    arenas = [ArenaPreset.model_validate(json.loads(r["data"])) for r in rows if r["kind"] == "arena"]
    comms = [CommsPreset.model_validate(json.loads(r["data"])) for r in rows if r["kind"] == "comms"]
    return arenas, comms
