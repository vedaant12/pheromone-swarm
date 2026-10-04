/**
 * Runtime validators at the fetch boundary. Each schema is checked at compile
 * time against the OpenAPI-generated type (`satisfies z.ZodType<...>`), so a
 * backend schema change that the frontend has not absorbed breaks the build,
 * and a bad payload at runtime becomes a visible error instead of `undefined`.
 */
import { z } from 'zod';
import { simParamsSchema } from '../sim/paramsSchema';
import type { components } from './schema.gen';

type S = components['schemas'];

export const errorEnvelopeSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
}) satisfies z.ZodType<S['ErrorEnvelope']>;

export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  protocol_version: z.number().int(),
  uptime_s: z.number(),
  db: z.object({ ok: z.boolean(), path: z.string(), schema_version: z.number().int(), error: z.string().nullable().exactOptional() }),
  params: z.object({ sha256: z.string(), schema_version: z.number().int() }),
  robots: z.number().int(),
}) satisfies z.ZodType<S['Health']>;

export const paramsResponseSchema = z.object({
  sha256: z.string().length(64),
  schema_version: z.number().int(),
  params: simParamsSchema.extend({ $schema: z.string().nullable().exactOptional() }),
});

const statusSchema = z.enum(['published', 'derived', 'unavailable']);
const specValueSchema = z.object({
  value: z.number().nullable(),
  unit: z.string(),
  status: statusSchema,
  source_url: z.string().nullable().exactOptional(),
  quote: z.string().nullable().exactOptional(),
  notes: z.string().nullable().exactOptional(),
}) satisfies z.ZodType<S['SpecValue']>;
const textSpecSchema = z.object({
  value: z.string().nullable(),
  status: statusSchema,
  source_url: z.string().nullable().exactOptional(),
  quote: z.string().nullable().exactOptional(),
  notes: z.string().nullable().exactOptional(),
}) satisfies z.ZodType<S['TextSpec']>;
const mediumSchema = z.enum(['rf', 'ir', 'wifi', 'bluetooth', 'ble', 'uwb', 'other']);
const radioSchema = z.object({
  name: z.string(),
  medium: mediumSchema,
  protocol: z.string(),
  primary: z.boolean(),
  nominal_bitrate_kbps: specValueSchema,
  range_m: specValueSchema,
}) satisfies z.ZodType<S['RadioSpec']>;
export const robotSchema = z.object({
  id: z.string(),
  name: z.string(),
  maker: textSpecSchema,
  year: specValueSchema,
  class: z.enum(['ground', 'aerial']),
  diameter_mm: specValueSchema,
  mass_g: specValueSchema,
  max_speed_m_s: specValueSchema,
  sensors: z.array(z.string()),
  radios: z.array(radioSchema),
  battery_min: specValueSchema,
  onboard_compute: textSpecSchema,
  source_url: z.string(),
  retrieved_at: z.string(),
  identity_notes: z.string().nullable().exactOptional(),
}) satisfies z.ZodType<S['RobotSpec']>;
export const robotListSchema = z.object({
  items: z.array(robotSchema),
  total: z.number().int(),
  generated_at: z.string().nullable(),
  gaps: z.record(z.string(), z.array(z.string())),
}) satisfies z.ZodType<S['RobotList']>;

const arenaPresetSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  robots: z.number().int(),
  source: z.literal('sim_params.json'),
}) satisfies z.ZodType<S['ArenaPreset']>;
const commsPresetSchema = z.object({
  id: z.string(),
  robot_id: z.string(),
  label: z.string(),
  radio_name: z.string(),
  medium: mediumSchema,
  bitrate_kbps: z.number().nullable(),
  range_m: z.number().nullable(),
  comms_radius_cells: z.number(),
  comms_radius_clamped: z.boolean(),
  max_speed_m_s: z.number().nullable(),
  speed_cells_per_tick: z.number(),
  speed_clamped: z.boolean(),
  notes: z.array(z.string()),
  source: z.literal('robots.json'),
}) satisfies z.ZodType<S['CommsPreset']>;
export const presetsSchema = z.object({
  arenas: z.array(arenaPresetSchema),
  comms: z.array(commsPresetSchema),
}) satisfies z.ZodType<S['PresetsResponse']>;

