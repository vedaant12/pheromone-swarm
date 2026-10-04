/**
 * Robot sensing, steering, movement and foraging.
 * Mirrors `python/sim/robots.py` statement-for-statement, including the
 * order of every RNG draw.
 */
import { dcos, dsin, HALF_PI, PI, TWO_PI, wrapAngle } from './dmath';
import type { PheromoneField } from './field';
import type { SimConfig } from './params';
import type { Mulberry32 } from './rng';
import type { World } from './world';

type RobotState = 'SEARCH' | 'RETURN';

export interface Robot {
  id: number;
  x: number;
  y: number;
  heading: number;
  state: RobotState;
  /** Trail strength, 1 at pickup and multiplied by `trailFalloff` each tick on the way home. */
  trail: number;
  /** Straight-line distance to the nest at the moment food was picked up. */
  pickupDist: number;
  /** Highest fraction of the way home reached on this return trip. */
  bestProgress: number;
  /** Ticks left in a wall-following detour (homing is suspended meanwhile). */
  detour: number;
  /** Next message sequence number. */
  seq: number;
  /** Tick at which the current round trip started (leaving the nest). */
  tripStart: number;
}

/** Robots start clustered in the nest with random headings. */
export function spawnRobots(cfg: SimConfig, rng: Mulberry32): Robot[] {
  const n = cfg.world.nest;
  const robots: Robot[] = [];
  for (let id = 0; id < cfg.world.robots; id++) {
    const a = rng.next() * TWO_PI;
    const r = rng.next() * n.radius * cfg.robot.spawnRadiusFactor;
    const heading = rng.next() * TWO_PI - PI;
    robots.push({
      id,
      x: n.x + dcos(a) * r,
      y: n.y + dsin(a) * r,
      heading,
      state: 'SEARCH',
      trail: 0,
      pickupDist: 0,
      bestProgress: 0,
      detour: 0,
      seq: 0,
      tripStart: 0,
    });
  }
  return robots;
}

/** Whisker reading: field value at a point, or -1 for walls and obstacles. */
function sample(world: World, f: Float64Array, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
  const i = Math.floor(y) * world.width + Math.floor(x);
  return world.obstacle[i] ? -1 : f[i]!;
}

export interface StepEvents {
  delivered: number;
  tripTicks: number;
  /** 1 if the robot turned toward a neighbour's food report this tick. */
  recruited: number;
}

/** The strongest food report this robot received this tick (mean < 0: none). */
export interface Recruit {
  mean: number;
  x: number;
  y: number;
}

/**
 * Advance one robot by one tick. Returns food delivered (0 or 1) and, on
 * delivery, the length of the completed round trip in ticks.
 */
