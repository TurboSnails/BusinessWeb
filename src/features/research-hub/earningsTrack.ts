// 财报预期追踪：public/data/earnings-track.json 的严格解析、预期与结果配对、预期差计算。
// 全部数值为元原值；缺失就是缺失，不猜、不补。这里是站内整理的事前预期与披露结果，不是个人预测。
import { isCalendarDate } from '../../utils/datasetEnvelope.ts'

export type Forecast = {
  asOf: string; eps: number | null; revenue: number | null; currency: string | null
  source: string; analysts: number | null; revenueAnalysts: number | null
}
export type Result = {
  asOf: string; epsActual: number | null; revenueActual: number | null; currency: string | null
  source: string; revenuePeriodEnd: string | null
}
export type EarningsEvent = {
  market: string; code: string; name: string; date: string
  period: string | null; periodEnd: string | null; forecasts: Forecast[]; result: Result | null
}
export type EarningsTrackFile = { schemaVersion: 1; asOf: string; events: EarningsEvent[] }

type Parsed = { success: true; data: EarningsTrackFile } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }
const fail = (path: PropertyKey[], message: string): Parsed => ({ success: false, error: { issues: [{ path, message }] } })

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v: unknown) => v === null || isNum(v)
const textOrNull = (v: unknown) => v === null || isText(v)
const dateOrNull = (v: unknown) => v === null || isCalendarDate(v)
const countOrNull = (v: unknown) => v === null || (isNum(v) && Number.isInteger(v) && v >= 0)

/** 严格解析：任何一处字段类型不符就整份拒绝（不做部分采信）。与 loadDataset 的 schema 接口兼容。 */
export function parseEarningsTrack(body: unknown): Parsed {
  if (!isRecord(body)) return fail([], '应为对象')
  if (body.schemaVersion !== 1) return fail(['schemaVersion'], '应为 1')
  if (!isCalendarDate(body.asOf)) return fail(['asOf'], '应为真实存在的 YYYY-MM-DD 日期')
  if (!Array.isArray(body.events)) return fail(['events'], '应为数组')
  const events: EarningsEvent[] = []
  for (let i = 0; i < body.events.length; i++) {
    const e = body.events[i]
    const at = (k: string): PropertyKey[] => ['events', i, k]
    if (!isRecord(e)) return fail(['events', i], '应为对象')
    if (!isText(e.market)) return fail(at('market'), '应为非空字符串')
    if (!isText(e.code)) return fail(at('code'), '应为非空字符串')
    if (!isText(e.name)) return fail(at('name'), '应为非空字符串')
    if (!isCalendarDate(e.date)) return fail(at('date'), '应为真实存在的 YYYY-MM-DD 日期')
    if (!textOrNull(e.period)) return fail(at('period'), '应为非空字符串或 null')
    if (!dateOrNull(e.periodEnd)) return fail(at('periodEnd'), '应为日期或 null')
    if (!Array.isArray(e.forecasts)) return fail(at('forecasts'), '应为数组')
    const forecasts: Forecast[] = []
    for (let j = 0; j < e.forecasts.length; j++) {
      const f = e.forecasts[j]
      const fa = (k: string): PropertyKey[] => ['events', i, 'forecasts', j, k]
      if (!isRecord(f)) return fail(['events', i, 'forecasts', j], '应为对象')
      if (!isCalendarDate(f.asOf)) return fail(fa('asOf'), '应为日期')
      if (!numOrNull(f.eps)) return fail(fa('eps'), '应为有限数字或 null')
      if (!numOrNull(f.revenue)) return fail(fa('revenue'), '应为有限数字或 null')
      if (!textOrNull(f.currency)) return fail(fa('currency'), '应为非空字符串或 null')
      if (!isText(f.source)) return fail(fa('source'), '应为非空字符串')
      if (!countOrNull(f.analysts)) return fail(fa('analysts'), '应为非负整数或 null')
      if (!countOrNull(f.revenueAnalysts)) return fail(fa('revenueAnalysts'), '应为非负整数或 null')
      forecasts.push({ asOf: f.asOf, eps: f.eps as number | null, revenue: f.revenue as number | null, currency: f.currency as string | null, source: f.source, analysts: f.analysts as number | null, revenueAnalysts: f.revenueAnalysts as number | null })
    }
    let result: Result | null = null
    if (e.result === undefined) return fail(at('result'), '缺少字段')
    if (e.result !== null) {
      const r = e.result
      const ra = (k: string): PropertyKey[] => ['events', i, 'result', k]
      if (!isRecord(r)) return fail(at('result'), '应为对象或 null')
      if (!isCalendarDate(r.asOf)) return fail(ra('asOf'), '应为日期')
      if (!numOrNull(r.epsActual)) return fail(ra('epsActual'), '应为有限数字或 null')
      if (!numOrNull(r.revenueActual)) return fail(ra('revenueActual'), '应为有限数字或 null')
      if (!textOrNull(r.currency)) return fail(ra('currency'), '应为非空字符串或 null')
      if (!isText(r.source)) return fail(ra('source'), '应为非空字符串')
      if (!dateOrNull(r.revenuePeriodEnd)) return fail(ra('revenuePeriodEnd'), '应为日期或 null')
      result = { asOf: r.asOf, epsActual: r.epsActual as number | null, revenueActual: r.revenueActual as number | null, currency: r.currency as string | null, source: r.source, revenuePeriodEnd: r.revenuePeriodEnd as string | null }
    }
    events.push({ market: e.market, code: e.code, name: e.name, date: e.date, period: e.period as string | null, periodEnd: e.periodEnd as string | null, forecasts, result })
  }
  return { success: true, data: { schemaVersion: 1, asOf: body.asOf, events } }
}

