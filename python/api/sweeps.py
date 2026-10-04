"""Background sweeps: queued, run on a process pool, cancellable, restart-safe.

A sweep is a grid of (swarm size x seed x bit depth) headless runs. Each
finished run is written to ``sweep_runs`` immediately and announced on the
WebSocket, so progress survives the client disconnecting. On boot, any sweep
left ``queued`` or ``running`` by a previous process is marked ``interrupted``.
"""

from __future__ import annotations

import json
import threading
import uuid
from collections.abc import Callable
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from multiprocessing import get_context
from typing import Any

from .db import Database, utcnow
from .models import SweepCreate, SweepMetrics, SweepRunResult
from .narrate import Timer, error, narrate, warn
from .sweep_worker import run_job

Publish = Callable[[dict[str, Any]], None]


def new_sweep_id() -> str:
    return f"sweep_{uuid.uuid4().hex[:8]}"


class SweepManager:
    def __init__(self, db: Database, workers: int, publish: Publish) -> None:
        self.db = db
        self.workers = workers
        self.publish = publish
        self._orchestrator = ThreadPoolExecutor(max_workers=1, thread_name_prefix="sweep")
        self._cancel: dict[str, threading.Event] = {}
        self._lock = threading.Lock()

    def recover(self) -> int:
        """Mark sweeps a previous process left unfinished as interrupted."""
        with self.db.write() as c:
            cur = c.execute(
                "UPDATE sweeps SET status = 'interrupted', finished_at = ?, "
                "error = 'The backend stopped while this sweep was running.' "
                "WHERE status IN ('queued', 'running')",
                (utcnow(),),
            )
            c.execute(
                "UPDATE sweep_runs SET status = 'cancelled' WHERE status = 'pending' AND sweep_id IN "
                "(SELECT id FROM sweeps WHERE status = 'interrupted')"
            )
            n = cur.rowcount
        if n:
            warn(f"marked {n} sweep(s) left over from the last run as interrupted")
        return n

    def submit(self, sweep_id: str, req: SweepCreate, platform: dict[str, Any] | None) -> None:
        jobs = [
            {
                "idx": i,
                "preset": req.preset,
                "robots": robots,
                "seed": seed,
                "bit_depth": bits,
                "ticks": req.ticks,
                "platform": platform,
            }
            for i, (robots, seed, bits) in enumerate(
                (r, s, b) for r in req.sizes for s in req.seeds for b in req.bit_depths
            )
        ]
        with self.db.write() as c:
            c.executemany(
                "INSERT INTO sweep_runs (sweep_id, idx, robots, seed, bit_depth, status) VALUES (?, ?, ?, ?, ?, 'pending')",
                [(sweep_id, j["idx"], j["robots"], j["seed"], j["bit_depth"]) for j in jobs],
            )
        with self._lock:
            self._cancel[sweep_id] = threading.Event()
        self._orchestrator.submit(self._run, sweep_id, jobs)

    def cancel(self, sweep_id: str) -> bool:
        with self._lock:
            ev = self._cancel.get(sweep_id)
        if ev is None:
            return False
        ev.set()
        return True

    def shutdown(self) -> None:
        with self._lock:
            for ev in self._cancel.values():
                ev.set()
        self._orchestrator.shutdown(wait=False, cancel_futures=True)

    def _set_status(self, sweep_id: str, status: str, err: str | None = None, finished: bool = False) -> None:
        with self.db.write() as c:
            c.execute(
                "UPDATE sweeps SET status = ?, error = COALESCE(?, error), finished_at = CASE WHEN ? THEN ? ELSE finished_at END "
                "WHERE id = ?",
                (status, err, finished, utcnow(), sweep_id),
            )

    def _run(self, sweep_id: str, jobs: list[dict[str, Any]]) -> None:
        cancel = self._cancel[sweep_id]
        total = len(jobs)
        done = 0
        self._set_status(sweep_id, "running")
        narrate(
            "SWEEP", f"{sweep_id} started: {total} runs on {self.workers} worker processes", sweep_id=sweep_id
        )
        self.publish(
            {"type": "sweep_progress", "sweep_id": sweep_id, "status": "running", "done": 0, "total": total}
        )
        try:
            with ProcessPoolExecutor(max_workers=self.workers, mp_context=get_context("spawn")) as pool:
                futures: dict[Future[dict[str, Any]], dict[str, Any]] = {
                    pool.submit(run_job, j): j for j in jobs
                }
                for fut in as_completed(futures):
                    job = futures[fut]
                    if cancel.is_set():
                        for f in futures:
                            f.cancel()
                        break
                    try:
                        out = fut.result()
                    except Exception as exc:  # a failed run fails the sweep, loudly
                        error(f"{sweep_id} run {job['idx']} failed: {exc}", exc=True, sweep_id=sweep_id)
                        self._finish_run(sweep_id, job, None, None, "failed")
                        raise
                    metrics = SweepMetrics.model_validate(out["metrics"])
                    self._finish_run(sweep_id, job, metrics, out["duration_ms"], "finished")
                    done += 1
                    result = SweepRunResult(
                        idx=job["idx"], robots=job["robots"], seed=job["seed"], bit_depth=job["bit_depth"],
                        status="finished", metrics=metrics, duration_ms=out["duration_ms"],
                    )  # fmt: skip
                    bits = "float32" if job["bit_depth"] == 32 else f"{job['bit_depth']}-bit"
                    narrate(
                        "SWEEP",
                        f"{sweep_id} run {done}/{total}: {job['robots']} robots, seed {job['seed']}, {bits} "
                        f"-> food {metrics.collected}, {metrics.demand_kbps_per_robot:.1f} kbit/s per robot",
                        sweep_id=sweep_id,
                        ms=round(out["duration_ms"]),
                    )
                    self.publish({"type": "sweep_progress", "sweep_id": sweep_id, "status": "running",
                                  "done": done, "total": total, "result": result.model_dump()})  # fmt: skip
            if cancel.is_set():
                with self.db.write() as c:
                    c.execute(
                        "UPDATE sweep_runs SET status = 'cancelled' WHERE sweep_id = ? AND status = 'pending'",
                        (sweep_id,),
                    )
                self._set_status(sweep_id, "cancelled", finished=True)
                narrate("SWEEP", f"{sweep_id} cancelled after {done}/{total} runs", sweep_id=sweep_id)
                self.publish(
                    {
                        "type": "sweep_progress",
                        "sweep_id": sweep_id,
                        "status": "cancelled",
                        "done": done,
                        "total": total,
                    }
                )
            else:
                self._set_status(sweep_id, "finished", finished=True)
                narrate("SWEEP", f"{sweep_id} finished: {total} runs", sweep_id=sweep_id)
                self.publish(
                    {
                        "type": "sweep_progress",
                        "sweep_id": sweep_id,
                        "status": "finished",
                        "done": done,
                        "total": total,
                    }
                )
        except Exception as exc:
            self._set_status(sweep_id, "failed", err=str(exc), finished=True)
            self.publish(
                {
                    "type": "sweep_progress",
                    "sweep_id": sweep_id,
                    "status": "failed",
                    "done": done,
                    "total": total,
                }
            )
        finally:
            with self._lock:
                self._cancel.pop(sweep_id, None)

    def _finish_run(
        self, sweep_id: str, job: dict[str, Any], metrics: SweepMetrics | None, ms: float | None, status: str
    ) -> None:
        with Timer() as t, self.db.write() as c:
            c.execute(
                "UPDATE sweep_runs SET status = ?, metrics = ?, duration_ms = ? WHERE sweep_id = ? AND idx = ?",
                (status, metrics.model_dump_json() if metrics else None, ms, sweep_id, job["idx"]),
            )
            if status == "finished":
                c.execute("UPDATE sweeps SET done = done + 1 WHERE id = ?", (sweep_id,))
        if t.ms > 50:
            warn(f"slow write saving sweep run {job['idx']}", sweep_id=sweep_id, ms=round(t.ms))


def request_json(req: SweepCreate) -> str:
    return json.dumps(req.model_dump())
