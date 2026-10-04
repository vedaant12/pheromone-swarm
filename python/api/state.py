"""Process-wide services, created once at startup and shared by routes."""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from fastapi import Request, WebSocket

from .catalogue import Catalogue, ParamsStore
from .config import Settings
from .db import Database
from .hub import Hub
from .models import CommsPreset
from .runs import RunService
from .sweeps import SweepManager


@dataclass
class AppState:
    settings: Settings
    db: Database
    params: ParamsStore
    catalogue: Catalogue
    hub: Hub
    runs: RunService
    sweeps: SweepManager
    comms_presets: list[CommsPreset] = field(default_factory=list)
    started: float = field(default_factory=time.monotonic)
    db_error: str | None = None

    def preset_by_name(self, name: str) -> CommsPreset | None:
        return next((p for p in self.comms_presets if p.label == name or p.robot_id == name), None)


def get_state(request: Request) -> AppState:
    state: AppState = request.app.state.swarm
    return state


def get_ws_state(ws: WebSocket) -> AppState:
    state: AppState = ws.app.state.swarm
    return state
