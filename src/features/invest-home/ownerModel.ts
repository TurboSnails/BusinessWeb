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
import { allowSimulation, reviewMessage, type ForwardEvidence } from '../strategy-guide/forwardEvidence'
import { bondAdvice, currentBondWindow } from '../cbond-guide/decision'
import { beijingDate, beijingTime, covered, GUIDE_CLOSE, guideState, modelHoldings, nextBuyDay, urgentAlerts, urgentName } from '../cbond-guide/model'
import type { Alerts, BondAlert, Forward } from '../cbond-guide/types'
import { broadAction, broadExecution, broadWhen, currentBroadReading, type BroadItem } from '../investment-plan/broadSignals'
import type { MonthlyShares } from '../investment-plan/components/refillReading'
import { DOMESTIC_TABLE, PURCHASES, type Purchase } from '../investment-plan/domesticProgress'
import { ASSET_CAP_PCT } from '../plan/decisionLines'
import { CBOND_LOT, DOMESTIC_CAPITAL, FALLBACK, FALLBACK_REVIEW_NOTE, cautiousShare, domesticAmounts, holdQuote, limitText,
  longHoldProgress, premiumDate, premiumState, sharesReadyDay, wan, withinPremium, type HoldProgress, type PremiumReading } from '../investment-plan/ownerPlanDomestic'
import { NOT_STARTED, type DailyRules, type Task } from './dailyHero'

/** 偏离目标多少个百分点算要复核，与持仓表的提示线一致 */
const DRIFT_ALERT = 1.5
/** 报价或财报日历距今超过这么多自然日就不下结论 */
const STALE_DAYS = 5
export const EARNINGS_WINDOW = 14
/** 披露后这么多天内列为待核对 */
const REVIEW_DAYS = 7
/** 正式定档后提示多少个自然日；要调多少钱要等下月第一个美股交易日之后才算得出来，所以留够两周 */
const TIER_NOTICE_DAYS = 14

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
    source: 'simulation',
    title: hit.length ? `${names(hit)}先减一半` : `作者模拟组合 · ${count} 只先不加仓`,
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
    const task = (title: string, note: string, tone: Task['tone']): Task[] => [{ source: 'simulation', title: `模拟组合 · ${title}`, note, to: BOOKS, tone }]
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

export function remainingHoldParts(bought: boolean, progress?: HoldProgress) {
  if (bought || (progress && progress.state !== 'waiting' && progress.state !== 'eligible')) return 0
  return progress?.remaining ?? FALLBACK.parts
}

/** 低溢价时提醒核对尚可买入的长期份额；按月份额只作独立模拟。 */
export function premiumTask(list: readonly PremiumReading[], now: Date, { careful = null, capital = null, holdBought = false, holdProgress, monthlySimulation = false }: {
  careful?: ReturnType<typeof cautiousShare>; capital?: number | null; holdBought?: boolean; holdProgress?: HoldProgress; monthlySimulation?: boolean
} = {}): Task | null {
  const day = beijingDate(now)
  const progress = holdProgress ?? longHoldProgress(day, holdBought, capital ?? DOMESTIC_CAPITAL, [])
  const remaining = remainingHoldParts(holdBought, progress)
  if (!remaining && !monthlySimulation) return null
  const { pick, old, reference } = premiumState(list, now)
  if (old && reference) return { title: '标普基金的价格旧了，等更新', note: '等最新报价再核对。' + premiumDate(reference), to: DOMESTIC_TABLE, tone: 'unknown' }
  const quote = remaining ? holdQuote(pick, day, progress) : null
  if (pick && quote === 'installment') return {
    title: '标普 500 基金 · 核对本月分批条件', to: DOMESTIC_TABLE, tone: 'info',
    note: [FALLBACK_REVIEW_NOTE, `${pick.name}（${pick.code}）比净值贵 ${(pick.premium * 100).toFixed(1)}%。`,
      `确认可以继续且本月还未成交时，最多分配长期那份的 ${FALLBACK.parts} 分之一${capital ? `，约 ${wan(domesticAmounts(1, capital).hold / FALLBACK.parts)}` : ''}。`,
      limitText(pick, FALLBACK.line), premiumDate(pick)].filter(Boolean).join('\n'),
  }
  if (!pick || !withinPremium(pick.premium) || (quote !== 'regular' && !monthlySimulation)) return null
  const monthly = monthlySimulation && (careful
    ? `按月那份只作模拟：月底可能降档，可试算较低的 ${Math.round(careful.share * 100)}%${capital ? `，约 ${wan(domesticAmounts(careful.share, capital).refillStock)}` : ''}。${careful.ready}核对正式档位。`
    : '按月那份只作模拟核对。')
  const regular = quote === 'regular'
  const partial = regular && remaining < FALLBACK.parts
  return {
    title: partial ? '标普 500 基金不贵了，核对长期余下份额'
      : regular ? '标普 500 基金不贵了，可以买长期那份' : '标普 500 基金溢价已到模拟核对范围',
    to: DOMESTIC_TABLE, tone: regular ? 'watch' : 'info',
    note: [`${pick.name}（${pick.code}）比净值贵 ${(pick.premium * 100).toFixed(1)}%。`,
      partial && `长期那份只核对余下 ${remaining} 份${capital ? `，约 ${wan(domesticAmounts(1, capital).hold * remaining / FALLBACK.parts)}` : ''}。`,
      regular && limitText(pick), monthly, premiumDate(pick)].filter(Boolean).join('\n'),
  }
}