// ───────── 视图模型 ─────────

export type Point = { value: number; asOf: string; source: string; currency: string | null; count: number | null }
export type MetricKind = 'eps' | 'revenue'
/** sign-flip 正负号翻转；small-base 预期绝对值很小；extreme 差异超过 100%：均提示口径待核，绝对差照常保留 */
export type SurpriseFlag = 'sign-flip' | 'small-base' | 'extreme'
export type Direction = 'above' | 'below' | 'inline'
export type MetricView = {
  kind: MetricKind
  first: Point | null
  last: Point | null
  /** 最后一次相对初次的变化；来源/币种不同、仅一次预期或口径含糊时为 null */
  change: { abs: number; pct: number | null } | null
  actual: { value: number; currency: string | null; asOf: string; source: string } | null
  /** 实际相对最后事前预期的差；无事前值、币种不一致、（营收）报告期末对不上时为 null，不标超预期 */
  surprise: { abs: number; pct: number | null; direction: Direction; flags: SurpriseFlag[] } | null
  notes: string[]
}
export type RowPhase = 'upcoming' | 'pending' | 'reported' | 'unmatched' | 'rescheduled'
/** 同财期另有披露日：old = 另一日已有结果，本日是旧排期；other = 另一日也没有结果，只说另有排期，不断言改期 */
export type Schedule = { kind: 'old' | 'other'; dates: string[] }
export type TrackRow = {
  key: string
  date: string
  name: string
  period: string | null
  periodEnd: string | null
  phase: RowPhase
  /** 预期与结果来自不同记录，按相同披露日配对（缺 period） */
  matchedByDate: boolean
  excludedForecasts: number
  resultIgnored: boolean
  hasForecasts: boolean
  hasResult: boolean
  resultSource: string | null
  resultAsOf: string | null
  eps: MetricView
  revenue: MetricView
  schedule: Schedule | null
  notes: string[]
}
export type Tracked = { asOf: string; upcoming: TrackRow[]; history: TrackRow[] }

/** EPS 预期绝对值低于此值视为小基数（百分比易被放大） */
const SMALL_EPS = 0.05
const near0 = (n: number) => Math.abs(n) < 1e-9 ? 0 : n

