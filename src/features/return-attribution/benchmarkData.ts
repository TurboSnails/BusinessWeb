/**
 * 基准日线与汇率加载：只读站内静态数据（含 Vite 插件生成的 return-benchmark-*.json），
 * 不请求外站、不接收用户私有日期。金额/回报由调用方算。
 */
import { loadDataJson } from '../../utils/dataJson'

export type BenchmarkCurrency = 'CNY' | 'USD' | 'HKD'

export type BenchmarkMeta = {
  id: string
  label: string
  currency: BenchmarkCurrency
  /** 价格口径：价格指数不含分红，或 ETF 复权 */
  basis: string
}

export type BenchmarkSeries = {
  prices: [string, number][]
  /** 一单位原币兑人民币中间价；人民币基准为空数组 */
  fx: [string, number][]
  source: string
}

const PRICE_INDEX_BASIS = '价格指数，不含分红'
const ETF_ADJ_BASIS = 'ETF 复权收盘（含分红）'

/** 首项沪深300（指数全景日线）；保留上证/恒生/SPY/QQQ。 */
export const BENCHMARKS: readonly BenchmarkMeta[] = [
  { id: 'csi300', label: '沪深300', currency: 'CNY', basis: PRICE_INDEX_BASIS },
  { id: 'csi500', label: '中证500', currency: 'CNY', basis: PRICE_INDEX_BASIS },
  { id: 'chinext', label: '创业板指', currency: 'CNY', basis: PRICE_INDEX_BASIS },
  { id: 'spx', label: '标普500', currency: 'USD', basis: PRICE_INDEX_BASIS },
  { id: 'ixic', label: '纳斯达克综指', currency: 'USD', basis: PRICE_INDEX_BASIS },
  { id: 'sse', label: '上证指数', currency: 'CNY', basis: PRICE_INDEX_BASIS },
  { id: 'hsi', label: '恒生指数', currency: 'HKD', basis: PRICE_INDEX_BASIS },
  { id: 'spy', label: 'SPY（标普500 ETF）', currency: 'USD', basis: ETF_ADJ_BASIS },
  { id: 'qqq', label: 'QQQ（纳指100 ETF）', currency: 'USD', basis: ETF_ADJ_BASIS },
]

const PANORAMA_IDS = new Set(['csi300', 'csi500', 'chinext', 'spx', 'ixic'])

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const byId = new Map(BENCHMARKS.map(b => [b.id, b]))

const isDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** 升序、无重复、无坏点；返回新数组。 */
function normalizePairs(raw: readonly (readonly [string, number])[], label: string): [string, number][] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error(`${label}为空`)
  const out: [string, number][] = []
  let prev = ''
  for (let i = 0; i < raw.length; i++) {
    const row = raw[i]
    if (!Array.isArray(row) || row.length < 2) throw new Error(`${label}第 ${i + 1} 行格式无效`)
    const date = row[0]
    const value = row[1]
    if (!isDate(date)) throw new Error(`${label}日期无效：${String(date)}`)
    if (!isPrice(value)) throw new Error(`${label}价格无效：${String(value)}（${date}）`)
    if (prev) {
      if (date < prev) throw new Error(`${label}日期未升序：${date} 早于 ${prev}`)
      if (date === prev) throw new Error(`${label}日期重复：${date}`)
    }
    prev = date
    out.push([date, value])
  }
  return out
}

function pairsFromParallel(
  dates: unknown,
  values: unknown,
  label: string,
  opts?: { allowNull?: boolean },
): [string, number][] {
  if (!Array.isArray(dates) || !Array.isArray(values)) throw new Error(`${label}日期或数值不是数组`)
  if (dates.length !== values.length) throw new Error(`${label}日期与数值长度不一致（${dates.length} ≠ ${values.length}）`)
  if (dates.length === 0) throw new Error(`${label}为空`)
  const pairs: [string, number][] = []
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i]
    const value = values[i]
    if (opts?.allowNull && (value === null || value === undefined)) continue
    if (!isDate(date)) throw new Error(`${label}日期无效：${String(date)}`)
    if (!isPrice(value)) throw new Error(`${label}价格无效：${String(value)}（${String(date)}）`)
    pairs.push([date, value])
  }
  return normalizePairs(pairs, label)
}

type IndexHistoryFile = {
  indexes?: Record<string, { daily?: unknown }>
}

async function loadIndexDaily(key: 'sse' | 'hsi', signal: AbortSignal): Promise<[string, number][]> {
  const body = await loadDataJson<IndexHistoryFile>('index-history.json', { signal })
  const daily = body?.indexes?.[key]?.daily
  if (!Array.isArray(daily)) throw new Error(`index-history.json 缺少 indexes.${key}.daily`)
  const pairs: [string, number][] = []
  for (let i = 0; i < daily.length; i++) {
    const row = daily[i]
    if (!Array.isArray(row) || row.length < 2) throw new Error(`${key} 日线第 ${i + 1} 行格式无效`)
    pairs.push([row[0] as string, row[1] as number])
  }
  return normalizePairs(pairs, `${key} 日线`)
}

