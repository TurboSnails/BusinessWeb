import type { Board } from './model'
import type { Dimension, Market, Metric, Reading } from './types'

export const headings: Record<Dimension, string> = {
  valuation: '贵不贵', macro: '经济好不好', liquidity: '市场上的钱',
  earnings: '公司赚不赚钱', trend: '走势好的股票多不多', themes: '哪个行业强',
}
export const order = Object.keys(headings) as Dimension[]
export const regions: Market[] = ['us', 'qqq', 'cn', 'hk']

const dayMs = 86400000
export const age = (day: string, when: string) => Math.round((Date.parse(day) - Date.parse(when)) / dayMs)
export const staleAfter = { 日: 5, 周: 12, 月: 62, 季: 145, 年: 400 }
export function stale(metric: Metric, day: string) {
  const last = metric.points.at(-1)
  return !last || age(day, last[0]) > (metric.maxAge ?? staleAfter[metric.frequency])
}
export function change(metric: Metric, day: string) {
  const { points, frequency } = metric
  const last = points.at(-1)
  if (!last || stale(metric, day)) return
  const weekly = frequency === '日' || frequency === '周'
  const previous = frequency === '日' ? points.slice().reverse().find(p => age(last[0], p[0]) >= 7) : points.at(-2)
  if (!previous) return
  const gap = age(last[0], previous[0])
  if (weekly ? gap < 5 || gap > 10 : frequency === '月' ? gap < 20 || gap > 42 : gap < 70 || gap > 110) return
  const delta = last[1] - previous[1]
  return { previous, delta, weekly, unit: metric.unit === '%' ? '个百分点' : metric.unit }
}
export const number = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }).replace('-', '−')
export const signed = (n: number) => Math.abs(n) < 1e-10 ? '0' : (n > 0 ? '+' : '−') + (Math.abs(n) < 0.005 ? '<0.01' : number(Math.abs(n)))

export function summarize(board: Board) {
  const items = board.readings.flatMap(r => r.metrics)
  const missing = board.readings.filter(r => !r.metrics.length || r.state === '资料不足')
  const late = items.filter(m => stale(m, board.day))
  const moves = board.readings.flatMap(r => {
    // 每维最多取一条最新周变化。只在同一指标内比较，避免不同单位直接排名。
    const matches = r.metrics.map((m,index) => ({ metric: m, index, diff: change(m, board.day) }))
      .filter(x => x.diff?.weekly && x.diff.delta !== 0 && age(board.day, x.metric.points.at(-1)![0]) <= 7)
      .sort((a,b) => b.metric.points.at(-1)![0].localeCompare(a.metric.points.at(-1)![0]))
    const first = matches[0]
    return first?.diff ? [{ id: r.id, metric: first.metric, index: first.index, diff: first.diff }] : []
  })
  return { missing, late, moves, items }
}

export function deltaText(m: Metric, day: string) {
  const diff = change(m, day)
  if (!diff) return stale(m, day) ? '等待更新' : '暂无同期对比'
  return (diff.weekly ? '较上周 ' : '较上期 ') + signed(diff.delta) + diff.unit
}
export function statusOf(r: Reading, day: string) {
  return !r.metrics.length || r.state === '资料不足' ? '资料不足' : stale(r.metrics[0], day) ? '待更新' : r.state
}
