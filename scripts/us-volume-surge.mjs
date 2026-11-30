// 美股成交量激增 / 急速涨跌：每个美股交易日收盘后扫描一次，写 public/data/us-volume-surge.json。
//
// 扫描范围（全部免密钥）：
//   - 标普 500 成分（public/data/sp500-members.json，scripts/refresh-sp500-membership.mjs 维护）
//   - Nasdaq-100 当日收盘成分（纳斯达克官网，失败退回快照）
//   - 站内公司库里的美股 / ADR（public/data/company-index.json）
//   - Yahoo 公开筛选器：当日成交量前 250（市值 ≥ 3 亿美元、股价 ≥ 2 美元）、涨幅榜、跌幅榜、最活跃——补进指数外的异动股
// 每只股票取 Yahoo 日线（约 3 个月），只用截至最近完整收盘日的 K 线：
//   量比 = 当日成交量 ÷ 前 20 个交易日平均成交量（不含当日）；1 日 / 5 日涨跌用复权收盘计算。
// 入榜：量比 ≥ 3；|1 日涨跌| ≥ 8%；|5 日涨跌| ≥ 20%。另需收盘价 ≥ 2 美元、当日成交 ≥ 10 万股。每榜最多 40 只。
//
// 用法：node scripts/us-volume-surge.mjs [--force] [--limit N]（--limit 只扫前 N 只，调试用）
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  SYMBOL_RE, getJson, latestUsSession, libraryIndex, mapPool, ndxSymbols, nyDate, readJson, round, yahooAuth,
} from './lib/us-scan-common.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUTPUT = resolve(ROOT, 'public/data/us-volume-surge.json')

export const THRESHOLDS = { volumeRatio: 3, move1d: 8, move5d: 20, minPrice: 2, minVolume: 100_000, avgWindow: 20, limit: 40 }
const SCREENER_MIN_CAP = 300_000_000

/** Yahoo 日线 → 按纽约日期升序的 K 线（同日多条取最后一条，缺价或缺量的日子丢弃） */
export function parseChartBars(body, symbol) {
  const row = body?.chart?.result?.[0]
  if (!row || row.meta?.symbol?.toUpperCase() !== symbol || !Array.isArray(row.timestamp)) throw new Error(`${symbol}: chart identity mismatch`)
  const quote = row.indicators?.quote?.[0] ?? {}
  const adj = row.indicators?.adjclose?.[0]?.adjclose
  const byDate = new Map()
  row.timestamp.forEach((ts, i) => {
    const date = nyDate(ts)
    const close = quote.close?.[i]
    const volume = quote.volume?.[i]
    const adjclose = Number.isFinite(adj?.[i]) && adj[i] > 0 ? adj[i] : close
    if (!date || !(close > 0) || !Number.isFinite(volume) || volume < 0) return
    byDate.set(date, { date, close, adjclose, volume })
  })
  return { bars: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), name: row.meta.longName || row.meta.shortName || null }
}

/**
 * 单只股票截至 session 的量价指标。最后一根 K 线不是 session（停牌、尚未更新）或历史不足 21 天时返回 null。
 * 均量只用前 20 个交易日，不含当日，避免当日放量把分母抬高。
 */
export function computeStats(bars, session, window = THRESHOLDS.avgWindow) {
  const upTo = bars.filter(bar => bar.date <= session)
  const last = upTo.at(-1)
  if (!last || last.date !== session || upTo.length < window + 1) return null
  const prior = upTo.slice(-window - 1, -1)
  const avgVolume = prior.reduce((sum, bar) => sum + bar.volume, 0) / window
  const prev = upTo.at(-2)
  const fiveAgo = upTo.length >= 6 ? upTo.at(-6) : null
  return {
    close: round(last.close, 4),
    volume: last.volume,
    avgVolume20: Math.round(avgVolume),
    volumeRatio: avgVolume > 0 ? round(last.volume / avgVolume, 2) : null,
    change1d: round((last.adjclose / prev.adjclose - 1) * 100, 2),
    change5d: fiveAgo ? round((last.adjclose / fiveAgo.adjclose - 1) * 100, 2) : null,
  }
}

