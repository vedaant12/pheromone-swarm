"""SQLite persistence: one file, WAL mode, versioned migrations applied on boot.

Migrations are ``api/migrations/NNNN_name.sql``, applied in order inside a
transaction each, and recorded in ``schema_migrations`` with a checksum. A
migration that was edited after being applied is refused (checksum mismatch),
so the schema history cannot drift silently.
"""

from __future__ import annotations

import hashlib
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from .narrate import Timer, narrate

MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def utcnow() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    sql: str

    @property
    def checksum(self) -> str:
        return hashlib.sha256(self.sql.encode()).hexdigest()


def discover_migrations(directory: Path = MIGRATIONS_DIR) -> list[Migration]:
    out: list[Migration] = []
    for path in sorted(directory.glob("*.sql")):
        stem = path.stem
        version_s, _, name = stem.partition("_")
        out.append(Migration(int(version_s), name, path.read_text(encoding="utf-8")))
    versions = [m.version for m in out]
    if versions != sorted(set(versions)):
        raise RuntimeError(f"duplicate or unordered migration versions: {versions}")
    return out


class Database:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=10, isolation_level=None, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA busy_timeout = 10000")
        return conn

    @contextmanager
    def read(self) -> Iterator[sqlite3.Connection]:
        conn = self.connect()
        try:
            yield conn
        finally:
            conn.close()

    @contextmanager
    def write(self) -> Iterator[sqlite3.Connection]:
        """A write transaction. Writers are serialised in-process to avoid busy loops."""
        with self._lock:
            conn = self.connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
                conn.execute("COMMIT")
            except BaseException:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def init(self) -> int:
        """Create the file, enable WAL, apply pending migrations. Returns schema version."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        conn = self.connect()
        try:
            mode = conn.execute("PRAGMA journal_mode = WAL").fetchone()[0]
            if str(mode).lower() != "wal":
                raise RuntimeError(f"could not enable WAL mode (got {mode!r})")
            conn.execute(
                "CREATE TABLE IF NOT EXISTS schema_migrations ("
                " version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)"
            )
            applied = {
                r["version"]: r["checksum"]
                for r in conn.execute("SELECT version, checksum FROM schema_migrations")
            }
        finally:
            conn.close()

        version = 0
        for m in discover_migrations():
            if m.version in applied:
                if applied[m.version] != m.checksum:
                    raise RuntimeError(
                        f"migration {m.version:04d}_{m.name} was changed after it was applied; "
                        "add a new migration instead of editing an old one"
                    )
                version = m.version
                continue
            with Timer() as t, self.write() as w:
                for stmt in _split_sql(m.sql):
                    w.execute(stmt)
                w.execute(
                    "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)",
                    (m.version, m.name, m.checksum, utcnow()),
                )
            narrate("DB", f"applied migration {m.version:04d} ({m.name})", ms=round(t.ms, 1))
            version = m.version
        return version

    def schema_version(self) -> int:
        with self.read() as c:
            row = c.execute("SELECT MAX(version) AS v FROM schema_migrations").fetchone()
            return int(row["v"] or 0)


def _split_sql(sql: str) -> list[str]:
    """Split a migration file into statements (no semicolons inside our DDL strings)."""
    lines = [ln for ln in sql.splitlines() if not ln.strip().startswith("--")]
    return [s.strip() for s in "\n".join(lines).split(";") if s.strip()]
