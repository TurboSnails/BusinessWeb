// 周期位置页额外读取的站内数据（都已在 public/data，由各自的生产脚本更新；这里只读，不在前端临时抓）：
// - cn-market-data.json：制造业 PMI（2008 起）、PPI 同比（2006 起）、M1 − M2（2008 起）月度长历史
// - market-cycle-hk-pe-history.json：恒生指数官方月报月末 PE（2021-09 起，冻结的审计种子）
// - three-market-votes.json：L-117 三地四票的当月输入（沪深 300 / 恒指 PE 近 10 年分位、Shibor 3M、HIBOR 1M）
// - cycle-hk-south.json：南向资金月度汇总（2014-11 起，scripts/cycle-hk-south.mjs）
// - index-history.json：恒生指数月线（算本轮高点以来的回撤）
// - market-cycle.json：沪深 300 / 恒指 / 标普 500 周线（与牛熊周期面板同一份；按 20% 规则划价格阶段）
// - us-cape-history.json：标普 500 CAPE 与此后 10 年实际总回报（scripts/us-cape-history.mjs 由席勒快照生成）
// 每份文件各自读、各自容错：任何一份拿不到，只是对应读数显示「暂缺」，不影响其他卡片。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { datasetPayload } from '../../utils/datasetEnvelope'
import { parseThreeMarketVotes, type MarketReading } from '../macro-posture/threeMarketVotes'
import type { MonthPoint } from './inventoryCycle'
import { completedBars } from '../market-cycle/engine'
import type { Close } from './priceRegime'

export interface DatedSeries { points: MonthPoint[]; source: string; asOf: string | null }
export interface SouthMonth { month: string; lastDate: string; days: number; turnover: number; avgDaily: number | null; net: number | null }

export interface CycleExtras {
  cnPmi: DatedSeries | null
  cnPpi: DatedSeries | null
  cnM1M2: DatedSeries | null
  /** 恒指官方月末 PE：[月末日, PE] */
  hkPe: DatedSeries | null
  votes: { month: string; A: MarketReading | null; H: MarketReading | null } | null
  south: { months: SouthMonth[]; asOf: string | null } | null
  /** 恒生指数月线（月初日期，月末收盘） */
  hsi: DatedSeries | null
  /** 完整周收盘（不含未走完的当周），用于 20% 规则的价格阶段 */
  weekly: WeeklyCloses | null
  /** 标普 500 CAPE：[YYYY-MM, CAPE, 此后 10 年实际年化总回报 | null] */
  cape: CapeHistory | null
}

export interface CapeHistory { points: [string, number, number | null][]; asOf: string; forwardThrough: string | null; source: string }

export type WeeklyMarket = 'csi300' | 'hsi' | 'spx'
export interface WeeklyCloses { markets: Partial<Record<WeeklyMarket, Close[]>>; source: string }

export const EMPTY_EXTRAS: CycleExtras = { cnPmi: null, cnPpi: null, cnM1M2: null, hkPe: null, votes: null, south: null, hsi: null, weekly: null, cape: null }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)

/** [[日期, 数值], …] 里合法的点，按日期升序 */
export function cleanPoints(raw: unknown): MonthPoint[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((r): r is MonthPoint => Array.isArray(r) && isDay(r[0]) && typeof r[1] === 'number' && Number.isFinite(r[1]))
    .map(([d, v]) => [d.slice(0, 10), v] as MonthPoint).sort((a, b) => a[0].localeCompare(b[0]))
}

const dated = (points: MonthPoint[], source: string): DatedSeries | null => (points.length ? { points, source, asOf: points.at(-1)![0] } : null)

export function parseCnMarket(json: unknown): Pick<CycleExtras, 'cnPmi' | 'cnPpi' | 'cnM1M2'> {
  const body = datasetPayload<Record<string, unknown>>(json)
  const series = isRecord(body) && isRecord(body.series) ? body.series : {}
  const one = (key: string, name: string): DatedSeries | null => {
    const s = series[key]
    if (!isRecord(s)) return null
    return dated(cleanPoints(s.history), `${name}（东方财富数据中心镜像，cn-market-data.json）`)
  }
  return {
    cnPmi: one('cnPmi', '国家统计局'),
    cnPpi: one('cnPpi', '国家统计局'),
    cnM1M2: one('cnM1M2', '中国人民银行'),
  }
}

export function parseHkPe(json: unknown): DatedSeries | null {
  const body = datasetPayload<Record<string, unknown>>(json)
  const rows = isRecord(body) && Array.isArray(body.rows) ? body.rows : []
  const points = cleanPoints(rows.filter(isRecord).map(r => [r.date, r.hsi]))
  return dated(points, '恒生指数公司 Monthly Roundup 月末 PE')
}

