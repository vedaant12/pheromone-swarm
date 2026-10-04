"""Robot sensing, steering, movement and foraging.

Mirrors ``src/sim/robots.ts`` statement-for-statement, including the order of
every RNG draw. Any change here must be made there too (the parity test will
fail otherwise).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

import numpy as np
import numpy.typing as npt

from .dmath import HALF_PI, PI, TWO_PI, dcos, dsin, wrap_angle
from .field import PheromoneField
from .params import SimConfig
from .rng import Mulberry32
from .world import World

RobotState = Literal["SEARCH", "RETURN"]


@dataclass(slots=True)
class Robot:
    id: int
    x: float
    y: float
    heading: float
    state: RobotState = "SEARCH"
    trail: float = 0.0
    """Trail strength: 1 at pickup, times ``trail_falloff`` each tick on the way home."""
    pickup_dist: float = 0.0
    """Straight-line distance to the nest when food was picked up."""
    best_progress: float = 0.0
    """Highest fraction of the way home reached on this return trip."""
    detour: int = 0
    """Ticks left in a wall-following detour (homing is suspended meanwhile)."""
    seq: int = 0
    """Next message sequence number."""
    trip_start: int = 0
    """Tick at which the current round trip started (leaving the nest)."""


def spawn_robots(cfg: SimConfig, rng: Mulberry32) -> list[Robot]:
    """Robots start clustered in the nest with random headings."""
    n = cfg.world.nest
    robots: list[Robot] = []
    for rid in range(cfg.world.robots):
        a = rng.next() * TWO_PI
        r = rng.next() * n.radius * cfg.robot.spawn_radius_factor
        heading = rng.next() * TWO_PI - PI
        robots.append(Robot(id=rid, x=n.x + dcos(a) * r, y=n.y + dsin(a) * r, heading=heading))
    return robots


def _sample(world: World, f: npt.NDArray[np.float64], x: float, y: float) -> float:
    """Whisker reading: field value at a point, or -1 for walls and obstacles."""
    if x < 0 or y < 0 or x >= world.width or y >= world.height:
        return -1.0
    i = math.floor(y) * world.width + math.floor(x)
    return -1.0 if world.obstacle[i] else float(f[i])


@dataclass(slots=True)
class StepEvents:
    delivered: int = 0
    trip_ticks: int = 0
    recruited: int = 0
    """1 if the robot turned toward a neighbour's food report this tick."""


@dataclass(slots=True)
class Recruit:
    """The strongest food report a robot received this tick (mean < 0: none)."""

    mean: float
    x: float
    y: float


