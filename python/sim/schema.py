"""Pydantic model of ``shared/sim_params.json``: the schema source of truth.

The backend validates the file against this model on boot (and refuses to
start if it fails), serves it from ``GET /api/params``, and exports the JSON
Schema to ``shared/sim_params.schema.json``. The TypeScript side mirrors it in
``src/sim/paramsSchema.ts`` (zod), checked against the generated OpenAPI types.
"""

from __future__ import annotations

import math
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PosFloat = Annotated[float, Field(gt=0)]
NonNegFloat = Annotated[float, Field(ge=0)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class FieldChannel(Strict):
    decay: Annotated[float, Field(gt=0, lt=1)]
    diffusion: Annotated[float, Field(ge=0, le=1)]
    max: PosFloat


class Fields(Strict):
    food: FieldChannel
    home: FieldChannel
    zeroBelow: NonNegFloat
    normScale: PosFloat


class Deposit(Strict):
    returnFood: NonNegFloat
    returnHome: NonNegFloat
    trailFalloff: Annotated[float, Field(gt=0, le=1)]
    nestEmit: NonNegFloat


class RobotP(Strict):
    speed: Annotated[float, Field(gt=0, le=5)]
    sensorAngle: Annotated[float, Field(ge=0, le=math.pi)]
    sensorDist: PosFloat
    turnRate: NonNegFloat
    wander: NonNegFloat
    homingTurn: NonNegFloat
    senseFloor: NonNegFloat
    detourTicks: Annotated[int, Field(ge=0)]
    spawnRadiusFactor: Annotated[float, Field(ge=0, le=1)]
    bounceTurnBase: Annotated[float, Field(ge=0, le=2)]
    detourJitter: Annotated[float, Field(ge=0, le=math.pi)]


class Comms(Strict):
    commsRadius: Annotated[float, Field(gt=0, le=1000)]
    patchSize: Annotated[int, Field(ge=1, le=15)]
    quantBits: int
    msgHz: PosFloat
    modelVersion: Annotated[int, Field(ge=0, le=65535)]
    recruitTurn: NonNegFloat
    recruitThreshold: Annotated[float, Field(ge=0, le=1)]

    @field_validator("patchSize")
    @classmethod
    def _odd(cls, v: int) -> int:
        if v % 2 != 1:
            raise ValueError("patchSize must be odd")
        return v

    @field_validator("quantBits")
    @classmethod
    def _bits(cls, v: int) -> int:
        if not (1 <= v <= 16 or v == 32):
            raise ValueError("quantBits must be 1-16, or 32 for float32")
        return v


class Radio(Strict):
    bitrateKbps: PosFloat | None


class Assumption(Strict):
    value: float
    unit: Annotated[str, Field(min_length=1)]
    status: Literal["assumption", "derived", "published"]
    note: Annotated[str, Field(min_length=1)]


class Assumptions(Strict):
    tickSeconds: Assumption
    cellSizeM: Assumption
    channelEfficiency: Assumption
    headerBits: Assumption
    senderBearingKnown: Assumption


class Range(Strict):
    min: float
    max: float


class MinOnly(Strict):
    min: PosFloat


class SweepUi(Strict):
    sizes: Annotated[list[Annotated[int, Field(gt=0)]], Field(min_length=1)]
    seeds: Annotated[list[Annotated[int, Field(ge=0)]], Field(min_length=1)]
    ticks: Annotated[list[Annotated[int, Field(gt=0)]], Field(min_length=1)]
    bitDepths: Annotated[list[int], Field(min_length=1)]
    maxRuns: Annotated[int, Field(gt=0)]
    maxTicks: Annotated[int, Field(gt=0)]


class Hero(Strict):
    preset: str
    robots: Annotated[int, Field(gt=0)]
    seed: Annotated[int, Field(ge=0)]
    warmupTicks: Annotated[int, Field(ge=0)]


class Ui(Strict):
    defaultSeed: Annotated[int, Field(ge=0)]
    ticksPerFrame: Annotated[list[Annotated[int, Field(gt=0)]], Field(min_length=1)]
    bitDepths: Annotated[list[int], Field(min_length=1)]
    patchSizes: Annotated[list[int], Field(min_length=1)]
    robots: Range
    commsRadius: Range
    robotSpeed: Range
    msgHz: MinOnly
    decay: Range
    diffusion: Range
    sweep: SweepUi
    hero: Hero


class Grid(Strict):
    width: Annotated[int, Field(ge=8, le=1000)]
    height: Annotated[int, Field(ge=8, le=1000)]


class NestDef(Strict):
    x: float
    y: float
    radius: PosFloat


class FoodDef(Strict):
    x: float
    y: float
    radius: PosFloat
    perCell: Annotated[int, Field(ge=1)]


class RectDef(Strict):
    x: int
    y: int
    w: Annotated[int, Field(ge=1)]
    h: Annotated[int, Field(ge=1)]


class WorldPreset(Strict):
    label: Annotated[str, Field(min_length=1)]
    description: Annotated[str, Field(min_length=1)]
    robots: Annotated[int, Field(ge=1, le=500)]
    nest: NestDef
    food: list[FoodDef]
    obstacles: list[RectDef]


class SimParams(Strict):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    schema_ref: str | None = Field(default=None, alias="$schema")
    schemaVersion: Literal[2]
    grid: Grid
    fields: Fields
    deposit: Deposit
    robot: RobotP
    comms: Comms
    radio: Radio
    assumptions: Assumptions
    ui: Ui
    presets: dict[str, WorldPreset]
    defaultPreset: str

    @model_validator(mode="after")
    def _default_preset_exists(self) -> SimParams:
        if self.defaultPreset not in self.presets:
            raise ValueError(f"defaultPreset {self.defaultPreset!r} is not one of the presets")
        return self
