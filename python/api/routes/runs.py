"""Interactive runs."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from starlette.concurrency import run_in_threadpool

from ..models import ErrorEnvelope, Run, RunCreate, RunCreated, RunDetail, RunList, RunPatch
from ..narrate import session_id_var
from ..state import AppState, get_state

router = APIRouter(prefix="/api/runs", tags=["runs"])
State = Annotated[AppState, Depends(get_state)]
ERRORS: dict[int | str, dict[str, object]] = {404: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}}


@router.post("", response_model=RunCreated, status_code=201, responses=ERRORS)
async def create_run(body: RunCreate, s: State) -> RunCreated:
    """Register a new interactive run before its telemetry streams in."""
    robot = s.catalogue.get(body.platform_id) if body.platform_id else None
    platform = robot.name if robot else None
    run_id = await run_in_threadpool(s.runs.create, body, session_id_var.get(), platform)
    return RunCreated(run_id=run_id)


@router.get("", response_model=RunList, responses=ERRORS)
async def list_runs(
    s: State,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    sort: str = "-created_at",
    saved: bool = False,
) -> RunList:
    """List recorded runs, newest first by default, with paging and sorting."""
    return await run_in_threadpool(s.runs.list, limit, offset, sort, saved)


@router.get("/{run_id}", response_model=RunDetail, responses=ERRORS)
async def get_run(
    run_id: str, s: State, max_points: Annotated[int, Query(ge=10, le=5000)] = 800
) -> RunDetail:
    """One run with its telemetry series, arena events and replay keyframes."""
    return await run_in_threadpool(s.runs.get, run_id, max_points)


@router.patch("/{run_id}", response_model=Run, responses=ERRORS)
async def patch_run(run_id: str, body: RunPatch, s: State) -> Run:
    """Rename a run or mark it saved."""
    return await run_in_threadpool(s.runs.patch, run_id, body)


@router.delete("/{run_id}", status_code=204, responses=ERRORS)
async def delete_run(run_id: str, s: State) -> Response:
    """Delete a run and all its telemetry."""
    await run_in_threadpool(s.runs.delete, run_id)
    return Response(status_code=204)
