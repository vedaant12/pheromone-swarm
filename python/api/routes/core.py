"""Health, parameters, robot catalogue, presets and the bandwidth model."""

from __future__ import annotations

import time
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from sim.schema import SimParams

from .. import PROTOCOL_VERSION, VERSION, bandwidth
from ..catalogue import presets_from_db
from ..errors import ApiError, not_found
from ..models import (
    BandwidthResult,
    DbStatus,
    Health,
    ParamsInfo,
    ParamsResponse,
    PresetsResponse,
    RobotList,
    RobotSpec,
)
from ..state import AppState, get_state

router = APIRouter(prefix="/api", tags=["core"])
State = Annotated[AppState, Depends(get_state)]


@router.get("/health", response_model=Health)
def health(s: State) -> Health:
    """Liveness, versions, database status and the loaded parameter hash."""
    try:
        version = s.db.schema_version()
        db = DbStatus(ok=True, path=str(s.db.path), schema_version=version)
    except Exception as exc:  # report, never hide
        db = DbStatus(ok=False, path=str(s.db.path), schema_version=0, error=str(exc))
    return Health(
        status="ok" if db.ok else "degraded",
        version=VERSION,
        protocol_version=PROTOCOL_VERSION,
        uptime_s=round(time.monotonic() - s.started, 1),
        db=db,
        params=ParamsInfo(sha256=s.params.sha256, schema_version=s.params.schema_version),
        robots=len(s.catalogue.robots),
    )


@router.get("/params", response_model=ParamsResponse, response_model_by_alias=True)
def params(s: State) -> ParamsResponse:
    """The validated simulation parameters (`shared/sim_params.json`) and their sha256."""
    return ParamsResponse(
        sha256=s.params.sha256,
        schema_version=s.params.schema_version,
        params=SimParams.model_validate(s.params.data),
    )


@router.get("/robots", response_model=RobotList, response_model_by_alias=True)
def robots(s: State) -> RobotList:
    """The robot catalogue, with per-field provenance and the fields marked unavailable."""
    return RobotList(
        items=s.catalogue.robots,
        total=len(s.catalogue.robots),
        generated_at=s.catalogue.generated_at,
        gaps=s.catalogue.gaps(),
    )


@router.get("/robots/{robot_id}", response_model=RobotSpec, response_model_by_alias=True)
def robot(robot_id: str, s: State) -> RobotSpec:
    """One robot from the catalogue, with sources and quotes for every spec."""
    r = s.catalogue.get(robot_id)
    if r is None:
        raise not_found("Robot", robot_id)
    return r


@router.get("/presets", response_model=PresetsResponse)
def presets(s: State) -> PresetsResponse:
    """Arena presets and the comms presets derived from each robot's primary radio."""
    arenas, comms = presets_from_db(s.db)
    return PresetsResponse(arenas=arenas, comms=comms)


@router.get("/bandwidth", response_model=BandwidthResult)
def bandwidth_model(
    s: State,
    bit_depth: Annotated[int, Query(description="1-16, or 32 for float32")],
    patch_size: Annotated[int, Query(ge=1, le=15)],
    msg_hz: Annotated[float, Query(gt=0)],
    neighbours: Annotated[float, Query(ge=0)],
    platform_id: str | None = None,
) -> BandwidthResult:
    """Evaluate the bandwidth model: message size, demand, available capacity and radio use."""
    if not (1 <= bit_depth <= 16 or bit_depth == 32):
        raise ApiError(422, "validation_error", "bit_depth must be 1-16, or 32 for float32")
    nominal: float | None = None
    if platform_id is not None:
        preset = next((p for p in s.comms_presets if p.robot_id == platform_id), None)
        if preset is None:
            raise not_found("Robot", platform_id)
        nominal = preset.bitrate_kbps
    a = s.params.data["assumptions"]
    m = bandwidth.evaluate(
        patch_size=patch_size,
        bit_depth=bit_depth,
        msg_hz=msg_hz,
        neighbours=neighbours,
        nominal_bitrate_kbps=nominal,
        channel_efficiency=float(a["channelEfficiency"]["value"]),
        header_bits=float(a["headerBits"]["value"]),
    )
    return BandwidthResult(
        patch_bits=m.patch_bits,
        demand_bps=m.demand_bps,
        available_bps=m.available_bps,
        utilisation_pct=m.utilisation_pct,
        nominal_bitrate_kbps=nominal,
        channel_efficiency=float(a["channelEfficiency"]["value"]),
        header_bits=float(a["headerBits"]["value"]),
    )
