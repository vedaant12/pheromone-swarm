"""TS <-> Python simulator parity.

Replays each TS trace (exported by ``scripts/export-trace.ts``) through the
Python engine with the same preset, seed and overrides, and compares every tick:

* robot x, y, heading, state       - must match within rtol 1e-5 (in practice bit-exact)
* collected, trips, msgs, tx/rx bytes, food left - must match exactly
* per-tick message digest (CRC-16 over every byte sent) - must match exactly,
  which proves the two sides put byte-identical messages on the wire
* field sums and means             - rtol 1e-5 (NumPy uses pairwise summation,
  so the last few bits of a 9600-cell sum differ from a sequential JS loop)
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pytest

from sim import SwarmEngine, make_config, params_sha256

from .conftest import PARITY_CASES

RTOL = 1e-5
ATOL = 1e-9


@pytest.mark.parametrize("case", PARITY_CASES)
def test_trace_parity(case: str, ts_traces: dict[str, dict[str, Any]]) -> None:
    trace = ts_traces[case]
    meta = trace["meta"]
    assert meta["paramsSha256"] == params_sha256(), "trace was generated from a different sim_params.json"

    cfg = make_config(meta["preset"], meta["overrides"])
    engine = SwarmEngine(cfg, meta["seed"])
    cells = cfg.width * cfg.height
    events = meta.get("events", [])

    max_pos_err = 0.0
    for row in trace["ticks"]:
        for e in events:
            if e["tick"] == engine.tick:
                engine.apply(e["event"])
        s = engine.step()
        t = row["tick"]
        assert s.tick == t

        ref = np.asarray(row["robots"], dtype=np.float64)
        got = np.array([[r.x, r.y, r.heading, 1.0 if r.state == "RETURN" else 0.0] for r in engine.robots])
        max_pos_err = max(max_pos_err, float(np.abs(got - ref).max()))
        np.testing.assert_allclose(
            got, ref, rtol=RTOL, atol=ATOL, err_msg=f"{case}: robot state diverged at tick {t}"
        )

        assert s.collected == row["collected"], f"{case}: collected differs at tick {t}"
        assert s.trips == row["trips"], f"{case}: trips differs at tick {t}"
        assert s.food_remaining == row["foodRemaining"], f"{case}: food stock differs at tick {t}"
        assert s.msgs == row["msgs"], f"{case}: message count differs at tick {t}"
        assert s.tx_bytes == row["txBytes"], f"{case}: tx bytes differ at tick {t}"
        assert s.rx_bytes == row["rxBytes"], f"{case}: rx bytes differ at tick {t}"
        assert s.dropped_bytes == row["droppedBytes"], f"{case}: dropped bytes differ at tick {t}"
        assert s.recruited == row["recruited"], f"{case}: recruitment differs at tick {t}"
        assert s.digest == row["digest"], f"{case}: message bytes differ at tick {t}"
        if row["crc"] is not None:
            assert engine.state_digest() == row["crc"], f"{case}: state checksum differs at tick {t}"
        assert s.coverage == pytest.approx(row["coverage"], rel=RTOL)

        food_sum = float(engine.field.food.sum())
        home_sum = float(engine.field.home.sum())
        assert food_sum == pytest.approx(row["foodSum"], rel=RTOL, abs=ATOL)
        assert home_sum == pytest.approx(row["homeSum"], rel=RTOL, abs=ATOL)
        assert food_sum / cells == pytest.approx(row["foodMean"], rel=RTOL, abs=ATOL)
        assert home_sum / cells == pytest.approx(row["homeMean"], rel=RTOL, abs=ATOL)

    # Sanity: the run actually did something, so the comparison is meaningful.
    last = trace["ticks"][-1]
    assert last["collected"] > 0
    assert last["rxBytes"] > 0
    print(f"{case}: {len(trace['ticks'])} ticks, max robot-state error {max_pos_err:.3g}")


# Documented tolerance for the headline check: integer metrics (food
# delivered, bits sent) must be equal; coverage is a ratio of integers, so it
# must also be equal to the last bit. The engines are bit-exact, so no slack
# is needed; any difference is a real divergence.
HEADLINE_REL_TOL = 0.0


def test_headline_metrics_match(ts_headline: dict[str, Any]) -> None:
    """The brief's parity requirement: 3 seeds x 2 swarm sizes, headline metrics."""
    meta = ts_headline["meta"]
    assert meta["paramsSha256"] == params_sha256()
    for row in ts_headline["rows"]:
        e = SwarmEngine(make_config(meta["preset"], {"robots": row["robots"]}), row["seed"])
        e.run(meta["ticks"])
        label = f"{row['robots']} robots, seed {row['seed']}"
        assert e.stats.collected == row["collected"], label
        assert e.stats.cum_tx_bytes * 8 == row["bitsSent"], label
        assert e.stats.coverage == pytest.approx(row["coverage"], rel=HEADLINE_REL_TOL, abs=0), label
