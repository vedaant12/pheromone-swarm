"""Headless sweeps on the Python simulator."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from starlette.concurrency import run_in_threadpool

from ..db import utcnow
from ..errors import ApiError, not_found
from ..models import (
    ErrorEnvelope,
    Sweep,
    SweepCreate,
    SweepCreated,
    SweepDetail,
    SweepList,
    SweepMetrics,
    SweepRunResult,
)
from ..narrate import narrate
from ..runs import validate_overrides
from ..state import AppState, get_state
from ..sweeps import new_sweep_id, request_json

router = APIRouter(prefix="/api/sweeps", tags=["sweeps"])
State = Annotated[AppState, Depends(get_state)]
ERRORS: dict[int | str, dict[str, object]] = {
    404: {"model": ErrorEnvelope},
    409: {"model": ErrorEnvelope},
    422: {"model": ErrorEnvelope},
}


def _validate(req: SweepCreate, s: AppState) -> dict[str, Any] | None:
    p = s.params.data
    ui = p["ui"]
    if req.preset not in p["presets"]:
        raise ApiError(
            422, "validation_error", f"Unknown preset {req.preset!r}", {"known": list(p["presets"])}
        )
    for b in req.bit_depths:
        validate_overrides(p, {"comms": {"quantBits": b}})
    lo, hi = ui["robots"]["min"], ui["robots"]["max"]
    if any(not lo <= n <= hi for n in req.sizes):
        raise ApiError(422, "validation_error", f"swarm sizes must be between {lo} and {hi}")
    if req.ticks > ui["sweep"]["maxTicks"]:
        raise ApiError(422, "validation_error", f"ticks must be at most {ui['sweep']['maxTicks']}")
    total = len(req.sizes) * len(req.seeds) * len(req.bit_depths)
    if total > ui["sweep"]["maxRuns"]:
        raise ApiError(
            422,
            "validation_error",
            f"a sweep may have at most {ui['sweep']['maxRuns']} runs; this one has {total}",
        )
    if req.platform_id is None:
        return None
    preset = next((c for c in s.comms_presets if c.robot_id == req.platform_id), None)
    if preset is None:
        raise ApiError(422, "validation_error", f"Unknown robot platform {req.platform_id!r}")
    return {
        "bitrate_kbps": preset.bitrate_kbps,
        "comms_radius_cells": preset.comms_radius_cells,
        "speed_cells_per_tick": preset.speed_cells_per_tick,
        "label": preset.label,
    }


def _row_to_sweep(r: Any, current_sha: str) -> Sweep:
    return Sweep(
        id=r["id"],
        created_at=r["created_at"],
        finished_at=r["finished_at"],
        status=r["status"],
        request=SweepCreate.model_validate(json.loads(r["request"])),
        params_sha256=r["params_sha256"],
        params_current=r["params_sha256"] == current_sha,
        total=r["total"],
        done=r["done"],
        error=r["error"],
    )


@router.post("", response_model=SweepCreated, status_code=202, responses=ERRORS)
async def create_sweep(body: SweepCreate, s: State) -> SweepCreated:
    """Queue a sweep (sizes × seeds × bit depths) to run on the server's worker processes."""
    platform = _validate(body, s)
    sweep_id = new_sweep_id()
    total = len(body.sizes) * len(body.seeds) * len(body.bit_depths)

    def insert() -> None:
        with s.db.write() as c:
            c.execute(
                "INSERT INTO sweeps (id, created_at, status, request, params_sha256, total) VALUES (?, ?, 'queued', ?, ?, ?)",
                (sweep_id, utcnow(), request_json(body), s.params.sha256, total),
            )

    await run_in_threadpool(insert)
    bits = ", ".join("float32" if b == 32 else f"{b}-bit" for b in body.bit_depths)
    narrate(
        "SWEEP",
        f"{sweep_id} queued: {total} runs ({len(body.sizes)} sizes x {len(body.seeds)} seeds x {len(body.bit_depths)} bit depths)",
        sweep_id=sweep_id,
        arena=s.params.data["presets"][body.preset]["label"],
        platform=platform["label"] if platform else "ideal channel",
        bits=bits,
        ticks=body.ticks,
    )
    await run_in_threadpool(s.sweeps.submit, sweep_id, body, platform)
    return SweepCreated(sweep_id=sweep_id)


@router.get("", response_model=SweepList, responses=ERRORS)
async def list_sweeps(
    s: State, limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0
) -> SweepList:
    """List sweeps with their status and progress."""

    def q() -> SweepList:
        with s.db.read() as c:
            total = c.execute("SELECT COUNT(*) AS n FROM sweeps").fetchone()["n"]
            rows = c.execute(
                "SELECT * FROM sweeps ORDER BY created_at DESC LIMIT ? OFFSET ?", (limit, offset)
            ).fetchall()
        return SweepList(
            items=[_row_to_sweep(r, s.params.sha256) for r in rows], total=total, limit=limit, offset=offset
        )

    return await run_in_threadpool(q)


@router.get("/{sweep_id}", response_model=SweepDetail, responses=ERRORS)
async def get_sweep(sweep_id: str, s: State) -> SweepDetail:
    """One sweep with every run's metrics."""

    def q() -> SweepDetail:
        with s.db.read() as c:
            r = c.execute("SELECT * FROM sweeps WHERE id = ?", (sweep_id,)).fetchone()
            if r is None:
                raise not_found("Sweep", sweep_id)
            rows = c.execute(
                "SELECT * FROM sweep_runs WHERE sweep_id = ? ORDER BY idx", (sweep_id,)
            ).fetchall()
        results = [
            SweepRunResult(
                idx=x["idx"],
                robots=x["robots"],
                seed=x["seed"],
                bit_depth=x["bit_depth"],
                status=x["status"],
                metrics=SweepMetrics.model_validate_json(x["metrics"]) if x["metrics"] else None,
                duration_ms=x["duration_ms"],
            )  # fmt: skip
            for x in rows
        ]
        return SweepDetail(**_row_to_sweep(r, s.params.sha256).model_dump(), results=results)

    return await run_in_threadpool(q)


@router.post("/{sweep_id}/cancel", response_model=Sweep, responses=ERRORS)
async def cancel_sweep(sweep_id: str, s: State) -> Sweep:
    """Cancel a queued or running sweep; finished runs are kept."""

    def q() -> Sweep:
        with s.db.read() as c:
            r = c.execute("SELECT * FROM sweeps WHERE id = ?", (sweep_id,)).fetchone()
        if r is None:
            raise not_found("Sweep", sweep_id)
        if r["status"] not in ("queued", "running"):
            raise ApiError(
                409,
                "not_running",
                f"{sweep_id} is {r['status']}; only queued or running sweeps can be cancelled",
            )
        s.sweeps.cancel(sweep_id)
        narrate("SWEEP", f"{sweep_id} cancel requested", sweep_id=sweep_id)
        return _row_to_sweep(r, s.params.sha256)

    return await run_in_threadpool(q)