const runSummarySchema = z.object({
  ticks: z.number().int(),
  collected: z.number().int(),
  coverage: z.number(),
  tx_bytes: z.number().int(),
  rx_bytes: z.number().int(),
  dropped_bytes: z.number().int(),
}) satisfies z.ZodType<S['RunSummary']>;
export const runSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
  status: z.enum(['running', 'finished', 'interrupted']),
  saved: z.boolean(),
  name: z.string().nullable(),
  preset: z.string(),
  seed: z.number().int(),
  robots: z.number().int(),
  platform_id: z.string().nullable(),
  overrides: z.record(z.string(), z.unknown()),
  params_sha256: z.string(),
  params_version: z.number().int(),
  params_current: z.boolean(),
  ticks: z.number().int(),
  summary: runSummarySchema.nullable(),
}) satisfies z.ZodType<S['Run']>;
export const runListSchema = z.object({
  items: z.array(runSchema),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
}) satisfies z.ZodType<S['RunList']>;
export const runCreatedSchema = z.object({ run_id: z.string() }) satisfies z.ZodType<S['RunCreated']>;
const keyframeSchema = z.object({ tick: z.number().int(), crc: z.number().int(), collected: z.number().int() });
export const runDetailSchema = runSchema.extend({
  series: z.object({
    stride: z.number().int(),
    tick: z.array(z.number()),
    tx_bytes: z.array(z.number()),
    rx_bytes: z.array(z.number()),
    dropped_bytes: z.array(z.number()),
    msgs: z.array(z.number()),
    collected: z.array(z.number()),
    coverage: z.array(z.number()),
    mean_degree: z.array(z.number()),
    recruited: z.array(z.number()),
  }),
  events: z.array(z.object({ seq: z.number().int(), tick: z.number().int(), event: z.record(z.string(), z.unknown()) })),
  keyframes: z.array(keyframeSchema),
}) satisfies z.ZodType<S['RunDetail']>;

const sweepRequestSchema = z.object({
  preset: z.string(),
  platform_id: z.string().nullable().exactOptional(),
  sizes: z.array(z.number().int()),
  seeds: z.array(z.number().int()),
  ticks: z.number().int(),
  bit_depths: z.array(z.number().int()),
}) satisfies z.ZodType<S['SweepCreate']>;
const sweepMetricsSchema = z.object({
  collected: z.number().int(),
  coverage: z.number(),
  tx_bytes: z.number().int(),
  rx_bytes: z.number().int(),
  dropped_bytes: z.number().int(),
  bits_sent: z.number().int(),
  mean_degree: z.number(),
  bytes_per_robot_tick: z.number(),
  delivery_ratio: z.number(),
  demand_kbps_per_robot: z.number(),
  utilisation_pct: z.number().nullable(),
  field_error_mean: z.number(),
  field_error_max: z.number(),
}) satisfies z.ZodType<S['SweepMetrics']>;
const sweepRunResultSchema = z.object({
  idx: z.number().int(),
  robots: z.number().int(),
  seed: z.number().int(),
  bit_depth: z.number().int(),
  status: z.enum(['pending', 'finished', 'failed', 'cancelled']),
  metrics: sweepMetricsSchema.nullable(),
  duration_ms: z.number().nullable(),
}) satisfies z.ZodType<S['SweepRunResult']>;
const sweepStatusSchema = z.enum(['queued', 'running', 'finished', 'cancelled', 'failed', 'interrupted']);
export const sweepSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
  status: sweepStatusSchema,
  request: sweepRequestSchema,
  params_sha256: z.string(),
  params_current: z.boolean(),
  total: z.number().int(),
  done: z.number().int(),
  error: z.string().nullable(),
}) satisfies z.ZodType<S['Sweep']>;
export const sweepDetailSchema = sweepSchema.extend({ results: z.array(sweepRunResultSchema) }) satisfies z.ZodType<S['SweepDetail']>;
export const sweepListSchema = z.object({
  items: z.array(sweepSchema),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
}) satisfies z.ZodType<S['SweepList']>;
export const sweepCreatedSchema = z.object({ sweep_id: z.string() }) satisfies z.ZodType<S['SweepCreated']>;
export const eventsAckSchema = z.object({ accepted: z.number().int(), rejected: z.number().int() }) satisfies z.ZodType<S['EventsAck']>;

/** Server -> client WebSocket messages. */
export const wsServerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), v: z.number(), server_version: z.string(), session_id: z.string(), telemetry_columns: z.array(z.string()) }),
  z.object({ type: z.literal('pong'), t: z.number() }),
  z.object({ type: z.literal('ack'), run_id: z.string(), through_tick: z.number() }),
  z.object({ type: z.literal('run_state'), run_id: z.string(), status: z.enum(['running', 'finished', 'interrupted']), ticks: z.number() }),
  z.object({
    type: z.literal('sweep_progress'),
    sweep_id: z.string(),
    status: sweepStatusSchema,
    done: z.number(),
    total: z.number(),
    result: sweepRunResultSchema.nullable().exactOptional(),
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);

export type RobotSpec = z.infer<typeof robotSchema>;
export type SpecValue = z.infer<typeof specValueSchema>;
export type TextSpec = z.infer<typeof textSpecSchema>;
export type RadioSpec = z.infer<typeof radioSchema>;
export type CommsPreset = z.infer<typeof commsPresetSchema>;
export type Run = z.infer<typeof runSchema>;
export type RunDetail = z.infer<typeof runDetailSchema>;
export type Sweep = z.infer<typeof sweepSchema>;
export type SweepDetail = z.infer<typeof sweepDetailSchema>;
export type SweepRunResult = z.infer<typeof sweepRunResultSchema>;
export type SweepCreate = S['SweepCreate'];
export type RunCreate = S['RunCreate'];
export type WsServerMessage = z.infer<typeof wsServerSchema>;
