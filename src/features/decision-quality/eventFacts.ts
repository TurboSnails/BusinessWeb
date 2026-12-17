// 财报披露事实：只取 earnings-track 里的「实际」结果，预测一律不进来。缺什么就不出什么，不猜、不补。
import { candidateIdentity } from '../candidates/identity'
import type { EarningsEvent, EarningsTrackFile, Result } from '../research-hub/earningsTrack'
import type { Fact, ReportSource } from './reportTypes'
import { validDay, type Subject } from './types'

const FY = /^FY\d{4}Q[1-4]$/
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

type Cand = { ev: EarningsEvent; r: Result; fy: string | null; end: string | null; period: string }

function periodOf(ev: EarningsEvent): { fy: string | null; end: string | null; period: string } | null {
  const fy = typeof ev.period === 'string' && FY.test(ev.period) ? ev.period : null
  if (ev.periodEnd !== null && !(typeof ev.periodEnd === 'string' && validDay(ev.periodEnd))) return null
  const end = ev.periodEnd
  const period = fy ?? end
  return period === null ? null : { fy, end, period }
}

const clash = (a: Cand, b: Cand) =>
  (a.fy !== null && a.fy === b.fy) || (a.end !== null && a.end === b.end)

const CCY = /^[A-Z]{3}$/

function notesOf(r: Result, market: string): string {
  const parts = ['仅取披露后实际值，不含预测。']
  if (r.source === 'cnReport') parts.push('A 股按年初至今累计口径，截止到报告期末。')
  else if (r.source === 'yahoo') parts.push('EPS 可能经过调整，每股单位待核。')
  else parts.push(`来源 ${r.source} 的口径不明，须核对。`)
  if (market === 'adr') parts.push('ADR 的 EPS 须核对是否按 ADS 计。')
  return parts.join('')
}

export function eventFacts(file: EarningsTrackFile, subject: Subject, today: string): ReportSource {
  if (!validDay(today) || !validDay(file.asOf) || file.asOf > today) {
    return { facts: [], warning: '财报数据日缺失、无效或晚于今天，不采信' }
  }
  const id = candidateIdentity(subject)
  const cands: Cand[] = []
  for (const ev of file.events) {
    if (candidateIdentity(ev) !== id || !ev.result) continue
    const p = periodOf(ev)
    if (p) cands.push({ ev, r: ev.result, ...p })
  }
  let rejected = 0
  const facts: Fact[] = []
  for (const c of cands) {
    if (cands.some(o => o !== c && clash(c, o))) { rejected++; continue }
    const { ev, r } = c
    if (!validDay(ev.date) || !validDay(r.asOf)) continue
    if (!(ev.date <= r.asOf && r.asOf <= file.asOf)) continue
    if (c.end !== null && c.end > ev.date) continue
    if (typeof r.currency !== 'string' || !CCY.test(r.currency) || !text(r.source)) continue
    const base = { window: 'event' as const, period: c.period, end: c.end, disclosed: ev.date, asOf: r.asOf, source: r.source, note: notesOf(r, ev.market) }
    if (num(r.epsActual)) facts.push({ ...base, metric: 'eps', value: r.epsActual, unit: r.currency })
    if (num(r.revenueActual) && c.end !== null && r.revenuePeriodEnd === c.end) {
      facts.push({ ...base, metric: 'reportedRevenue', value: r.revenueActual / 1e8, unit: `亿${r.currency}` })
    }
  }
  facts.sort((a, b) => (b.disclosed ?? '').localeCompare(a.disclosed ?? '') || a.metric.localeCompare(b.metric))
  return rejected > 0 ? { facts, warning: `${rejected} 条结果因同财期重复或冲突被拒绝` } : { facts }
}
