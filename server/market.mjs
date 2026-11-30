import { dispatchLookup } from './stockLookup.mjs'
import { dispatchUsDataCenter } from './usDataCenter.mjs'
import { proportionalAdjust } from '../scripts/lib/proportional-adjust.mjs'

// 个股日线：沪深 sh/sz 六位、港股 hk 五位（腾讯前复权日线）；美股 us + 代码（Yahoo chart 日线，拆股调整）
const symbolPattern = /^(?:(sh|sz)\d{6}|hk\d{5})$/
const usCandlePattern = /^us([A-Z][A-Z.-]{0,9})$/
// r_hk 后接五位个股代码，或 HSI / HSTECH / HSCEI 等港股指数代码
const quoteSymbolPattern = /^(?:(sh|sz)\d{6}|r_hk(?:\d{5}|[A-Z]{2,8})|us[A-Z0-9.]{1,10})$/
// 美股指数只放行这三只（全球行情页美股 K 线用），不开放任意 ^ 代码
const usIndexTickers = new Map([['us^GSPC', '^GSPC'], ['us^IXIC', '^IXIC'], ['us^DJI', '^DJI']])
/** 美股代码 → Yahoo 代码（BRK.B → BRK-B）；不合规返回 null。代码本身限定 ^[A-Z.-]{1,10}$ 且首字母；指数见 usIndexTickers */
export function yahooTickerOf(symbol) {
  if (usIndexTickers.has(symbol)) return usIndexTickers.get(symbol)
  const m = typeof symbol === 'string' ? usCandlePattern.exec(symbol) : null
  if (!m || /[.-]{2}|[.-]$/.test(m[1])) return null
  return m[1].replace(/\./g, '-')
}

const round4 = n => Math.round(n * 10_000) / 10_000

/** Yahoo v8 chart（interval=1d）→ 腾讯 fqkline 同形结构 { data: { [symbol]: { day: [[date, open, close, high, low, volume]] } } }。
 * 日期按交易所时区取当地交易日；缺值的行丢弃；高低价夹到开收价之外（Yahoo 拆股调整后偶有浮点误差）。 */
export function parseYahooCandles(json, symbol) {
  const result = json?.chart?.result?.[0]
  const meta = result?.meta ?? {}
  const ts = Array.isArray(result?.timestamp) ? result.timestamp : []
  const q = result?.indicators?.quote?.[0] ?? {}
  const timeZone = typeof meta.exchangeTimezoneName === 'string' ? meta.exchangeTimezoneName : 'America/New_York'
  const rows = new Map()
  ts.forEach((t, i) => {
    const [open, close, high, low, volume] = ['open', 'close', 'high', 'low', 'volume'].map(k => Number(q[k]?.[i] ?? NaN))
    if (!Number.isFinite(t) || ![open, close, high, low].every(v => Number.isFinite(v) && v > 0)) return
    let date
    try { date = new Date(t * 1000).toLocaleDateString('sv-SE', { timeZone }) } catch { date = new Date(t * 1000).toISOString().slice(0, 10) }
    rows.set(date, [date, round4(open), round4(close), round4(Math.max(high, open, close)), round4(Math.min(low, open, close)), Number.isFinite(volume) && volume > 0 ? volume : 0])
  })
  return {
    code: 0,
    source: 'yahoo',
    adjustment: 'split',
    currency: typeof meta.currency === 'string' ? meta.currency : null,
    data: { [symbol]: { day: [...rows.values()].sort((a, b) => a[0].localeCompare(b[0])) } },
  }
}

const tencentRows = rows => (Array.isArray(rows) ? rows : [])
  .map(r => ({ date: r[0], open: Number(r[1]), close: Number(r[2]), high: Number(r[3]), low: Number(r[4]) }))
  .filter(b => typeof b.date === 'string' && [b.open, b.close, b.high, b.low].every(Number.isFinite))

/**
 * adjust=tr：按分红比例复权（L-095 修复，docs/research/etf-adjust-audit-2026-11-30/FIX-NOTES.md）。
 * 腾讯前复权（qfq）是减法、后复权（hfq）是加法，都不按比例；这里同时取不复权（day）与前复权，用 proportionalFromPair 同一份实现合成。
 * 返回 { adjustment: 'tr', startFactor, data: { [symbol]: { trday } } }：本页最后一天 = 不复权价。
 * 分页：前端把较新一页的 startFactor 作为 factor 传给相邻较早一页，并让两页重叠一天，按重叠日缩放拼接（首尾相接、不必估计拆分）。
 */
export async function trCandles(symbol, begin, end, factor, fetchImpl, signal) {
  const urlOf = fq => `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?${new URLSearchParams({ param: `${symbol},day,${begin},${end},640,${fq}` })}`
  const [rawRes, qfqRes] = await Promise.all([fetchImpl(urlOf(''), { signal, redirect: 'error' }), fetchImpl(urlOf('qfq'), { signal, redirect: 'error' })])
  if (!rawRes.ok || !qfqRes.ok) return null
  const [rawJson, qfqJson] = await Promise.all([rawRes.json(), qfqRes.json()])
  const raw = tencentRows(rawJson?.data?.[symbol]?.day)
  const qNode = qfqJson?.data?.[symbol]
  // 指数没有前复权，腾讯只回 day
  const qfq = tencentRows(qNode?.qfqday?.length ? qNode.qfqday : qNode?.day)
  const adjusted = proportionalAdjust(raw, qfq, factor ? { endFactor: factor } : {})
  return {
    code: 0, source: 'tencent', adjustment: 'tr', startFactor: adjusted.startFactor,
    data: { [symbol]: { trday: adjusted.bars.map(b => [b.date, b.open, b.close, b.high, b.low]) } },
  }
}

