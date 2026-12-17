import { STRESS_MIN_COMPONENTS, STRESS_PHASE_LABEL, stressPhase, stressObsLabel } from '../us-market/stressPhase'
import { evidenceRows, proxies } from '../us-market/stressEvidenceModel'
import { z } from 'zod'
import { datasetFreshness, isCalendarDate } from '../../utils/datasetEnvelope'
import { STRESS_SIGNAL } from '../macro/indicatorRegistry'

const date = z.string().refine(isCalendarDate)
const share = z.number().min(0).max(1).nullable()
const names = z.array(z.string().min(1).max(120)).max(23)
const observation = z.tuple([date, share])
// 只取 L-119 主版本。扩充版和 OFR 的分母、阈值与事件历史各不相同。
const reading = z.object({
  date, n: z.number().int().min(0).max(23), hits: z.number().int().min(0).max(23),
  hitNames: names, missingNames: names, share, triggered: z.boolean(), on: z.boolean(),
}).refine(r => {
  if (r.hits > r.n || r.hits !== r.hitNames.length || r.missingNames.length !== 23-r.n) return false
  if (r.n < STRESS_MIN_COMPONENTS || r.share === null) return r.share === null && !r.triggered
  const ratio = r.hits / r.n
  return Math.abs(r.share-ratio) < 0.000051 && r.triggered === (ratio >= STRESS_SIGNAL.threshold) &&
    (!r.triggered || r.on)
})

const rawSignal = z.object({
  asOf: date, calendar: z.literal('us'), expectedLagDays: z.number().int().nonnegative(),
  status: z.enum(['complete','partial']),
  rule: z.object({ components: z.literal(23), threshold: z.literal(STRESS_SIGNAL.threshold),
    lookback: z.literal(10), onWindow: z.literal(10), delta: z.literal(0.5), minComponents: z.literal(STRESS_MIN_COMPONENTS) }),
  latest: reading, evidence: z.unknown().optional(),
  lastTrigger: z.object({ date }).nullable(),
  recent: z.array(observation.rest(z.unknown())),
})

export const stressSnapshot = z.object({
  latest: reading, lastHit: date.nullable(), stale: z.boolean(), partial: z.boolean(),
  recent: z.array(observation).max(20),
  supplements: z.array(z.object({
    id:z.enum(proxies), date:date.nullable(), start:date.nullable(), value:z.number().finite().nullable(),
    stale:z.boolean(), carried:z.boolean(),
  })).max(4).optional(),
})
export type StressSnapshot = z.infer<typeof stressSnapshot>

export function parseStress(raw: unknown, day: string, now = new Date()): StressSnapshot | null {
  const parsed = rawSignal.safeParse(raw)
  if (!parsed.success) return null
  const {asOf, latest, recent, lastTrigger, status, calendar, expectedLagDays} = parsed.data
  const lastHit = lastTrigger?.date ?? null
  if (asOf !== latest.date || asOf > day || (lastHit && lastHit > asOf) ||
      latest.triggered !== (lastHit === asOf) || (latest.on && !lastHit)) return null
  const tail = recent.slice(-20)
  if (tail.length) {
    const last = tail.at(-1)!
    if (last[0] !== asOf || last[1] !== latest.share || tail.some(([d],i) => i > 0 && d <= tail[i-1][0])) return null
    // 23 项以内，四位小数的占比不会跨越 40% 边界。延续期含触发当天。
    const window = tail.slice(-10)
    const hit = window.filter(([,s]) => s !== null && s >= STRESS_SIGNAL.threshold).at(-1)
    if (hit ? !latest.on || hit[0] !== lastHit : window.length === 10 && latest.on) return null
  }
  const {stale} = datasetFreshness({asOf, calendar, expectedLagDays}, now)
  const rows = evidenceRows(parsed.data.evidence, asOf, now)
  const supplements = parsed.data.evidence ? proxies.flatMap(id => {
    const row = rows.find(r => r.id === id)
    return row ? [{...row, id}] : []
  }) : undefined
  return { latest, lastHit, stale, supplements, partial: status === 'partial', recent: tail.map(([d,s]) => [d,s]) }
}

export function describeStress({latest, recent, stale}: StressSnapshot) {
  const {hits, n, share: value} = latest
  const previous = recent.at(-6)?.[1]
  const valid = value !== null && n >= STRESS_MIN_COMPONENTS
  return {
    status: STRESS_PHASE_LABEL[stressPhase(latest, { stale })],
    phase: stressObsLabel(latest),
    pct: valid ? hits/n*100 : null,
    needed: valid ? Math.max(0, Math.ceil(n * STRESS_SIGNAL.threshold) - hits) : null,
    delta: valid && previous != null ? (value - previous) * 100 : null,
  }
}
