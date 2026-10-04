"""One headless sweep run. Executed in a worker process, so it must stay picklable."""

from __future__ import annotations

import time
from typing import Any

import numpy as np

from sim import SwarmEngine, make_config
from sim.patches import decode_payload, encode_payload, patch_length

from . import bandwidth

FIDELITY_EVERY = 50
"""Measure how faithfully patches survive encoding every this many ticks."""


def run_job(job: dict[str, Any]) -> dict[str, Any]:
    """Run one (robots, seed, bit_depth) combination and return its metrics.

    ``job`` keys: preset, robots, seed, ticks, bit_depth, platform (dict or None)
    with ``bitrate_kbps``, ``comms_radius_cells``, ``speed_cells_per_tick``.
    """
    t0 = time.perf_counter()
    plat = job.get("platform")
    overrides: dict[str, Any] = {"robots": job["robots"], "comms": {"quantBits": job["bit_depth"]}}
    if plat:
        overrides["comms"]["commsRadius"] = plat["comms_radius_cells"]
        overrides["robot"] = {"speed": plat["speed_cells_per_tick"]}
        overrides["radio"] = {"bitrateKbps": plat["bitrate_kbps"]}
    cfg = make_config(job["preset"], overrides)
    engine = SwarmEngine(cfg, job["seed"])
    ticks = int(job["ticks"])
    norm = cfg.fields.norm_scale
    n_vals = patch_length(cfg.comms.patch_size)
    err_sum = 0.0
    err_n = 0
    err_max = 0.0
    degree_sum = 0.0
    for _ in range(ticks):
        engine.step()
        degree_sum += engine.stats.avg_degree
        if engine.tick % FIDELITY_EVERY == 0:
            engine.extractor.refresh()
            for r in engine.robots:
                truth = np.clip(engine.extractor.extract(r.x, r.y), 0.0, norm)
                payload = encode_payload(truth, norm, cfg.comms.quant_bits)
                heard = decode_payload(payload, n_vals, norm, cfg.comms.quant_bits)
                diff = np.abs(heard - truth)
                err_sum += float(diff.sum())
                err_n += n_vals
                err_max = max(err_max, float(diff.max()))
    s = engine.stats
    n = len(engine.robots)
    mean_degree = degree_sum / ticks
    tick_s = cfg.units.tick_seconds
    delivered_copies = s.cum_rx_bytes
    attempted = s.cum_rx_bytes + s.cum_dropped_bytes
    model = bandwidth.evaluate(
        patch_size=cfg.comms.patch_size,
        bit_depth=cfg.comms.quant_bits,
        msg_hz=cfg.comms.msg_hz,
        neighbours=mean_degree,
        nominal_bitrate_kbps=cfg.bitrate_kbps,
        channel_efficiency=cfg.units.channel_efficiency,
        header_bits=cfg.units.header_bits,
    )
    return {
        "metrics": {
            "collected": s.collected,
            "coverage": s.coverage,
            "tx_bytes": s.cum_tx_bytes,
            "rx_bytes": s.cum_rx_bytes,
            "dropped_bytes": s.cum_dropped_bytes,
            "bits_sent": s.cum_tx_bytes * 8,
            "mean_degree": mean_degree,
            "bytes_per_robot_tick": s.cum_rx_bytes / (n * ticks),
            "delivery_ratio": delivered_copies / attempted if attempted else 1.0,
            "demand_kbps_per_robot": s.cum_tx_bytes * 8 / (n * ticks * tick_s) / 1000,
            "utilisation_pct": model.utilisation_pct,
            "field_error_mean": err_sum / err_n if err_n else 0.0,
            "field_error_max": err_max,
        },
        "duration_ms": (time.perf_counter() - t0) * 1000,
    }
