/**
 * The bandwidth model (mirrors `python/api/bandwidth.py`; parity-tested).
 *
 *   patch_bits      = cells_in_patch x bit_depth x layers + header_bits
 *   demand_bps      = patch_bits x sends_per_second                (per robot)
 *   available_bps   = nominal_bitrate x channel_efficiency / (1 + neighbours)
 *   utilisation_pct = demand_bps / available_bps x 100
 *
 * bit_depth 32 means float32 values. The model counts exact bits; real frames
 * pad the payload to whole bytes, which the simulator measures directly.
 * The nominal bitrate is a ceiling, not real throughput.
 */

const LAYERS = 2;

export interface BandwidthInput {
  patchSize: number;
  bitDepth: number;
  msgHz: number;
  neighbours: number;
  nominalBitrateKbps: number | null;
  channelEfficiency: number;
  headerBits: number;
}

export interface BandwidthModel {
  patchBits: number;
  demandBps: number;
  availableBps: number | null;
  utilisationPct: number | null;
}

function patchBits(patchSize: number, bitDepth: number, headerBits: number): number {
  return patchSize * patchSize * bitDepth * LAYERS + headerBits;
}

export function evaluateBandwidth(i: BandwidthInput): BandwidthModel {
  const bits = patchBits(i.patchSize, i.bitDepth, i.headerBits);
  const demand = bits * i.msgHz;
  if (i.nominalBitrateKbps === null) return { patchBits: bits, demandBps: demand, availableBps: null, utilisationPct: null };
  const available = (i.nominalBitrateKbps * 1000 * i.channelEfficiency) / (1 + i.neighbours);
  return { patchBits: bits, demandBps: demand, availableBps: available, utilisationPct: (demand / available) * 100 };
}

/** Parity cases shared with python/tests/test_bandwidth.py (via the trace export). */
export const BANDWIDTH_CASES: BandwidthInput[] = [
  { patchSize: 5, bitDepth: 8, msgHz: 10, neighbours: 4, nominalBitrateKbps: 2000, channelEfficiency: 0.5, headerBits: 120 },
  { patchSize: 5, bitDepth: 32, msgHz: 10, neighbours: 4, nominalBitrateKbps: 2000, channelEfficiency: 0.5, headerBits: 120 },
  { patchSize: 3, bitDepth: 2, msgHz: 1, neighbours: 0, nominalBitrateKbps: 30, channelEfficiency: 0.5, headerBits: 120 },
  { patchSize: 9, bitDepth: 16, msgHz: 20, neighbours: 17.35, nominalBitrateKbps: 250, channelEfficiency: 0.37, headerBits: 120 },
  { patchSize: 7, bitDepth: 4, msgHz: 7, neighbours: 2.5, nominalBitrateKbps: null, channelEfficiency: 0.5, headerBits: 120 },
  { patchSize: 5, bitDepth: 8, msgHz: 10, neighbours: 49, nominalBitrateKbps: 115.2, channelEfficiency: 0.5, headerBits: 120 },
];