/** 差额百分比以 abs(预期) 为分母；预期为 0 不除 */
export function pctOfForecast(diff: number, forecast: number): number | null {
  return forecast === 0 ? null : diff / Math.abs(forecast)
}

function conflict(a: string | null, b: string | null): boolean { return a !== null && b !== null && a !== b }
const sameKnown = (a: string | null, b: string | null) => a !== null && a === b
function compatible(f: EarningsEvent, r: EarningsEvent): boolean {
  return f.date === r.date && f.market === r.market && f.code === r.code && !conflict(f.period, r.period) && !conflict(f.periodEnd, r.periodEnd)
}
const strong = (f: EarningsEvent, r: EarningsEvent) => sameKnown(f.period, r.period) || sameKnown(f.periodEnd, r.periodEnd)

type Unit = { forecastEv: EarningsEvent | null; resultEv: EarningsEvent | null; matchedByDate: boolean }

function pairUnits(events: EarningsEvent[]): Unit[] {
  const units: Unit[] = []
  const fo: EarningsEvent[] = []
  const ro: EarningsEvent[] = []
  for (const e of events) {
    if (e.forecasts.length > 0 && e.result) units.push({ forecastEv: e, resultEv: e, matchedByDate: true })
    else if (e.result) ro.push(e)
    else fo.push(e)
  }
  const usedF = new Set<EarningsEvent>(), usedR = new Set<EarningsEvent>()
  const run = (ok: (f: EarningsEvent, r: EarningsEvent) => boolean) => {
    for (const f of fo) {
      if (usedF.has(f)) continue
      const cand = ro.filter(r => !usedR.has(r) && ok(f, r))
      if (cand.length !== 1) continue
      const r = cand[0]
      // 反向也必须唯一，避免一对多误配
      if (fo.filter(x => !usedF.has(x) && ok(x, r)).length !== 1) continue
      usedF.add(f); usedR.add(r)
      units.push({ forecastEv: f, resultEv: r, matchedByDate: !(sameKnown(f.period, r.period) || sameKnown(f.periodEnd, r.periodEnd)) })
    }
  }
  run((f, r) => compatible(f, r) && strong(f, r))
  run(compatible)
  for (const f of fo) if (!usedF.has(f)) units.push({ forecastEv: f, resultEv: null, matchedByDate: false })
  for (const r of ro) if (!usedR.has(r)) units.push({ forecastEv: null, resultEv: r, matchedByDate: false })
  return units
}

type Pick = { point: Point | null; ambiguous: boolean }
function pickAt(points: Point[], date: string): Pick {
  const at = points.filter(p => p.asOf === date)
  const distinct = new Map(at.map(p => [`${p.value}|${p.source}|${p.currency ?? ''}`, p]))
  if (distinct.size === 1) return { point: at[0], ambiguous: false }
  return { point: null, ambiguous: true }
}

