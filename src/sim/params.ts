/**
 * Simulation parameters. The document is `shared/sim_params.json`, the single
 * source of truth for every physics constant; `python/sim/params.py` reads the
 * same file.
 *
 * Nothing here imports the file directly. The browser installs the copy served
 * by `GET /api/params` (validated at the fetch boundary); Node scripts and unit
 * tests install it from disk via `paramsNode.ts`. Either way it passes through
 * `simParamsSchema` first, so a malformed file fails loudly.
 */
import { simParamsSchema, type SimParamsFile, type WorldDef } from './paramsSchema';

export type { SimParamsFile, WorldDef } from './paramsSchema';
export type FieldParams = SimParamsFile['fields']['food'];

interface PhysicsParams {
  grid: SimParamsFile['grid'];
  fields: SimParamsFile['fields'];
  deposit: SimParamsFile['deposit'];
  robot: SimParamsFile['robot'];
  comms: SimParamsFile['comms'];
  radio: SimParamsFile['radio'];
}

/** Real-world scale, read from the `assumptions` block. */
export interface Units {
  tickSeconds: number;
  /** Simulation ticks per second of real time, rounded to an integer. */
  tickHz: number;
  cellSizeM: number;
  channelEfficiency: number;
  headerBits: number;
  senderBearingKnown: boolean;
}

/** A fully resolved configuration: physics plus one world layout. */
export interface SimConfig extends PhysicsParams {
  preset: string;
  world: WorldDef;
  units: Units;
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object | null ? DeepPartial<NonNullable<T[K]>> | Extract<T[K], null> : T[K] };

/** Overrides accepted by `makeConfig`. `robots` overrides the preset's swarm size. */
export type ConfigOverrides = DeepPartial<PhysicsParams> & { robots?: number };

let current: SimParamsFile | null = null;

/** Validate and install a parameter document. Throws with every problem listed. */
export function installParams(raw: unknown): SimParamsFile {
  const parsed = simParamsSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`sim_params.json failed validation: ${issues}`);
  }
  if (!parsed.data.presets[parsed.data.defaultPreset]) {
    throw new Error(`sim_params.json: defaultPreset "${parsed.data.defaultPreset}" is not a preset`);
  }
  current = parsed.data;
  return current;
}

export function paramsInstalled(): boolean {
  return current !== null;
}

export function getParams(): SimParamsFile {
  if (!current) throw new Error('Simulation parameters are not loaded yet (GET /api/params has not completed).');
  return current;
}

export function presetNames(): string[] {
  return Object.keys(getParams().presets);
}

export function getPreset(name: string): WorldDef {
  const p = getParams().presets[name];
  if (!p) throw new Error(`Unknown preset "${name}". Known: ${presetNames().join(', ')}`);
  return p;
}

export function unitsOf(p: SimParamsFile): Units {
  const a = p.assumptions;
  return {
    tickSeconds: a.tickSeconds.value,
    tickHz: Math.round(1 / a.tickSeconds.value),
    cellSizeM: a.cellSizeM.value,
    channelEfficiency: a.channelEfficiency.value,
    headerBits: a.headerBits.value,
    senderBearingKnown: a.senderBearingKnown.value !== 0,
  };
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function mergeInto(target: Record<string, unknown>, src: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined) continue;
    const cur = target[k];
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object') {
      mergeInto(cur as Record<string, unknown>, v as Record<string, unknown>);
    } else {
      target[k] = v;
    }
  }
}

/** Resolve a preset plus optional overrides into a standalone config. */
export function makeConfig(preset?: string, overrides: ConfigOverrides = {}): SimConfig {
  const p = getParams();
  const name = preset ?? p.defaultPreset;
  const cfg: SimConfig = {
    preset: name,
    grid: clone(p.grid),
    fields: clone(p.fields),
    deposit: clone(p.deposit),
    robot: clone(p.robot),
    comms: clone(p.comms),
    radio: clone(p.radio),
    world: clone(getPreset(name)),
    units: unitsOf(p),
  };
  const { robots, ...physics } = overrides;
  mergeInto(cfg as unknown as Record<string, unknown>, physics as Record<string, unknown>);
  if (robots !== undefined) cfg.world.robots = robots;
  return cfg;
}
