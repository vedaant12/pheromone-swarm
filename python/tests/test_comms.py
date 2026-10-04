"""Neighbour discovery, patch extraction and full-broadcast bandwidth measurement."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pytest

from sim import SwarmEngine, make_config
from sim.baseline import sends_this_tick
from sim.field import PheromoneField
from sim.messages import OVERHEAD_BYTES, decode_message
from sim.neighbours import SpatialHash, brute_force_neighbours
from sim.patches import dequantize, extract_patch, patch_length, unpack_bits


@dataclass
class P:
    x: float
    y: float


@pytest.mark.parametrize("n,radius", [(5, 16.0), (20, 16.0), (50, 16.0), (50, 7.5), (50, 40.0)])
def test_spatial_hash_matches_brute_force(n: int, radius: float) -> None:
    rng = np.random.default_rng(n)
    for _ in range(20):
        pts = [
            P(float(x), float(y)) for x, y in zip(rng.uniform(0, 120, n), rng.uniform(0, 80, n), strict=True)
        ]
        got = SpatialHash(120, 80, radius).neighbours(pts, radius)
        assert got == brute_force_neighbours(pts, radius)
        for i, nb in enumerate(got):  # symmetric
            for j in nb:
                assert i in got[j]


def test_patch_extraction_values_and_padding() -> None:
    f = PheromoneField(10, 8)
    f.food[:] = np.arange(80, dtype=np.float64)
    f.home[:] = -np.arange(80, dtype=np.float64)
    p = extract_patch(f, 0.3, 0.9, 5)  # corner: cell (0, 0)
    assert p.shape == (patch_length(5),)
    food = p[:25].reshape(5, 5)
    home = p[25:].reshape(5, 5)
    # Rows/cols for dy, dx in -2..2; only dy, dx >= 0 are inside the grid.
    assert np.all(food[:2, :] == 0) and np.all(food[:, :2] == 0)
    assert food[2, 2] == 0  # cell (0,0)
    assert food[2, 3] == 1 and food[3, 2] == 10 and food[4, 4] == 22
    assert home[4, 4] == -22
    centre = extract_patch(f, 5.5, 4.5, 3)
    assert centre[:9].tolist() == [34, 35, 36, 44, 45, 46, 54, 55, 56]


@pytest.mark.parametrize("msg_hz,tick_hz", [(10, 20), (5, 20), (1, 20), (20, 20), (7, 20)])
def test_msg_hz_schedule(msg_hz: int, tick_hz: int) -> None:
    for rid in range(8):
        sends = sum(sends_this_tick(t, rid, msg_hz, tick_hz) for t in range(tick_hz * 50))
        assert sends == msg_hz * 50


@pytest.mark.parametrize("quant_bits", [2, 4, 6, 8])
def test_bytes_are_measured_from_real_messages(quant_bits: int) -> None:
    cfg = make_config("crowd", {"comms": {"quantBits": quant_bits, "msgHz": 20}})
    assert cfg.bitrate_kbps is None  # ideal channel: every copy is delivered
    e = SwarmEngine(cfg, seed=3, keep_messages=True)
    n_vals = patch_length(cfg.comms.patch_size)
    expect_len = OVERHEAD_BYTES + math.ceil(n_vals * quant_bits / 8)
    for _ in range(200):
        s = e.step()
        assert all(len(m) == expect_len for m in e.comms.messages)
        assert s.tx_bytes == sum(len(m) for m in e.comms.messages)
        degrees = [len(nb) for nb in e.neighbours]
        assert s.rx_bytes == expect_len * sum(degrees)
        assert len(e.comms.edges) == sum(degrees)
    # The payload really is the quantised patch around the sender.
    msg = decode_message(e.comms.messages[0])
    assert msg.crc_ok and msg.header.quant_bits == quant_bits
    codes = unpack_bits(msg.payload, n_vals, quant_bits)
    assert codes.max() <= (1 << quant_bits) - 1


def test_engine_neighbours_match_brute_force() -> None:
    e = SwarmEngine(make_config("crowd"), seed=9)
    radius = e.cfg.comms.comms_radius
    for _ in range(300):
        before = [P(r.x, r.y) for r in e.robots]
        e.step()
        # Discovery runs on positions at the start of the tick.
        assert e.neighbours == brute_force_neighbours(before, radius)
        # Every delivered edge is a discovered neighbour pair, so in range.
        in_range = {(i, j) for i, nb in enumerate(e.neighbours) for j in nb}
        assert set(e.comms.edges) <= in_range
        senders = {a for a, _ in e.comms.edges}
        for a in senders:
            assert {b for x, b in e.comms.edges if x == a} == set(e.neighbours[a])


def test_payload_decodes_to_true_patch() -> None:
    cfg = make_config("foraging", {"comms": {"msgHz": 20}})
    e = SwarmEngine(cfg, seed=1, keep_messages=True)
    for _ in range(400):
        e.step()
    # Re-run one more tick by hand: messages are built from the field at the start of the tick.
    before = (e.field.food.copy(), e.field.home.copy())
    robots_before = [(r.id, r.x, r.y) for r in e.robots]
    e.step()
    f = PheromoneField(cfg.width, cfg.height)
    f.food, f.home = before
    n_vals = patch_length(cfg.comms.patch_size)
    step = cfg.fields.norm_scale / ((1 << cfg.comms.quant_bits) - 1)
    for (rid, x, y), raw in zip(robots_before, e.comms.messages, strict=True):
        m = decode_message(raw)
        assert m.header.robot_id == rid
        truth = np.clip(extract_patch(f, x, y, cfg.comms.patch_size), 0, cfg.fields.norm_scale)
        got = dequantize(
            unpack_bits(m.payload, n_vals, cfg.comms.quant_bits), cfg.fields.norm_scale, cfg.comms.quant_bits
        )
        assert np.abs(got - truth).max() <= step / 2 + 1e-12