function buildMetric(kind: MetricKind, forecasts: Forecast[], result: Result | null, forecastPeriodEnd: string | null, rowPeriodEnd: string | null): MetricView {
  const notes: string[] = []
  const points: Point[] = []
  for (const f of forecasts) {
    const value = kind === 'eps' ? f.eps : f.revenue
    if (value === null) continue
    points.push({ value, asOf: f.asOf, source: f.source, currency: f.currency, count: kind === 'eps' ? f.analysts : f.revenueAnalysts })
  }
  const dates = [...new Set(points.map(p => p.asOf))].sort()
  let first: Point | null = null, last: Point | null = null
  if (dates.length > 0) {
    const a = pickAt(points, dates[0]), b = pickAt(points, dates[dates.length - 1])
    first = a.point; last = b.point
    if (a.ambiguous || b.ambiguous) notes.push('同一日有多个不同口径的预期，不择一')
  }
  let change: MetricView['change'] = null
  if (first && last && first.asOf !== last.asOf) {
    if (first.source !== last.source || first.currency !== last.currency || first.currency === null) {
      notes.push('初次与最后预期来源或币种不同（或币种缺失），不计算变化')
    } else {
      const abs = near0(last.value - first.value)
      change = { abs, pct: pctOfForecast(abs, first.value) }
    }
  } else if (first && last && first.asOf === last.asOf) {
    notes.push('仅一次预期，无变化可比')
  }
  const rawActual = result ? (kind === 'eps' ? result.epsActual : result.revenueActual) : null
  const actual = result && rawActual !== null ? { value: rawActual, currency: result.currency, asOf: result.asOf, source: result.source } : null
  let surprise: MetricView['surprise'] = null
  if (actual && !last) {
    if (points.length === 0) notes.push('无事前预期值，不判断是否超预期')
  } else if (actual && last && result) {
    if (!actual.currency || !last.currency || actual.currency !== last.currency) {
      notes.push('实际与预期币种缺失或不一致，不比较')
    } else if (kind === 'revenue' && !(forecastPeriodEnd !== null && result.revenuePeriodEnd !== null && forecastPeriodEnd === result.revenuePeriodEnd)) {
      notes.push('营收报告期末缺失或与预期不一致，不比较')
    } else {
      const abs = near0(actual.value - last.value)
      const pct = pctOfForecast(abs, last.value)
      const flags: SurpriseFlag[] = []
      if ((last.value < 0 && actual.value > 0) || (last.value > 0 && actual.value < 0)) flags.push('sign-flip')
      if (kind === 'eps' && last.value !== 0 && Math.abs(last.value) < SMALL_EPS) flags.push('small-base')
      if (pct !== null && Math.abs(pct) > 1) flags.push('extreme')
      surprise = { abs, pct, direction: abs > 0 ? 'above' : abs < 0 ? 'below' : 'inline', flags }
      if (last.source !== actual.source) notes.push('预期与实际来源不同，统计口径可能不同')
    }
  }
  if (kind === 'revenue' && actual && result && !last && !(rowPeriodEnd !== null && result.revenuePeriodEnd === rowPeriodEnd)) {
    notes.push(`营收实际的期末${result.revenuePeriodEnd ? `（${result.revenuePeriodEnd}）` : '缺失'}与本行报告期末${rowPeriodEnd ? `（${rowPeriodEnd}）` : '未标注'}未核对一致，不确认属于本报告期`)
  }
  return { kind, first, last, change, actual, surprise, notes }
}

