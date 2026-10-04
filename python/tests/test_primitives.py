"""Unit tests for the deterministic primitives shared with the TS side.

Reference vectors were produced by the TypeScript implementations
(``src/sim/rng.ts``, ``src/sim/messages.ts``) and are duplicated in
``src/sim/sim.test.ts``.
"""

from __future__ import annotations

import math

import numpy as np
import pytest

from sim.dmath import dcos, dsin, wrap_angle
from sim.messages import (
    HEADER_BYTES,
    OVERHEAD_BYTES,
    MessageHeader,
    MsgType,
    crc16,
    decode_message,
    encode_message,
)
from sim.patches import dequantize, levels, pack_bits, quantize, unpack_bits
from sim.rng import Mulberry32


def test_mulberry32_matches_ts_reference() -> None:
    r = Mulberry32(42)
    assert [r.next() for _ in range(5)] == [
        0.6011037519201636,
        0.44829055899754167,
        0.8524657934904099,
        0.6697340414393693,
        0.17481389874592423,
    ]
    r2 = Mulberry32(0xDEADBEEF)
    for _ in range(999):
        r2.next()
    assert r2.next() == 0.8495431183837354
    assert r2.get_state() == 1350706167


def test_mulberry32_range_and_uniformity() -> None:
    r = Mulberry32(1)
    xs = np.array([r.next() for _ in range(20000)])
    assert xs.min() >= 0.0 and xs.max() < 1.0
    assert abs(xs.mean() - 0.5) < 0.01


def test_dmath_accuracy() -> None:
    for x in np.linspace(-50, 50, 4001):
        assert dsin(float(x)) == pytest.approx(math.sin(x), abs=1e-10)
        assert dcos(float(x)) == pytest.approx(math.cos(x), abs=1e-10)
        w = wrap_angle(float(x))
        assert -math.pi <= w < math.pi


def test_crc16_check_value() -> None:
    # Standard check value for CRC-16/CCITT-FALSE.
    assert crc16(b"123456789") == 0x29B1


def test_message_layout_matches_ts() -> None:
    h = MessageHeader(robot_id=7, seq=300, tick=123456, type=MsgType.RAW, quant_bits=8, model_version=2)
    msg = encode_message(h, bytes([1, 2, 3]))
    assert msg.hex() == "07002c01000040e20100700200010203e018"
    assert len(msg) == OVERHEAD_BYTES + 3
    d = decode_message(msg)
    assert d.header == h and d.payload == bytes([1, 2, 3]) and d.crc_ok


def test_message_crc_detects_corruption() -> None:
    msg = bytearray(encode_message(MessageHeader(1, 2, 3, MsgType.DELTA, 4, 0), b"\xaa\x55"))
    msg[HEADER_BYTES] ^= 0x01
    assert not decode_message(bytes(msg)).crc_ok


@pytest.mark.parametrize("bits", range(1, 17))
def test_bitpack_roundtrip(bits: int) -> None:
    rng = np.random.default_rng(bits)
    codes = rng.integers(0, 1 << bits, size=50).astype(np.uint16)
    packed = pack_bits(codes, bits)
    assert len(packed) == math.ceil(50 * bits / 8)
    np.testing.assert_array_equal(unpack_bits(packed, 50, bits), codes)


@pytest.mark.parametrize("bits", [2, 4, 6, 8])
def test_quantize_error_bound(bits: int) -> None:
    rng = np.random.default_rng(0)
    scale = 10.0
    v = rng.uniform(0, scale, size=5000)
    q = quantize(v, scale, bits)
    assert q.max() <= levels(bits)
    err = np.abs(dequantize(q, scale, bits) - v)
    # Round-to-nearest: error is at most half a step.
    assert err.max() <= 0.5 * scale / levels(bits) + 1e-12


def test_quantize_clamps() -> None:
    q = quantize(np.array([-1.0, 0.0, 10.0, 25.0]), 10.0, 4)
    assert q.tolist() == [0, 0, 15, 15]
