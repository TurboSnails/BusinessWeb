import { CASH_ANNUAL, COST, DECISION_MONTHS, FINAL_MONTHS, MAX_MISSED_SHARE, derive, execDeadline, monthCutoff } from '../../../scripts/lib/cbond-forward.mjs'
import { addDays, hasHolidayCalendar, isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { forwardSchema } from '../cbond-guide/types'
import { obj } from '../strategy-lab/monitor/shadowChecks'

const positions = forwardSchema.pick({ holdings: true, periods: true })
const identity = {
  cbond: { ledger: 'L-093', since: '2026-11-30' },
  cbondBsdl: { ledger: 'L-139', since: '2026-12-31' },
}
const descriptive = '漏记过多，只描述不判定'
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/
const statsFields = ['from', 'through', 'months', 'days', 'annual', 'maxDrawdown', 'sharpe', 'total'] as const
const gateFields = ['O1', 'O2', 'O3', 'excess', 'ddDiff', 'sharpeDiff', 'verdict'] as const
type Decision = NonNullable<ReturnType<typeof derive>['decision']>

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const sessionDate = (value: unknown): value is string => isCalendarDate(value) && isTradingDay('cn', value)
const byMonth = (day: string) => day.slice(0, 7)

function sessionRows(rows: unknown, since: string, through: string, valid: (row: unknown[]) => boolean): string[] | null {
  if (!Array.isArray(rows)) return null
  const dates: string[] = []
  for (const row of rows) {
    if (!Array.isArray(row) || !sessionDate(row[0]) || row[0] < since || row[0] > through || row[0] <= (dates.at(-1) ?? '') || !valid(row)) return null
    dates.push(row[0])
  }
  return dates
}

function validPicks(picks: unknown, bonds: Record<string, unknown>): boolean {
  if (!Array.isArray(picks)) return false
  const codes = new Set<string>()
  for (const pick of picks) {
    if (!Array.isArray(pick) || typeof pick[0] !== 'string' || !obj(bonds[pick[0]]) || codes.has(pick[0]) || !positive(pick[2])) return false
    codes.add(pick[0])
  }
  return true
}

function uniqueBondRows(rows: unknown, bonds: Record<string, unknown>): boolean {
  if (!Array.isArray(rows)) return false
  const codes = new Set<string>()
  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || !obj(bonds[row[0]]) || codes.has(row[0])) return false
    codes.add(row[0])
  }
  return true
}

function decisionMismatch(actual: Record<string, unknown>, expected: Decision): string | null {
  if (actual.kind !== expected.kind || actual.date !== expected.date || actual.months !== expected.months) return '判定日期或窗口不符'
  if (actual.missed !== expected.missed || (actual.verdict === descriptive) !== (expected.missed > expected.months * MAX_MISSED_SHARE)) return '判定漏记数或覆盖门槛不符'
  const c = obj(actual.strategy), h = obj(actual.hold)
  if (statsFields.some(field => c?.[field] !== expected.strategy[field] || h?.[field] !== expected.hold[field])) return '判定指标与窗口净值不一致'
  if (gateFields.some(field => actual[field] !== expected[field])) return '判词或门槛与冻结证据不一致'
  return null
}

