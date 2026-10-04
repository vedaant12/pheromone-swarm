"""Bandwidth model: unit tests and TS <-> Python parity."""

from __future__ import annotations

import json
from typing import Any

import pytest

from api.bandwidth import evaluate, patch_bits

from .conftest import FIXTURES


def test_patch_bits() -> None:
    assert patch_bits(5, 8, 120) == 25 * 8 * 2 + 120 == 520
    assert patch_bits(5, 32, 120) == 1720  # float32


def test_utilisation_formula() -> None:
    m = evaluate(patch_size=5, bit_depth=8, msg_hz=10, neighbours=4, nominal_bitrate_kbps=2000,
                 channel_efficiency=0.5, header_bits=120)  # fmt: skip
    assert m.demand_bps == 5200
    assert m.available_bps == pytest.approx(2_000_000 * 0.5 / 5)
    assert m.utilisation_pct == pytest.approx(5200 / 200_000 * 100)


def test_no_bitrate_means_no_budget() -> None:
    m = evaluate(patch_size=5, bit_depth=8, msg_hz=10, neighbours=4, nominal_bitrate_kbps=None,
                 channel_efficiency=0.5, header_bits=120)  # fmt: skip
    assert m.available_bps is None and m.utilisation_pct is None


def test_float32_costs_about_3x_more_than_8_bit() -> None:
    kw: dict[str, Any] = dict(patch_size=5, msg_hz=10, neighbours=4, nominal_bitrate_kbps=250,
                              channel_efficiency=0.5, header_bits=120)  # fmt: skip
    f32 = evaluate(bit_depth=32, **kw)
    q8 = evaluate(bit_depth=8, **kw)
    assert f32.utilisation_pct is not None and q8.utilisation_pct is not None
    assert f32.utilisation_pct / q8.utilisation_pct == pytest.approx(1720 / 520)


def test_ts_and_python_models_agree(ts_traces: dict[str, Any]) -> None:
    with open(FIXTURES / "bandwidth.json", encoding="utf-8") as fh:
        data = json.load(fh)
    assert len(data["cases"]) >= 5
    for case in data["cases"]:
        i, o = case["input"], case["output"]
        m = evaluate(
            patch_size=i["patchSize"], bit_depth=i["bitDepth"], msg_hz=i["msgHz"], neighbours=i["neighbours"],
            nominal_bitrate_kbps=i["nominalBitrateKbps"], channel_efficiency=i["channelEfficiency"],
            header_bits=i["headerBits"],
        )  # fmt: skip
        assert m.patch_bits == o["patchBits"]
        assert m.demand_bps == o["demandBps"]
        assert m.available_bps == o["availableBps"]  # exact: same IEEE operations in the same order
        assert m.utilisation_pct == o["utilisationPct"]
