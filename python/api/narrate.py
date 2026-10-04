"""Plain-English terminal narration.

Every line is one human sentence with a category, plus optional key=value
context after a ``|``::

    14:02:11  SIM     run_8f3a started | arena=Two food patches | platform=Crazyflie 2.1

Console output is colourised and column-aligned on a TTY, plain when
``NO_COLOR`` is set or stdout is not a terminal. Every line is also written as
JSON to ``logs/swarm.jsonl`` (rotated), carrying correlation fields
(``session_id``, ``run_id``, ``sweep_id``, ``request_id``) for machines.
"""

from __future__ import annotations

import contextvars
import json
import logging
import logging.handlers
import os
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

Category = Literal[
    "BOOT",
    "CLICK",
    "NAV",
    "SET",
    "GESTURE",
    "SIM",
    "STATS",
    "SWEEP",
    "DB",
    "WS",
    "API",
    "DATA",
    "WARN",
    "ERROR",
]

CATEGORIES: tuple[Category, ...] = (
    "BOOT", "CLICK", "NAV", "SET", "GESTURE", "SIM", "STATS", "SWEEP", "DB", "WS", "API", "DATA", "WARN", "ERROR",
)  # fmt: skip

# 256-colour codes, chosen to be distinct on dark and light terminals.
_COLOURS: dict[str, str] = {
    "BOOT": "\033[38;5;245m",
    "CLICK": "\033[38;5;214m",
    "NAV": "\033[38;5;75m",
    "SET": "\033[38;5;180m",
    "GESTURE": "\033[38;5;177m",
    "SIM": "\033[38;5;114m",
    "STATS": "\033[38;5;151m",
    "SWEEP": "\033[38;5;80m",
    "DB": "\033[38;5;111m",
    "WS": "\033[38;5;147m",
    "API": "\033[38;5;250m",
    "DATA": "\033[38;5;223m",
    "WARN": "\033[38;5;220m",
    "ERROR": "\033[38;5;203m",
}
_RESET = "\033[0m"
_DIM = "\033[2m"

LOGGER_NAME = "swarm"

# Correlation fields, set per request / WebSocket session.
session_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("session_id", default=None)
request_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("request_id", default=None)

_CORRELATION_KEYS = ("session_id", "run_id", "sweep_id", "request_id")


def _fmt_value(v: Any) -> str:
    if isinstance(v, float):
        return f"{v:.4g}"
    return str(v)


class ConsoleFormatter(logging.Formatter):
    def __init__(self, colour: bool) -> None:
        super().__init__()
        self.colour = colour

    def format(self, record: logging.LogRecord) -> str:
        cat: str = getattr(record, "cat", "WARN" if record.levelno >= logging.WARNING else "API")
        ctx: dict[str, Any] = getattr(record, "ctx", {}) or {}
        ts = datetime.fromtimestamp(record.created).strftime("%H:%M:%S")
        msg = record.getMessage()
        tail = "".join(
            f" | {k}={_fmt_value(v)}" for k, v in ctx.items() if v is not None and k not in _CORRELATION_KEYS
        )
        if record.exc_info and record.levelno >= logging.ERROR:
            msg += "\n" + self.formatException(record.exc_info)
        if not self.colour:
            return f"{ts}  {cat:<8}{msg}{tail}"
        c = _COLOURS.get(cat, "")
        return f"{_DIM}{ts}{_RESET}  {c}{cat:<8}{_RESET}{msg}{_DIM}{tail}{_RESET}"


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        ctx: dict[str, Any] = dict(getattr(record, "ctx", {}) or {})
        doc: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "cat": getattr(record, "cat", "API"),
            "msg": record.getMessage(),
        }
        for key in _CORRELATION_KEYS:
            if key in ctx:
                doc[key] = ctx.pop(key)
        doc.setdefault("session_id", session_id_var.get())
        doc.setdefault("request_id", request_id_var.get())
        doc["ctx"] = {k: v for k, v in ctx.items() if v is not None}
        return json.dumps(doc, default=str)


def use_colour(stream: Any = sys.stdout) -> bool:
    if os.environ.get("NO_COLOR"):
        return False
    if os.environ.get("FORCE_COLOR"):
        return True
    return bool(getattr(stream, "isatty", lambda: False)())


def setup_logging(log_dir: Path) -> logging.Logger:
    """Configure the narration logger (console + rotating JSONL). Idempotent."""
    logger = logging.getLogger(LOGGER_NAME)
    if getattr(logger, "_swarm_configured", False):
        return logger
    logger.setLevel(logging.INFO)
    logger.propagate = False

    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(ConsoleFormatter(use_colour(sys.stdout)))
    logger.addHandler(console)

    log_dir.mkdir(parents=True, exist_ok=True)
    jsonl = logging.handlers.RotatingFileHandler(
        log_dir / "swarm.jsonl", maxBytes=5_000_000, backupCount=5, encoding="utf-8"
    )
    jsonl.setFormatter(JsonFormatter())
    logger.addHandler(jsonl)

    # Uvicorn's own lines: keep its warnings/errors, in our format; drop the access log
    # (requests are narrated by the API middleware instead).
    for name in ("uvicorn", "uvicorn.error"):
        u = logging.getLogger(name)
        u.handlers = [console]
        u.setLevel(logging.WARNING)
        u.propagate = False
    logging.getLogger("uvicorn.access").disabled = True

    logger._swarm_configured = True  # type: ignore[attr-defined]
    return logger


def narrate(cat: Category, message: str, *, level: int = logging.INFO, exc: bool = False, **ctx: Any) -> None:
    """Write one narration line. ``ctx`` keys are shown after ``|`` and kept in JSONL."""
    if "session_id" not in ctx and session_id_var.get():
        ctx["session_id"] = session_id_var.get()
    if "request_id" not in ctx and request_id_var.get():
        ctx["request_id"] = request_id_var.get()
    logging.getLogger(LOGGER_NAME).log(level, message, extra={"cat": cat, "ctx": ctx}, exc_info=exc)


def warn(message: str, **ctx: Any) -> None:
    narrate("WARN", message, level=logging.WARNING, **ctx)


def error(message: str, exc: bool = False, **ctx: Any) -> None:
    narrate("ERROR", message, level=logging.ERROR, exc=exc, **ctx)


class Timer:
    """``with Timer() as t: ...; t.ms`` for DB timing lines."""

    def __enter__(self) -> Timer:
        self._t0 = time.perf_counter()
        self.ms = 0.0
        return self

    def __exit__(self, *_: object) -> None:
        self.ms = (time.perf_counter() - self._t0) * 1000
