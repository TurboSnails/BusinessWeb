import { z } from 'zod'

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const nullableDateSchema = dateSchema.nullable()

const optionSchema = z.object({ putCall: z.enum(['Put', 'Call']), value: z.number() })

export const holdingActionSchema = z.enum(['new', 'add', 'trim', 'hold'])

export const holdingRowSchema = z.object({
  key: z.string(),
  cusip: z.string(),
  issuer: z.string(),
  ticker: z.string().nullable(),
  sector: z.string().optional(),
  exchCode: z.string().nullable(),
  value: z.number(),
  weight: z.number(),
  shares: z.number(),
  options: z.array(optionSchema),
  /** 上季同发行人的期权行（美元）；缺失表示没有上季数据 */
  prevOptions: z.array(optionSchema).optional(),
  /** 同一发行人（CUSIP 前 6 位）下各类别股的代码；ticker 仍为该机构价值最高的类别 */
  tickers: z.array(z.string()).optional(),
  /** 是否有上季可比；false 时 action 仍为 hold，但页面写「无上季对比」 */
  compared: z.boolean().optional(),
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
  /** 本机构最近一次成功核验 EDGAR 的时间（ISO）；失败时保留上次值 */
  checkedAt: z.string().optional(),
  /** 本次抓取该机构是否成功 */
  checkStatus: z.enum(['ok', 'failed']).optional(),
  /** 最新一期公开表是否有保密省略 */
  confidentialOmitted: z.boolean().optional(),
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
