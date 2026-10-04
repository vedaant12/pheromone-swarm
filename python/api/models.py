"""Pydantic models: the API schema source of truth.

``scripts/gen_openapi.py`` exports these through FastAPI's OpenAPI document,
and ``openapi-typescript`` turns that into ``src/api/schema.gen.ts``.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from sim.schema import SimParams

# ---------------------------------------------------------------- errors


class ErrorBody(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ErrorEnvelope(BaseModel):
    error: ErrorBody


# ---------------------------------------------------------------- health / params


class DbStatus(BaseModel):
    ok: bool
    path: str
    schema_version: int
    error: str | None = None


class ParamsInfo(BaseModel):
    sha256: str
    schema_version: int


class Health(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    protocol_version: int
    uptime_s: float
    db: DbStatus
    params: ParamsInfo
    robots: int


class ParamsResponse(BaseModel):
    sha256: str
    schema_version: int
    params: SimParams


# ---------------------------------------------------------------- robot catalogue

SpecStatus = Literal["published", "derived", "unavailable"]


class SpecValue(BaseModel):
    """One numeric spec with its provenance."""

    model_config = ConfigDict(extra="forbid")

    value: float | None
    unit: str
    status: SpecStatus
    source_url: str | None = None
    quote: str | None = None
    """Exact text on the source page that states the value (verified by fetch_robots.py)."""
    notes: str | None = None


class TextSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: str | None
    status: SpecStatus
    source_url: str | None = None
    quote: str | None = None
    notes: str | None = None


RadioMedium = Literal["rf", "ir", "wifi", "bluetooth", "ble", "uwb", "other"]


class RadioSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    medium: RadioMedium
    protocol: str
    primary: bool
    nominal_bitrate_kbps: SpecValue
    range_m: SpecValue


class RobotSpec(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    id: Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9-]*$")]
    name: str
    maker: TextSpec
    year: SpecValue
    robot_class: Literal["ground", "aerial"] = Field(alias="class")
    diameter_mm: SpecValue
    mass_g: SpecValue
    max_speed_m_s: SpecValue
    sensors: list[str]
    radios: list[RadioSpec]
    battery_min: SpecValue
    onboard_compute: TextSpec
    source_url: str
    retrieved_at: str
    identity_notes: str | None = None


class RobotList(BaseModel):
    items: list[RobotSpec]
    total: int
    generated_at: str | None
    gaps: dict[str, list[str]]
    """Robot id -> fields marked unavailable."""


# ---------------------------------------------------------------- presets


class ArenaPreset(BaseModel):
    id: str
    label: str
    description: str
    robots: int
    source: Literal["sim_params.json"]


class CommsPreset(BaseModel):
    """Simulation settings derived from one robot's primary link."""

    id: str
    robot_id: str
    label: str
    radio_name: str
    medium: RadioMedium
    bitrate_kbps: float | None
    range_m: float | None
    comms_radius_cells: float
    comms_radius_clamped: bool
    max_speed_m_s: float | None
    speed_cells_per_tick: float
    speed_clamped: bool
    notes: list[str]
    source: Literal["robots.json"]


class PresetsResponse(BaseModel):
    arenas: list[ArenaPreset]
    comms: list[CommsPreset]


# ---------------------------------------------------------------- bandwidth model


class BandwidthQuery(BaseModel):
    platform_id: str | None
    bit_depth: int
    patch_size: int
    msg_hz: float
    neighbours: Annotated[float, Field(ge=0)]


class BandwidthResult(BaseModel):
    patch_bits: float
    demand_bps: float
    available_bps: float | None
    utilisation_pct: float | None
    nominal_bitrate_kbps: float | None
    channel_efficiency: float
    header_bits: float


# ---------------------------------------------------------------- runs

RunStatus = Literal["running", "finished", "interrupted"]
UINT32 = 4294967295


class RunCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preset: str
    seed: Annotated[int, Field(ge=0, le=UINT32)]
    robots: Annotated[int, Field(ge=1, le=500)]
    platform_id: str | None = None
    overrides: dict[str, Any] = Field(default_factory=dict)
    name: Annotated[str, Field(max_length=120)] | None = None


class RunCreated(BaseModel):
    run_id: str


class RunPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    saved: bool | None = None


class RunSummary(BaseModel):
    ticks: int
    collected: int
    coverage: float
    tx_bytes: int
    rx_bytes: int
    dropped_bytes: int


class Run(BaseModel):
    id: str
    created_at: str
    finished_at: str | None
    status: RunStatus
    saved: bool
    name: str | None
    preset: str
    seed: int
    robots: int
    platform_id: str | None
    overrides: dict[str, Any]
    params_sha256: str
    params_version: int
    params_current: bool
    """Whether the run was recorded with today's sim_params.json (replays only match if so)."""
    ticks: int
    summary: RunSummary | None


class RunList(BaseModel):
    items: list[Run]
    total: int
    limit: int
    offset: int


TELEMETRY_COLUMNS = (
    "tick", "tx_bytes", "rx_bytes", "dropped_bytes", "msgs", "collected", "coverage", "mean_degree", "recruited",
)  # fmt: skip


class RunSeries(BaseModel):
    stride: int
    """Every ``stride``-th tick is returned (plus the last)."""
    tick: list[int]
    tx_bytes: list[int]
    rx_bytes: list[int]
    dropped_bytes: list[int]
    msgs: list[int]
    collected: list[int]
    coverage: list[float]
    mean_degree: list[float]
    recruited: list[int]


class RunEvent(BaseModel):
    seq: int
    tick: int
    event: dict[str, Any]


class RunKeyframe(BaseModel):
    tick: int
    crc: int
    collected: int


class RunDetail(Run):
    series: RunSeries
    events: list[RunEvent]
    keyframes: list[RunKeyframe]


# ---------------------------------------------------------------- sweeps

SweepStatus = Literal["queued", "running", "finished", "cancelled", "failed", "interrupted"]


class SweepCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preset: str
    platform_id: str | None = None
    sizes: Annotated[list[Annotated[int, Field(ge=1, le=200)]], Field(min_length=1, max_length=12)]
    seeds: Annotated[list[Annotated[int, Field(ge=0, le=UINT32)]], Field(min_length=1, max_length=20)]
    ticks: Annotated[int, Field(ge=10)]
    bit_depths: Annotated[list[int], Field(min_length=1, max_length=8)]


class SweepCreated(BaseModel):
    sweep_id: str


class SweepMetrics(BaseModel):
    collected: int
    coverage: float
    tx_bytes: int
    rx_bytes: int
    dropped_bytes: int
    bits_sent: int
    mean_degree: float
    bytes_per_robot_tick: float
    delivery_ratio: float
    """Delivered copies / (delivered + dropped). 1.0 on an ideal channel."""
    demand_kbps_per_robot: float
    """Measured transmitted kbit/s per robot."""
    utilisation_pct: float | None
    """Bandwidth model utilisation for this platform (None without a platform)."""
    field_error_mean: float
    """Mean absolute error between broadcast patches as received and the true field."""
    field_error_max: float


class SweepRunResult(BaseModel):
    idx: int
    robots: int
    seed: int
    bit_depth: int
    status: Literal["pending", "finished", "failed", "cancelled"]
    metrics: SweepMetrics | None
    duration_ms: float | None


class Sweep(BaseModel):
    id: str
    created_at: str
    finished_at: str | None
    status: SweepStatus
    request: SweepCreate
    params_sha256: str
    params_current: bool
    total: int
    done: int
    error: str | None


class SweepDetail(Sweep):
    results: list[SweepRunResult]


class SweepList(BaseModel):
    items: list[Sweep]
    total: int
    limit: int
    offset: int


# ---------------------------------------------------------------- client events (Appendix A)

Scalar = str | int | float | bool


class NavEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    t: float
    kind: Literal["nav"]
    page: Annotated[str, Field(max_length=80)]


class ClickEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    t: float
    kind: Literal["click"]
    page: Annotated[str, Field(max_length=80)]
    control: Annotated[str, Field(max_length=80)]
    context: dict[Annotated[str, Field(max_length=40)], Scalar] | None = None


class SetEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    t: float
    kind: Literal["set"]
    page: Annotated[str, Field(max_length=80)]
    control: Annotated[str, Field(max_length=80)]
    from_: Annotated[Scalar, Field(alias="from")]
    to: Scalar


class GestureEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    t: float
    kind: Literal["gesture"]
    page: Annotated[str, Field(max_length=80)]
    gesture: Annotated[str, Field(max_length=60)]
    summary: Annotated[str, Field(max_length=200)]


class ErrorEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    t: float
    kind: Literal["error"]
    page: Annotated[str, Field(max_length=80)]
    message: Annotated[str, Field(max_length=500)]
    stack: Annotated[str, Field(max_length=4000)] | None = None


ClientEvent = Annotated[
    NavEvent | ClickEvent | SetEvent | GestureEvent | ErrorEvent,
    Field(discriminator="kind"),
]


class EventsBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session_id: Annotated[str, Field(min_length=4, max_length=64)]
    events: Annotated[list[dict[str, Any]], Field(max_length=200)]
    """Validated one by one against ``ClientEvent``; invalid ones are rejected and logged."""


class EventsAck(BaseModel):
    accepted: int
    rejected: int


# ---------------------------------------------------------------- WebSocket protocol (/api/stream)


class WsHelloClient(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["hello"]
    v: int
    session_id: Annotated[str, Field(min_length=4, max_length=64)]
    page: Annotated[str, Field(max_length=80)] | None = None


class WsPing(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["ping"]
    t: float


class WsTelemetry(BaseModel):
    """A batch of per-tick rows for one run (columns: ``TELEMETRY_COLUMNS``)."""

    model_config = ConfigDict(extra="forbid")
    type: Literal["telemetry"]
    run_id: str
    rows: Annotated[list[list[float]], Field(max_length=20000)]
    keyframes: list[RunKeyframe] = Field(default_factory=list)
    events: list[RunEvent] = Field(default_factory=list)


class WsRunStateClient(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["run_state"]
    run_id: str
    state: Literal["running", "paused", "finished"]
    tick: int


class WsClientEvents(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["event"]
    events: Annotated[list[dict[str, Any]], Field(max_length=200)]


WsClientMessage = Annotated[
    WsHelloClient | WsPing | WsTelemetry | WsRunStateClient | WsClientEvents,
    Field(discriminator="type"),
]


class WsHelloServer(BaseModel):
    type: Literal["hello"]
    v: int
    server_version: str
    session_id: str
    telemetry_columns: list[str]


class WsPong(BaseModel):
    type: Literal["pong"]
    t: float


class WsAck(BaseModel):
    type: Literal["ack"]
    run_id: str
    through_tick: int


class WsRunStateServer(BaseModel):
    type: Literal["run_state"]
    run_id: str
    status: RunStatus
    ticks: int


class WsSweepProgress(BaseModel):
    type: Literal["sweep_progress"]
    sweep_id: str
    status: SweepStatus
    done: int
    total: int
    result: SweepRunResult | None = None


class WsError(BaseModel):
    type: Literal["error"]
    code: str
    message: str


WsServerMessage = Annotated[
    WsHelloServer | WsPong | WsAck | WsRunStateServer | WsSweepProgress | WsError,
    Field(discriminator="type"),
]


class StreamProtocol(BaseModel):
    """Self-description of ``/api/stream`` (also gives the frontend generated types)."""

    version: int
    telemetry_columns: list[str]
    heartbeat_s: float
    idle_timeout_s: float
    client_example: WsClientMessage | None = None
    server_example: WsServerMessage | None = None
