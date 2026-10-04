"""``/api/stream``: live telemetry in, run state and sweep progress out.

Protocol v1 (JSON text frames; see ``GET /api/stream/protocol``):

client -> server
    hello      {type, v, session_id, page}         first message; server replies hello
    ping       {type, t}                           heartbeat every ``heartbeat_s``; server replies pong
    telemetry  {type, run_id, rows, keyframes, events}   batch for one run; server replies ack
    run_state  {type, run_id, state, tick}         running | paused | finished
    event      {type, events}                      client narration events (fallback for POST /api/events)

server -> client
    hello, pong, ack, run_state, sweep_progress (broadcast), error {code, message}

The server closes idle connections after ``idle_timeout_s`` without any message.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import TypeAdapter, ValidationError
from starlette.concurrency import run_in_threadpool

from .. import PROTOCOL_VERSION, VERSION
from ..client_events import narrate_events
from ..errors import ApiError
from ..models import (
    TELEMETRY_COLUMNS,
    StreamProtocol,
    WsClientEvents,
    WsClientMessage,
    WsHelloClient,
    WsPing,
    WsRunStateClient,
    WsTelemetry,
)
from ..narrate import narrate, session_id_var, warn
from ..state import get_ws_state

router = APIRouter(tags=["stream"])
HEARTBEAT_S = 15.0
IDLE_TIMEOUT_S = 60.0
_adapter: TypeAdapter[Any] = TypeAdapter(WsClientMessage)


@router.get("/api/stream/protocol", response_model=StreamProtocol)
def protocol() -> StreamProtocol:
    """The WebSocket message schema for `/api/stream`, as JSON Schema."""
    return StreamProtocol(
        version=PROTOCOL_VERSION,
        telemetry_columns=list(TELEMETRY_COLUMNS),
        heartbeat_s=HEARTBEAT_S,
        idle_timeout_s=IDLE_TIMEOUT_S,
    )


@router.websocket("/api/stream")
async def stream(ws: WebSocket) -> None:
    s = get_ws_state(ws)
    origin = ws.headers.get("origin")
    # A page served by this backend (production build) is always allowed.
    same_site = origin is not None and urlsplit(origin).netloc == ws.headers.get("host")
    if origin is not None and origin not in s.settings.cors_origins and not same_site:
        warn(f"refused a WebSocket from origin {origin}")
        await ws.close(code=1008)
        return
    await ws.accept()
    session_id = f"anon-{uuid.uuid4().hex[:6]}"
    s.hub.clients.add(ws)
    page: str | None = None
    # Runs this socket is streaming; closed if the tab goes away (code 1001).
    open_runs: set[str] = set()
    try:
        while True:
            try:
                raw = await asyncio.wait_for(ws.receive_json(), timeout=IDLE_TIMEOUT_S)
            except TimeoutError:
                warn(
                    f"closing an idle WebSocket (no message for {IDLE_TIMEOUT_S:.0f} s)",
                    session_id=session_id,
                )
                await ws.close(code=1001)
                return
            try:
                msg = _adapter.validate_python(raw)
            except ValidationError as exc:
                first = exc.errors()[0]
                text = f"{'.'.join(str(p) for p in first['loc']) or 'message'}: {first['msg']}"
                warn(f"rejected a WebSocket message ({text})", session_id=session_id)
                await ws.send_json({"type": "error", "code": "bad_message", "message": text})
                continue

            if isinstance(msg, WsHelloClient):
                reconnect = session_id.startswith("anon-") and msg.session_id in _seen_sessions
                session_id = msg.session_id
                page = msg.page
                _seen_sessions.add(session_id)
                session_id_var.set(session_id)
                narrate(
                    "WS",
                    "client reconnected" if reconnect else "client connected",
                    session_id=session_id,
                    page=page,
                )
                await ws.send_json(
                    {
                        "type": "hello",
                        "v": PROTOCOL_VERSION,
                        "server_version": VERSION,
                        "session_id": session_id,
                        "telemetry_columns": list(TELEMETRY_COLUMNS),
                    }
                )
            elif isinstance(msg, WsPing):
                await ws.send_json({"type": "pong", "t": msg.t})
            elif isinstance(msg, WsTelemetry):
                open_runs.add(msg.run_id)
                try:
                    last = await run_in_threadpool(s.runs.ingest, msg)
                    await ws.send_json({"type": "ack", "run_id": msg.run_id, "through_tick": last})
                except ApiError as exc:
                    warn(
                        f"telemetry for {msg.run_id} refused: {exc.message}",
                        session_id=session_id,
                        run_id=msg.run_id,
                    )
                    await ws.send_json({"type": "error", "code": exc.code, "message": exc.message})
            elif isinstance(msg, WsRunStateClient):
                if msg.state == "finished":
                    open_runs.discard(msg.run_id)
                try:
                    status = await run_in_threadpool(s.runs.set_state, msg.run_id, msg.state, msg.tick)
                    await ws.send_json(
                        {"type": "run_state", "run_id": msg.run_id, "status": status, "ticks": msg.tick}
                    )
                except ApiError as exc:
                    await ws.send_json({"type": "error", "code": exc.code, "message": exc.message})
            elif isinstance(msg, WsClientEvents):
                # Keep this socket's page current, so later lines (and the disconnect) name it.
                for ev in msg.events:
                    if isinstance(ev, dict) and ev.get("kind") == "nav" and isinstance(ev.get("page"), str):
                        page = ev["page"][:80]
                await run_in_threadpool(narrate_events, msg.events, session_id, s.preset_by_name)
    except WebSocketDisconnect as exc:
        narrate("WS", f"client disconnected (code {exc.code})", session_id=session_id, page=page)
        # 1001 means the page itself went away (closed, reloaded, navigated off the
        # app). Other codes are network drops: the client reconnects and carries on.
        if exc.code == 1001:
            for rid in sorted(open_runs):
                await run_in_threadpool(s.runs.close_abandoned, rid)
    finally:
        s.hub.clients.discard(ws)


_seen_sessions: set[str] = set()
