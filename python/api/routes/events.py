"""Batched client event log (narrated in the terminal)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from ..client_events import narrate_events
from ..models import ErrorEnvelope, EventsAck, EventsBatch
from ..narrate import session_id_var
from ..state import AppState, get_state

router = APIRouter(prefix="/api/events", tags=["events"])
State = Annotated[AppState, Depends(get_state)]


@router.post("", response_model=EventsAck, responses={422: {"model": ErrorEnvelope}})
def post_events(body: EventsBatch, s: State) -> EventsAck:
    """Accept a batch of browser events (Appendix A schema) and narrate them in the terminal."""
    token = session_id_var.set(body.session_id)
    try:
        accepted, rejected = narrate_events(body.events, body.session_id, s.preset_by_name)
    finally:
        session_id_var.reset(token)
    return EventsAck(accepted=accepted, rejected=rejected)