export function tierAction(bought: readonly Purchase[], capital: number | null, shares: MonthlyShares | null, officialDay: string) {
  if (!bought.includes('refill')) return '每月调一次的那份标普还没买，没有东西要卖。'
  if (!shares) return `按月那份暂停调整，${monthDay(sharesReadyDay(officialDay))}前后可复核本月配置及前推证据。`
  if (shares.previous === shares.current) return '按月那份的模拟比例不变。'
  if (!capital) return `按月那份仅作模拟：标普比例从 ${Math.round(shares.previous * 100)}% 变为 ${Math.round(shares.current * 100)}%。`
  const from = domesticAmounts(shares.previous, capital).refillStock
  const to = domesticAmounts(shares.current, capital).refillStock
  return `按月那份仅作模拟：标普从 ${wan(from)}变为 ${wan(to)}，相差约 ${wan(Math.abs(to - from))}。`
}

/** 货币基金和红利低波不用等信号：还差哪样、最近哪天能买 */
export function startDay(bought: readonly Purchase[], now: Date) {
  const left = (['cash', 'lowvol'] as const).filter(id => !bought.includes(id))
  const day = nextBuyDay(now)
  return left.length && day ? { left, day } : null
}
export function startTask(bought: readonly Purchase[], now: Date, started = bought.length > 0): Task | null {
  const start = startDay(bought, now)
  if (!start) return null
  const { left, day } = start
  const today = day === beijingDate(now)
  return {
    title: `${started ? '' : NOT_STARTED}${today ? '今天' : monthDay(day)}可以先买${left.map(id => PURCHASES[id]).join('和')}`,
    note: '不用等信号，也不用等月底结果。买多少看金额表。', to: DOMESTIC_TABLE, tone: 'info', kind: today ? 'start-now' : 'start',
  }
}

const CBOND_PAGE = '/invest/cbond-double-low-guide'

function bondNoticeDeadline(alert: BondAlert, now: Date): string | null {
  const { kind, lastTradeDate, lastConvertDate, dateSource } = alert
  if (kind === 'maturity') return null
  const trade = dateSource !== 'rule' && lastTradeDate && covered(lastTradeDate) ? lastTradeDate : null
  const convert = kind === 'redeem' && dateSource !== 'rule' && lastConvertDate && covered(lastConvertDate) ? lastConvertDate : null
  const tradePassed = trade !== null && now.getTime() >= beijingTime(trade, GUIDE_CLOSE)
  const convertPassed = convert !== null && now.getTime() >= beijingTime(convert, GUIDE_CLOSE)
  if (tradePassed && (kind !== 'redeem' || convertPassed)) return null
  const trading = tradePassed ? '交易已截止' : trade ? `最后交易日是 ${monthDay(trade)}` : '最后交易日待确认'
  if (kind !== 'redeem') return trading
  const conversion = convertPassed ? '转股已截止' : convert ? `最后转股日是 ${monthDay(convert)}（北京时间 ${GUIDE_CLOSE} 截止）` : '最后转股日待确认'
  return `${trading}，${conversion}`
}

