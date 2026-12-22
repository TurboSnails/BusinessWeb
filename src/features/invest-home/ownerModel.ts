// 每日页的作者模拟组合：持仓、盈亏与占比沿用「我的持仓」的计算，这里只按仓位汇总并整理成待核对事项。
import { dayDiff, nyClock } from '../combined-strategy/qqqRisk'
import { MID_MONTH_NOTE, monthEndHeadline, OFFSET_TITLE, type MonthEnd } from '../invest-desk/decisionMonthEnd'
import { latestReport } from '../investment-plan/components/OwnerBooksSectionReport'
import { TIER_TARGET_PCT } from '../investment-plan/ownerKelly'
import type { OwnerMarks } from '../investment-plan/ownerMarks'
import { OWNER_LINES, OWNER_SLOTS, ownerPlanDocument } from '../investment-plan/ownerPortfolio'
import { sumProfit, withProfit, type ProfitRow } from '../investment-plan/ownerProfit'
import { daysUntil, type OwnerValuationFile } from '../investment-plan/ownerValuation'
import { buildHoldingRows, computeTracking, trackInputs } from '../investment-plan/tracking'
import type { EarningsTrackFile } from '../research-hub/earningsTrack'
import type { Task } from './dailyHero'

/** 单个仓位上限（%）：与加仓前检查清单同一条，即第一档目标 */
export const SEAT_CAP_PCT = TIER_TARGET_PCT[1]
/** 超上限的容差（百分点），与仓位控制一致 */
const CAP_TOLERANCE = 0.05
/** 偏离目标多少个百分点算要复核，与持仓表的提示线一致 */
const DRIFT_ALERT = 1.5
/** 报价或财报日历距今超过这么多自然日就不下结论 */
const STALE_DAYS = 5
export const EARNINGS_WINDOW = 14
/** 披露后这么多天内列为待核对 */
const REVIEW_DAYS = 7

export type Seat = { label: string; codes: string[]; target: number; actual: number; drift: number }
export type OwnerBook = {
  status: 'loading' | 'missing' | 'stale' | 'ready'
  label: string
  daily: ReturnType<typeof sumProfit>
  cumulative: ReturnType<typeof sumProfit>
  /** 按偏离绝对值从大到小；行情缺失时为空 */
  seats: Seat[]
  over: Seat[]
}

function seatsOf(holdings: ProfitRow[]): Seat[] {
  return OWNER_SLOTS.flatMap(slot => {
    const codes = slot.lines.map(l => l.code)
    const rows = holdings.filter(row => row.code && codes.includes(row.code))
    if (rows.length !== codes.length || rows.some(row => row.weight === null)) return []
    const actual = Number((rows.reduce((sum, row) => sum + row.weight!, 0) * 100).toFixed(2))
    return [{ label: slot.label, codes, target: slot.target, actual, drift: Number((actual - slot.target).toFixed(2)) }]
  }).sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift))
}

/** 超过单仓上限的仓位，顶部卡片如实列出 */
export const overCap = (seats: Seat[]) => seats.filter(seat => seat.actual > SEAT_CAP_PCT + CAP_TOLERANCE)

export function ownerBook(marks: OwnerMarks | undefined, now = new Date()): OwnerBook {
  const none = { daily: null, cumulative: null, seats: [], over: [] }
  if (!marks) return { ...none, status: 'missing', label: '' }
  if (!marks.hasMark) return { ...none, status: marks.label.startsWith('正在读取') ? 'loading' : 'missing', label: marks.label }
  const { research } = ownerPlanDocument()
  const { positions, cashUsd } = trackInputs(research)
  const holdings = buildHoldingRows(research, computeTracking({ positions, cashUsd, book: marks.book, opening: marks.opening }))
    .map(row => withProfit(row, marks))
  const seats = seatsOf(holdings)
  return {
    status: dayDiff(marks.asOf.slice(0, 10), nyClock(now).date) > STALE_DAYS ? 'stale' : 'ready', label: marks.label,
    daily: sumProfit(holdings, 'daily'), cumulative: sumProfit(holdings, 'cumulative'),
    seats, over: overCap(seats),
  }
}

export type Report = { code: string; name: string; date: string; days: number; estimate: boolean }
export type Calendar = { status: 'loading' | 'missing' } | { status: 'ready'; soon: Report[]; next: Report | null; unknown: string[] }

/** 未来 14 天（含今天）有财报的持仓；日期没公布的单独列出，不当成没有 */
export function ownerCalendar(file: OwnerValuationFile | null | undefined, today: string): Calendar {
  if (file === undefined) return { status: 'loading' }
  if (!file || Math.abs(daysUntil(file.asOf, today)) > STALE_DAYS) return { status: 'missing' }
  const reports: Report[] = []
  const unknown: string[] = []
  for (const { code, name, kind } of OWNER_LINES) {
    if (kind) continue
    const item = file.items[code]
    const days = item?.nextEarnings ? daysUntil(item.nextEarnings, today) : -1
    if (days < 0) unknown.push(code)
    else reports.push({ code, name, date: item.nextEarnings!, days, estimate: item.nextEarningsEstimate !== false })
  }
  reports.sort((a, b) => a.days - b.days)
  return { status: 'ready', soon: reports.filter(r => r.days <= EARNINGS_WINDOW), next: reports[0] ?? null, unknown }
}

