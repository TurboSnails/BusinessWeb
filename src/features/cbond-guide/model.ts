import { addDays, holidayCoverageThrough, isTradingDay, latestReadySession, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import type { Alerts, Bond, Forward, Ranking } from './types'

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

type State = 'before-close' | 'waiting-list' | 'list-ready' | 'rebalance-today' | 'window-passed' | 'missed' | 'late' | 'holding' | 'unconfirmed'

function timelyRanking(data: Forward | null, rankDate: string, execDate: string, now: Date): Ranking | null {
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
}

export function guideState(data: Forward | null, now: Date): GuideState {
  const today = beijingDate(now)
  const thisMonth = monthSchedule(today.slice(0, 7))
  const lastMonth = monthSchedule(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7))
  if (!covered(today) || (!thisMonth && (!lastMonth || today > lastMonth.execDate))) {
    return { key: 'unconfirmed', schedule: null, pending: null, days: null }
  }
  const active = thisMonth && today >= thisMonth.rankDate ? thisMonth : lastMonth
  if (active && active.rankDate >= FIRST_RANK) {
    const { rankDate, execDate } = active
    const pending = timelyRanking(data, rankDate, execDate, now)
    const missed = data?.missedRankings.includes(rankDate)
    const past = now.getTime() >= beijingTime(execDate, '15:00')
    let key: State | null = null
    if (missed) key = 'missed'
    else if (now.getTime() < beijingTime(rankDate, '15:00')) key = 'before-close'
    else if (past && !pending) key = 'late'
    else if (today <= execDate) {
      if (past) key = 'window-passed'
      else if (!pending) key = 'waiting-list'
      else key = today === execDate ? 'rebalance-today' : 'list-ready'
    }
    if (key) return { key, schedule: active, pending: missed ? null : pending, days: null }
  }
  return {
    key: thisMonth ? 'holding' : 'unconfirmed',
    schedule: thisMonth, pending: null,
    days: thisMonth ? tradingDaysBetween('cn', today, thisMonth.execDate) : null,
  }
}

export function modelHoldings(data: Forward | null) {
  const lastPeriod = data?.periods.at(-1)
  const prices = new Map<string, { price: number; priceDate: string }>()
  const held = new Set(data?.holdings.map(h => h.code))
  for (const [date, quotes] of data?.prices ?? []) {
    for (const [code, price] of Object.entries(quotes)) {
      if (held.has(code) && price && (!prices.has(code) || prices.get(code)!.priceDate < date)) {
        prices.set(code, { price, priceDate: date })
      }
    }
  }
  const bonds: Bond[] = (data?.holdings ?? []).map(h => ({
    code: h.code, name: h.name, ended: Boolean(h.ended),
    ...(!h.ended && prices.get(h.code) || { price: h.rankClose, priceDate: lastPeriod?.rankDate ?? null }),
  }))
  return { rankDate: lastPeriod?.rankDate ?? null, bonds }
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
  const globallyBlocked = !alerts || !covered(close) || checkedAt > now.getTime()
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
