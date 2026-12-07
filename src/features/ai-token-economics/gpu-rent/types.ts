import { z } from 'zod'
import { isCalendarDate } from '../../../utils/datasetEnvelope'

export const MAIN_MODELS = ['H100', 'H200', 'B200', 'B300', 'GB200', 'TPU_v7'] as const
export const OTHER_MODELS = ['GB300', 'A100', 'MI300X', 'TPU_v5e', 'TPU_v5p', 'TPU_v6e'] as const
const models = z.enum([...MAIN_MODELS, ...OTHER_MODELS])
export type Model = z.infer<typeof models>

const kind = z.enum(['market', 'neocloud', 'hyperscaler', 'tpu', 'index'])
const unit = z.enum(['gpu_hour', 'chip_hour'])
const sourceUnit = z.enum(['instance_hour', 'gpu_hour', 'chip_hour', 'cents_instance_hour'])
const quoteMeta = z.object({
  source: z.string(),
  model: models,
  variant: z.string().nullish(),
  kind,
  pricingModel: z.string(),
  region: z.string().nullish(),
  unit,
  label: z.string(),
  sourceUrl: z.string().nullish(),
})

const seriesSchema = quoteMeta.extend({
  id: z.string(),
  acceleratorCount: z.number().int().positive(),
  sourcePrice: z.number().nonnegative(),
  sourceUnit,
  value: z.number().nonnegative(),
  p10: z.number().nullish(),
  p90: z.number().nullish(),
  n: z.number().int().nonnegative().nullish(),
  observedAt: z.string(),
})
export type Quote = z.infer<typeof seriesSchema>

const sourceStatus = z.object({
  label: z.string(),
  kind: kind.nullish(),
  url: z.string().nullish(),
  status: z.enum(['ok', 'stale', 'error']),
  fetchedAt: z.string().nullish(),
  sourceAsOf: z.string().nullish(),
  note: z.string().nullish(),
})
export type SourceStatus = z.infer<typeof sourceStatus>

export const latestSchema = z.object({
  schemaVersion: z.literal(1),
  asOf: z.string().nullable(),
  generatedAt: z.string(),
  sources: z.record(z.string(), sourceStatus),
  series: z.array(seriesSchema),
})
export type Latest = z.infer<typeof latestSchema>

const historyRowSchema = z.tuple([
  z.string().refine(isCalendarDate),
  z.string(),
  z.number().nonnegative().nullable(),
  z.number().int().nonnegative().nullable(),
])
export const historySchema = z.object({
  schemaVersion: z.literal(1),
  series: z.record(z.string(), quoteMeta.extend({
    archive: z.object({
      from: z.string().refine(isCalendarDate),
      until: z.string().refine(isCalendarDate),
      points: z.number().int().positive(),
    }).optional(),
  })),
  rows: z.array(historyRowSchema),
})
export type History = z.infer<typeof historySchema>
export type HistoryRow = z.infer<typeof historyRowSchema>

export const liveSchema = z.object({
  status: z.literal('ok'),
  series: z.array(seriesSchema),
  sources: z.record(z.string(), sourceStatus.partial({ label: true })).optional(),
})
export type Live = z.infer<typeof liveSchema>