/** 最近 14 天内已披露、要对照证伪条件的持仓 */
export function recentReports(file: EarningsTrackFile | null | undefined, today: string): Report[] {
  if (!file) return []
  return OWNER_LINES.flatMap(({ code, name, kind }) => {
    const report = kind ? null : latestReport(file, code)
    const days = report ? daysUntil(today, report.date) : -1
    return report && days >= 0 && days <= EARNINGS_WINDOW ? [{ code, name, date: report.date, days, estimate: false }] : []
  }).sort((a, b) => a.days - b.days)
}

export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2)
export const driftText = (seat: Seat) => `${seat.actual.toFixed(2)}% / 目标 ${seat.target}%，偏离 ${signed(seat.drift)} 个百分点`

export function ownerTasks({ book, calendar, reports, monthEnd, cap = 100, trackFailed = false, noPlan = false }: {
  book: OwnerBook; calendar: Calendar; reports: Report[]; monthEnd: MonthEnd | null; cap?: number
  /** 已披露财报读取失败 */
  trackFailed?: boolean
  /** 正式档位缺失或过期 */
  noPlan?: boolean
}): Task[] {
  const seats = '/invest/my-plan#ip-holdings-title'
  const basis = '/invest/my-plan#ip-owner-books-title'
  const tasks: Task[] = []
  if (monthEnd?.status === 'change') tasks.push({
    title: monthEndHeadline(monthEnd, cap), note: `截至 ${monthEnd.asOf} 收盘：${monthEnd.condition}${MID_MONTH_NOTE}`, to: '/invest/strategy', tone: 'watch', kind: 'month-end',
  })
  if (monthEnd?.status === 'steady' && monthEnd.offset) tasks.push({
    title: OFFSET_TITLE, note: `截至 ${monthEnd.asOf} 收盘：${monthEnd.offset}`, to: '/invest/strategy', tone: 'info', kind: 'offset',
  })
  // 正式档位本身缺失时只列下面那一条
  if (monthEnd?.status === 'unknown' && !noPlan) tasks.push({
    title: '月底换档读数待补充', note: `${monthEnd.reason}，暂不判断月底是否换档。`, to: '/invest/strategy', tone: 'unknown', kind: 'month-gap',
  })
  if (noPlan) tasks.push({ title: '美股正式档位待核对', note: '档位缺失或过期，暂不给目标比例。', to: '/invest/strategy', tone: 'unknown', kind: 'no-plan' })
  if (book.status === 'missing') tasks.push({ title: '模拟组合行情缺失', note: '暂不判断盈亏和仓位偏离。', to: seats, tone: 'unknown' })
  if (book.status === 'stale') tasks.push({ title: '模拟组合行情已过期', note: book.label + '，仅供回看。', to: seats, tone: 'unknown' })
  if (book.status === 'ready') {
    // 第一档目标就是上限，价格稍涨便会超过：偏离没到提示线的只作关注，不算待复核
    const list = (rows: Seat[]) => rows.map(s => `${s.label} ${s.actual.toFixed(2)}%（${s.codes.join('、')}）`).join('、')
    const breached = book.over.filter(s => s.drift >= DRIFT_ALERT)
    const slight = book.over.filter(s => s.drift < DRIFT_ALERT)
    if (breached.length) tasks.push({
      title: `模拟组合 · ${breached.length} 个仓位超过 ${SEAT_CAP_PCT}% 上限`, note: list(breached), to: seats, tone: 'watch',
    })
    if (slight.length) tasks.push({
      title: `模拟组合 · ${slight.length === 1 ? slight[0].label : `${slight.length} 个仓位`}略高于 ${SEAT_CAP_PCT}% 上限`,
      note: `${slight.length === 1 ? `现为 ${slight[0].actual.toFixed(2)}%（${slight[0].codes.join('、')}）` : list(slight)}，属价格波动，加仓前先核对。`, to: seats, tone: 'info',
    })
    const drifted = book.seats.filter(s => Math.abs(s.drift) >= DRIFT_ALERT && !book.over.includes(s))
    if (drifted.length) tasks.push({
      title: `模拟组合 · ${drifted.length} 个仓位偏离目标较多`, note: `${drifted[0].label} ${driftText(drifted[0])}`, to: seats, tone: 'watch',
    })
  }
  const due = reports.filter(r => r.days <= REVIEW_DAYS)
  if (reports.length) tasks.push({
    title: `财报后核对 · ${reports.length} 家`, note: `${reports.map(r => `${r.name} ${r.date}`).join('、')} 已披露，对照「什么情况说明我错了」。`, to: basis, tone: due.length ? 'watch' : 'info',
  })
  if (trackFailed) tasks.push({ title: '已披露财报读取失败', note: '暂时无法列出要核对的持仓财报。', to: basis, tone: 'unknown' })
  if (calendar.status === 'missing') tasks.push({ title: '持仓财报日历缺失', note: '暂时无法列出未来 14 天财报。', to: basis, tone: 'unknown' })
  if (calendar.status === 'ready' && calendar.soon.length) tasks.push({
    title: `未来 14 天财报 · ${calendar.soon.length} 只持仓`, note: calendar.soon.map(r => `${r.name} ${r.date}`).join('、'), to: basis, tone: 'info', kind: 'calendar',
  })
  return tasks
}
