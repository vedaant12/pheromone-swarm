"""Python port of the TypeScript swarm simulator.

This package is the only source of numbers used in the paper. It reads every
physics constant from ``shared/sim_params.json`` and is checked tick-by-tick
against the TypeScript engine by ``tests/test_parity.py``.
"""

from .engine import Stats, SwarmEngine, run_headless
from .params import SimConfig, load_params, make_config, params_sha256

__all__ = ["SimConfig", "Stats", "SwarmEngine", "load_params", "make_config", "params_sha256", "run_headless"]
