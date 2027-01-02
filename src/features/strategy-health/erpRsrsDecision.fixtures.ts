import warmup from '../../../scripts/research/erp-rsrs-forward/warmup.json'
import { BASE, buildRecord, derive, FIRST_DECISION, nextTradingDay } from '../../../scripts/lib/erp-rsrs-forward.mjs'

// 合成价格。用生产器生成连续的交易日及预热信号，月度原料缺失时按登记只听 RSRS。
export function erpRecord(end = FIRST_DECISION, rising = true, late = false) {
  const bars = new Map(), h00300 = new Map()
  for (let day = BASE; day <= end; day = nextTradingDay(day)) {
    const i = bars.size
    bars.set(day, {high: 4100 + Math.sin(i) * 5, low: 3900 + Math.cos(i) * 50, close: 4000})
    h00300.set(day, rising ? 6000 + i * 4 : 6000)
  }
  const {record} = buildRecord({warmup, bars, h00300, l057: new Map(), closedDay: end, nowMs: Infinity})
  const days = record.days.map(row => [...row.slice(0, -1), (row[13] as string[]).filter(f => late || f !== 'late')])
  return {...record, days, status: 'complete', asOf: end, generatedAt:end+'T10:00:00Z', ...derive({days, warmupState: warmup.state})}
}
