"""Two pheromone channels with diffusion and decay.

Vectorised with NumPy, but the per-cell arithmetic and its evaluation order
match ``src/sim/field.ts`` exactly, so both produce identical doubles:

    avg = (up + down + left + right) * 0.25
    f'  = decay * ((1 - D) * f + D * avg)

Borders are reflecting (an out-of-grid neighbour is replaced by the cell
itself). Values below ``zero_below`` snap to 0 and obstacle cells are 0.
"""

from __future__ import annotations

from typing import Literal

import numpy as np
import numpy.typing as npt

from .params import FieldParams, SimConfig
from .world import World

Channel = Literal["food", "home"]
F64 = npt.NDArray[np.float64]


class PheromoneField:
    def __init__(self, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.food: F64 = np.zeros(width * height, dtype=np.float64)
        self.home: F64 = np.zeros(width * height, dtype=np.float64)

    def deposit(self, channel: Channel, cell: int, amount: float, max_value: float) -> None:
        """Add ``amount`` to one cell, saturating at the channel maximum."""
        f = self.food if channel == "food" else self.home
        f[cell] = min(max_value, float(f[cell]) + amount)

    def emit_nest(self, world: World, amount: float, max_value: float) -> None:
        """The nest continuously emits home scent from its cells."""
        idx = world.nest_cells
        self.home[idx] = np.minimum(max_value, self.home[idx] + amount)

    def step(self, cfg: SimConfig, world: World) -> None:
        """One diffusion + decay step on both channels."""
        self.food = self._diffuse(self.food, cfg.fields.food, cfg.fields.zero_below, world)
        self.home = self._diffuse(self.home, cfg.fields.home, cfg.fields.zero_below, world)

    def _diffuse(self, f: F64, p: FieldParams, zero_below: float, world: World) -> F64:
        H, W = self.height, self.width
        F = f.reshape(H, W)
        up = np.empty_like(F)
        up[1:] = F[:-1]
        up[0] = F[0]
        down = np.empty_like(F)
        down[:-1] = F[1:]
        down[-1] = F[-1]
        left = np.empty_like(F)
        left[:, 1:] = F[:, :-1]
        left[:, 0] = F[:, 0]
        right = np.empty_like(F)
        right[:, :-1] = F[:, 1:]
        right[:, -1] = F[:, -1]
        D = p.diffusion
        omd = 1 - D
        avg = (up + down + left + right) * 0.25
        out = p.decay * (omd * F + D * avg)
        out = out.ravel()
        out[(out < zero_below) | (world.obstacle == 1)] = 0.0
        return out