/** 规则②：月末提醒核对换仓，平时提醒核对模拟名单内的公告。 */
export function cbondTasks({ bought, started, capital, now, forward, alerts, market, review }: {
  bought: readonly Purchase[]; started: boolean; capital: number | null; now: Date; forward?: Forward | null; alerts?: Alerts | null; market?: unknown; review?: ForwardEvidence
}): Task[] {
  const mine = bought.includes('cbond')
  const tasks: Task[] = []
  const urgent = mine && alerts && forward ? urgentAlerts(alerts, modelHoldings(forward).bonds).flatMap(([code, alert]) => {
    const deadline = bondNoticeDeadline(alert, now)
    return deadline ? [{ name: alert.name, note: `${alert.name}（${code}）${urgentName(alert)}，${deadline}` }] : []
  }) : []
  const window = currentBondWindow(now)
  const verifiedList = !!review && review.state !== 'checking' && review.state !== 'invalid'
  if (urgent.length && verifiedList) tasks.push({
    title: `可转债有公告：${urgent.map(a => a.name).join('、')}`, to: CBOND_PAGE, tone: 'watch',
    note: `模拟名单中，${urgent.map(a => a.note).join('。')}。若券商账户仍持有相关可转债，请查看公告，并向券商确认可办理的事项及截止时间。`,
  })
  if (urgent.length && !verifiedList && !window) tasks.push({
    title: '核对已有可转债的公告', to: CBOND_PAGE, tone: 'watch',
    note: '请按券商账户实际持仓核对强赎、信用风险和办理截止时间。',
  })
  if (window) {
    const rankingReady = allowSimulation(review) && !!guideState(forward ?? null, now).pending
    if (mine) {
      const comparison = rankingReady ? '新名单只作模拟比较。' : allowSimulation(review)
        ? '本期新名单待核实，暂停按名单换仓。' : reviewMessage(review) + '。暂停按名单换仓。'
      tasks.push({
        title: '核对已有可转债的公告',
        note: '在券商核对实际持仓的强赎与信用风险。' + comparison,
        to: CBOND_PAGE, tone: 'watch',
      })
    }
    else if (started && capital && domesticAmounts(1, capital).cbondEach >= CBOND_LOT) {
      const entry = bondAdvice(market, now, review)
      const waitingList = entry.state === '模拟' && !rankingReady
      tasks.push({
        title: waitingList ? '可转债：本期名单待核实' : entry.state === '模拟' ? '可转债：模拟核对估值和新名单' : entry.state === '暂缓' ? '可转债：暂缓新开仓'
          : entry.latest ? '可转债：前推待核对' : '可转债：估值待更新',
        note: `${waitingList ? '本期名单待核实。核实后：' : ''}${entry.action}名单核对时间为 ${monthDay(window.start)}至 ${monthDay(window.end)}收盘。`,
        to: CBOND_PAGE, tone: waitingList || entry.state === '待更新' ? 'unknown' : 'info',
      })
    }
  }
  return tasks
}