const eligible = row => row.close >= THRESHOLDS.minPrice && row.volume >= THRESHOLDS.minVolume

/** 三张榜：放量（量比降序）、1 日急涨跌、5 日急涨跌（按绝对涨跌幅降序） */
export function selectLists(rows, t = THRESHOLDS) {
  const pool = rows.filter(eligible)
  const top = (filter, key) => pool.filter(filter).sort((a, b) => key(b) - key(a) || a.symbol.localeCompare(b.symbol)).slice(0, t.limit)
  return {
    volume: top(r => r.volumeRatio !== null && r.volumeRatio >= t.volumeRatio, r => r.volumeRatio),
    move1d: top(r => r.change1d !== null && Math.abs(r.change1d) >= t.move1d, r => Math.abs(r.change1d)),
    move5d: top(r => r.change5d !== null && Math.abs(r.change5d) >= t.move5d, r => Math.abs(r.change5d)),
  }
}

/** Yahoo 筛选器结果里的股票代码（只收合法代码；市值、股价过滤已在请求或这里完成） */
export function screenerSymbols(payloads) {
  const out = new Set()
  for (const payload of payloads) {
    for (const quote of payload?.finance?.result?.[0]?.quotes ?? []) {
      const symbol = typeof quote?.symbol === 'string' ? quote.symbol.toUpperCase() : ''
      if (!SYMBOL_RE.test(symbol) || quote.quoteType && quote.quoteType !== 'EQUITY') continue
      if (Number.isFinite(quote.marketCap) && quote.marketCap < SCREENER_MIN_CAP) continue
      if (Number.isFinite(quote.regularMarketPrice) && quote.regularMarketPrice < THRESHOLDS.minPrice) continue
      if (/OTC|PNK/i.test(`${quote.exchange ?? ''} ${quote.fullExchangeName ?? ''}`)) continue
      out.add(symbol)
    }
  }
  return out
}

async function screenerPayloads(auth) {
  const predefined = id => getJson(`https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?${new URLSearchParams({ scrIds: id, count: '100', start: '0' })}`)
  const byVolume = auth && getJson(`https://query1.finance.yahoo.com/v1/finance/screener?crumb=${encodeURIComponent(auth.crumb)}`, {
    method: 'POST',
    headers: { cookie: auth.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      offset: 0, size: 250, sortField: 'dayvolume', sortType: 'DESC', quoteType: 'EQUITY', userId: '', userIdType: 'guid',
      query: { operator: 'AND', operands: [
        { operator: 'EQ', operands: ['region', 'us'] },
        { operator: 'GT', operands: ['intradaymarketcap', SCREENER_MIN_CAP] },
        { operator: 'GT', operands: ['lastprice', THRESHOLDS.minPrice] },
      ] },
    }),
  })
  const settled = await Promise.allSettled([byVolume ?? Promise.reject(new Error('no auth')), predefined('day_gainers'), predefined('day_losers'), predefined('most_actives')])
  return { payloads: settled.filter(s => s.status === 'fulfilled').map(s => s.value), failed: settled.filter(s => s.status === 'rejected').length }
}

/** 入榜股票补市值与英文名（v7 quote 批量，需 crumb）；失败时市值留空 */
async function quoteDetails(symbols, auth) {
  const out = new Map()
  if (!auth || !symbols.length) return out
  for (let i = 0; i < symbols.length; i += 50) {
    const batch = symbols.slice(i, i + 50)
    try {
      const body = await getJson(`https://query1.finance.yahoo.com/v7/finance/quote?${new URLSearchParams({ symbols: batch.join(','), crumb: auth.crumb })}`, { headers: { cookie: auth.cookie } })
      for (const q of body?.quoteResponse?.result ?? []) {
        out.set(String(q.symbol).toUpperCase(), { marketCap: Number.isFinite(q.marketCap) && q.marketCap > 0 ? q.marketCap : null, name: q.longName || q.shortName || null })
      }
    } catch { /* 市值缺失不影响入榜 */ }
  }
  return out
}

