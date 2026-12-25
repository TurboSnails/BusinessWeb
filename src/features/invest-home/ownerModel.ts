import { monthDay } from '../../utils/monthDay'
// 每日页的作者模拟组合：持仓、盈亏与占比沿用「我的持仓」的计算，这里只按仓位汇总并整理成待核对事项。
import { dayDiff, nyClock } from '../combined-strategy/qqqRisk'
import { MID_MONTH_NOTE, monthEndHeadline, OFFSET_TITLE, type MonthEnd } from '../invest-desk/decisionMonthEnd'
import { comoveOver } from '../investment-plan/comove'
import { latestReport } from '../investment-plan/components/OwnerBooksSectionReport'
import { SEAT_CAP_PCT, exceedsSeatCap } from '../investment-plan/ownerKelly'
import type { OwnerMarks } from '../investment-plan/ownerMarks'
import { OWNER_LINES, OWNER_SLOTS, ownerPlanDocument } from '../investment-plan/ownerPortfolio'
import { sumProfit, withProfit, type ProfitRow } from '../investment-plan/ownerProfit'
import { exitMissing, OWNER_THESES } from '../investment-plan/ownerTheses'
import { daysUntil, type OwnerValuationFile } from '../investment-plan/ownerValuation'
import { THESIS_CHECKS_AS_OF, thesisConcerns } from '../investment-plan/thesisChecks'
import { buildHoldingRows, computeTracking, trackInputs } from '../investment-plan/tracking'
import type { EarningsTrackFile } from '../research-hub/earningsTrack'
import { DOMESTIC_TABLE, type Purchase } from '../investment-plan/domesticProgress'
import { ASSET_CAP_PCT } from '../plan/decisionLines'
import { PREMIUM_LINE, OLD_PREMIUM, premiumState, premiumDate, domesticAmounts, wan, type PremiumReading } from '../investment-plan/ownerPlanDomestic'
import type { DailyRules, Task } from './dailyHero'

/** 偏离目标多少个百分点算要复核，与持仓表的提示线一致 */
const DRIFT_ALERT = 1.5
/** 报价或财报日历距今超过这么多自然日就不下结论 */
const STALE_DAYS = 5
export const EARNINGS_WINDOW = 14
/** 披露后这么多天内列为待核对 */
const REVIEW_DAYS = 7
/** 正式换档后提示多少个自然日 */
const TIER_NOTICE_DAYS = 10

