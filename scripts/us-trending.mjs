// 美股数据中心「今日热门股」每日快照 → public/data/us-trending.json
//
// 来源（都免登录、无需密钥）：
// - Yahoo Finance 美国区热门代码（v1/finance/trending/US）：按 Yahoo 用户搜索 / 浏览热度排序，混有加密货币等，只留股票和 ETF；
// - ApeWisdom（apewisdom.io/api，统计 Reddit 股票讨论区近 24 小时提及次数）：取前 FEED_LIMIT 名；
// - Stocktwits 热门代码（api.stocktwits.com/api/2/trending/symbols.json）：每次试一次，目前被 Cloudflare 人机验证拦下
//   （返回 HTML 挑战页），记为 blocked，不绕过。
// 价格与涨跌幅统一用 Yahoo v7 批量报价补齐（收盘后快照，不是盘中实时）。
// 某个来源失败时沿用上次快照中的该来源（标 ok:false），Yahoo 与 ApeWisdom 都失败才不写文件；有失败时退出码 1。
//
// 用法：node scripts/us-trending.mjs [--out FILE]
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { fetchJson, fetchText, finite, loadLibrary, normalizeTicker, nyDate, yahooJson, yahooQuotes, yahooSession } from './lib/us-daily-common.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = resolve(ROOT, 'public/data/us-trending.json')
export const FEED_LIMIT = 25
const KEEP_TYPES = new Set(['EQUITY', 'ETF'])

export const SOURCES = {
  yahoo: { label: 'Yahoo Finance 热门代码', url: 'https://finance.yahoo.com/markets/stocks/trending/', api: 'https://query1.finance.yahoo.com/v1/finance/trending/US?count=40' },
  apewisdom: { label: 'ApeWisdom · Reddit 提及次数', url: 'https://apewisdom.io/', api: 'https://apewisdom.io/api/v1.0/filter/all-stocks/page/1' },
  stocktwits: { label: 'Stocktwits 热门代码', url: 'https://stocktwits.com/sentiment/trending', api: 'https://api.stocktwits.com/api/2/trending/symbols.json' },
}

const validTicker = symbol => /^[A-Z][A-Z0-9.]{0,9}$/.test(symbol)

/** Yahoo 热门代码 → [{ symbol, rank }]（去掉 BTC-USD、期货 =F、指数 ^ 等非股票写法） */
export function parseYahooTrending(json) {
  const quotes = json?.finance?.result?.[0]?.quotes
  if (!Array.isArray(quotes)) throw new Error('Yahoo 热门代码格式异常')
  return quotes.map(item => String(item?.symbol ?? '').toUpperCase()).filter(symbol => /^[A-Z][A-Z0-9-]{0,9}$/.test(symbol) && !/-USD$/.test(symbol))
    .map((symbol, index) => ({ symbol: normalizeTicker(symbol), rank: index + 1 }))
}

/** ApeWisdom → [{ symbol, rank, mentions, mentions24hAgo, rank24hAgo }] */
export function parseApeWisdom(json) {
  if (!Array.isArray(json?.results)) throw new Error('ApeWisdom 格式异常')
  return json.results.map(item => ({
    symbol: normalizeTicker(item.ticker),
    rank: Number(item.rank),
    mentions: finite(Number(item.mentions)),
    mentions24hAgo: finite(Number(item.mentions_24h_ago)),
    rank24hAgo: finite(Number(item.rank_24h_ago)),
  })).filter(item => validTicker(item.symbol) && Number.isFinite(item.rank)).sort((a, b) => a.rank - b.rank)
}

/** Stocktwits → [{ symbol, rank }]；返回 HTML（Cloudflare 挑战页）时报 blocked */
export function parseStocktwits(text) {
  if (/^\s*</.test(text)) {
    const error = new Error('返回 Cloudflare 人机验证页，免登录脚本无法读取')
    error.blocked = true
    throw error
  }
  const json = JSON.parse(text)
  if (!Array.isArray(json?.symbols)) throw new Error('Stocktwits 格式异常')
  return json.symbols.map((item, index) => ({ symbol: normalizeTicker(item.symbol), rank: index + 1 })).filter(item => validTicker(item.symbol))
}

