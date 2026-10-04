"""Backend entrypoint: ``python -m api`` (runs ``uvicorn --factory api.main:create_app`` on port 8787).

Boot sequence (fails loudly at any step):
  1. validate shared/sim_params.json against the schema
  2. open data/swarm.db in WAL mode and apply pending migrations
  3. mark runs and sweeps left open by a previous process as interrupted
  4. load data/robots.json, seed robots and derived presets (idempotent)
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import VERSION, errors
from .catalogue import ParamsStore, derive_comms_presets, load_catalogue, seed_database
from .config import Settings, load_settings
from .db import Database
from .hub import Hub
from .middleware import ApiMiddleware
from .narrate import error, narrate, setup_logging
from .routes import core, events, runs, stream, sweeps
from .runs import RunService
from .state import AppState
from .static import mount_frontend
from .sweeps import SweepManager


def build_state(settings: Settings) -> AppState:
    try:
        params = ParamsStore()
    except Exception as exc:
        error(f"shared/sim_params.json is invalid, refusing to start: {exc}")
        raise
    narrate("DATA", "loaded sim_params.json", schema=params.schema_version, sha256=params.sha256[:12])
    db = Database(settings.db_path)
    version = db.init()
    narrate("DB", f"database ready at {settings.db_path}", schema_version=version, mode="WAL")
    hub = Hub()
    run_service = RunService(db, params)
    run_service.recover()
    sweep_manager = SweepManager(db, settings.sweep_workers, hub.publish)
    sweep_manager.recover()
    catalogue = load_catalogue(settings.robots_path)
    narrate("DATA", f"robot catalogue: {len(catalogue.robots)} platforms", gaps=len(catalogue.gaps()))
    seed_database(db, catalogue, params.data)
    return AppState(
        settings=settings,
        db=db,
        params=params,
        catalogue=catalogue,
        hub=hub,
        runs=run_service,
        sweeps=sweep_manager,
        comms_presets=derive_comms_presets(catalogue, params.data),
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    setup_logging(settings.log_dir)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        state: AppState = app.state.swarm
        state.hub.bind(asyncio.get_running_loop())
        narrate("BOOT", f"backend ready on http://{settings.host}:{settings.port}", version=VERSION)
        yield
        state.sweeps.shutdown()
        narrate("BOOT", "backend stopping")

    app = FastAPI(
        title="Pheromone Swarm API",
        version=VERSION,
        lifespan=lifespan,
        description="Runs, sweeps, robot catalogue and live telemetry for the Pheromone Swarm research instrument.",
    )
    app.state.swarm = build_state(settings)
    app.add_middleware(
        ApiMiddleware, max_body=settings.max_body_bytes, rate_per_minute=settings.rate_limit_per_minute
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["content-type", "x-request-id"],
    )
    errors.install(app)
    for r in (core.router, runs.router, sweeps.router, events.router, stream.router):
        app.include_router(r)
    mount_frontend(app)
    return app