export type Seat = { label: string; codes: string[]; target: number; actual: number; drift: number }
export type OwnerBook = {
  status: 'loading' | 'missing' | 'stale' | 'ready'
  label: string
  daily: ReturnType<typeof sumProfit>
  cumulative: ReturnType<typeof sumProfit>
  /** 按偏离绝对值从大到小；行情缺失时为空 */
  seats: Seat[]
  over: Seat[]
  /** 建仓以来记了几个交易日；满一年后不再提示 */
  days?: number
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
export const overCap = (seats: Seat[]) => seats.filter(seat => exceedsSeatCap(seat.actual))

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
    seats, over: overCap(seats), days: new Set(marks.book.SPY?.dates).size,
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

const BOOKS = '/invest/my-plan#ip-owner-books-title'

/** 先不加仓的持仓合成一条：认错条件碰到、说不清或刚写成数字还没对过的，加上没写退出办法的波段；说法相同的并在一起 */
export function holdOffTask(): Task | null {
  const concerns = thesisConcerns()
  const noExit = OWNER_LINES.filter(l => exitMissing(OWNER_THESES[l.code]))
  const count = concerns.length + noExit.length
  if (!count) return null
  const of = (kind: (typeof concerns)[number]['kind']) => concerns.filter(c => c.kind === kind)
  const when = (due: string | null) => (due ? `${monthDay(due)}的财报` : '下次财报')
  const names = (rows: { name: string }[]) => rows.map(r => r.name).join('、')
  const hit = of('hit')
  const unclear = of('unclear')
  const pending = of('pending')
  const soonest = pending.filter(c => c.due).sort((a, b) => a.due!.localeCompare(b.due!))[0]
  // 首页只说大类，每家的具体数字点进去看
  const lines = [
    ...hit.map(c => `${c.name}：已经碰到认错条件「${c.item}」，按规矩先减一半，再复核`),
    ...of('hit-new').map(c => `${c.name}：${c.item}。${when(c.due)}还是这样，就先减一半`),
    ...(unclear.length ? [`${names(unclear)}：最近的数字说不清算不算出错`] : []),
    ...(pending.length ? [`${count > pending.length ? '其余 ' : ''}${pending.length} 只都没碰到认错条件，等下次财报对过再加${soonest?.due ? `，最早${soonest.name} ${monthDay(soonest.due)}` : ''}`] : []),
    ...(noExit.length ? [`${names(noExit)}：还没写退出价和到期日`] : []),
  ]
  const scheduled = of('hit-new')
  const summary = [
    ...hit.map(c => `${c.name}已触发减仓，先减一半。`),
    ...scheduled.map(c => `${c.name}：${c.due ? monthDay(c.due) + '看财报' : '等下次财报'}。`),
    ...(pending.length + unclear.length ? [`${hit.length || scheduled.length ? '其余 ' : ''}${pending.length + unclear.length} 只等各自下次财报，今天不用卖。`] : []),
    ...(noExit.length ? [`${names(noExit)}：先定好什么时候卖。`] : []),
  ]
  return {
    title: hit.length ? `${names(hit)}先减一半` : `先不加仓 · ${count} 只持仓`,
    note: summary.join('\n'),
    details: [...lines.map(line => line + '。'), `${monthDay(THESIS_CHECKS_AS_OF)}核对财报时，${hit.length ? '其他的不用卖。' : '都不用卖。'}公司突然出大事，先别加仓，看公告再说。每只个股最多占全部资产的 ${ASSET_CAP_PCT}%。`],
    kind: hit.length ? 'reduce' : undefined,
    to: BOOKS, tone: hit.length ? 'watch' : 'info',
  }
}

/** 到期前多少个自然日开始提醒 */
const EXIT_NOTICE_DAYS = 7
/** 波段到价或到期：只认收盘价，盘中跌破不算；建仓后任何一天收盘跌破都算数 */
export function swingExitTasks(marks: OwnerMarks | undefined, day: string): Task[] {
  return OWNER_LINES.flatMap(({ code, name }): Task[] => {
    const exit = OWNER_THESES[code]?.exit
    if (!exit) return []
    const task = (title: string, note: string, tone: Task['tone']): Task[] => [{ title: `模拟组合 · ${title}`, note, to: BOOKS, tone }]
    const series = marks?.hasMark ? marks.book[code] : undefined
    const intraday = !!marks && marks.asOf.length > 10 && marks.asOf.slice(11) < '16:00:00'
    const closes = series ? series.dates.map((date, i) => ({ date, close: series.adjClose[i] })).slice(0, intraday ? -1 : undefined) : []
    const broken = closes.find(c => c.close < exit.stop)
    if (broken) return task(`${name}跌到退出价，该卖了`, `${broken.date} 收盘 ${broken.close.toFixed(2)} 美元，低于定好的 ${exit.stop} 美元。`, 'watch')
    const left = daysUntil(exit.due, day)
    if (left <= 0) return task(`${name}到期，该卖了`, `定好 ${exit.due} 收盘卖出，不管涨跌。`, 'watch')
    return left <= EXIT_NOTICE_DAYS ? task(`${name}还有 ${left} 天到期`, `定好 ${exit.due} 收盘卖出，不管涨跌。`, 'info') : []
  })
}

/** 方案里八成的钱在等标普基金变便宜：降到溢价线以内就提醒，旧价提示等更新 */
export function premiumTask(list: readonly PremiumReading[], now: Date): Task | null {
  const { pick, old, reference } = premiumState(list, now)
  if (old && reference) return { title: OLD_PREMIUM, note: '标普基金。' + premiumDate(reference), to: DOMESTIC_TABLE, tone: 'unknown' }
  if (!pick || pick.premium > PREMIUM_LINE) return null
  return {
    title: '标普 500 基金不贵了，可以按方案买', to: DOMESTIC_TABLE, tone: 'watch',
    note: `${premiumDate(pick)}${pick.name}（${pick.code}）比净值贵 ${(pick.premium * 100).toFixed(1)}%。`,
  }
}

export type MonthlyShares = { previous: number; current: number }
export function tierAction(bought: readonly Purchase[], capital: number | null, shares: MonthlyShares | null) {
  if (!bought.includes('refill')) return '按月那份标普还没买，没有东西要卖。'
  if (!capital || !shares) return '按新比例调。'
  const from = domesticAmounts(shares.previous, capital).refillStock
  const to = domesticAmounts(shares.current, capital).refillStock
  if (from === to) return `按月那份标普仍是 ${wan(to)}。`
  return `按月那份标普从 ${wan(from)}调到 ${wan(to)}。`
}

/** 标普或纳指跌超过 10% 时加在最后一条 */
export const BIG_DROP_TASK: Task = { title: '跌得多，也照规则来', note: '不借钱、不提前补，等每月定档。', to: '/invest/strategy', tone: 'info' }

export function ownerTasks({ book, calendar, reports, monthEnd, cap = 100, trackFailed = false, noPlan = false, plan = null, day, holdOff = null, exits = [], premium = null, bought = [], capital = null, shares = null }: {
  bought?: readonly Purchase[]; capital?: number | null; shares?: MonthlyShares | null
  book: OwnerBook; calendar: Calendar; reports: Report[]; monthEnd: MonthEnd | null; cap?: number
  /** 已披露财报读取失败 */
  trackFailed?: boolean
  /** 正式档位缺失或过期 */
  noPlan?: boolean
  /** 当前正式档位与今天的日期，用来提示刚换过档 */
  plan?: DailyRules['plan']; day?: string
  /** holdOffTask() 的结果 */
  holdOff?: Task | null
  /** swingExitTasks() 的结果 */
  exits?: Task[]
  /** premiumTask() 的结果 */
  premium?: Task | null
}): Task[] {
  const seats = '/invest/my-plan#ip-holdings-title'
  const basis = BOOKS
  const tasks: Task[] = [...exits, ...(premium ? [premium] : [])]
  if (monthEnd?.status === 'change') tasks.push({
    title: monthEndHeadline(monthEnd, cap), note: `截至 ${monthEnd.asOf} 收盘：${monthEnd.condition}${MID_MONTH_NOTE}`, to: '/invest/strategy', tone: 'info', kind: 'month-end',
  })
  if (monthEnd?.status === 'steady' && monthEnd.offset) tasks.push({
    title: OFFSET_TITLE, note: `截至 ${monthEnd.asOf} 收盘：${monthEnd.offset}`, to: '/invest/strategy', tone: 'info', kind: 'offset',
  })
  // 真正要动手的是定档以后：换过档就提示几天，否则月底一过这件事就从页面上消失了
  if (plan && day && !plan.unchanged && plan.previous !== null && daysUntil(day, plan.date) <= TIER_NOTICE_DAYS) tasks.push({
    title: `计划里的股票比例已从 ${plan.previous}% 改为 ${plan.target}%`, note: `${plan.date} 正式定档。${tierAction(bought, capital, shares)}`,
    to: DOMESTIC_TABLE, tone: bought.includes('refill') ? 'watch' : 'info', kind: 'tier-change',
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
    const together = comoveOver(book.seats)
    if (together) tasks.push({
      title: `${together.label}合计约 ${Math.round(together.total)}%，先不再加`, note: `这两类会一起跌，合计超过 ${together.limit}% 就不再加，不用因此卖出。`, to: '/invest/my-plan#ip-themes-title', tone: 'info',
    })
  }
  if (holdOff) tasks.push(holdOff)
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
