import { z } from 'zod'

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const nullableDateSchema = dateSchema.nullable()

export const holdingActionSchema = z.enum(['new', 'add', 'trim', 'hold'])

export const holdingRowSchema = z.object({
  key: z.string(),
  cusip: z.string(),
  issuer: z.string(),
  ticker: z.string().nullable(),
  exchCode: z.string().nullable(),
  value: z.number(),
  weight: z.number(),
  shares: z.number(),
  options: z.array(z.object({ putCall: z.enum(['Put', 'Call']), value: z.number() })),
  other: z.array(z.object({ kind: z.literal('PRN'), cusip: z.string(), value: z.number(), principal: z.number() })).optional(),
  action: holdingActionSchema,
  sharesChangePct: z.number().nullable(),
  quartersHeld: z.number().int().nonnegative(),
})

export const masterEntrySchema = z.object({
  slug: z.string(),
  name: z.string(),
  group: z.enum(['value', 'macro']),
  filer: z.string(),
  cik: z.string(),
  status: z.enum(['ok', 'no-filing', 'error']),
  error: z.string().optional(),
  note: z.string().optional(),
  valueUnitNote: z.string().optional(),
  period: nullableDateSchema,
  filedAt: nullableDateSchema,
  accession: z.string().nullable(),
  edgarUrl: z.string().nullable(),
  nextPeriod: nullableDateSchema,
  nextDeadline: nullableDateSchema,
  totalValue: z.number().nullable(),
  holdings: z.array(holdingRowSchema),
  exits: z.array(z.object({
    key: z.string(),
    issuer: z.string(),
    ticker: z.string().nullable(),
    prevWeight: z.number(),
  })),
})

export const deceasedMasterSchema = z.object({
  slug: z.string(),
  name: z.string(),
  reason: z.string(),
})

export const masterHoldingsPayloadSchema = z.object({
  checkedAt: z.string(),
  masters: z.array(masterEntrySchema),
  deceased: z.array(deceasedMasterSchema),
})

export type HoldingAction = z.infer<typeof holdingActionSchema>
export type HoldingRow = z.infer<typeof holdingRowSchema>
export type MasterEntry = z.infer<typeof masterEntrySchema>
export type DeceasedMaster = z.infer<typeof deceasedMasterSchema>
export type MasterHoldingsPayload = z.infer<typeof masterHoldingsPayloadSchema>