/** 规则④：拿着的该卖就提醒；开始按方案买的人，出现买入信号也提醒 */
export function broadTasks({ file: raw, held, started, capital, now, issue, simulationOnly = false }: {
  /** undefined 还在读，null 读不到 */
  file: unknown; held: readonly string[]; started: boolean; capital: number | null; now: Date; issue?: string | null; simulationOnly?: boolean
}): Task[] {
  if (!held.length && !started) return []
  const task = (title: string, note: string, tone: Task['tone'] = 'watch'): Task => ({ title, note, to: '/invest/my-rules#rule-broad', tone })
  if (issue) return [task('暂停引用四宽基择时信号', issue + '。' + (held.length ? '请按本机计划核对已有持仓。' : ''), 'unknown')]
  if (raw === undefined) return []
  const file = currentBroadReading(raw, now)
  if (!file) return held.length ? [task('A 股基金的信号待更新', '拿着的先不动，等新信号。', 'unknown')] : []
  const names = (list: BroadItem[]) => list.map(i => i.index).join('、')
  const each = !simulationOnly && capital ? domesticAmounts(1, capital).broadEach : null
  const sells = file.items.filter(i => broadAction(i, held.includes(i.code), now) === 'sell')
  const buys = file.items.filter(i => broadAction(i, held.includes(i.code), now) === 'buy' && (each === null || !i.close || each >= i.close * 100))
  if (simulationOnly) return [
    ...(sells.length ? [task(`核对已有 A 股基金：${names(sells)}`, '择时模拟出现退出信号，请对照本机计划与实际持仓。')] : []),
    ...(buys.length ? [task(`A 股基金模拟入场：${names(buys)}`, '仅核对择时信号，组合配置暂停。', 'info')] : []),
  ]
  return [
    ...(sells.length ? [task(`A 股基金要卖：${names(sells)}`, `${[...new Set(sells.map(i => broadWhen(i, now)))].join('；')}卖，钱转回货币基金。卖完在金额表里去掉勾。`)] : []),
    ...(buys.length ? [task(`A 股基金可以买：${names(buys)}`, `${monthDay(broadExecution(buys[0], now)!.day)}开盘买${each ? `，每只约 ${Math.round(each).toLocaleString('zh-CN')} 元` : ''}，从货币基金转出。`)] : []),
  ]
}

/** 每年第一个交易日把比例调回原样；2027 年 1 月才刚开始买，从 2028 年起提醒 */
export function yearlyTask(started: boolean, now: Date): Task | null {
  const today = beijingDate(now)
  if (!started || today < '2028' || today.slice(5) > '01-10') return null
  return { title: '一年一次：核对各部分的比例', note: '在金额表里填现在的总金额做对照。按月调整的标普和可转债先核对前推证据，只做模拟比较。', to: DOMESTIC_TABLE, tone: 'info' }
}

/** 标普或纳指跌超过 10% 时加在最后一条 */
export const BIG_DROP_TASK: Task = { title: '跌得多，也照规则来', note: '不借钱、不提前补，等每月定档。', to: '/invest/strategy', tone: 'info' }