function checkBook(data: Record<string, unknown>, since: string, through: string, asOf: string,
  window?: {months: number; date: string}): string | ReturnType<typeof derive> {
  const params = obj(data.params)
  if (params?.index !== '000832' || params.cost !== COST || params.cashAnnual !== CASH_ANNUAL) return '判定基准、成本或现金利率不符'

  const index = sessionRows(data.index, since, through, row => positive(row[1]))
  const prices = sessionRows(data.prices, since, through, row => !!obj(row[1]))
  const daily = sessionRows(data.daily, since, asOf, row => positive(row[1]) && positive(row[2]))
  const initial = !window && !daily?.length && !prices?.length && index?.at(-1) === asOf
  if (!index?.length || !prices || !daily || (!initial && daily.at(-1) !== asOf)) return '日净值、收盘或指数缺失、重复或错期'
  if (!Array.isArray(data.rankings) || !data.rankings.length || !Array.isArray(data.missedRankings)) return '缺月末名单或漏记记录'
  const bonds = obj(data.bonds)
  if (!bonds || !uniqueBondRows(data.ended, bonds) || !uniqueBondRows(data.recoveries, bonds)) return '债券信息、退出或终值证据缺失或重复'

  const rankings = new Map<string, { date: string; written: number }>()
  for (const row of data.rankings) {
    const ranking = obj(row), rank = ranking?.rankDate, recordedAt = ranking?.recordedAt
    if (!sessionDate(rank) || rank < since || rank > through || rankings.has(byMonth(rank)) || !validPicks(ranking?.picks, bonds)) return '月末名单重复、缺债券信息或日期无效'
    const written = typeof recordedAt === 'string' && timestamp.test(recordedAt) ? Date.parse(recordedAt) : NaN
    if (!Number.isFinite(written) || written < execDeadline(rank) ||
        (typeof data.generatedAt === 'string' && written > Date.parse(data.generatedAt))) return '月末名单缺有效写入时间'
    rankings.set(byMonth(rank), { date: rank, written })
  }
  const missed = new Map<string, string>()
  for (const rank of data.missedRankings) {
    if (!sessionDate(rank) || rank < since || rank > through || missed.has(byMonth(rank)) || rankings.has(byMonth(rank))) return '漏记月份重复、日期无效或已有名单'
    missed.set(byMonth(rank), rank)
  }

  const start = [...rankings.values()].map(rank => rank.date).sort()[0]
  if (initial && (rankings.size !== 1 || start !== asOf)) return '首份名单与起点不符'
  // 等待首判时只要求过去已结束的月份都有名单或漏记。排序日当天尚无下一日成交。
  const cutoff = window ? monthCutoff(start, window.months) : monthCutoff(asOf, -1)
  const date = window?.date ?? asOf
  if (window && (!isCalendarDate(cutoff) || date <= cutoff || date > monthCutoff(cutoff, 1))) return '判定日期未满窗口或晚于窗口后的首月'
  const indexed = new Set(index)
  const priceDays = new Set(prices)
  if (!window && (index.at(-1) !== asOf || (!initial && prices.at(-1) !== asOf))) return '前推收盘与账本数据日不符'
  const tradedMonthEnd = new Map(index.filter(day => day <= cutoff).map(day => [byMonth(day), day]))
  for (let day = since; day <= cutoff; day = addDays(monthCutoff(day, 0), 1)) {
    const month = byMonth(day), rank = rankings.get(month), missing = missed.get(month)
    if (!rank && !missing) return '月末名单与漏记记录未覆盖判定窗口'
    const monthEnd = tradedMonthEnd.get(month)
    if (month >= byMonth(start)) {
      if (!monthEnd || (rank?.date ?? missing) !== monthEnd) return '名单或漏记日期与月末交易日不符'
      const nextSession = index.find(session => session > monthEnd)
      if (rank && (!nextSession || rank.written >= execDeadline(nextSession))) return '月末名单在成交截止后写入'
    } else {
      const nextDay = addDays(missing!, 1)
      if (hasHolidayCalendar('cn', nextDay) && byMonth(nextDay) === month) {
        for (let d = nextDay; byMonth(d) === month; d = addDays(d, 1)) {
          if (isTradingDay('cn', d)) return '起点前的漏记日期不是月末交易日'
        }
      }
    }
  }

  if ((window && index.find(day => day > cutoff) !== date) || index.find(day => day > start) !== daily[0]) return '判定或起点未对齐首个交易日'
  for (let day = start; day <= date; day = addDays(day, 1)) {
    const required = hasHolidayCalendar('cn', day) && isTradingDay('cn', day)
    if ((required && !indexed.has(day)) || (day > start && indexed.has(day) !== priceDays.has(day))) return '判定窗口缺交易日或收盘未对齐'
  }

  // 生成器先用未舍入净值判门槛，再把指标与日净值写成六位小数。
  let verified: ReturnType<typeof derive>
  try { verified = derive(data) } catch { return '无法从冻结记录重推判定' }
  const shown = data.daily as unknown[][]
  if (shown.length !== verified.daily.length || verified.daily.some((row, i) => row.some((value, j) => value !== shown[i][j]))) return '日净值与冻结收盘重算不一致'
  // 金额表、持仓提醒和指南也会使用持仓及分期。净值正确不能证明这两份投影正确。
  const displayed = positions.safeParse(data)
  const rebuilt = positions.safeParse(verified)
  if (!displayed.success || !rebuilt.success || JSON.stringify(displayed.data) !== JSON.stringify(rebuilt.data)) {
    return '模型持仓或分期与前推账本不一致'
  }
  return verified
}

/** 尚未到首判时也核对同一份名单、收盘、基准、费率与净值。 */
export function pendingBondIssue(key: keyof typeof identity, data: Record<string, unknown>, asOf: string) {
  const {ledger, since} = identity[key]
  if (data.ledger !== ledger || data.since !== since || data.status !== 'complete') return '前推账本身份或状态不符'
  const checked = checkBook(data, since, asOf, asOf)
  if (typeof checked === 'string') return checked
  return checked.decision ? '已达到前推判定时点，缺少正式判词' : null
}

/** 校验账本判词，合规的描述性读数也返回 null。 */
export function cbondDecisionIssue(key: keyof typeof identity, data: Record<string, unknown>, through: string): string | null {
  const { ledger, since } = identity[key]
  if (data.ledger !== ledger || data.since !== since || data.status !== 'complete') return '前推账本身份或状态不符'
  const asOf = data.asOf, decision = obj(data.decision), date = decision?.date
  if (!isCalendarDate(through) || !isCalendarDate(asOf) || asOf > through || !decision || !sessionDate(date) || date > asOf || date <= since) return '判定或账本日期无效'
  const months = decision.kind === 'first' ? DECISION_MONTHS : decision.kind === 'final' ? FINAL_MONTHS : null
  if (months === null || decision.months !== months) return '判定阶段或月数不符'
  const verified = checkBook(data, since, through, asOf, {months, date})
  if (typeof verified === 'string') return verified
  if (!verified.decision) return '冻结记录尚未达到判定时点'
  const expected = verified.decision
  if (decision.kind === 'first' && Object.hasOwn(decision, 'first')) return '首判附带无效的重复首判'
  if (decision.kind === 'final') {
    const first = obj(decision.first), initial = expected.first
    if (!first || !initial || initial.verdict !== '不确定' || Object.hasOwn(first, 'first')) return '终判缺有效的不确定首判'
    const issue = decisionMismatch(first, initial)
    if (issue) return '首判' + issue
  }
  return decisionMismatch(decision, expected)
}
