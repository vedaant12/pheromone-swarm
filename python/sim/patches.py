"""Local patch extraction and scalar quantisation (mirrors ``src/sim/patches.ts``).

A patch holds the real ``food`` and ``home`` values in a ``patch_size x
patch_size`` window centred on the robot's cell, channel-major then row-major.
Cells outside the grid read 0. This is the communication payload; it is
separate from the whisker sensor used for steering.
"""

from __future__ import annotations

import math

import numpy as np
import numpy.typing as npt

from .field import PheromoneField
from .messages import FLOAT32_BITS

F64 = npt.NDArray[np.float64]
U16 = npt.NDArray[np.uint16]
U8 = npt.NDArray[np.uint8]


def patch_length(patch_size: int) -> int:
    return 2 * patch_size * patch_size


def payload_bytes(patch_size: int, bits: int) -> int:
    """Payload size in bytes for a patch at a bit depth (32 = float32)."""
    n = patch_length(patch_size)
    return 4 * n if bits == FLOAT32_BITS else math.ceil(n * bits / 8)


class PatchExtractor:
    """Extracts patches from a zero-padded copy of the field.

    Call :meth:`refresh` once per tick (after the field changes) and then
    :meth:`extract` for each robot. Padding once per tick makes each
    extraction a pair of array slices.
    """

    def __init__(self, field: PheromoneField, patch_size: int) -> None:
        self.field = field
        self.patch_size = patch_size
        self.half = patch_size // 2
        self._food: F64 | None = None
        self._home: F64 | None = None

    def refresh(self) -> None:
        f = self.field
        shape = (f.height, f.width)
        h = self.half
        self._food = np.pad(f.food.reshape(shape), h, mode="constant", constant_values=0.0)
        self._home = np.pad(f.home.reshape(shape), h, mode="constant", constant_values=0.0)

    def extract(self, x: float, y: float) -> F64:
        if self._food is None or self._home is None:
            self.refresh()
        assert self._food is not None and self._home is not None
        cx = math.floor(x)
        cy = math.floor(y)
        p = self.patch_size
        # Padded index of grid cell (cx - half) is cx.
        food = self._food[cy : cy + p, cx : cx + p]
        home = self._home[cy : cy + p, cx : cx + p]
        return np.concatenate((food.ravel(), home.ravel()))


def extract_patch(field: PheromoneField, x: float, y: float, patch_size: int) -> F64:
    """One-off patch extraction (convenience wrapper around PatchExtractor)."""
    ex = PatchExtractor(field, patch_size)
    ex.refresh()
    return ex.extract(x, y)


def levels(bits: int) -> int:
    """Number of quantisation levels minus one, e.g. 255 for 8 bits."""
    return (1 << bits) - 1


def quantize(values: F64, norm_scale: float, bits: int) -> U16:
    """Normalise by ``norm_scale``, clamp to [0, 1], round to one of 2^bits levels.

    Rounding is floor(v * L + 0.5) on both sides (Python's round() and JS
    Math.round() disagree on halves).
    """
    L = float(levels(bits))
    v = np.clip(values / norm_scale, 0.0, 1.0)
    q: U16 = np.floor(v * L + 0.5).astype(np.uint16)
    return q


def dequantize(q: U16, norm_scale: float, bits: int) -> F64:
    L = float(levels(bits))
    out: F64 = (q.astype(np.float64) / L) * norm_scale
    return out


def pack_bits(codes: U16, bits: int) -> bytes:
    """Pack unsigned codes MSB-first into ceil(n * bits / 8) bytes."""
    shifts = np.arange(bits - 1, -1, -1, dtype=np.uint16)
    b = ((codes.astype(np.uint16)[:, None] >> shifts) & 1).astype(np.uint8).ravel()
    return bytes(np.packbits(b))


def unpack_bits(data: bytes, count: int, bits: int) -> U16:
    b = np.unpackbits(np.frombuffer(data, dtype=np.uint8))[: count * bits].reshape(count, bits)
    weights = (1 << np.arange(bits - 1, -1, -1)).astype(np.uint32)
    out: U16 = (b.astype(np.uint32) @ weights).astype(np.uint16)
    return out


def encode_payload(patch: F64, norm_scale: float, bits: int) -> bytes:
    """Encode a patch: bit-packed codes, or float32 LE values when bits = 32."""
    if bits == FLOAT32_BITS:
        return patch.astype("<f4").tobytes()
    return pack_bits(quantize(patch, norm_scale, bits), bits)


def decode_payload(payload: bytes, count: int, norm_scale: float, bits: int) -> F64:
    """What a receiver reconstructs from a payload, in field units."""
    if bits == FLOAT32_BITS:
        out: F64 = np.frombuffer(payload, dtype="<f4", count=count).astype(np.float64)
        return out
    return dequantize(unpack_bits(payload, count, bits), norm_scale, bits)


def payload_food_mean(payload: bytes, patch_size: int, norm_scale: float, bits: int) -> float:
    """Mean normalised food level of a payload's food channel, as a receiver sees it.

    Summed sequentially in Python floats (and from integer codes when
    quantised) so the result is the exact double ``src/sim/patches.ts`` computes.
    """
    n = patch_size * patch_size
    if bits == FLOAT32_BITS:
        vals = np.frombuffer(payload, dtype="<f4", count=n).tolist()
        total = 0.0
        for v in vals:
            total += v
        return total / n / norm_scale
    code_sum = int(unpack_bits(payload, n, bits).astype(np.int64).sum())
    return code_sum / (n * levels(bits))
