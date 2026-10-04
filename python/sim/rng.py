"""Mulberry32 seeded PRNG, bit-for-bit identical to ``src/sim/rng.ts``."""

from __future__ import annotations

_M32 = 0xFFFFFFFF


def _imul(a: int, b: int) -> int:
    """Low 32 bits of a*b, as JavaScript's ``Math.imul`` (unsigned view)."""
    return (a * b) & _M32


class Mulberry32:
    """Small, fast 32-bit PRNG used by both the TS and Python simulators.

    The state is kept as an unsigned 32-bit integer. Every operation masks to
    32 bits so the bit patterns match JavaScript's int32/uint32 arithmetic.
    """

    __slots__ = ("state",)

    def __init__(self, seed: int) -> None:
        self.state = seed & _M32

    def next(self) -> float:
        """Uniform float in [0, 1), exactly ``k / 2**32`` for an integer k."""
        self.state = (self.state + 0x6D2B79F5) & _M32
        a = self.state
        t = _imul(a ^ (a >> 15), 1 | a)
        t = ((t + _imul(t ^ (t >> 7), 61 | t)) & _M32) ^ t
        return ((t ^ (t >> 14)) & _M32) / 4294967296.0

    def get_state(self) -> int:
        return self.state

    def set_state(self, state: int) -> None:
        self.state = state & _M32
