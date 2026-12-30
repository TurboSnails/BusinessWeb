import { buildMoneyCredit, type MoneyCredit } from './moneyCredit'
import { readCnContext, type CnContext } from './cnContext'
import { loadDataJson } from '../../utils/dataJson'
import { loadDataSlice } from '../../utils/dataSlice'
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
import type { Datasets, Market, Metric, Point, Reading } from './types'

import { order, regions } from './marketMetrics'
export { headings, order, regions } from './marketMetrics'
export const inputs: Record<Market, string[]> = {
  us: ['us-market-data', 'macro-us', 'us-market-breadth', 'portfolio-prices/SPY', 'market-radar-summary'],
  qqq: ['us-market-data', 'macro-us', 'us-market-breadth', 'portfolio-prices/QQQ', 'index-history', 'tech-etf-compare', 'earnings-track'],
  cn: ['cn-market-data', 'macro-cn', 'index-history', 'market-cycle-breadth-history', 'return-benchmark-csi300'],
  hk: ['macro-hk', 'index-history', 'market-cycle-breadth-history', 'market-cycle-hk-pe-history', 'market-cycle-auto', 'cycle-hk-south', 'market-cycle'],
}
/** 面板只用到这几份文件的一小部分：先读构建时切出的小文件 */
const SLICES: Record<string, [string, (body: Record<string, unknown>) => boolean]> = {
  'us-market-data': ['us-market-desk', body => !!body.series],
  'us-market-breadth': ['us-breadth-desk', body => !!object(body.breadth).spx && !!object(body.breadth).ndx],
  'macro-us': ['macro-us-desk', body => !!object(body.series).sahm && !!object(body.series).unrate && !!object(body.series).corePce],
  'stress-signal': ['stress-desk', body => !!body.latest && Array.isArray(body.recent)],
  'portfolio-prices/SPY': ['portfolio-prices-recent/SPY', body => Array.isArray(body.dates)],
  'portfolio-prices/QQQ': ['portfolio-prices-recent/QQQ', body => Array.isArray(body.dates)],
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
export { age, staleAfter, stale, change, number, signed, summarize, deltaText, statusOf } from './marketMetrics'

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
      const options = { signal, fresh, timeoutMs: 14000, priority: 'low' } as const
      const raw = SLICES[key] ? await loadDataSlice(SLICES[key][0] + '.json', key + '.json', SLICES[key][1], options) : await loadDataJson(key + '.json', options)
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
