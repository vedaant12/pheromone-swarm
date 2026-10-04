"""Deterministic trigonometry, identical to ``src/sim/dmath.ts``.

``math.sin`` (platform libm) and V8's ``Math.sin`` can disagree in the last
bit, which is enough to make two otherwise identical simulations diverge after
a few hundred ticks. These use only +, -, *, / and floor, evaluated in the same
order as the TypeScript version, so both sides produce identical doubles.
"""

from __future__ import annotations

import math

PI = math.pi
TWO_PI = 2 * math.pi
HALF_PI = math.pi / 2

_S3 = -1 / 6
_S5 = 1 / 120
_S7 = -1 / 5040
_S9 = 1 / 362880
_S11 = -1 / 39916800
_S13 = 1 / 6227020800
_S15 = -1 / 1307674368000


def wrap_angle(x: float) -> float:
    """Wrap an angle to [-pi, pi)."""
    return x - TWO_PI * math.floor((x + PI) / TWO_PI)


def dsin(x: float) -> float:
    r = wrap_angle(x)
    if r > HALF_PI:
        r = PI - r
    elif r < -HALF_PI:
        r = -PI - r
    r2 = r * r
    return r * (1 + r2 * (_S3 + r2 * (_S5 + r2 * (_S7 + r2 * (_S9 + r2 * (_S11 + r2 * (_S13 + r2 * _S15)))))))


def dcos(x: float) -> float:
    return dsin(x + HALF_PI)