export function parseSouth(json: unknown): CycleExtras['south'] {
  const body = datasetPayload<Record<string, unknown>>(json)
  const raw = isRecord(body) && Array.isArray(body.months) ? body.months : []
  const months = raw.filter(isRecord).flatMap((m): SouthMonth[] => {
    if (typeof m.month !== 'string' || !/^\d{4}-\d{2}$/.test(m.month) || typeof m.turnover !== 'number' || !isDay(m.lastDate)) return []
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    return [{ month: m.month, lastDate: m.lastDate, days: n(m.days) ?? 0, turnover: m.turnover, avgDaily: n(m.avgDaily), net: n(m.net) }]
  }).sort((a, b) => a.month.localeCompare(b.month))
  return months.length ? { months, asOf: months.at(-1)!.lastDate } : null
}

export function parseHsi(json: unknown): DatedSeries | null {
  const body = datasetPayload<Record<string, unknown>>(json)
  const ix = isRecord(body) && isRecord(body.indexes) ? body.indexes : {}
  const hsi = isRecord(ix.hsi) ? ix.hsi : null
  return hsi ? dated(cleanPoints(hsi.monthly), '恒生指数月线（index-history.json）') : null
}

/** market-cycle.json 的周线：按牛熊周期面板同样的规则只留完整周（asOf 为北京时间今天） */
export function parseWeekly(json: unknown, asOf: string): WeeklyCloses | null {
  const body = datasetPayload<Record<string, unknown>>(json)
  const markets = isRecord(body) && isRecord(body.markets) ? body.markets : {}
  const out: WeeklyCloses['markets'] = {}
  for (const id of ['csi300', 'hsi', 'spx'] as const) {
    const m = markets[id]
    const raw = isRecord(m) && Array.isArray(m.week) ? m.week : []
    const bars = raw.filter(isRecord).flatMap(b => (typeof b.date === 'string' && typeof b.close === 'number' ? [{ date: b.date, close: b.close, volume: typeof b.volume === 'number' ? b.volume : 0 }] : []))
    const done = completedBars(bars, 'week', asOf).map(b => ({ date: b.date, close: b.close }))
    if (done.length >= 52) out[id] = done
  }
  return Object.keys(out).length ? { markets: out, source: '腾讯 / 雅虎周线（market-cycle.json，与牛熊周期面板同一份）' } : null
}

export function parseCape(json: unknown): CapeHistory | null {
  const body = datasetPayload<Record<string, unknown>>(json)
  if (!isRecord(body) || !Array.isArray(body.points)) return null
  const points = body.points.filter((p): p is [string, number, number | null] =>
    Array.isArray(p) && typeof p[0] === 'string' && /^\d{4}-\d{2}$/.test(p[0]) && typeof p[1] === 'number' && p[1] > 0 && (p[2] === null || typeof p[2] === 'number'))
  if (points.length < 240) return null
  return { points, asOf: points.at(-1)![0], forwardThrough: typeof body.forwardThrough === 'string' ? body.forwardThrough : null, source: typeof body.source === 'string' ? body.source : 'Robert Shiller' }
}

export function parseVotes(json: unknown): CycleExtras['votes'] {
  const v = parseThreeMarketVotes(datasetPayload(json))
  const snap = v.current ?? v.rows.at(-1)
  return snap ? { month: snap.month, A: snap.markets.A ?? null, H: snap.markets.H ?? null } : null
}

const settle = async <T,>(name: string, parse: (json: unknown) => T): Promise<T | null> => {
  try { return parse(await loadDataJson<unknown>(name)) } catch { return null }
}

/** 并行读取，读到一份就更新一份 */
export function useCycleExtras(): CycleExtras {
  const [data, setData] = useState<CycleExtras>(EMPTY_EXTRAS)
  useEffect(() => {
    let alive = true
    const merge = (patch: Partial<CycleExtras>) => { if (alive) setData(d => ({ ...d, ...patch })) }
    void settle('cn-market-data.json', parseCnMarket).then(r => r && merge(r))
    void settle('market-cycle-hk-pe-history.json', parseHkPe).then(hkPe => merge({ hkPe }))
    void settle('three-market-votes.json', parseVotes).then(votes => merge({ votes }))
    void settle('cycle-hk-south.json', parseSouth).then(south => merge({ south }))
    void settle('index-history.json', parseHsi).then(hsi => merge({ hsi }))
    const asOf = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
    void settle('market-cycle.json', json => parseWeekly(json, asOf)).then(weekly => merge({ weekly }))
    void settle('us-cape-history.json', parseCape).then(cape => merge({ cape }))
    return () => { alive = false }
  }, [])
  return data
}
