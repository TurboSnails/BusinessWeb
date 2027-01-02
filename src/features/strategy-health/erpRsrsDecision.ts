import {
  BASE, derive, emptyRecord, ERP_CHEAP, FIRST_DECISION, isMonthEnd,
  nextTradingDay, round, rsrsSeries, stepState,
} from '../../../scripts/lib/erp-rsrs-forward.mjs'
import warmup from '../../../scripts/research/erp-rsrs-forward/warmup.json'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { obj } from '../strategy-lab/monitor/shadowChecks'
import { sameEvidence } from './decisionEvidence'

const header = emptyRecord(warmup)
const flags = new Set(['base', 'late', 'erpMissing', 'erpMonthEndLate'])
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** L-140 的列序、预热状态和决定时点均已冻结。只从原始日线重建 RSRS，月度 ERP 用当时记下的值。 */
export function erpRsrsDecisionIssue(data: Record<string, unknown>, through: string): string | null {
  const {asOf, days, erp} = data
  if (!isCalendarDate(through) || !isCalendarDate(asOf) || asOf > through || asOf < FIRST_DECISION ||
      data.status !== 'complete') return '尚未到判定日或账本日期异常'
  for (const key of ['study','since','basePoint','warmupEnd','warmupState','columns','params'] as const) {
    if (!sameEvidence(data[key], header[key])) return '前推账本的起点、预热或参数与冻结规则不符'
  }
  if (!Array.isArray(days) || !Array.isArray(erp) || days.at(-1)?.[0] !== asOf) return '判定缺少完整的逐日和月末记录'
  const high = warmup.bars.map(r => Number(r[1])), low = warmup.bars.map(r => Number(r[2]))
  let next = BASE, month = warmup.state.cheapMonth, z: number | null = warmup.state.erpZ, cheap = warmup.state.cheap
  let cursor = 0
  for (const [i, row] of days.entries()) {
    if (!Array.isArray(row) || row.length !== header.columns.length || row[0] !== next ||
        !row.slice(1,5).every(positive) || row[1] < row[3] || row[3] < row[2]) return '交易日跳漏、重复或收盘记录异常'
    const marks = row[13]
    if (!Array.isArray(marks) || marks.some(f => !flags.has(f)) || marks.length !== new Set(marks).size ||
        marks.includes('base') !== (next === BASE)) return '逐日记录标记异常'
    // 日历误判月末时，生产器允许在下一行补记上月并从这一天生效。
    const delayed = marks.includes('erpMonthEndLate')
    const previous = days[i - 1]?.[0]
    if (delayed && (!previous || previous.slice(0, 7) === next.slice(0, 7))) return 'ERP 延后生效日异常'
    const updates: string[] = delayed ? [previous] : []
    const deferred = days[i + 1]?.[13]?.includes?.('erpMonthEndLate')
    if (isMonthEnd(next) && !deferred) updates.push(next)
    let missing = false
    for (const day of updates) {
      const value = obj(erp[cursor++])
      const m = day.slice(0, 7)
      if (!value || value.decisionDate !== day || value.month !== m || m <= month ||
          (value.status !== 'ok' && value.status !== 'missing') ||
          (value.z !== null && (typeof value.z !== 'number' || !Number.isFinite(value.z))) ||
          (value.status === 'missing' && value.z !== null)) return '月末 ERP 的决策日或读数异常'
      month = m
      z = value.z
      cheap = Number(z !== null && z >= ERP_CHEAP)
      if (value.cheap !== cheap) return '月末 ERP 与冻结档位不符'
      missing ||= value.status === 'missing'
    }
    if (marks.includes('erpMissing') !== missing || row[9] !== month || row[10] !== z || row[11] !== cheap) {
      return '逐日信号引用了错期的月末 ERP'
    }
    high.push(row[1])
    low.push(row[2])
    next = nextTradingDay(next)
  }
  if (cursor !== erp.length) return '月末 ERP 与交易日未对齐'
  const series = rsrsSeries(high, low)
  let held = warmup.state.rsrs
  for (let i = 0; i < days.length; i++) {
    const row = days[i], k = i + warmup.bars.length
    held = stepState(held, series.score[k])
    if (row[5] !== round(series.beta[k], 10) || row[6] !== round(series.r2[k], 10) ||
        row[7] !== round(series.score[k], 10) || row[8] !== held || row[12] !== Math.max(held, row[11])) {
      return 'RSRS 或目标仓位与逐日记录不符'
    }
  }
  const expected = derive({days, warmupState: warmup.state})
  if (!sameEvidence(data.nav, expected.nav) || !sameEvidence(data.summary, expected.summary) ||
      !sameEvidence(data.state, expected.state)) return '净值、汇总或持仓与逐日重算不符'
  if (!expected.decision || !sameEvidence(data.decision, expected.decision) ||
      (expected.decision.kind === 'first' && obj(data.decision)?.first != null)) return '判定时点或判词与冻结窗口不符'
  return null
}
