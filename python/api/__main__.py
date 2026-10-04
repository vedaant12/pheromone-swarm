"""``python -m api``: start the backend on SWARM_API_HOST:SWARM_API_PORT (default 127.0.0.1:8787)."""

from __future__ import annotations

import uvicorn

from .config import load_settings
from .narrate import setup_logging


def main() -> None:
    settings = load_settings()
    setup_logging(settings.log_dir)
    uvicorn.run(
        "api.main:create_app",
        factory=True,
        host=settings.host,
        port=settings.port,
        log_config=None,
        access_log=False,
    )


if __name__ == "__main__":
    main()
