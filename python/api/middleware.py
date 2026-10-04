"""Request middleware: request ids, body-size limit, POST rate limit, API narration."""

from __future__ import annotations

import time
import uuid
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from .errors import envelope
from .narrate import narrate, request_id_var, warn

QUIET_PATHS = ("/api/events", "/api/health")
"""Successful calls here are not narrated (they would drown the useful lines)."""


class ApiMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: object, max_body: int, rate_per_minute: int) -> None:
        super().__init__(app)  # type: ignore[arg-type]
        self.max_body = max_body
        self.rate = rate_per_minute
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:8]
        token = request_id_var.set(rid)
        t0 = time.perf_counter()
        try:
            length = request.headers.get("content-length")
            if length is not None and length.isdigit() and int(length) > self.max_body:
                warn(
                    f"{request.method} {request.url.path} -> 413 body of {length} bytes is over the {self.max_body} limit"
                )
                return envelope(
                    413, "payload_too_large", f"Request body is larger than {self.max_body} bytes"
                )
            if request.method == "POST" and not self._allow(request):
                warn(f"{request.method} {request.url.path} -> 429 rate limit ({self.rate} POSTs per minute)")
                return envelope(
                    429, "rate_limited", f"Too many requests: limit is {self.rate} POSTs per minute"
                )
            response = await call_next(request)
            ms = (time.perf_counter() - t0) * 1000
            response.headers["x-request-id"] = rid
            if response.status_code < 400 and request.method != "GET" and request.url.path not in QUIET_PATHS:
                narrate(
                    "API", f"{request.method} {request.url.path} -> {response.status_code}", ms=round(ms, 1)
                )
            return response
        finally:
            request_id_var.reset(token)

    def _allow(self, request: Request) -> bool:
        key = request.client.host if request.client else "unknown"
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= self.rate:
            return False
        q.append(now)
        return True
