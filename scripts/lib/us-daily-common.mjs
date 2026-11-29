// 美股数据中心三个每日快照脚本（内部交易、分析师评级变动、热门股）共用的小工具：
// 通用请求（超时 + 有限重试）、Yahoo 匿名会话与批量报价、站内公司库代码映射、纽约日期。
// 只发不带任何个人信息的通用 User-Agent。
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export const GENERIC_UA = 'Mozilla/5.0 (compatible; MarketDataSnapshot/1.0)'
const YAHOO_HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }

/** GET 文本；5xx / 429 / 网络错误按 backoff 重试，其它 4xx 直接失败。 */
export async function fetchText(url, { headers = {}, timeoutMs = 20_000, retries = 2, backoffMs = 2_000 } = {}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await delay(backoffMs * attempt)
    try {
      const response = await fetch(url, { headers: { 'User-Agent': GENERIC_UA, ...headers }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' })
      const body = await response.text()
      if (response.ok) return body
      lastError = new Error(`HTTP ${response.status} ${url}`)
      if (response.status !== 429 && response.status < 500) break
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export async function fetchJson(url, options) {
  const text = await fetchText(url, options)
  try { return JSON.parse(text) } catch { throw new Error(`返回的不是 JSON：${url}`) }
}

/** Yahoo 匿名会话（cookie + crumb），与 server/stockLookup.mjs、collect-market-refresh.mjs 相同的取法。 */
export async function yahooSession() {
  const ua = { 'User-Agent': YAHOO_HEADERS['User-Agent'] }
  const first = await fetch('https://fc.yahoo.com', { headers: ua, redirect: 'manual', signal: AbortSignal.timeout(15_000) })
  const cookie = (first.headers.getSetCookie?.() ?? []).map(item => item.split(';')[0]).join('; ')
  // getcrumb 返回纯文本，带 Accept: application/json 会得到 406
  const crumb = await fetchText('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { ...ua, cookie }, timeoutMs: 15_000 })
  if (!crumb || crumb.startsWith('{') || crumb.startsWith('<')) throw new Error('Yahoo 匿名会话无效（crumb）')
  return { cookie, crumb }
}

export async function yahooJson(session, url, options = {}) {
  const sep = url.includes('?') ? '&' : '?'
  return fetchJson(`${url}${sep}crumb=${encodeURIComponent(session.crumb)}`, { ...options, headers: { ...YAHOO_HEADERS, cookie: session.cookie } })
}

/** Yahoo v7 批量报价：返回 Map(symbol → quote)。单批失败只丢该批。 */
export async function yahooQuotes(session, symbols, { batchSize = 40 } = {}) {
  const quotes = new Map()
  const errors = []
  const unique = [...new Set(symbols.filter(Boolean))]
  for (let index = 0; index < unique.length; index += batchSize) {
    const batch = unique.slice(index, index + batchSize)
    try {
      const data = await yahooJson(session, `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${batch.map(encodeURIComponent).join(',')}`)
      for (const quote of data?.quoteResponse?.result ?? []) if (quote?.symbol) quotes.set(String(quote.symbol).toUpperCase(), quote)
    } catch (error) {
      errors.push(`${batch[0]}…：${error.message}`)
    }
  }
  return { quotes, errors }
}

/** 并发上限内依次处理 items；fn 抛错由调用方自行捕获。 */
export async function mapPool(items, concurrency, fn) {
  const out = new Array(items.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      out[index] = await fn(items[index], index)
    }
  }))
  return out
}

/** 统一代码写法：大写，BRK-B / BRK/B → BRK.B。 */
export const normalizeTicker = value => String(value ?? '').trim().toUpperCase().replace(/[-/]/g, '.')

const LIB_PRIORITY = { us: 0, ndx: 1, adr: 2 }

/**
 * 站内美股公司库（标普 500 = us、纳指 100 补充 = ndx、美股非标普 = adr）：Map(代码 → { m, n })。
 * 来自 public/data/company-index.json（scripts/build-company-index.mjs 生成）。
 */
export function libraryFromIndex(index) {
  const map = new Map()
  for (const entry of index?.items ?? []) {
    if (!(entry?.m in LIB_PRIORITY) || !entry.c) continue
    const key = normalizeTicker(entry.c)
    const prev = map.get(key)
    if (!prev || LIB_PRIORITY[entry.m] < LIB_PRIORITY[prev.m]) map.set(key, { m: entry.m, n: entry.n ?? '' })
  }
  return map
}

export function loadLibrary(file) {
  return libraryFromIndex(JSON.parse(readFileSync(file, 'utf8')))
}

const nyDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Date / 毫秒 → 纽约日期 YYYY-MM-DD */
export const nyDate = value => nyDateFormat.format(new Date(value))

/** 自然日相差天数（b - a），参数均为 YYYY-MM-DD。 */
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** 有限数字或 null */
export const finite = value => (typeof value === 'number' && Number.isFinite(value) ? value : null)