def step_robot(
    r: Robot,
    cfg: SimConfig,
    world: World,
    field: PheromoneField,
    visited: npt.NDArray[np.uint8],
    rng: Mulberry32,
    tick: int,
    recruit: Recruit,
) -> StepEvents:
    """Advance one robot by one tick."""
    p = cfg.robot
    W = world.width
    nest = cfg.world.nest
    ev = StepEvents()

    # 1. Sense. Searching robots follow the food trail; returning robots follow home scent.
    f = field.food if r.state == "SEARCH" else field.home
    sd = p.sensor_dist
    sa = p.sensor_angle
    hL = r.heading - sa
    hR = r.heading + sa
    L = _sample(world, f, r.x + dcos(hL) * sd, r.y + dsin(hL) * sd)
    C = _sample(world, f, r.x + dcos(r.heading) * sd, r.y + dsin(r.heading) * sd)
    R = _sample(world, f, r.x + dcos(hR) * sd, r.y + dsin(hR) * sd)

    # 2. Steer (Braitenberg-style: turn toward the stronger whisker).
    strongest = max(L, C, R)
    if strongest >= p.sense_floor and not (C >= L and C >= R):
        r.heading += -p.turn_rate if L > R else p.turn_rate
    elif L < 0 or R < 0 or C < 0:
        # Wall ahead with no scent: turn away from the blocked side.
        r.heading += p.turn_rate if L < R else -p.turn_rate

    # Recruitment: a searching robot that senses no trail itself turns toward a
    # neighbour whose broadcast patch reports food. This is the only place
    # received messages change behaviour, so it is how bit depth and dropped
    # messages reach task performance.
    if (
        r.state == "SEARCH"
        and cfg.units.sender_bearing_known
        and strongest < p.sense_floor
        and recruit.mean >= cfg.comms.recruit_threshold
        and recruit.mean > 0
    ):
        hx = dcos(r.heading)
        hy = dsin(r.heading)
        tx = recruit.x - r.x
        ty = recruit.y - r.y
        cross = hx * ty - hy * tx
        if cross > 0:
            r.heading += cfg.comms.recruit_turn
        elif cross < 0 or hx * tx + hy * ty < 0:
            r.heading -= cfg.comms.recruit_turn
        ev.recruited = 1

    # Path integration: returning robots also bias toward the nest, unless
    # they are in the middle of a wall-following detour.
    if r.state == "RETURN":
        if r.detour > 0:
            r.detour -= 1
        else:
            hx = dcos(r.heading)
            hy = dsin(r.heading)
            nx = nest.x - r.x
            ny = nest.y - r.y
            cross = hx * ny - hy * nx
            dot = hx * nx + hy * ny
            if cross > 0:
                r.heading += p.homing_turn
            elif cross < 0 or dot < 0:
                r.heading -= p.homing_turn

    # Random wander. Exactly one draw per robot per tick.
    r.heading += (rng.next() - 0.5) * p.wander
    r.heading = wrap_angle(r.heading)

    # 3. Move, or turn if the next cell is blocked.
    nx = r.x + dcos(r.heading) * p.speed
    ny = r.y + dsin(r.heading) * p.speed
    blocked = (
        nx < 0
        or ny < 0
        or nx >= W
        or ny >= world.height
        or world.obstacle[math.floor(ny) * W + math.floor(nx)] == 1
    )
    if blocked:
        u = rng.next()
        if r.state == "RETURN":
            # Slide along the wall toward the side the nest is on, and suspend
            # homing for a while so the robot does not walk straight back into it.
            tx = nest.x - r.x
            ty = nest.y - r.y
            side = 1 if dcos(r.heading) * ty - dsin(r.heading) * tx >= 0 else -1
            r.heading = wrap_angle(r.heading + side * (HALF_PI + (u - 0.5) * p.detour_jitter))
            r.detour = p.detour_ticks
        else:
            r.heading = wrap_angle(r.heading + PI * (p.bounce_turn_base + u))
    else:
        r.x = nx
        r.y = ny

    cell = math.floor(r.y) * W + math.floor(r.x)
    visited[cell] = 1

    # 4. Interact with the world.
    if r.state == "RETURN":
        # DEPOSIT RULE. Pheromone is laid only on the confirmed return trail,
        # i.e. after the robot has actually picked up food. An earlier
        # prototype also let searching robots deposit on the outbound trip.
        # Every robot starts at the nest, so those faint outbound deposits
        # piled up around it and searching robots kept climbing back toward
        # their own scent; with large swarms this became a self-reinforcing
        # loop that trapped the swarm near the nest. Searching robots therefore
        # never deposit. src/sim/robots.ts enforces the same rule.
        #
        # Food scent fades with time since pickup (strongest near the food).
        # Home scent scales with the fraction of the way home covered, from
        # path integration (strongest near the nest). It must not grow with
        # elapsed time, or a loaded robot dawdling near the food lays strong
        # home scent there and traps other returning robots around the food.
        dx = r.x - nest.x
        dy = r.y - nest.y
        d2 = dx * dx + dy * dy
        # Home scent is laid only on new ground (progress beyond the best so
        # far), so a robot held up at a wall does not pile scent on one spot.
        progress = 1 - math.sqrt(d2) / r.pickup_dist if r.pickup_dist > 0 else 1.0
        s = r.trail
        field.deposit("food", cell, cfg.deposit.return_food * s, cfg.fields.food.max)
        if progress > r.best_progress:
            field.deposit("home", cell, cfg.deposit.return_home * progress, cfg.fields.home.max)
            r.best_progress = progress
        r.trail = s * cfg.deposit.trail_falloff

        if d2 <= nest.radius * nest.radius:
            ev.delivered = 1
            ev.trip_ticks = tick - r.trip_start
            r.trip_start = tick
            r.state = "SEARCH"
            r.trail = 0.0
            r.best_progress = 0.0
            r.detour = 0
            r.heading = wrap_angle(r.heading + PI)
    elif world.food_stock[cell] > 0:
        world.food_stock[cell] -= 1
        r.state = "RETURN"
        r.trail = 1.0
        dx = r.x - nest.x
        dy = r.y - nest.y
        r.pickup_dist = math.sqrt(dx * dx + dy * dy)
        r.heading = wrap_angle(r.heading + PI)
    return ev
