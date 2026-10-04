"""Neighbour discovery with a uniform spatial hash (mirrors ``src/sim/neighbours.ts``).

Bucket size equals ``comms_radius``, so all neighbours of a robot are in its own
bucket or one of the eight around it. Expected cost is O(N * k) with k the mean
bucket occupancy, close to O(N) for the swarm sizes we run.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Protocol


class Positioned(Protocol):
    @property
    def x(self) -> float: ...

    @property
    def y(self) -> float: ...


class SpatialHash:
    def __init__(self, width: float, height: float, cell_size: float) -> None:
        self.cell = cell_size
        self.cols = max(1, math.ceil(width / cell_size))
        self.rows = max(1, math.ceil(height / cell_size))

    def _key(self, x: float, y: float) -> tuple[int, int]:
        cx = min(self.cols - 1, max(0, math.floor(x / self.cell)))
        cy = min(self.rows - 1, max(0, math.floor(y / self.cell)))
        return cx, cy

    def neighbours(self, robots: Sequence[Positioned], radius: float) -> list[list[int]]:
        """Neighbour index lists, ascending, symmetric, excluding self."""
        buckets: dict[int, list[int]] = {}
        keys: list[tuple[int, int]] = []
        for i, r in enumerate(robots):
            k = self._key(r.x, r.y)
            keys.append(k)
            buckets.setdefault(k[1] * self.cols + k[0], []).append(i)
        r2 = radius * radius
        out: list[list[int]] = []
        for i, a in enumerate(robots):
            cx, cy = keys[i]
            found: list[int] = []
            for by in range(cy - 1, cy + 2):
                if by < 0 or by >= self.rows:
                    continue
                for bx in range(cx - 1, cx + 2):
                    if bx < 0 or bx >= self.cols:
                        continue
                    for j in buckets.get(by * self.cols + bx, ()):
                        if j == i:
                            continue
                        dx = robots[j].x - a.x
                        dy = robots[j].y - a.y
                        if dx * dx + dy * dy <= r2:
                            found.append(j)
            found.sort()
            out.append(found)
        return out


def brute_force_neighbours(robots: Sequence[Positioned], radius: float) -> list[list[int]]:
    """O(N^2) reference used by tests to check the spatial hash."""
    r2 = radius * radius
    out: list[list[int]] = []
    for i, a in enumerate(robots):
        found = []
        for j, b in enumerate(robots):
            if i == j:
                continue
            dx = b.x - a.x
            dy = b.y - a.y
            if dx * dx + dy * dy <= r2:
                found.append(j)
        out.append(found)
    return out
