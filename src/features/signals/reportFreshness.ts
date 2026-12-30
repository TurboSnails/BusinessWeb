// 「财报后未更新」：把公司页的研究日期与最近一次已披露财报的日期放在一起比。
// 只认真正的研究 / 复核日期；没有写研究日的页面退到「研究定价日」（情景按那天的股价建立），并照实标明。
// 行情日、核验时间、财务截至日、公告日、名单纳入日都不是研究日期。缺哪一项就说未知，不推断。
import { candidateIdentity } from '../candidates/identity'
import type { EarningsCalendar } from '../earnings/model'
import { hasReported } from '../earnings/nextCompanyEvent'
import type { EarningsTrackFile } from '../research-hub/earningsTrack'
import { isCalendarDate } from '../../utils/datasetEnvelope'

export interface ResearchDate {
  date: string
  /** research = 写明的研究或复核日；pricing = 只写了定价日 */
  basis: 'research' | 'pricing'
}

const D = '(\\d{4}-\\d{2}-\\d{2})'
// 「2026-12-06按2026年第三季度报告更新」只补了财务数字，情景与评级仍是原研究日的，不算研究日期
const RESEARCH_PATTERNS = [
  `研究\\s*${D}`,                                  // 研究2026-10-07；
  `${D}\\s*(?:首次)?(?:深度)?研究`,                 // 2026-10-07 研究；2026-12-17 首次深度研究
  `${D}\\s*[^\\d；。，,（(：:]{0,10}(?:复核|增补)`,  // 2026-09-30 增补公告复核；2026-12-17 估值复核
  `财报核验\\s*${D}`,
]
/** 价格锚定 2026-09-23/24/28 收盘：多批定价取最后一天，避免把当天已知的财报误判为「之后」 */
const PRICING = new RegExp(`(?:价格(?:锚定|锚点)?|时点)\\s*${D}((?:/\\d{1,2})*)`, 'g')

function latest(dates: string[]): string | undefined {
  return dates.filter(isCalendarDate).sort().at(-1)
}

/** 从公司的口径说明（asOf）里取研究日期；行情刷新后的「行情 …；核验 …。原研究：…」同样适用 */
export function researchDateOf(asOf: string | null | undefined): ResearchDate | undefined {
  if (!asOf) return undefined
  const explicit = latest(RESEARCH_PATTERNS.flatMap(p => [...asOf.matchAll(new RegExp(p, 'g'))].map(m => m[1])))
  if (explicit) return { date: explicit, basis: 'research' }
  const pricing = latest([...asOf.matchAll(PRICING)].flatMap(([, day, more]) => [
    day, ...more.split('/').filter(Boolean).map(d => `${day.slice(0, 8)}${d.padStart(2, '0')}`),
  ]))
  return pricing ? { date: pricing, basis: 'pricing' } : undefined
}

export interface LatestReport { date: string; period: string | null }
export type ReportDateRow = [id: string, date: string, period: string | null]

/** 本机当天以前的最近披露。同日有多份来源时优先保留报告期。 */
export function reportsAsOf(rows: ReportDateRow[], today: string): Map<string, LatestReport> {
  const out = new Map<string, LatestReport>()
  for (const [id, date, period] of rows) {
    if (date > today) continue
    const old = out.get(id)
    if (!old || date > old.date || (date === old.date && !old.period && period)) out.set(id, { date, period })
  }
  return out
}

/**
 * 每家公司最近一次已披露财报：财报追踪里有结果的事件，加上财报日历的历史披露、窗口外最近披露（持仓公司）
 * 和官方披露日（港股、A 股全部，美股只补缺的）。
 * 键为证券身份（us / ndx / adr 同一只美股算同一家）。只有预期、没有结果的排期不算已披露。
 */
export function latestReports(track: EarningsTrackFile | null, calendar: EarningsCalendar | null, today: string): Map<string, LatestReport> {
  return reportsAsOf(reportDateRows(track, calendar), today)
}

/** 构建列表索引和读取完整文件共用这套披露判断，不在构建机上截断日期。 */
export function reportDateRows(track: EarningsTrackFile | null, calendar: EarningsCalendar | null): ReportDateRow[] {
  const out: ReportDateRow[] = []
  const add = (item: { market: string; code: string }, date: string, period: string | null): void => {
    if (isCalendarDate(date)) out.push([candidateIdentity(item), date, period])
  }
  for (const e of track?.events ?? []) {
    const r = e.result
    if (r && r.asOf >= e.date && (r.epsActual !== null || r.revenueActual !== null)) add(e, e.date, e.period)
  }
  for (const item of calendar?.items ?? []) {
    if (hasReported(item)) add(item, item.appoint?.actual || item.date, item.period)
    for (const h of item.history ?? []) if (h.epsActual !== null) add(item, h.date, null)
  }
  for (const d of calendar?.disclosed ?? []) add(d, d.date, null)
  for (const market of ['hk', 'cn', 'us'] as const) for (const [code, date] of Object.entries(calendar?.officialReports?.[market] ?? {})) add({ market, code }, date, null)
  return out
}

export type ReportFreshness =
  /** 最近财报晚于研究日（也晚于专题笔记） */
  | { kind: 'stale'; research: ResearchDate; report: LatestReport; noteDate?: string }
  /** 原研究早于财报，但评级 / 情景已按财报后的专题笔记更新 */
  | { kind: 'note'; research?: ResearchDate; report: LatestReport; noteDate: string }
  | { kind: 'current'; research?: ResearchDate; report: LatestReport; noteDate?: string }
  | { kind: 'unknown'; research?: ResearchDate; report?: LatestReport; noteDate?: string }

/** @param noteDate 专题笔记给了本页评级时的笔记日期 */
export function reportFreshness(input: { research?: ResearchDate; report?: LatestReport; noteDate?: string }): ReportFreshness {
  const { research, report, noteDate } = input
  if (!report || (!research && !noteDate)) return { ...input, kind: 'unknown' }
  if (research && research.date >= report.date) return { kind: 'current', research, report, noteDate }
  if (noteDate && noteDate >= report.date) return { kind: 'note', research, report, noteDate }
  if (!research) return { ...input, kind: 'unknown' }
  return { kind: 'stale', research, report, noteDate }
}

/**
 * 某一套研究结论早于最近财报时的原因；没过期、或财报日 / 研究日未知时返回 undefined（维持原有行为）。
 * @param noteDate 这套数来自专题笔记时传笔记日期；不传则按原研究日期
 */
export function outdatedReason(f: ReportFreshness, noteDate?: string): string | undefined {
  if (f.kind !== 'stale' && f.kind !== 'note') return undefined
  const date = noteDate ?? f.research?.date
  if (!date || date >= f.report.date) return undefined
  const label = noteDate ? '笔记日' : f.research?.basis === 'pricing' ? '研究定价日' : '研究日'
  return `研究早于最近财报（财报日 ${f.report.date} / ${label} ${date}），更新前仅供参考`
}

export const STALE_LABEL = '财报后未更新'
export const researchDateText = (r: ResearchDate | undefined): string =>
  !r ? '研究日未知' : r.basis === 'research' ? `研究日 ${r.date}` : `研究定价日 ${r.date}`
