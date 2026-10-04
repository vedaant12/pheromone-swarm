/**
 * Turning a robot platform (comms preset, derived server-side from
 * data/robots.json) into simulator settings, and the live bandwidth readout.
 */
import type { CommsPreset } from '../api/validators';
import { evaluateBandwidth, type BandwidthModel } from './bandwidth';
import type { SimEvent } from './engine';

export interface PlatformSettings {
  commsRadius: number;
  speed: number;
  bitrateKbps: number | null;
}

export function platformSettings(p: CommsPreset | null, defaults: { commsRadius: number; speed: number }): PlatformSettings {
  if (!p) return { commsRadius: defaults.commsRadius, speed: defaults.speed, bitrateKbps: null };
  return { commsRadius: p.comms_radius_cells, speed: p.speed_cells_per_tick, bitrateKbps: p.bitrate_kbps };
}

/** A platform's display name from the comms presets, "ideal channel" for none, the id while presets load. */
export function platformLabel(comms: readonly CommsPreset[] | undefined, id: string | null | undefined): string {
  if (!id) return 'ideal channel';
  return comms?.find((c) => c.robot_id === id)?.label ?? id;
}

/** The `set` events that move a running sim onto a platform. */
export function platformEvents(s: PlatformSettings): SimEvent[] {
  return [
    { kind: 'set', path: 'comms.commsRadius', value: s.commsRadius },
    { kind: 'set', path: 'robot.speed', value: s.speed },
    { kind: 'set', path: 'radio.bitrateKbps', value: s.bitrateKbps },
  ];
}

export interface Readout {
  model: BandwidthModel;
  /** Same swarm, float32 patches. */
  float32: BandwidthModel;
}

export function bandwidthReadout(o: {
  patchSize: number;
  bitDepth: number;
  msgHz: number;
  neighbours: number;
  nominalBitrateKbps: number | null;
  channelEfficiency: number;
  headerBits: number;
}): Readout {
  return {
    model: evaluateBandwidth(o),
    float32: evaluateBandwidth({ ...o, bitDepth: 32 }),
  };
}

export function bitsLabel(bits: number): string {
  return bits === 32 ? 'float32' : `${bits}-bit`;
}
