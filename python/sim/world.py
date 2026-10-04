"""World layout: obstacle mask, food stock, nest cells.

Mirrors ``src/sim/world.ts``. Cells are indexed ``y * width + x`` in flat
arrays. Mostly static, but arena events (drop food, add obstacle) change it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

from .params import SimConfig


@dataclass
class World:
    width: int
    height: int
    obstacle: npt.NDArray[np.uint8]
    food_stock: npt.NDArray[np.int32]
    """Units of food left in each cell."""
    nest_cells: npt.NDArray[np.intp]
    """Indices of cells inside the nest disc, ascending."""
    free_cells: int


def in_disc(ix: int, iy: int, cx: float, cy: float, radius: float) -> bool:
    """Cell (ix, iy) is inside a disc when its centre is within ``radius``."""
    dx = ix + 0.5 - cx
    dy = iy + 0.5 - cy
    return dx * dx + dy * dy <= radius * radius


def disc_cells(W: int, H: int, cx: float, cy: float, radius: float) -> list[int]:
    """Cells of a disc clipped to the grid, row-major ascending (as in TS)."""
    y0 = max(0, math.floor(cy - radius - 1))
    y1 = min(H - 1, math.ceil(cy + radius + 1))
    x0 = max(0, math.floor(cx - radius - 1))
    x1 = min(W - 1, math.ceil(cx + radius + 1))
    return [y * W + x for y in range(y0, y1 + 1) for x in range(x0, x1 + 1) if in_disc(x, y, cx, cy, radius)]


def build_world(cfg: SimConfig) -> World:
    W, H = cfg.width, cfg.height
    obstacle = np.zeros(H * W, dtype=np.uint8)
    obs2d = obstacle.reshape(H, W)
    for r in cfg.world.obstacles:
        obs2d[max(0, r.y) : min(H, r.y + r.h), max(0, r.x) : min(W, r.x + r.w)] = 1

    food_stock = np.zeros(H * W, dtype=np.int32)
    for f in cfg.world.food:
        for i in disc_cells(W, H, f.x, f.y, f.radius):
            if not obstacle[i]:
                food_stock[i] += f.per_cell

    n = cfg.world.nest
    nest = [i for i in disc_cells(W, H, n.x, n.y, n.radius) if not obstacle[i]]

    return World(
        width=W,
        height=H,
        obstacle=obstacle,
        food_stock=food_stock,
        nest_cells=np.asarray(nest, dtype=np.intp),
        free_cells=int((obstacle == 0).sum()),
    )
