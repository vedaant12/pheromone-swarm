/**
 * Runtime schema for `shared/sim_params.json`.
 *
 * The source of truth is the Pydantic model in `python/sim/schema.py`, which
 * the backend validates on boot and exports as `shared/sim_params.schema.json`.
 * This zod mirror validates the same document wherever TypeScript loads it
 * (the API fetch boundary and Node scripts). `src/api/validators.ts` checks at
 * compile time that the inferred type matches the OpenAPI-generated one.
 */
import { z } from 'zod';

const fieldParams = z.strictObject({
  decay: z.number().gt(0).lt(1),
  diffusion: z.number().min(0).max(1),
  max: z.number().positive(),
});

const assumptionSchema = z.strictObject({
  value: z.number(),
  unit: z.string().min(1),
  status: z.enum(['assumption', 'derived', 'published']),
  note: z.string().min(1),
});

const range = z.strictObject({ min: z.number(), max: z.number() });

const worldSchema = z.strictObject({
  label: z.string().min(1),
  description: z.string().min(1),
  robots: z.number().int().min(1).max(500),
  nest: z.strictObject({ x: z.number(), y: z.number(), radius: z.number().positive() }),
  food: z.array(z.strictObject({ x: z.number(), y: z.number(), radius: z.number().positive(), perCell: z.number().int().min(1) })),
  obstacles: z.array(z.strictObject({ x: z.number().int(), y: z.number().int(), w: z.number().int().min(1), h: z.number().int().min(1) })),
});

export const simParamsSchema = z.strictObject({
  $schema: z.string().optional(),
  schemaVersion: z.literal(2),
  grid: z.strictObject({ width: z.number().int().min(8).max(1000), height: z.number().int().min(8).max(1000) }),
  fields: z.strictObject({ food: fieldParams, home: fieldParams, zeroBelow: z.number().min(0), normScale: z.number().positive() }),
  deposit: z.strictObject({
    returnFood: z.number().min(0),
    returnHome: z.number().min(0),
    trailFalloff: z.number().gt(0).max(1),
    nestEmit: z.number().min(0),
  }),
  robot: z.strictObject({
    speed: z.number().positive().max(5),
    sensorAngle: z.number().min(0).max(Math.PI),
    sensorDist: z.number().positive(),
    turnRate: z.number().min(0),
    wander: z.number().min(0),
    homingTurn: z.number().min(0),
    senseFloor: z.number().min(0),
    detourTicks: z.number().int().min(0),
    spawnRadiusFactor: z.number().min(0).max(1),
    bounceTurnBase: z.number().min(0).max(2),
    detourJitter: z.number().min(0).max(Math.PI),
  }),
  comms: z.strictObject({
    commsRadius: z.number().positive().max(1000),
    patchSize: z.number().int().min(1).max(15).refine((v) => v % 2 === 1, 'patchSize must be odd'),
    quantBits: z.number().int().refine((v) => (v >= 1 && v <= 16) || v === 32, 'quantBits must be 1-16, or 32 for float32'),
    msgHz: z.number().positive(),
    modelVersion: z.number().int().min(0).max(65535),
    recruitTurn: z.number().min(0),
    recruitThreshold: z.number().min(0).max(1),
  }),
  radio: z.strictObject({ bitrateKbps: z.number().positive().nullable() }),
  assumptions: z.strictObject({
    tickSeconds: assumptionSchema,
    cellSizeM: assumptionSchema,
    channelEfficiency: assumptionSchema,
    headerBits: assumptionSchema,
    senderBearingKnown: assumptionSchema,
  }),
  ui: z.strictObject({
    defaultSeed: z.number().int().min(0),
    ticksPerFrame: z.array(z.number().int().positive()).min(1),
    bitDepths: z.array(z.number().int()).min(1),
    patchSizes: z.array(z.number().int()).min(1),
    robots: range,
    commsRadius: range,
    robotSpeed: range,
    msgHz: z.strictObject({ min: z.number().positive() }),
    decay: range,
    diffusion: range,
    sweep: z.strictObject({
      sizes: z.array(z.number().int().positive()).min(1),
      seeds: z.array(z.number().int().min(0)).min(1),
      ticks: z.array(z.number().int().positive()).min(1),
      bitDepths: z.array(z.number().int()).min(1),
      maxRuns: z.number().int().positive(),
      maxTicks: z.number().int().positive(),
    }),
    hero: z.strictObject({ preset: z.string(), robots: z.number().int().positive(), seed: z.number().int().min(0), warmupTicks: z.number().int().min(0) }),
  }),
  presets: z.record(z.string(), worldSchema),
  defaultPreset: z.string(),
});

export type SimParamsFile = z.infer<typeof simParamsSchema>;
export type WorldDef = z.infer<typeof worldSchema>;