/** 过滤出这家公司的记录，配对、排序；未来（披露日晚于文件数据日）与历史分开 */
export function buildTrack(file: EarningsTrackFile, market: string, code: string): Tracked {
  const mine = file.events.filter(e => e.market === market && e.code === code)
  const byDate = new Map<string, EarningsEvent[]>()
  for (const e of mine) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e])
  const rows: TrackRow[] = []
  for (const [date, evs] of byDate) {
    pairUnits(evs).forEach((u, idx) => {
      const base = (u.forecastEv ?? u.resultEv) as EarningsEvent
      const valid = (u.forecastEv?.forecasts ?? []).filter(f => f.asOf < date)
      const excluded = (u.forecastEv?.forecasts.length ?? 0) - valid.length
      const rawResult = u.resultEv?.result ?? null
      const result = rawResult && rawResult.asOf >= date ? rawResult : null
      const notes: string[] = []
      if (excluded > 0) notes.push(`已排除 ${excluded} 条日期不早于披露日的预期（不属事前预期）`)
      if (rawResult && !result) notes.push('结果日期早于披露日，不采信')
      if (u.matchedByDate && result && u.forecastEv === u.resultEv) notes.push(`预期与结果按披露日 ${date} 匹配：报告期来自预期记录，结果所属期间未独立确认`)
      else if (u.matchedByDate && result) notes.push(`预期与结果按披露日 ${date} 匹配（报告期标注不完整）`)
      const period = u.forecastEv?.period ?? u.resultEv?.period ?? null
      const periodEnd = u.forecastEv?.periodEnd ?? u.resultEv?.periodEnd ?? null
      const phase: RowPhase = result ? 'reported' : date > file.asOf ? 'upcoming' : date === file.asOf ? 'pending' : 'unmatched'
      if (phase === 'pending') notes.push('披露日即数据日，尚未见结果，待核；不判断是否延后')
      if (phase === 'unmatched') notes.push('未见该披露日对应的结果，原因不明（可能改期或尚未收录），不作推断')
      rows.push({
        key: `${date}#${idx}`, date, name: base.name, period, periodEnd, phase,
        matchedByDate: u.matchedByDate && result !== null, excludedForecasts: excluded, resultIgnored: !!rawResult && !result,
        hasForecasts: valid.length > 0, hasResult: result !== null, resultSource: result?.source ?? null, resultAsOf: result?.asOf ?? null,
        eps: buildMetric('eps', valid, result, null, periodEnd),
        revenue: buildMetric('revenue', valid, result, u.forecastEv?.periodEnd ?? null, periodEnd),
        schedule: null, notes,
      })
    })
  }
  // 同财期（period 或 periodEnd 一致）出现多个披露日：不合并、不互比，只标明旧排期或另有排期
  const keyOf = new Map<string, TrackRow[]>()
  for (const r of rows) for (const k of [r.period && `p:${r.period}`, r.periodEnd && `e:${r.periodEnd}`]) if (k) keyOf.set(k, [...(keyOf.get(k) ?? []), r])
  for (const r of rows) {
    const others = new Set<TrackRow>()
    for (const k of [r.period && `p:${r.period}`, r.periodEnd && `e:${r.periodEnd}`]) if (k) for (const o of keyOf.get(k) ?? []) if (o !== r && o.date !== r.date) others.add(o)
    if (others.size === 0) continue
    const dates = [...new Set([...others].map(o => o.date))].sort()
    if (r.hasResult) {
      r.notes.push(`同财期另有披露日 ${dates.join('、')}，各日分别列示、不合并比较`)
      continue
    }
    const kind = [...others].some(o => o.hasResult) ? 'old' : 'other'
    r.schedule = { kind, dates }
    r.notes.push(kind === 'old'
      ? `旧排期：同财期在 ${dates.join('、')} 已有披露结果；本日预期不与其比较，改期原因未证实`
      : `另有排期：同财期还有披露日 ${dates.join('、')}，本日与其不合并、不互比，是否改期未证实`)
    if (r.phase === 'unmatched') r.phase = 'rescheduled'
  }
  const upcoming = rows.filter(r => r.phase === 'upcoming' || r.phase === 'pending').sort((a, b) => a.date.localeCompare(b.date))
  const history = rows.filter(r => r.phase !== 'upcoming' && r.phase !== 'pending').sort((a, b) => b.date.localeCompare(a.date))
  return { asOf: file.asOf, upcoming, history }
}

// ───────── 显示格式 ─────────

export function formatEps(v: number): string { return trimZeros(v.toFixed(Math.abs(v) < 0.1 ? 4 : 3)) }
function trimZeros(s: string): string { return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s }
/** 元原值 → 亿/万 显示 */
export function formatMoney(v: number): string {
  const a = Math.abs(v)
  if (a >= 1e8) return `${trimZeros((v / 1e8).toFixed(2))} 亿`
  if (a >= 1e4) return `${trimZeros((v / 1e4).toFixed(2))} 万`
  return trimZeros(v.toFixed(2))
}
export function formatValue(kind: MetricKind, v: number): string { return kind === 'eps' ? formatEps(v) : formatMoney(v) }
export function formatSigned(kind: MetricKind, v: number): string { return `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatValue(kind, Math.abs(v))}` }
export function formatPct(p: number | null): string { return p === null ? '—' : `${p > 0 ? '+' : p < 0 ? '−' : ''}${(Math.abs(p) * 100).toFixed(1)}%` }
