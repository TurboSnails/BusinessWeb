import { z } from 'zod'
import { isCalendarDate } from '../../utils/datasetEnvelope'

const date = z.string().refine(isCalendarDate)
const percentile = z.number().min(0).max(100)
const dividend = z.object({ date, dy: z.number().nonnegative(), bond: z.number().finite(), spread: z.number().finite() })
  .refine(p => Math.abs(p.dy - p.bond - p.spread) < 1e-6)
const pair = z.tuple([percentile, percentile, date, z.number().finite(), z.number().positive()])
export const cnContextSchema = z.object({
  dividend: z.object({ latest: dividend, history: z.array(dividend).max(60) }).nullable(),
  quadrant: z.array(pair).max(3800),
})
export type CnContext = z.infer<typeof cnContextSchema>

export function readCnContext(raw: unknown, day: string): CnContext | undefined {
  const result = cnContextSchema.safeParse(raw)
  if (!result.success) return
  const { dividend, quadrant } = result.data
  if (dividend && (dividend.latest.date > day || dividend.history.some((p, i, a) =>
    p.date >= dividend.latest.date || (i > 0 && p.date <= a[i - 1].date)))) return
  if (quadrant.some((p, i) => p[2] > day || (i > 0 && p[2] <= quadrant[i - 1][2]))) return
  return result.data
}

export function dividendReference(data: NonNullable<CnContext['dividend']>) {
  const { history, latest } = data
  const month = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7))
  if (history.length !== 60 || history.some((p, i) => month(latest.date) - month(p.date) !== 60 - i)) return
  const spreads = history.map(p => p.spread)
  const ma12 = spreads.slice(-12).reduce((a, b) => a + b, 0) / 12
  const sorted = spreads.slice().sort((a, b) => a - b)
  const q30 = sorted[17] + 0.7 * (sorted[18] - sorted[17])
  const level = spreads.filter(x => x <= latest.spread).length / spreads.length * 100
  return { ma12, q30, level, weak: latest.spread < q30 && latest.spread < ma12 }
}