export function ownerTasks({ book, calendar, reports, monthEnd, cap = 100, trackFailed = false, noPlan = false, planIssue, plan = null, day, holdOff = null, exits = [], premium = null, domestic = [], bought = [], capital = null, shares = null }: {
  bought?: readonly Purchase[]; capital?: number | null; shares?: MonthlyShares | null
  /** 境内方案各条规则的事：cbondTasks、broadTasks、yearlyTask、startTask 的结果 */
  domestic?: Task[]
  book: OwnerBook; calendar: Calendar; reports: Report[]; monthEnd: MonthEnd | null; cap?: number
  /** 已披露财报读取失败 */
  trackFailed?: boolean
  /** 正式档位缺失或过期 */
  noPlan?: boolean
  planIssue?: string | null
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
  const tasks: Task[] = [...exits, ...(premium ? [premium] : []), ...domestic]
  if (monthEnd?.status === 'change') tasks.push({
    title: monthEndHeadline(monthEnd, cap), note: `截至 ${monthEnd.asOf} 收盘：${monthEnd.condition}${MID_MONTH_NOTE}`, to: '/invest/strategy', tone: 'info', kind: 'month-end',
  })
  if (monthEnd?.status === 'steady' && monthEnd.offset) tasks.push({
    title: OFFSET_TITLE, note: `截至 ${monthEnd.asOf} 收盘：${monthEnd.offset}`, to: '/invest/strategy', tone: 'info', kind: 'offset',
  })
  // 真正要动手的是定档以后：换过档就提示几天，否则月底一过这件事就从页面上消失了
  if (plan && day && daysUntil(day, plan.date) <= TIER_NOTICE_DAYS) {
    const moves = !!shares && shares.previous !== shares.current
    const note = tierAction(bought, capital, shares, plan.date)
    if (!plan.unchanged && plan.previous !== null) tasks.push({
      title: `计划里的股票比例已从 ${plan.previous}% 改为 ${plan.target}%`, note: `${plan.date} 正式定档。${note}`,
      to: DOMESTIC_TABLE, tone: 'info', kind: 'tier-change',
    })
    // 档位没变，补仓开始或结束也要调
    else if (moves) tasks.push({
      title: shares.refill && !shares.refillBefore ? '模拟补仓信号开始' : !shares.refill && shares.refillBefore ? '模拟补仓信号结束' : '按月那份的模拟比例有变', note, to: DOMESTIC_TABLE, tone: 'info',
    })
  }
  // 正式档位本身缺失时只列下面那一条
  if (monthEnd?.status === 'unknown' && !noPlan) tasks.push({
    title: '月底股票要不要少放，数据还没到', note: `${monthEnd.reason}。等数据到了再看。`, to: '/invest/strategy', tone: 'unknown', kind: 'month-gap',
  })
  if (noPlan) tasks.push({ title: planIssue ? '暂停提供股票比例' : '股票比例先不变，等结果',
    note: planIssue ? planIssue + '。' : '拿到最新结果以前，不用操作。', to: '/invest/strategy', tone: 'unknown', kind: 'no-plan' })
  const simulation: Task[] = []
  if (book.status === 'missing') simulation.push({ title: '模拟组合的价格还没拿到', note: '先不算赚亏。', to: seats, tone: 'unknown' })
  if (book.status === 'stale') simulation.push({ title: '模拟组合的价格旧了，等更新', note: book.label + '。', to: seats, tone: 'unknown' })
  if (book.status === 'ready') {
    // 第一档目标就是上限，价格稍涨便会超过：偏离没到提示线的只作关注，不算待复核
    const list = (rows: Seat[]) => rows.map(s => `${s.label} ${s.actual.toFixed(2)}%（${s.codes.join('、')}）`).join('、')
    const breached = book.over.filter(s => s.drift >= DRIFT_ALERT)
    const slight = book.over.filter(s => s.drift < DRIFT_ALERT)
    if (breached.length) simulation.push({
      title: `模拟组合 · ${breached.length} 个仓位超过 ${SEAT_CAP_PCT}% 上限`, note: list(breached), to: seats, tone: 'watch',
    })
    if (slight.length) simulation.push({
      title: `模拟组合 · ${slight.length === 1 ? slight[0].label : `${slight.length} 个仓位`}略高于 ${SEAT_CAP_PCT}% 上限`,
      note: `${slight.length === 1 ? `现为 ${slight[0].actual.toFixed(2)}%（${slight[0].codes.join('、')}）` : list(slight)}，属价格波动，加仓前先核对。`, to: seats, tone: 'info',
    })
    const drifted = book.seats.filter(s => Math.abs(s.drift) >= DRIFT_ALERT && !book.over.includes(s))
    if (drifted.length) simulation.push({
      title: `模拟组合 · ${drifted.length} 个仓位偏离目标较多`, note: `${drifted[0].label} ${driftText(drifted[0])}`, to: seats, tone: 'watch',
    })
    const together = comoveOver(book.seats)
    if (together) simulation.push({
      title: `${together.label}合计约 ${Math.round(together.total)}%，先不再加`, note: `这两类会一起跌，合计超过 ${together.limit}% 就不再加，不用因此卖出。`, to: '/invest/my-plan#ip-themes-title', tone: 'info',
    })
  }
  if (holdOff) simulation.push(holdOff)
  const due = reports.filter(r => r.days <= REVIEW_DAYS)
  if (reports.length) simulation.push({
    title: `财报后核对 · ${reports.length} 家`, note: `${reports.map(r => `${r.name} ${r.date}`).join('、')} 已披露，对照「什么情况说明我错了」。`, to: basis, tone: due.length ? 'watch' : 'info',
  })
  if (trackFailed) simulation.push({ title: '已出的财报没读到', note: '过一会儿再刷新看看。', to: basis, tone: 'unknown' })
  if (calendar.status === 'missing') simulation.push({ title: '接下来哪天出财报，还没读到', note: '过一会儿再刷新看看。', to: basis, tone: 'unknown' })
  if (calendar.status === 'ready' && calendar.soon.length) simulation.push({
    title: `未来 14 天财报 · ${calendar.soon.length} 只持仓`, note: calendar.soon.map(r => `${r.name} ${r.date}`).join('、'), to: basis, tone: 'info', kind: 'calendar',
  })
  return [...tasks, ...simulation.map((task): Task => task.source ? task : { ...task, source: 'simulation' })]
}
