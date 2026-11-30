// 美股市场新闻：与「个股查询 · 新闻」同一来源（Yahoo Finance 新闻搜索 v1/finance/search），
// 改为按大盘指数、宽基 ETF 和大市值龙头逐个查询后合并去重，另用 Yahoo Finance RSS 兜底。
// 输出 public/data/us-market-news.json，由 .github/workflows/us-market-news.yml 每天刷新数次。
//
// 为什么不直接复用 /api/grid-market?kind=lookup-news：那条接口一次只查一个代码、且丢掉了 relatedTickers；
// 市场新闻要合并十几个代码，静态文件在 GitHub Pages 与 Vercel 上表现一致，也不占用函数调用。
//
// 合并规则：与上次文件的条目按 id 取并集，只保留最近 WINDOW_DAYS 天、最多 MAX_ITEMS 条；
// 全部来源都失败时不写文件（沿用旧文件），工作流报错。
//
// 用法：node scripts/us-market-news.mjs [--out FILE]
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

const OUTPUT = fileURLToPath(new URL('../public/data/us-market-news.json', import.meta.url))
const USER_AGENT = 'Mozilla/5.0 (compatible; market-data-bot/1.0)'
/** 大盘指数、宽基 ETF、市值前列个股：搜索接口按代码返回相关新闻 */
export const QUERIES = ['^GSPC', '^IXIC', '^DJI', 'SPY', 'QQQ', 'IWM', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO']
export const RSS_SYMBOLS = ['^GSPC', '^IXIC', '^DJI', 'SPY', 'QQQ']
export const WINDOW_DAYS = 4
export const MAX_ITEMS = 150
const TICKER = /^[A-Z0-9^][A-Z0-9.\-=^]{0,11}$/

const clean = text => String(text ?? '').replace(/\s+/g, ' ').trim()
const decode = text => text
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')

function validUrl(value) {
  try {
    const url = new URL(String(value))
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch { return null }
}

/** Yahoo 搜索接口的 news[] → 统一条目；缺标题、链接或时间的丢弃 */
export function parseSearchNews(payload) {
  const out = []
  for (const raw of payload?.news ?? []) {
    const seconds = Number(raw?.providerPublishTime)
    const title = clean(raw?.title)
    const url = validUrl(raw?.link)
    if (!Number.isFinite(seconds) || seconds <= 0 || !title || !url) continue
    const tickers = [...new Set((Array.isArray(raw.relatedTickers) ? raw.relatedTickers : [])
      .map(value => String(value).toUpperCase()).filter(value => TICKER.test(value)))]
    out.push({
      id: clean(raw.uuid) || url,
      title,
      url,
      publisher: clean(raw.publisher) || null,
      time: new Date(seconds * 1000).toISOString(),
      tickers,
    })
  }
  return out
}

/** Yahoo Finance RSS（headline?s=…）→ 统一条目；RSS 不带相关代码，tickers 留空 */
export function parseRss(xml) {
  const out = []
  for (const match of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = name => {
      const m = match[1].match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))
      return m ? clean(decode(m[1])) : ''
    }
    const time = Date.parse(tag('pubDate'))
    const title = tag('title')
    const url = validUrl(tag('link'))
    if (!Number.isFinite(time) || !title || !url) continue
    out.push({ id: tag('guid') || url, title, url, publisher: tag('source') || null, time: new Date(time).toISOString(), tickers: [] })
  }
  return out
}

/** 按 id（及标题）去重：先到的条目保留，后到条目只补充代码；按时间倒序，截取时间窗与条数 */
export function mergeNews(lists, { now = new Date(), windowDays = WINDOW_DAYS, max = MAX_ITEMS } = {}) {
  const byId = new Map()
  const byTitle = new Map()
  for (const list of lists) {
    for (const item of list ?? []) {
      const key = item.title.toLowerCase()
      const existing = byId.get(item.id) ?? byTitle.get(key)
      if (existing) {
        existing.tickers = [...new Set([...existing.tickers, ...item.tickers])]
        if (!existing.publisher && item.publisher) existing.publisher = item.publisher
        continue
      }
      const copy = { ...item, tickers: [...item.tickers] }
      byId.set(item.id, copy)
      byTitle.set(key, copy)
    }
  }
  const floor = now.getTime() - windowDays * 86_400_000
  const ceiling = now.getTime() + 15 * 60_000
  return [...byId.values()]
    .filter(item => { const t = Date.parse(item.time); return t >= floor && t <= ceiling })
    .sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id))
    .slice(0, max)
}

async function fetchWithTimeout(url, accept, timeoutMs = 20_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': USER_AGENT, Accept: accept } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response
  } finally {
    clearTimeout(timer)
  }
}

async function collect() {
  const search = []
  const failed = []
  for (const query of QUERIES) {
    try {
      const url = `https://query1.finance.yahoo.com/v1/finance/search?${new URLSearchParams({ q: query, quotesCount: '0', newsCount: '30' })}`
      search.push(parseSearchNews(await (await fetchWithTimeout(url, 'application/json')).json()))
    } catch (error) {
      failed.push(`${query}: ${error.message}`)
    }
    await delay(500)
  }
  let rss = []
  let rssError = null
  try {
    const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?${new URLSearchParams({ s: RSS_SYMBOLS.join(','), region: 'US', lang: 'en-US' })}`
    rss = parseRss(await (await fetchWithTimeout(url, 'application/rss+xml, text/xml')).text())
  } catch (error) {
    rssError = error.message
  }
  return { search, failed, rss, rssError }
}

export function buildFile({ previous, search, failed, rss, rssError, now = new Date() }) {
  const fresh = search.flat().length + rss.length
  if (!fresh) throw new Error(`所有新闻来源都失败：${[...failed, rssError].filter(Boolean).join('；')}`)
  // 新抓到的条目优先（代码最全），旧文件条目只用来保留时间窗内已下线的新闻
  const items = mergeNews([...search, rss, previous?.items ?? []], { now })
  return {
    schemaVersion: 1,
    fetchedAt: now.toISOString(),
    source: 'Yahoo Finance 新闻（搜索接口 + RSS）',
    sourceUrl: 'https://finance.yahoo.com/topic/stock-market-news/',
    queries: QUERIES,
    status: {
      searchOk: QUERIES.length - failed.length,
      searchFailed: failed,
      rssOk: rssError === null,
    },
    items,
  }
}

async function main(argv) {
  const out = argv.includes('--out') ? resolve(argv[argv.indexOf('--out') + 1]) : OUTPUT
  const previous = readJson(out, null)
  const file = buildFile({ previous, ...await collect() })
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs；source → sourceNote、status → fetchStatus）；除时间戳外没变不写
  const written = writeJsonIfChanged(out, envelopeFor('us-market-news.json', file))
  console.error(`美股新闻：${file.items.length} 条（搜索成功 ${file.status.searchOk}/${QUERIES.length}，RSS ${file.status.rssOk ? '正常' : '失败'}）；${written ? '已写入' : '内容未变'}`)
  if (file.status.searchFailed.length) console.error(`  失败：${file.status.searchFailed.join('；')}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.stack ?? error.message)
    process.exit(1)
  })
}