/** 给热门列表配上 Yahoo 报价；只留股票和 ETF，重新编号，最多 limit 个。 */
export function attachQuotes(items, quotes, library, limit = FEED_LIMIT) {
  const rows = []
  for (const item of items) {
    const quote = quotes.get(item.symbol) ?? quotes.get(item.symbol.replace(/\./g, '-'))
    if (!quote || !KEEP_TYPES.has(quote.quoteType)) continue
    const price = finite(quote.regularMarketPrice)
    if (price === null) continue
    const { symbol, rank, ...extra } = item
    rows.push({
      rank: rows.length + 1,
      sourceRank: rank,
      symbol,
      name: String(quote.shortName ?? quote.longName ?? symbol),
      type: quote.quoteType,
      price,
      changePct: finite(quote.regularMarketChangePercent),
      marketCap: finite(quote.marketCap),
      quoteTime: Number.isFinite(quote.regularMarketTime) ? new Date(quote.regularMarketTime * 1000).toISOString() : null,
      lib: library.get(symbol)?.m ?? null,
      ...extra,
    })
    if (rows.length >= limit) break
  }
  return rows
}

export function buildSnapshot({ results, previous, fetchedAt }) {
  const sources = {}
  const errors = []
  for (const key of Object.keys(SOURCES)) {
    const meta = { label: SOURCES[key].label, url: SOURCES[key].url }
    const result = results[key]
    if (result?.rows) { sources[key] = { ...meta, ok: true, fetchedAt, rows: result.rows }; continue }
    const old = previous?.sources?.[key]
    const blocked = !!result?.blocked
    if (!blocked) errors.push(`${key}: ${result?.error ?? '未取到'}`)
    sources[key] = { ...meta, ok: false, blocked, fetchedAt: blocked ? null : old?.fetchedAt ?? null, error: String(result?.error ?? '未取到').slice(0, 200), rows: blocked ? [] : old?.rows ?? [] }
  }
  const times = Object.values(sources).flatMap(source => source.rows.map(row => row.quoteTime)).filter(Boolean).sort()
  const quoteTime = times.at(-1) ?? null
  return {
    snapshot: { schemaVersion: 1, fetchedAt, asOf: quoteTime ? nyDate(quoteTime) : null, quoteTime, sources },
    errors,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const out = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : OUT
  const library = loadLibrary(resolve(ROOT, 'public/data/company-index.json'))
  const lists = {}
  const results = {}
  let session = null
  try { session = await yahooSession() } catch (error) { console.error(`Yahoo 会话失败：${error.message}`) }
  const tasks = {
    yahoo: async () => parseYahooTrending(await (session ? yahooJson(session, SOURCES.yahoo.api) : fetchJson(SOURCES.yahoo.api))),
    apewisdom: async () => parseApeWisdom(await fetchJson(SOURCES.apewisdom.api)),
    stocktwits: async () => parseStocktwits(await fetchText(SOURCES.stocktwits.api, { headers: { Accept: 'application/json' }, retries: 0 }).catch(error => {
      // 403 + 挑战页也按 blocked 处理
      if (/HTTP 403/.test(error.message)) { const blocked = new Error('HTTP 403（Cloudflare 人机验证），免登录脚本无法读取'); blocked.blocked = true; throw blocked }
      throw error
    })),
  }
  for (const [key, task] of Object.entries(tasks)) {
    try { lists[key] = (await task()).slice(0, FEED_LIMIT * 2) } catch (error) {
      results[key] = { error: error.message, blocked: !!error.blocked }
      console.error(`${key}: ${error.blocked ? '被拦截' : '失败'} ${error.message}`)
    }
  }
  if (Object.keys(lists).length) {
    if (!session) for (const key of Object.keys(lists)) results[key] = { error: 'Yahoo 报价不可用' }
    else {
      const { quotes, errors } = await yahooQuotes(session, Object.values(lists).flat().map(item => item.symbol.replace(/\./g, '-')))
      if (errors.length) console.error(`报价部分失败：${errors.join('；')}`)
      for (const [key, items] of Object.entries(lists)) {
        const rows = attachQuotes(items, quotes, library)
        results[key] = rows.length ? { rows } : { error: '配不上任何股票报价' }
        console.log(`${key}: ${rows.length} 只`)
      }
    }
  }
  const { snapshot, errors } = buildSnapshot({ results, previous: readJson(out, null), fetchedAt: new Date().toISOString() })
  if (!results.yahoo?.rows && !results.apewisdom?.rows) { console.error('Yahoo 与 ApeWisdom 都没取到，保留原文件'); process.exit(1) }
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs）；除时间戳外没变不写
  console.log(writeJsonIfChanged(out, envelopeFor('us-trending.json', snapshot)) ? `已写入 ${out}（行情日 ${snapshot.asOf}）` : '内容未变')
  if (errors.length) { console.error(`部分来源失败：${errors.join('；')}`); process.exit(1) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exit(1) })
}