export function stepRobot(
  r: Robot,
  cfg: SimConfig,
  world: World,
  field: PheromoneField,
  visited: Uint8Array,
  rng: Mulberry32,
  tick: number,
  recruit: Recruit,
): StepEvents {
  const p = cfg.robot;
  const W = world.width;
  const ev: StepEvents = { delivered: 0, tripTicks: 0, recruited: 0 };

  // 1. Sense. Searching robots follow the food trail; returning robots follow home scent.
  const f = r.state === 'SEARCH' ? field.food : field.home;
  const sd = p.sensorDist;
  const sa = p.sensorAngle;
  const hL = r.heading - sa;
  const hR = r.heading + sa;
  const L = sample(world, f, r.x + dcos(hL) * sd, r.y + dsin(hL) * sd);
  const C = sample(world, f, r.x + dcos(r.heading) * sd, r.y + dsin(r.heading) * sd);
  const R = sample(world, f, r.x + dcos(hR) * sd, r.y + dsin(hR) * sd);

  // 2. Steer (Braitenberg-style: turn toward the stronger whisker).
  const strongest = Math.max(L, C, R);
  if (strongest >= p.senseFloor && !(C >= L && C >= R)) {
    r.heading += L > R ? -p.turnRate : p.turnRate;
  } else if (L < 0 || R < 0 || C < 0) {
    // Wall ahead with no scent: turn away from the blocked side.
    r.heading += L < R ? p.turnRate : -p.turnRate;
  }

  // Recruitment: a searching robot that senses no trail itself turns toward a
  // neighbour whose broadcast patch reports food. This is the only place
  // received messages change behaviour, so it is how bit depth and dropped
  // messages reach task performance.
  if (
    r.state === 'SEARCH' &&
    cfg.units.senderBearingKnown &&
    strongest < p.senseFloor &&
    recruit.mean >= cfg.comms.recruitThreshold &&
    recruit.mean > 0
  ) {
    const hx = dcos(r.heading);
    const hy = dsin(r.heading);
    const tx = recruit.x - r.x;
    const ty = recruit.y - r.y;
    const cross = hx * ty - hy * tx;
    if (cross > 0) r.heading += cfg.comms.recruitTurn;
    else if (cross < 0 || hx * tx + hy * ty < 0) r.heading -= cfg.comms.recruitTurn;
    ev.recruited = 1;
  }

  // Path integration: returning robots also bias toward the nest, unless
  // they are in the middle of a wall-following detour.
  if (r.state === 'RETURN') {
    if (r.detour > 0) {
      r.detour -= 1;
    } else {
      const hx = dcos(r.heading);
      const hy = dsin(r.heading);
      const nx = cfg.world.nest.x - r.x;
      const ny = cfg.world.nest.y - r.y;
      const cross = hx * ny - hy * nx;
      const dot = hx * nx + hy * ny;
      if (cross > 0) r.heading += p.homingTurn;
      else if (cross < 0 || dot < 0) r.heading -= p.homingTurn;
    }
  }

  // Random wander. Exactly one draw per robot per tick.
  r.heading += (rng.next() - 0.5) * p.wander;
  r.heading = wrapAngle(r.heading);

  // 3. Move, or turn around if the next cell is blocked.
  const nx = r.x + dcos(r.heading) * p.speed;
  const ny = r.y + dsin(r.heading) * p.speed;
  const blocked =
    nx < 0 || ny < 0 || nx >= W || ny >= world.height || world.obstacle[Math.floor(ny) * W + Math.floor(nx)] === 1;
  if (blocked) {
    const u = rng.next();
    if (r.state === 'RETURN') {
      // Slide along the wall toward the side the nest is on, and suspend
      // homing for a while so the robot does not walk straight back into it.
      const nx = cfg.world.nest.x - r.x;
      const ny = cfg.world.nest.y - r.y;
      const side = dcos(r.heading) * ny - dsin(r.heading) * nx >= 0 ? 1 : -1;
      r.heading = wrapAngle(r.heading + side * (HALF_PI + (u - 0.5) * p.detourJitter));
      r.detour = p.detourTicks;
    } else {
      r.heading = wrapAngle(r.heading + PI * (p.bounceTurnBase + u));
    }
  } else {
    r.x = nx;
    r.y = ny;
  }

  const cell = Math.floor(r.y) * W + Math.floor(r.x);
  visited[cell] = 1;

  // 4. Interact with the world.
  if (r.state === 'RETURN') {
    // DEPOSIT RULE. Pheromone is laid only on the confirmed return trail,
    // i.e. after the robot has actually picked up food. An earlier prototype
    // also let searching robots deposit on the outbound trip. Every robot
    // starts at the nest, so those faint outbound deposits piled up around it
    // and searching robots kept climbing back toward their own scent; with
    // large swarms this became a self-reinforcing loop that trapped the swarm
    // near the nest. Searching robots therefore never deposit. The Python
    // port (python/sim/robots.py) enforces the same rule.
    //
    // Food scent is strongest near the food: it fades with time since pickup.
    // Home scent is strongest near the nest: it scales with the fraction of
    // the way home the robot has covered (from path integration). It must
    // not grow with elapsed time, or a loaded robot that dawdles near the
    // food lays strong home scent there and pulls other returning robots
    // into a loop around the food (the return-side twin of the bug above).
    const dx = r.x - cfg.world.nest.x;
    const dy = r.y - cfg.world.nest.y;
    const d2 = dx * dx + dy * dy;
    // Home scent is laid only on new ground (progress beyond the best so far),
    // so a robot held up at a wall does not keep piling scent on one spot.
    const progress = r.pickupDist > 0 ? 1 - Math.sqrt(d2) / r.pickupDist : 1;
    const s = r.trail;
    field.deposit('food', cell, cfg.deposit.returnFood * s, cfg.fields.food.max);
    if (progress > r.bestProgress) {
      field.deposit('home', cell, cfg.deposit.returnHome * progress, cfg.fields.home.max);
      r.bestProgress = progress;
    }
    r.trail = s * cfg.deposit.trailFalloff;

    if (d2 <= cfg.world.nest.radius * cfg.world.nest.radius) {
      ev.delivered = 1;
      ev.tripTicks = tick - r.tripStart;
      r.tripStart = tick;
      r.state = 'SEARCH';
      r.trail = 0;
      r.bestProgress = 0;
      r.detour = 0;
      r.heading = wrapAngle(r.heading + PI);
    }
  } else if (world.foodStock[cell]! > 0) {
    world.foodStock[cell]! -= 1;
    r.state = 'RETURN';
    r.trail = 1;
    const dx = r.x - cfg.world.nest.x;
    const dy = r.y - cfg.world.nest.y;
    r.pickupDist = Math.sqrt(dx * dx + dy * dy);
    r.heading = wrapAngle(r.heading + PI);
  }
  return ev;
}
