import { derive, FINAL, round, SINCE, THRESHOLD, type LimitdownInputs } from '../../../scripts/lib/limitdown-forward.mjs'
import { addDays, hasHolidayCalendar, isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { sameEvidence } from './decisionEvidence'

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function datedRow(row: unknown, after: string): row is [string, ...unknown[]] {
  return Array.isArray(row) && tradingDate(row[0]) && row[0] > after
}

function tradingDate(day: unknown): day is string {
  return isCalendarDate(day) && day >= SINCE && isTradingDay('cn', day)
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

/** 核对 L-087 的正式判定及终期描述。以冻结原始账和生产算法重放，不采信文件内声明的窗口数和门槛。 */
export function limitdownDecisionIssue(data: Record<string, unknown>, through: string): string | null {
  const { decision, readings, missing, closes, events, daily, asOf } = data
  if (decision === null) return null
  if (!object(decision) || (decision.kind !== 'first' && decision.kind !== 'final')) return '跌停前推判定类型缺失或异常'
  if (data.since !== SINCE || !isCalendarDate(through) || !tradingDate(asOf) || !tradingDate(decision.date) ||
    decision.date > asOf || decision.date > through || decision.date > FINAL) return '跌停前推判定日期异常'
  if (decision.kind === 'final' && (through < FINAL || asOf < FINAL)) return '跌停前推终期尚未覆盖'
  if (!Array.isArray(readings) || !Array.isArray(missing) || !Array.isArray(closes) ||
    !Array.isArray(events) || !Array.isArray(daily)) return '跌停前推缺少读数、收盘、逐日账或窗口证据'

  const inputs: LimitdownInputs = { readings: [], missing: [], closes: [] }
  const calendar = new Set<string>()
  let last = ''
  for (const row of readings) {
    if (!datedRow(row, last) || row[0] > asOf) return '跌停前推读数日期重复或异常'
    const [day, ratio, down, eligible, trigger, pool] = row
    if (typeof ratio !== 'number' || !integer(down) || !integer(eligible) || eligible < 3000 || down < 0 || down > eligible ||
      !(pool === null || (integer(pool) && pool >= 0))) return '跌停前推读数异常'
    const expectedTrigger = down / eligible >= THRESHOLD ? 1 : 0
    if (ratio !== round(down / eligible, 6) || trigger !== expectedTrigger) return '跌停前推读数与触发条件不符'
    inputs.readings.push([day, ratio, down, eligible, expectedTrigger, pool])
    calendar.add(day)
    last = day
  }
  if (last !== asOf) return '跌停前推读数日期与记录日期不符'

  last = ''
  for (const day of missing) {
    if (!tradingDate(day) || day <= last || day >= asOf || calendar.has(day)) return '跌停前推漏记日期重复或异常'
    inputs.missing.push(day)
    calendar.add(day)
    last = day
  }
  if (!calendar.has(SINCE)) return '跌停前推缺少起点交易日'
  for (let day: string = SINCE; day <= decision.date; day = addDays(day, 1)) {
    if (hasHolidayCalendar('cn', day) && isTradingDay('cn', day) && !calendar.has(day)) return '跌停前推交易日既无读数也无漏记记录'
  }

  last = ''
  for (const row of closes) {
    if (!datedRow(row, last) || row[0] > through || (row[0] <= asOf && !calendar.has(row[0]))) return '跌停前推收盘日期重复或异常'
    const [day, close] = row
    if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0) return '跌停前推收盘读数异常'
    inputs.closes.push([day, close])
    last = day
  }

  const replay = derive(inputs)
  if (!sameEvidence(daily, replay.daily) ||
    replay.daily.some(([, , strategy, hold]) => !Number.isFinite(strategy) || !Number.isFinite(hold) || strategy <= -1 || hold <= -1)) {
    return '跌停前推逐日账与冻结输入不符'
  }
  if (!sameEvidence(events, replay.events)) return '跌停前推窗口与逐日账不符'
  const expected = replay.decision
  if (!expected || decision.kind !== expected.kind || decision.date !== expected.date || decision.events !== expected.events) {
    return '跌停前推判定时点或闭合窗口数不符'
  }
  if (expected.kind === 'first' && Object.hasOwn(decision, 'first')) return '重复的首次判定证据'
  if (expected.kind === 'final' && ((expected.first && expected.first.date > FINAL) || !sameEvidence(decision.first, expected.first))) {
    return '跌停前推首次判定证据不符'
  }
  if (decision.verdict !== expected.verdict) return '跌停前推判词与冻结规则不符'
  if (!sameEvidence(decision, expected)) return '跌停前推统计或判定条件与逐日账不符'
  return null
}
