"""Turn browser events (Appendix A's closed schema) into terminal narration.

Anything outside the schema is rejected and logged as ``WARN`` with the reason;
nothing beyond the whitelisted fields is ever printed.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from pydantic import TypeAdapter, ValidationError

from .models import ClickEvent, ClientEvent, CommsPreset, ErrorEvent, GestureEvent, NavEvent, SetEvent
from .narrate import narrate, warn

_adapter: TypeAdapter[Any] = TypeAdapter(ClientEvent)

PresetLookup = Callable[[str], CommsPreset | None]


def _ctx(context: dict[str, Any] | None) -> str:
    if not context:
        return ""
    parts = [f"{v}" if k in ("summary",) else f"{k} {v}" for k, v in context.items()]
    return "  (" + ", ".join(parts) + ")"


def describe_platform(name: str, lookup: PresetLookup) -> str:
    p = lookup(name)
    if p is None:
        return ""
    budget = (
        f"budget {p.bitrate_kbps:g} kbit/s nominal" if p.bitrate_kbps is not None else "unlimited channel"
    )
    return f"  (comms radius {p.comms_radius_cells:g} cells, {budget})"


def narrate_events(
    raw_events: list[dict[str, Any]], session_id: str, lookup: PresetLookup
) -> tuple[int, int]:
    accepted = rejected = 0
    for raw in raw_events:
        try:
            ev = _adapter.validate_python(raw)
        except ValidationError as exc:
            rejected += 1
            first = exc.errors()[0]
            where = ".".join(str(p) for p in first["loc"]) or "event"
            kind = raw.get("kind") if isinstance(raw, dict) else None
            warn(f"rejected a client event ({where}: {first['msg']})", session_id=session_id, kind=kind)
            continue
        accepted += 1
        if isinstance(ev, NavEvent):
            narrate("NAV", f'Opened page "{ev.page}"', session_id=session_id)
        elif isinstance(ev, ClickEvent):
            narrate("CLICK", f'{ev.page} -> "{ev.control}"{_ctx(ev.context)}', session_id=session_id)
        elif isinstance(ev, SetEvent):
            extra = describe_platform(str(ev.to), lookup) if ev.control == "Robot platform" else ""
            narrate("SET", f"{ev.control}: {ev.from_} -> {ev.to}{extra}", session_id=session_id, page=ev.page)
        elif isinstance(ev, GestureEvent):
            narrate("GESTURE", f"{ev.page} -> {ev.summary}", session_id=session_id, gesture=ev.gesture)
        elif isinstance(ev, ErrorEvent):
            narrate("ERROR", f"browser error on {ev.page}: {ev.message}", session_id=session_id)
    return accepted, rejected