const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value

export async function handleMarket(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: '只支持 GET 请求' })
  }
  const { kind, symbol, symbols, begin, end, period, adjust, factor } = req.query
  if (typeof kind === 'string' && kind.startsWith('lookup-')) {
    return dispatchLookup(req, res)
  }
  if (typeof kind === 'string' && kind.startsWith('usdc-')) {
    return dispatchUsDataCenter(req, res)
  }
  // 日线复权：默认前复权（网格等既有调用，网格价位要和成交价可比）；adjust=tr 按分红比例复权（/lab/etf-signal-plans 等）；
  // adjust=hfq 仍可用但为加法复权，收益失真，不要再用于研究口径。CDN 缓存按完整 URL，缓存键自带 adjust / factor。
  const candleAdjust = adjust === 'tr' ? 'tr' : adjust === 'hfq' ? 'hfq' : 'qfq'
  if (candleAdjust === 'tr' && kind === 'candles' && typeof symbol === 'string' && /^(sh|sz)\d{6}$/.test(symbol)
    && validDate(begin) && validDate(end) && begin <= end) {
    const f = factor === undefined ? null : typeof factor === 'string' && /^\d{1,4}(\.\d{1,15})?$/.test(factor) && Number(factor) > 0 ? Number(factor) : NaN
    if (Number.isNaN(f)) return res.status(400).json({ error: '行情查询参数无效' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 7_000)
    try {
      const payload = await trCandles(symbol, begin, end, f, fetch, controller.signal)
      if (!payload) return res.status(502).json({ error: '行情源暂时不可用' })
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300')
      return res.status(200).json(payload)
    } catch {
      return res.status(controller.signal.aborted ? 504 : 502).json({ error: controller.signal.aborted ? '行情源请求超时' : '行情源暂时不可用' })
    } finally {
      clearTimeout(timer)
    }
  }
  let url
  let yahoo = false
  if (kind === 'quotes' && typeof symbols === 'string' && symbols.length <= 899
    && symbols.split(',').length <= 100 && symbols.split(',').every(s => quoteSymbolPattern.test(s))) {
    url = `https://qt.gtimg.cn/q=${symbols}`
  } else if (kind === 'candles' && typeof symbol === 'string' && symbolPattern.test(symbol)
    && validDate(begin) && validDate(end) && begin <= end) {
    url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?${new URLSearchParams({ param: `${symbol},day,${begin},${end},640,${candleAdjust}` })}`
  } else if (kind === 'candles' && yahooTickerOf(symbol) && validDate(begin) && validDate(end) && begin <= end) {
    const period1 = Math.floor(Date.parse(begin) / 1000), period2 = Math.floor(Date.parse(end) / 1000) + 86_400
    url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooTickerOf(symbol))}?${new URLSearchParams({ period1: String(period1), period2: String(period2), interval: '1d', events: 'split' })}`
    yahoo = true
  } else if (kind === 'index-history' && ['sh000300', 'sh000852', 'sh000001', 'sz399106', 'sz399001', 'sz399006'].includes(symbol)
    && ['day', 'week', 'month'].includes(period)) {
    url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?${new URLSearchParams({ param: `${symbol},${period},,,${period === 'month' ? 800 : 640},qfq` })}`
  } else if (kind === 'index-amount-history' && ['sh000001', 'sz399106'].includes(symbol)
    && ['day', 'week', 'month'].includes(period)) {
    url = `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?${new URLSearchParams({ param: `${symbol},${period},,,${period === 'month' ? 800 : 640},qfq` })}`
  } else {
    return res.status(400).json({ error: '行情查询参数无效' })
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7_000)
  try {
    // Yahoo 不带浏览器 UA 会直接 429
    const upstream = await fetch(url, { signal: controller.signal, redirect: 'error', ...(yahoo ? { headers: { 'User-Agent': 'Mozilla/5.0' } } : {}) })
    if (yahoo && upstream.status === 404) {
      // 代码不存在 / 已退市：返回空日线，由页面显示空状态
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300')
      return res.status(200).json(parseYahooCandles(null, symbol))
    }
    if (!upstream.ok) return res.status(502).json({ error: '行情源暂时不可用' })
    if (kind === 'quotes') {
      const bytes = Buffer.from(await upstream.arrayBuffer())
      res.setHeader('Content-Type', 'text/plain; charset=gbk')
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30')
      return res.status(200).send(bytes)
    }
    const payload = yahoo ? parseYahooCandles(await upstream.json(), symbol) : await upstream.json()
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300')
    return res.status(200).json(payload)
  } catch {
    return res.status(controller.signal.aborted ? 504 : 502).json({ error: controller.signal.aborted ? '行情源请求超时' : '行情源暂时不可用' })
  } finally {
    clearTimeout(timer)
  }
}

export function marketMiddleware(req, res, next) {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname !== '/api/grid-market') return next()
  const query = Object.fromEntries(url.searchParams)
  for (const key of url.searchParams.keys()) if (url.searchParams.getAll(key).length > 1) query[key] = undefined
  const adapter = {
    setHeader: (key, value) => res.setHeader(key, value),
    status(code) { res.statusCode = code; return this },
    json(payload) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(payload)) },
    send(payload) { res.end(payload) },
  }
  void handleMarket({ method: req.method, query }, adapter)
}
