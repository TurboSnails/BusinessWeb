import {
  hasHolidayCalendar, isHkHalfDay, latestReadySession, marketDate,
} from '../../../scripts/lib/trading-calendar.mjs'
// @ts-expect-error 与数据发布脚本共享纯统计函数
import { valuationStats, WINDOWS, THRESHOLDS } from '../../../scripts/jixing-global-lib.mjs'
import { asJixingGlobal } from '../jixing-global/model'
import { asJixingTable } from '../jixing-table/model'
import type { Reading } from './daily'

// 估值只是截面描述。不能把高低分位当成给既有计划新增的交易条件。
export function dividendReading(raw: unknown, now: Date, market: 'cn' | 'hk'): Reading | null {
  const today = marketDate(market, now)
  const close = market === 'cn' ? '15:00' : isHkHalfDay(today) ? '12:00' : '16:00'
  const day = latestReadySession(market, now, close)
  if (!hasHolidayCalendar(market, today) || !hasHolidayCalendar(market, day)) return null
  const closedAt = Date.parse(day + 'T' + (market === 'cn' ? '15:00' : isHkHalfDay(day) ? '12:00' : '16:00') + ':00+08:00')
  if (market === 'cn') {
    const file = asJixingTable(raw)
    if (!file || file.asOf !== day || Date.parse(file.generatedAt) < closedAt) return null
    const row = file.rows.find(r => r.code === 'H30269')
    if (!row || ('carried' in row && row.carried) || row.basis !== 'pe' || row.pePct === null || !row.status) return null
    return {
      state: '只观察', date: day,
      action: '记录 512890 对应指数的估值，不据此改变原定比例。',
      why: `红利低波指数市盈率 ${row.pe} 倍，历史分位 ${(row.pePct * 100).toFixed(1)}%。L-053 未通过防守门槛，L-149 只描述单独持有，L-152 的各半组合仍属探索。`,
    }
  }

  const file = asJixingGlobal(raw)
  // 全球文件 asOf 是不同市场中最晚的日期，香港休市时按港股自身最后一次收盘核对。
  if (!file?.asOf || file.asOf < day || file.asOf > today || Date.parse(file.generatedAt) < closedAt ||
      file.thresholds.low !== THRESHOLDS.low || file.thresholds.high !== THRESHOLDS.high || file.windows.hk !== WINDOWS.hk) return null
  const rows = file.hk.rows.filter(r => r.key === 'hshdyi')
  const row = rows[0]
  if (rows.length !== 1 || row.date !== day || row.carried || row.estimated || row.continued || row.basis !== 'dy' ||
      row.dy === null || row.dy <= 0 || !row.state || !row.window?.enough || row.window.spliced || row.window.distorted ||
      row.window.end !== day || row.window.years !== WINDOWS.hk || row.window.freq !== '月') return null

  // 港股高股息按股息率反向计算。核对历史末条、分位和状态，防止沿用旧标签。
  const series = row.history.map(([date, dy]) => ({ date, dy, pe: null }))
  if (series.at(-1)?.date !== day || series.at(-1)?.dy !== row.dy ||
      new Set(series.map(p => p.date.slice(0, 7))).size !== series.length) return null
  const stats = valuationStats(series, { years: WINDOWS.hk, freq: '月', basis: 'dy' })
  if (!stats || stats.dyPct !== row.dyPct || stats.valPct !== row.valPct || stats.state !== row.state ||
      stats.window.n !== row.window.n || stats.window.dyN !== row.window.dyN || stats.window.start !== row.window.start) return null
  return {
    state: '核对', date: day, action: '仅在已有港股额度内比较跟踪差异和基金成本。',
    why: `恒生高股息率指数股息率 ${row.dy}%，站内估值为${row.state}。分红可能下调。L-098 检验的是持有表现，估值分位不决定买卖时点。`,
  }
}
