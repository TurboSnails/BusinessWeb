import { buildMoneyCredit, type MoneyCredit } from './moneyCredit'
import { readCnContext, type CnContext } from './cnContext'
import { loadDataJson } from '../../utils/dataJson'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { sentiment } from './sentiment'
import { tape, tapeInputs, type Tape } from './tape'
import { techRotation } from './techRotation'
import { parseStress, type StressSnapshot } from './stress'
import { asiaReadings } from './asia'
import { topics } from './topics'
import { qqqReadings } from './qqq'
import { ndxReports } from './ndxReports'
import { usReadings } from './us'
import { prices, themes, trend, object } from './structure'
import type { Datasets, Dimension, Market, Metric, Point, Reading } from './types'

export const headings: Record<Dimension, string> = {
  valuation: '贵不贵', macro: '经济好不好', liquidity: '市场上的钱',
  earnings: '公司赚不赚钱', trend: '走势好的股票多不多', themes: '哪个行业强',
}
export const order = Object.keys(headings) as Dimension[]
export const regions: Market[] = ['us', 'qqq', 'cn', 'hk']
export const inputs: Record<Market, string[]> = {
  us: ['us-market-data', 'macro-us', 'us-market-breadth', 'portfolio-prices/SPY', 'market-radar-summary'],
  qqq: ['us-market-data', 'macro-us', 'us-market-breadth', 'portfolio-prices/QQQ', 'index-history', 'tech-etf-compare', 'earnings-track'],
  cn: ['cn-market-data', 'macro-cn', 'index-history', 'market-cycle-breadth-history', 'return-benchmark-csi300'],
  hk: ['macro-hk', 'index-history', 'market-cycle-breadth-history', 'market-cycle-hk-pe-history', 'market-cycle-auto', 'cycle-hk-south', 'market-cycle'],
}
export type Board = {
  money?: MoneyCredit
  cnContext?: CnContext
  stress?: StressSnapshot | null
  mood?: Metric[]
  activity?: Tape[]
  rotation?: Metric[]
  market: Market
  fund?: 'SPY' | 'QQQ'
  day: string
  readings: Reading[]
  daily: Point[]
  unavailable: string[]
}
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
function safeRun<T>(build: () => T[]): T[] {
  try { return build() } catch { return [] }
}
export function makeBoard(market: Market, day: string, data: Datasets): Board {
  const daily = prices(market, data).filter(([d]) => d <= day)
  const links = topics(market)
  const list = [
    ...safeRun(() => market === 'us' ? usReadings(data) : market === 'qqq' ? qqqReadings(data) : asiaReadings(market, data)),
    ...safeRun(() => [trend(market, data, daily)]), ...safeRun(() => [themes(market, data)]),
  ]
  const readings = order.map((id): Reading => {
    const sample = market === 'qqq' && id === 'earnings' ? ndxReports(data, day) : undefined
    const r = sample ?? list.find(item => item.id === id)
    // 原始状态由整段数据生成。遇到未来数据不能仅剪掉末点后沿用结论。
    if (!r || r.metrics.some(m => (m.releasedAt && (!isCalendarDate(m.releasedAt) || m.releasedAt > day)) ||
      m.points.some(([d,v]) => !isCalendarDate(d) || d > day || !Number.isFinite(v)))) {
      return { id, state: '资料不足', metrics: [], observation: '观测日期或数据未能通过核对。', counter: '等来源和日期核实后再判断。', to: links[id].to }
    }
    return { ...r, to: links[id].to }
  })
  const mood = safeRun(()=>sentiment(market,data,day))
  const activity = safeRun(()=>tape(market,data,day))
  const rotation = market==='qqq' ? safeRun(()=>techRotation(data['tech-etf-compare'],day)) : undefined
  const cnContext = market === 'cn' ? readCnContext(data['cn-desk-context'], day) : undefined
  const money = market === 'cn' ? buildMoneyCredit(data, day) : undefined
  return { money, cnContext, mood, activity, rotation, market, fund: market === 'us' ? 'SPY' : market === 'qqq' ? 'QQQ' : undefined, day, daily, readings, unavailable: [...inputs[market],...tapeInputs[market]].filter(key => !data[key]) }
}
export async function loadBoards(which: Market | 'global', day: string, signal: AbortSignal, fresh = false) {
  const selected = which === 'global' ? regions : [which]
  const data: Datasets = {}
  await Promise.all([...new Set([...selected.flatMap(m => [...inputs[m],...tapeInputs[m]]), 'stress-signal', ...(which === 'cn' ? ['cn-desk-context','cn-money-credit'] : [])])].map(async key => {
    try {
      const raw = await loadDataJson(key + '.json', { signal, fresh, timeoutMs: 14000 })
      const fields = object(raw)
      if (Object.keys(fields).length && !['error','unavailable','failed'].includes(String(fields.status))) data[key] = raw
    } catch { /* Keep the other data sources usable. */ }
  }))
  const stress = parseStress(data['stress-signal'], day)
  return selected.map(m => {
    const board = makeBoard(m, day, data)
    if (which === 'cn' && !board.cnContext) board.unavailable.push('cn-desk-context')
    return { ...board, stress }
  })
}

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
