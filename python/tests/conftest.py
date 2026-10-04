"""Shared fixtures. Regenerates the TS parity traces when they are missing or
were produced from a different ``shared/sim_params.json``."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

from sim.params import REPO_ROOT, params_sha256

FIXTURES = Path(__file__).parent / "fixtures"

# Must match PARITY_CASES in scripts/export-trace.ts.
PARITY_CASES = ["foraging", "corridor", "scattered_q4", "crowd", "radio_f32", "events"]


def _trace_is_current(path: Path) -> bool:
    if not path.exists():
        return False
    with open(path, encoding="utf-8") as fh:
        head = fh.read(2048)
    # meta is written first; cheap check without parsing the whole file.
    return params_sha256() in head


def _regenerate() -> None:
    npx = shutil.which("npx")
    if npx is None:
        pytest.skip(
            "TS traces missing/stale and Node is not available to regenerate them (run `npm run traces`)."
        )
    subprocess.run([npx, "tsx", "scripts/export-trace.ts", "--all"], cwd=REPO_ROOT, check=True)


@pytest.fixture(scope="session")
def ts_traces() -> dict[str, dict[str, Any]]:
    paths = {name: FIXTURES / f"trace_{name}.json" for name in PARITY_CASES}
    if not all(_trace_is_current(p) for p in [*paths.values(), FIXTURES / "headline.json"]):
        _regenerate()
    out: dict[str, dict[str, Any]] = {}
    for name, p in paths.items():
        with open(p, encoding="utf-8") as fh:
            out[name] = json.load(fh)
    return out


@pytest.fixture(scope="session")
def ts_headline(ts_traces: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Headline metrics from the TS engine (generated with the traces)."""
    with open(FIXTURES / "headline.json", encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    return data
