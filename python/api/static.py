"""Serve the Vite build (``dist/``) from the backend, so one process hosts the whole site.

Only active when ``dist/`` exists (``npm run build``); in development Vite serves the
UI and proxies ``/api`` here, so nothing changes.
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.responses import FileResponse

from sim.params import REPO_ROOT

DIST = REPO_ROOT / "dist"


def mount_frontend(app: FastAPI) -> None:
    """Call after every API route is registered: the fallback below matches any path."""
    if not (DIST / "index.html").is_file():
        return
    root = DIST.resolve()
    index = root / "index.html"
    app.mount("/assets", StaticFiles(directory=root / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str) -> FileResponse:
        # Unknown API paths keep the JSON 404 envelope instead of getting the page.
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404)
        file = (root / path).resolve()
        if path and file.is_file() and file.is_relative_to(root):
            return FileResponse(file)
        # Client-side routes (/simulator, /replay, ...) all load the app shell.
        return FileResponse(index)
