"""The bandwidth model (mirrored in ``src/sim/bandwidth.ts``, parity-tested).

    patch_bits      = cells_in_patch x bit_depth x layers + header_bits
    demand_bps      = patch_bits x sends_per_second                (per robot)
    available_bps   = nominal_bitrate x channel_efficiency / (1 + neighbours)
    utilisation_pct = demand_bps / available_bps x 100

``bit_depth`` 32 means float32 values. The model counts exact bits; real frames
pad the payload to whole bytes, which the simulator measures directly.
The nominal bitrate is a ceiling, not real throughput; ``channel_efficiency``
(an assumption in sim_params.json) discounts it.
"""

from __future__ import annotations

from dataclasses import dataclass

LAYERS = 2
"""Pheromone channels per patch (food and home)."""


@dataclass(frozen=True)
class BandwidthModel:
    patch_bits: float
    demand_bps: float
    available_bps: float | None
    utilisation_pct: float | None


def patch_bits(patch_size: int, bit_depth: int, header_bits: float) -> float:
    return patch_size * patch_size * bit_depth * LAYERS + header_bits


def evaluate(
    *,
    patch_size: int,
    bit_depth: int,
    msg_hz: float,
    neighbours: float,
    nominal_bitrate_kbps: float | None,
    channel_efficiency: float,
    header_bits: float,
) -> BandwidthModel:
    bits = patch_bits(patch_size, bit_depth, header_bits)
    demand = bits * msg_hz
    if nominal_bitrate_kbps is None:
        return BandwidthModel(bits, demand, None, None)
    available = nominal_bitrate_kbps * 1000 * channel_efficiency / (1 + neighbours)
    return BandwidthModel(bits, demand, available, demand / available * 100)