type PortfolioPriceFile = {
  symbol?: unknown
  currency?: unknown
  dates?: unknown
  adjClose?: unknown
}

async function loadEtfAdjClose(symbol: 'SPY' | 'QQQ', signal: AbortSignal): Promise<[string, number][]> {
  const body = await loadDataJson<PortfolioPriceFile>(`portfolio-prices/${symbol}.json`, { signal })
  if (body?.symbol !== symbol) throw new Error(`portfolio-prices/${symbol}.json 标的不符：${String(body?.symbol)}`)
  if (body.currency !== 'USD') throw new Error(`${symbol} 复权收盘币种不符`)
  return pairsFromParallel(body.dates, body.adjClose, `${symbol} adjClose`)
}

type FxHistoryFile = {
  history?: { dates?: unknown; series?: Record<string, unknown> } | null
}

async function loadFxCnyPerUnit(ccy: 'USD' | 'HKD', signal: AbortSignal): Promise<[string, number][]> {
  const body = await loadDataJson<FxHistoryFile>('fx.json', { signal })
  const hist = body?.history
  if (!hist || typeof hist !== 'object') throw new Error('fx.json 缺少 history')
  const series = hist.series?.[ccy]
  return pairsFromParallel(hist.dates, series, `fx ${ccy}`, { allowNull: true })
}

type PanoramaBenchmarkFile = {
  id?: unknown
  code?: unknown
  name?: unknown
  currency?: unknown
  prices?: unknown
  source?: unknown
}

async function loadPanoramaBenchmark(id: string, signal: AbortSignal): Promise<{ prices: [string, number][]; source: string }> {
  const body = await loadDataJson<PanoramaBenchmarkFile>(`return-benchmark-${id}.json`, { signal })
  const codes: Record<string, string> = { csi300: '000300.SH', csi500: '000905.SH', chinext: '399006.SZ', spx: 'SPX.US', ixic: 'IXIC.US' }
  const meta = byId.get(id)
  if (body?.id !== id || body.code !== codes[id] || body.currency !== meta?.currency || body.name !== meta?.label) throw new Error(`return-benchmark-${id}.json 标的不符：${String(body?.id)}`)
  if (!Array.isArray(body.prices)) throw new Error(`return-benchmark-${id}.json 缺少 prices`)
  const prices = normalizePairs(body.prices as [string, number][], id)
  const source = typeof body.source === 'string' && body.source.trim()
    ? body.source.trim()
    : `指数全景 return-benchmark-${id}.json（来源标注缺失）`
  return { prices, source }
}

function withFxSource(priceSource: string, ccy: 'USD' | 'HKD'): string {
  return `${priceSource}；汇率：人民币中间价 ${ccy}`
}

export async function loadBenchmark(id: string, signal: AbortSignal): Promise<BenchmarkSeries> {
  const meta = byId.get(id)
  if (!meta) throw new Error(`未知基准：${id}`)

  if (PANORAMA_IDS.has(id)) {
    const { prices, source } = await loadPanoramaBenchmark(id, signal)
    if (meta.currency === 'CNY') return { prices, fx: [], source }
    const fx = await loadFxCnyPerUnit(meta.currency, signal)
    return { prices, fx, source: withFxSource(source, meta.currency) }
  }

  if (id === 'sse') {
    const prices = await loadIndexDaily('sse', signal)
    return { prices, fx: [], source: '站内指数历史：上证指数日线收盘' }
  }
  if (id === 'hsi') {
    const [prices, fx] = await Promise.all([loadIndexDaily('hsi', signal), loadFxCnyPerUnit('HKD', signal)])
    return { prices, fx, source: withFxSource('站内指数历史：恒生指数日线收盘', 'HKD') }
  }
  if (id === 'spy') {
    const [prices, fx] = await Promise.all([loadEtfAdjClose('SPY', signal), loadFxCnyPerUnit('USD', signal)])
    return { prices, fx, source: withFxSource('站内组合价格：SPY ETF 复权收盘（含分红）', 'USD') }
  }
  if (id === 'qqq') {
    const [prices, fx] = await Promise.all([loadEtfAdjClose('QQQ', signal), loadFxCnyPerUnit('USD', signal)])
    return { prices, fx, source: withFxSource('站内组合价格：QQQ ETF 复权收盘（含分红）', 'USD') }
  }
  throw new Error(`未知基准：${id}`)
}
