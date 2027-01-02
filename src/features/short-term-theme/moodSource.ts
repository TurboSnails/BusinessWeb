import { isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate, type DatasetMeta } from '../../utils/datasetEnvelope'
import type { Reading } from './model'

export function afterCnClose(meta: DatasetMeta, now: Date) {
  const { asOf, calendar, frequency, generatedAt } = meta
  const stamp = Date.parse(generatedAt)
  return calendar === 'cn' && frequency === 'daily' && isCalendarDate(asOf) && isTradingDay('cn', asOf)
    && stamp >= Date.parse(asOf + 'T15:00:00+08:00') && stamp <= now.getTime()
}

/** 昨日涨停股的当日等权涨跌。评分可以沿用旧值，页面只在有样本时称为当日观测。 */
export function previousLimitUp(mood: Reading['mood'], day: string) {
  const { prevLimitUpCount: n, prevLimitUpSourceDate: source, prevLimitUpToday: value } = mood
  const label = '昨日涨停股今天'
  if (n === undefined && source === undefined) {
    if (value !== null && !Number.isFinite(value)) return null
    return { label: '昨涨停股评分用值', value, note: '旧记录未注明样本日期', usable: value !== null }
  }
  if (n === undefined || !Number.isSafeInteger(n) || n < 0) return null
  if (n > 0) {
    if (source !== day || !Number.isFinite(value)) return null
    return { label, value, note: `${n} 只有效样本`, usable: true }
  }
  if (value !== null) return null
  if (source === null) return { label, value, note: '无有效样本，暂无评分用值', usable: false }
  if (!isCalendarDate(source) || source >= day || !isTradingDay('cn', source)) return null
  return { label, value, note: `无有效样本，评分沿用 ${source} 的读数`, usable: true }
}
