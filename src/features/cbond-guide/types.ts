import { z } from 'zod'
import { isCalendarDate } from '../../utils/datasetEnvelope'

const date = z.string().refine(isCalendarDate)
const instant = z.string().datetime({ offset: true })
const price = z.number().finite().nonnegative().nullable()
const code = z.string().regex(/^\d{6}$/)
const ranking = z.object({
  rankDate: date,
  recordedAt: instant,
  picks: z.array(z.tuple([code, z.string(), price, z.number(), z.number()])),
}).refine(r => r.picks.length <= 20 && new Set(r.picks.map(p => p[0])).size === r.picks.length)

export const forwardScheduleSchema = z.object({
  rankings: z.array(ranking),
  missedRankings: z.array(date),
})

export const forwardSchema = forwardScheduleSchema.extend({
  asOf: date.nullable().optional(),
  holdings: z.array(z.object({
    code, name: z.string(), last: price, rankClose: price, ended: z.object({ lb: date, kind: z.string() }).nullable(),
  })),
  periods: z.array(z.object({ rankDate: date, execDate: date })),
  ended: z.array(z.tuple([code, date]).rest(z.unknown())).optional(),
  prices: z.array(z.tuple([date, z.record(code, price)])).optional(),
  summary: z.object({
    from: date.optional(), days: z.number().optional(), months: z.number().optional(),
    through: date, strategy: z.object({ total: z.number() }), hold: z.object({ total: z.number() }),
  }).nullable(),
})

export const alertsSchema = z.object({
  schemaVersion: z.literal(1),
  asOf: date,
  generatedAt: instant,
  checkedAt: instant,
  source: z.array(z.object({ id: z.string(), url: z.string(), fetchedAt: instant })),
  coverage: z.object({ rankDate: date.nullable(), codes: z.array(code), failed: z.array(code) }),
  calendar: z.object({
    coverageThrough: date,
    upcoming: z.array(z.object({ rankDate: date, execDate: date.nullable() })),
  }),
  bonds: z.record(code, z.object({
    name: z.string(),
    status: z.enum(['clear', 'alert', 'unknown']),
    kind: z.enum(['redeem', 'maturity', 'credit', 'delist']).nullish(),
    noticeDate: date.nullish(),
    recordDate: date.nullish(),
    lastTradeDate: date.nullish(),
    lastConvertDate: date.nullish(),
    paymentDate: date.nullish(),
    redeemPrice: price.optional(),
    dateSource: z.enum(['override', 'rule']).nullish(),
    officialUrl: z.string().regex(/^https:\/\//).nullish(),
    note: z.string().nullish(),
  })),
})

const performance = z.object({ annual: z.number(), maxDrawdown: z.number() })
export const backtestSchema = z.object({
  schemaVersion: z.literal(1),
  asOf: date,
  period: z.object({ from: date, to: date }),
  baseline: performance,
  index: performance,
  scenarios: z.array(performance.extend({
    capital: z.number(),
    method: z.enum(['A', 'B']),
    fee: z.enum(['w1min1', 'w2min5', 'pct15']),
    excessVsIndex: z.number(),
    gapVsBaseline: z.number(),
    avgCashShare: z.number(),
    worstYear: z.object({ year: z.number(), ret: z.number() }),
  })),
  notes: z.array(z.string()),
})

export type Forward = z.infer<typeof forwardSchema>
export type Ranking = z.infer<typeof ranking>
export type Alerts = z.infer<typeof alertsSchema>
export type BondAlert = Alerts['bonds'][string]
export type Backtest = z.infer<typeof backtestSchema>
export type Bond = {
  code: string
  name: string
  price: number | null
  priceDate: string | null
  ended?: boolean
}


const marketValue = z.number().finite()
const marketCount = z.number().int().positive()
const marketPercentile = z.number().min(0).max(100)
export const marketSchema = z.object({
  schemaVersion: z.literal(1),
  asOf: date,
  generatedAt: instant,
  source: z.array(z.object({ id: z.string(), url: z.string().nullable(), fetchedAt: instant.nullable() })),
  history: z.array(z.tuple([date, marketValue, marketValue, marketValue, marketCount])).nonempty(),
  latest: z.object({
    date, medPrice: marketValue, medPremium: marketValue, medDoubleLow: marketValue, n: marketCount,
    pctPrice: marketPercentile, pctPremium: marketPercentile, pctDoubleLow: marketPercentile,
  }),
}).refine(({ asOf, latest, history }) =>
  asOf === latest.date && history.at(-1)?.[0] === asOf && history.every((row, i) => i === 0 || history[i - 1][0] < row[0]))

export type Market = z.infer<typeof marketSchema>
