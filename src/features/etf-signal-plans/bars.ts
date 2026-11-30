import { marketToday } from '../grid-trading/marketData'
import { symbolOf } from '../grid-trading/types'
import type { PlanBar } from './plan-trades'
import { proportionalAdjust, type OhlcBar } from '../../../scripts/lib/proportional-adjust.mjs'

type FetchLike = typeof fetch
const PAGE = 640
const MAX_PAGES = 20
/**
 * 口径：按分红比例复权（2026-11-30 起，L-095 修复，见 docs/research/etf-adjust-audit-2026-11-30/FIX-NOTES.md）。
 * 腾讯前复权（qfq）是减法、后复权（hfq）是加法复权，都会扭曲「成长 ÷ 红利」择时比值；adjust=tr 由 /api/grid-market
 * 同时取不复权与前复权、用 proportionalFromPair 合成（直连腾讯时在浏览器里用同一份实现合成）。指数没有分红，结果等于原值。
 */
export const PLAN_ADJUST = 'tr' as const

type TrPage = { rows: (string | number)[][]; startFactor: number }
type TencentNode = { trday?: (string | number)[][]; qfqday?: string[][]; day?: string[][] }

/** 指数（sh/sz 前缀）或六位代码 → 日线 OHLC（缺开盘用收盘）。一律按分红比例复权。 */
export async function fetchPlanBars(codeOrSymbol: string, fetchImpl: FetchLike = fetch): Promise<{ bars: PlanBar[]; source: string }> {
  const raw = codeOrSymbol.trim()
  const symbol = /^(sh|sz)\d{6}$/i.test(raw) ? raw.toLowerCase() : /^\d{6}$/.test(raw) ? symbolOf(raw) : ''
  if (!symbol) throw new Error('代码须为六位数字或 sh/sz 指数')
  const bars = await downloadSymbol(symbol, fetchImpl)
  if (!bars.length) throw new Error(`无日线：${raw}`)
  return { bars, source: `腾讯日线按分红比例复权 ${symbol}` }
}

const toOhlc = (rows: string[][] | undefined): OhlcBar[] => (rows ?? []).map(r => ({ date: r[0], open: Number(r[1]), close: Number(r[2]), high: Number(r[3]), low: Number(r[4]) }))
const factorParam = (f: number) => String(Number(f.toPrecision(12)))

/** 一页：代理返回合成好的 trday；直连腾讯时取不复权 + 前复权两份在本地合成 */
async function fetchPage(symbol: string, begin: string, end: string, factor: number | null, fetchImpl: FetchLike): Promise<TrPage> {
  const getJson = async (url: string) => {
    const res = await fetchImpl(url)
    if (!res.ok) throw new Error(`行情接口暂时取不到数据（HTTP ${res.status}）`)
    return await res.json() as { startFactor?: number; data?: Record<string, TencentNode> }
  }
  if (import.meta.env.VITE_MARKET_DIRECT === 'true') {
    const url = (fq: string) => `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?${new URLSearchParams({ param: `${symbol},day,${begin},${end},${PAGE},${fq}` })}`
    const [rawJson, qfqJson] = await Promise.all([getJson(url('')), getJson(url('qfq'))])
    const q = qfqJson.data?.[symbol]
    const adjusted = proportionalAdjust(toOhlc(rawJson.data?.[symbol]?.day), toOhlc(q?.qfqday?.length ? q.qfqday : q?.day), factor ? { endFactor: factor } : {})
    return { rows: adjusted.bars.map(b => [b.date, b.open, b.close, b.high, b.low]), startFactor: adjusted.startFactor }
  }
  const params = new URLSearchParams({ kind: 'candles', symbol, begin, end, adjust: PLAN_ADJUST })
  if (factor) params.set('factor', factorParam(factor))
  const payload = await getJson(`/api/grid-market?${params}`)
  const node = payload.data?.[symbol]
  // 代理若仍只回前 / 后复权，宁可失败也不静默混用
  if (!node?.trday && (node?.qfqday?.length || node?.day?.length)) {
    throw new Error(`行情未返回按分红比例复权（trday）：${symbol}；请确认 /api/grid-market 支持 adjust=tr`)
  }
  return { rows: node?.trday ?? [], startFactor: Number(payload.startFactor) > 0 ? Number(payload.startFactor) : 1 }
}

async function downloadSymbol(symbol: string, fetchImpl: FetchLike): Promise<PlanBar[]> {
  const begin = '2000-01-01'
  let end = marketToday()
  let factor: number | null = null
  // 从最新一页往前翻；相邻两页重叠一天：较早一页按重叠日的收盘缩放到较新一页的尺度，再去掉重叠那根
  let lines: (string | number)[][] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { rows, startFactor } = await fetchPage(symbol, begin, end, factor, fetchImpl)
    if (!Array.isArray(rows) || !rows.length) break
    let batch = rows
    if (lines.length) {
      const overlap = batch.at(-1)!
      if (overlap[0] !== lines[0][0]) throw new Error(`分页拼接对不上：${symbol} ${String(overlap[0])} ≠ ${String(lines[0][0])}`)
      const scale = Number(lines[0][2]) / Number(overlap[2])
      batch = batch.slice(0, -1).map(([date, ...prices]) => [date, ...prices.map(v => Number(v) * scale)])
      if (!batch.length) break
    }
    lines = [...batch, ...lines]
    const firstDate = String(rows[0]?.[0] ?? '')
    if (!firstDate || firstDate <= begin || rows.length < PAGE) break
    end = firstDate
    factor = startFactor
  }
  const map = new Map<string, PlanBar>()
  for (const line of lines) {
    const [date, openValue, closeValue, highValue, lowValue] = line
    const close = Number(closeValue), high = Number(highValue), low = Number(lowValue)
    const open = Number(openValue)
    const day = String(date ?? '')
    if (!day || day < begin || ![close, high, low].every(v => Number.isFinite(v) && v > 0) || low > high) continue
    const o = Number.isFinite(open) && open > 0 && open >= low && open <= high ? open : close
    map.set(day, { date: day, open: o, high, low, close })
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date))
}
