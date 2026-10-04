"""Backend settings, from environment variables with documented defaults."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from sim.params import REPO_ROOT


def _origins() -> tuple[str, ...]:
    raw = os.environ.get(
        "SWARM_CORS_ORIGINS",
        "http://localhost:5174,http://127.0.0.1:5174,http://localhost:4173,http://127.0.0.1:4173",
    )
    return tuple(o.strip() for o in raw.split(",") if o.strip())


@dataclass(frozen=True)
class Settings:
    host: str = field(default_factory=lambda: os.environ.get("SWARM_API_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.environ.get("SWARM_API_PORT", "8787")))
    db_path: Path = field(
        default_factory=lambda: Path(os.environ.get("SWARM_DB_PATH", str(REPO_ROOT / "data" / "swarm.db")))
    )
    log_dir: Path = field(
        default_factory=lambda: Path(os.environ.get("SWARM_LOG_DIR", str(REPO_ROOT / "logs")))
    )
    robots_path: Path = field(
        default_factory=lambda: Path(
            os.environ.get("SWARM_ROBOTS_PATH", str(REPO_ROOT / "data" / "robots.json"))
        )
    )
    cors_origins: tuple[str, ...] = field(default_factory=_origins)
    max_body_bytes: int = field(
        default_factory=lambda: int(os.environ.get("SWARM_MAX_BODY_BYTES", str(2_000_000)))
    )
    rate_limit_per_minute: int = field(default_factory=lambda: int(os.environ.get("SWARM_RATE_LIMIT", "600")))
    sweep_workers: int = field(
        default_factory=lambda: int(
            os.environ.get("SWARM_SWEEP_WORKERS", str(max(1, min(6, (os.cpu_count() or 2) - 1))))
        )
    )


def load_settings() -> Settings:
    return Settings()
