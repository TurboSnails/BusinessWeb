import { CBOND_SWITCH_DAYS } from '../investment-plan/ownerPlan'
import { monthDay } from '../../utils/monthDay'
import { addDays, holidayCoverageThrough, isTradingDay, latestReadySession, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import type { Alerts, Bond, BondAlert, Forward, Ranking } from './types'

export const GUIDE_CLOSE = '15:00'
const FIRST_RANK = '2026-11-30'

export function beijingDate(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)
}

export function beijingTime(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00+08:00`)
}

export function covered(date: string): boolean {
  const through = holidayCoverageThrough('cn')
  return through !== null && date >= '2026-01-01' && date <= `${through}-12-31`
}

export function monthSchedule(month: string) {
  const nextMonth = new Date(`${month}-01T00:00:00Z`)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  let rankDate = addDays(nextMonth.toISOString().slice(0, 10), -1)
  while (!isTradingDay('cn', rankDate)) rankDate = addDays(rankDate, -1)
  let execDate = addDays(rankDate, 1)
  while (!isTradingDay('cn', execDate)) execDate = addDays(execDate, 1)
  return covered(rankDate) && covered(execDate) ? { rankDate, execDate } : null
}

type State = 'before-close' | 'waiting-list' | 'list-ready' | 'rebalance-today' | 'switching' | 'missed' | 'late' | 'holding' | 'unconfirmed'
type ForwardSchedule = Pick<Forward, 'rankings' | 'missedRankings'>

function timelyRanking(data: ForwardSchedule | null, rankDate: string, execDate: string, now: Date): Ranking | null {
  const deadline = beijingTime(execDate, '15:00')
  return data?.rankings.find(r => r.rankDate === rankDate && r.picks.length > 0
    && Date.parse(r.recordedAt) >= beijingTime(rankDate, '15:00')
    && Date.parse(r.recordedAt) < deadline && Date.parse(r.recordedAt) <= now.getTime()) ?? null
}

type GuideState = {
  key: State
  schedule: ReturnType<typeof monthSchedule>
  pending: Ranking | null
  days: number | null
  /** 这期换仓最晚哪天收盘前换完 */
  end: string | null
}

export function guideState(data: ForwardSchedule | null, now: Date): GuideState {
  const today = beijingDate(now)
  const thisMonth = monthSchedule(today.slice(0, 7))
  const lastMonth = monthSchedule(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7))
  const windowEnd = (schedule: ReturnType<typeof monthSchedule>) =>
    schedule && domesticWindow(schedule.rankDate.slice(0, 7))?.end || null
  if (!covered(today) || (!thisMonth && (!lastMonth || today > (windowEnd(lastMonth) ?? lastMonth.execDate)))) {
    return { key: 'unconfirmed', schedule: null, pending: null, days: null, end: null }
  }
  const active = thisMonth && today >= thisMonth.rankDate ? thisMonth : lastMonth
  if (active && active.rankDate >= FIRST_RANK) {
    const { rankDate, execDate } = active
    const pending = timelyRanking(data, rankDate, execDate, now)
    const missed = data?.missedRankings.includes(rankDate)
    const past = now.getTime() >= beijingTime(execDate, GUIDE_CLOSE)
    const end = windowEnd(active)
    let key: State | null = null
    if (missed) key = 'missed'
    else if (now.getTime() < beijingTime(rankDate, '15:00')) key = 'before-close'
    else if (past && !pending) key = 'late'
    // 模型按成交日 15:00 记账；实际操作最晚到窗口最后一天收盘
    else if (past && end && now.getTime() < beijingTime(end, GUIDE_CLOSE)) key = 'switching'
    else if (!past && today <= execDate) {
      if (!pending) key = 'waiting-list'
      else key = today === execDate ? 'rebalance-today' : 'list-ready'
    }
    if (key) return { key, schedule: active, pending: missed ? null : pending, days: null, end }
  }
  return {
    key: thisMonth ? 'holding' : 'unconfirmed',
    schedule: thisMonth, pending: null, end: windowEnd(thisMonth),
    days: thisMonth ? tradingDaysBetween('cn', today, thisMonth.execDate) : null,
  }
}

function latestPrices(data: Forward | null, codes: Set<string>) {
  const prices = new Map<string, { price: number; priceDate: string }>()
  for (const [date, quotes] of data?.prices ?? []) {
    for (const [code, price] of Object.entries(quotes)) {
      if (codes.has(code) && price && (!prices.has(code) || prices.get(code)!.priceDate < date)) {
        prices.set(code, { price, priceDate: date })
      }
    }
  }
  return prices
}

export function modelHoldings(data: Forward | null) {
  const lastPeriod = data?.periods.at(-1)
  const prices = latestPrices(data, new Set(data?.holdings.map(h => h.code)))
  const bonds: Bond[] = (data?.holdings ?? []).map(h => ({
    code: h.code, name: h.name, ended: Boolean(h.ended),
    ...(!h.ended && prices.get(h.code) || { price: h.rankClose, priceDate: lastPeriod?.rankDate ?? null }),
  }))
  return { rankDate: lastPeriod?.rankDate ?? null, bonds }
}

/** 换仓窗口里要卖的旧持仓。成交日收盘数据到了以后 holdings 已是 rankDate 的新名单，旧的要从上一期名单取 */
export function holdingsBefore(data: Forward | null, rankDate: string) {
  if (data?.periods.at(-1)?.rankDate !== rankDate) return modelHoldings(data)
  const priorDate = data.periods.at(-2)?.rankDate ?? null
  const old = rankingBonds(data.rankings.find(r => r.rankDate === priorDate) ?? null)
  const prices = latestPrices(data, new Set(old.map(b => b.code)))
  const ended = new Set(data.ended?.map(([code]) => code))
  const bonds: Bond[] = old.map(b => ({ ...b, ended: ended.has(b.code), ...(!ended.has(b.code) && prices.get(b.code)) }))
  return { rankDate: priorDate, bonds }
}

export function rankingBonds(ranking: Ranking | null): Bond[] {
  return ranking?.picks.map(([code, name, price]) => ({ code, name, price, priceDate: ranking.rankDate })) ?? []
}

export function alertCoverage(alerts: Alerts | null, bonds: Bond[], now: Date) {
  const close = latestReadySession('cn', now, '15:00')
  // 收盘后的 16:40 检查加上数据上线要一两个小时：19:00 之前仍接受上一交易日 16:00 之后的检查，
  // 19:00 起才要求当天收盘后的那次，避免每天收盘后误报「核查不完整」。
  const required = latestReadySession('cn', now, '19:00')
  const checkedAt = alerts ? Date.parse(alerts.checkedAt) : NaN
  const generatedAt = alerts ? Date.parse(alerts.generatedAt) : NaN
  // 公告在盘前和休市日也会更新，数据日取公告检查的北京时间。
  const globallyBlocked = !alerts || !covered(close) || checkedAt > now.getTime()
    || !(generatedAt >= checkedAt && generatedAt <= now.getTime())
    || alerts.asOf !== beijingDate(new Date(checkedAt))
    || !(checkedAt >= beijingTime(required, '16:00')) || tradingDaysBetween('cn', alerts.asOf, close) > 2
  const coveredCodes = new Set(alerts?.coverage.codes)
  const failed = new Set(alerts?.coverage.failed)
  const unknown = new Set(bonds.filter(({ code, ended }) => !ended && (
    !coveredCodes.has(code) || failed.has(code) || !alerts?.bonds[code] || alerts.bonds[code].status === 'unknown'
  )).map(b => b.code))
  return { globallyBlocked, unknown, close }
}

export function urgentAlerts(alerts: Alerts | null, bonds: Bond[]) {
  if (!alerts) return []
  const codes = new Set(bonds.map(b => b.code))
  return Object.entries(alerts.bonds).filter(([code, alert]) => codes.has(code) && alert.status === 'alert')
    // 到期兑付（价格接近兑付价）排在强赎、信用、退市之后；同类按最后交易日
    .sort(([, a], [, b]) => Number(a.kind === 'maturity') - Number(b.kind === 'maturity')
      || (a.lastTradeDate ?? '9999').localeCompare(b.lastTradeDate ?? '9999'))
}

export function nextBuyDay(now: Date) {
  let day = beijingDate(now)
  if (now.getTime() >= beijingTime(day, '15:00')) day = addDays(day, 1)
  while (covered(day) && !isTradingDay('cn', day)) day = addDays(day, 1)
  return covered(day) ? day : null
}

function domesticWindow(month: string) {
  const schedule = monthSchedule(month)
  if (!schedule) return null
  const start = schedule.execDate
  let end = start
  for (let i = 1; i < CBOND_SWITCH_DAYS; i++) {
    do { end = addDays(end, 1) } while (!isTradingDay('cn', end))
  }
  return covered(end) ? { start, end, rankDate: schedule.rankDate } : null
}

export function nextDomesticWindow(now: Date) {
  const today = beijingDate(now)
  const prior = domesticWindow(addDays(today.slice(0, 7) + '-01', -1).slice(0, 7))
  const window = prior && now.getTime() < beijingTime(prior.end, '15:00') ? prior : domesticWindow(today.slice(0, 7))
  return covered(today) ? window : null
}

export function bondWindowText(now: Date) {
  const window = nextDomesticWindow(now)
  if (!window) return '换仓日期待确认。'
  return `${monthDay(window.start)}开始，最晚 ${monthDay(window.end)}收盘前核对名单`
}

const alertNames = { redeem: '已公告强赎', maturity: '到期赎回', credit: '信用风险', delist: '退市风险' }
export function urgentName(alert: BondAlert) {
  return alert.kind ? alertNames[alert.kind] : '已公告风险'
}

export function bondRisk(bond: Bond, alerts: Alerts | null, blocked: boolean, unknown: Set<string>) {
  const risk = alerts?.bonds[bond.code]
  if (risk?.status === 'alert') return { label: `不要买：${urgentName(risk)}`, tone: 'danger' as const }
  if (bond.ended) return { label: '已停止交易', tone: 'danger' as const }
  if (blocked || unknown.has(bond.code)) return { label: '待核实', tone: 'warning' as const }
  return null
}

export function domesticBondList(data: Forward | null, alerts: Alerts | null, now: Date) {
  const window = nextDomesticWindow(now)
  const holding = modelHoldings(data)
  const preview = !!window && now.getTime() < beijingTime(window.rankDate, '15:00')
  const pending = window && !preview && !data?.missedRankings.includes(window.rankDate)
    ? timelyRanking(data, window.rankDate, window.start, now) : null
  const bonds = preview ? holding.bonds : rankingBonds(pending)
  const rank = preview ? holding.rankDate : pending?.rankDate
  const coverage = alertCoverage(alerts, bonds, now)
  const excluded = urgentAlerts(alerts, [...holding.bonds, ...bonds]).map(([code, alert]) =>
    `${alert.name}（${code}）${alert.kind === 'redeem' ? '已公告提前收回' : urgentName(alert)}，不要买。`)
  for (const bond of holding.bonds) {
    if (bond.ended && alerts?.bonds[bond.code]?.status !== 'alert') excluded.push(`${bond.name}（${bond.code}）已停止交易。`)
  }
  const count = !rank || !bonds.length || coverage.globallyBlocked ? null
    : bonds.filter(bond => !bondRisk(bond, alerts, false, coverage.unknown)).length
  return { rank, count, excluded, preview }
}