export function buildDocument({ session, rows, lists, details, library, universe, issues, now }) {
  const decorate = row => {
    const lib = library.get(row.symbol)
    const info = details.get(row.symbol)
    return {
      symbol: row.symbol,
      name: lib?.name ?? info?.name ?? row.name ?? row.symbol,
      // 在公司库里时给出站内公司页的市场与原始代码（如 BRK.B），否则前端链到个股查询
      market: lib?.market ?? null, code: lib?.code ?? null,
      close: row.close, change1d: row.change1d, change5d: row.change5d,
      volume: row.volume, avgVolume20: row.avgVolume20, volumeRatio: row.volumeRatio,
      marketCap: info?.marketCap ?? null,
    }
  }
  return {
    schemaVersion: 1,
    asOf: session,
    generatedAt: now.toISOString(),
    source: 'Yahoo Finance 日线与公开筛选器；成分名单：标普 500 公开代理名单、纳斯达克 Nasdaq-100、站内公司库',
    thresholds: THRESHOLDS,
    universe: { ...universe, scanned: rows.length },
    lists: { volume: lists.volume.map(decorate), move1d: lists.move1d.map(decorate), move5d: lists.move5d.map(decorate) },
    issues,
  }
}

async function main() {
  const now = new Date()
  const force = process.argv.includes('--force')
  const limitArg = process.argv.indexOf('--limit')
  const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity
  const session = await latestUsSession(now)
  const prior = await readJson(OUTPUT)
  if (prior?.asOf === session && !force) {
    console.log(JSON.stringify({ skipped: true, asOf: session }))
    return
  }
  const issues = []
  const library = libraryIndex(JSON.parse(await readFile(resolve(ROOT, 'public/data/company-index.json'), 'utf8')))
  const spx = (JSON.parse(await readFile(resolve(ROOT, 'public/data/sp500-members.json'), 'utf8')).symbols ?? []).map(s => s.replaceAll('.', '-'))
  const ndx = await ndxSymbols(session)
  if (!ndx.live) issues.push(`Nasdaq-100 名单现取失败，用 ${ndx.asOf} 快照：${ndx.error}`)
  let auth = null
  try { auth = await yahooAuth() } catch (error) { issues.push(`Yahoo crumb 获取失败，跳过成交量筛选与市值：${error.message}`) }
  const screener = await screenerPayloads(auth)
  if (screener.failed) issues.push(`Yahoo 筛选器 ${screener.failed}/4 个未取到`)
  const fromScreener = screenerSymbols(screener.payloads)
  const base = new Set([...spx, ...ndx.symbols, ...library.keys()].filter(s => SYMBOL_RE.test(s)))
  const extra = [...fromScreener].filter(s => !base.has(s))
  const symbols = [...base, ...extra].slice(0, limit)

  const results = await mapPool(symbols, 6, async symbol => {
    const body = await getJson(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d`, {}, 12_000)
    const { bars, name } = parseChartBars(body, symbol)
    const stats = computeStats(bars, session)
    return stats && { symbol, name, ...stats }
  }, 60)
  const rows = results.map(r => r.value).filter(Boolean)
  const failed = results.filter(r => r.error).length
  const notCurrent = results.filter(r => r.value === null).length
  if (failed) issues.push(`${failed} 只股票日线未取到`)
  if (notCurrent) issues.push(`${notCurrent} 只股票当日无成交或历史不足 21 个交易日，未参与计算`)
  if (rows.length < symbols.length * 0.8) throw new Error(`Only ${rows.length}/${symbols.length} securities priced for ${session}; not publishing`)

  const lists = selectLists(rows)
  const picked = [...new Set([...lists.volume, ...lists.move1d, ...lists.move5d].map(r => r.symbol))]
  const details = await quoteDetails(picked, auth)
  const document = buildDocument({
    session, rows, lists, details, library, issues, now,
    universe: { spx: spx.length, ndx: ndx.symbols.length, ndxAsOf: ndx.asOf, library: library.size, screener: extra.length, total: symbols.length },
  })
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs；source 改名 sourceNote）
  writeDatasetFile(OUTPUT, document)
  console.log(JSON.stringify({ asOf: session, scanned: rows.length, total: symbols.length, volume: lists.volume.length, move1d: lists.move1d.length, move5d: lists.move5d.length, issues }))
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
