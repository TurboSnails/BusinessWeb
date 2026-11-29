// 美股收盘后扫描（成交量激增 / 期权成交异常）共用的取数工具：Yahoo 请求与 crumb、纽约日期、并发池、
// 站内公司库索引、指数成分名单（Nasdaq-100 现取，失败退回快照；标普 100 用快照）。
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { completedSessions, parseNdxMembers } from '../us-market-breadth.mjs'

export const YAHOO_HEADERS = {
  'User-Agent': 'Mozilla/5.0',
  Accept: 'application/json, text/plain, */*',
  Origin: 'https://finance.yahoo.com',
  Referer: 'https://finance.yahoo.com/',
}
export const SYMBOL_RE = /^[A-Z][A-Z0-9-]{0,9}$/

const nyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Unix 秒 → 纽约日期 YYYY-MM-DD；无效时返回 null */
export const nyDate = seconds => (Number.isFinite(seconds) && seconds > 0 ? nyFormat.format(new Date(seconds * 1000)) : null)
export const round = (value, digits = 2) => (Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null)

export async function get(url, options = {}, timeoutMs = 15_000) {
  const response = await fetch(url, { ...options, headers: { ...YAHOO_HEADERS, ...options.headers }, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`HTTP ${response.status} ${new URL(url).hostname}`)
  return response
}
export const getJson = async (url, options, timeoutMs) => (await get(url, options, timeoutMs)).json()

/** Yahoo v7 接口需要 cookie + crumb（与 server/usDataCenter.mjs 同一流程）；不需要账号或密钥 */
export async function yahooAuth() {
  const response = await fetch('https://fc.yahoo.com', { headers: YAHOO_HEADERS, redirect: 'manual', signal: AbortSignal.timeout(15_000) })
  const cookie = (response.headers.getSetCookie?.() ?? []).map(value => value.split(';')[0]).join('; ')
  const crumb = await (await get('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { cookie } })).text()
  if (!crumb || crumb.startsWith('{') || /too many requests/i.test(crumb)) throw new Error('Yahoo authentication failed')
  return { cookie, crumb }
}

/** 有界并发：每个 worker 处理完一项后停 delayMs，避免触发限流。fn 抛错记为 { error } */
export async function mapPool(items, concurrency, fn, delayMs = 0) {
  const out = new Array(items.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      try { out[index] = { value: await fn(items[index], index) } } catch (error) { out[index] = { error: error?.message ?? String(error) } }
      if (delayMs) await delay(delayMs)
    }
  }))
  return out
}

export async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

export async function writeJson(file, document) {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(document) + '\n')
  await rename(tmp, file)
}

const MARKET_PRIORITY = { us: 0, adr: 1, ndx: 2 }
/** 公司库里的美股上市公司：代码 → { market, name }，用于站内公司页链接与中文名 */
export function libraryIndex(companyIndex) {
  const map = new Map()
  for (const item of companyIndex?.items ?? []) {
    if (!(item?.m in MARKET_PRIORITY) || typeof item.c !== 'string') continue
    const symbol = item.c.toUpperCase().replaceAll('.', '-')
    if (!SYMBOL_RE.test(symbol)) continue
    const prior = map.get(symbol)
    if (!prior || MARKET_PRIORITY[item.m] < MARKET_PRIORITY[prior.market]) map.set(symbol, { market: item.m, code: item.c, name: item.n || item.c })
  }
  return map
}

/** 最近一个已完整收盘的美股交易日：以 ^GSPC 日线为日历（盘中运行时不把当天算进来） */
export async function latestUsSession(now = new Date()) {
  const body = await getJson('https://query2.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=1mo&interval=1d')
  const sessions = completedSessions(body, '^GSPC', now)
  if (!sessions.length) throw new Error('No completed US session found')
  return sessions.at(-1)
}

const NDX_SOURCE = 'https://indexes.nasdaqomx.com/index/weighting/ndx'
/** Nasdaq-100 当日收盘成分（纳斯达克官网接口，免密钥）；失败时退回快照 */
export async function ndxSymbols(date) {
  try {
    const response = await get(new URL('/Index/WeightingData', NDX_SOURCE), {
      method: 'POST',
      headers: { referer: NDX_SOURCE, 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id: 'NDX', tradeDate: `${date}T00:00:00`, timeOfDay: 'EOD' }),
    })
    return { symbols: parseNdxMembers(await response.json()).map(m => m.symbol), source: NDX_SOURCE, asOf: date, live: true }
  } catch (error) {
    return { ...NDX_SNAPSHOT, live: false, error: error.message }
  }
}

/** Nasdaq-100 快照：2026-11-27 收盘成分（纳斯达克官网 WeightingData），只在现取失败时使用 */
export const NDX_SNAPSHOT = {
  asOf: '2026-11-27', source: NDX_SOURCE,
  symbols: ['AAPL', 'ABNB', 'ADBE', 'ADI', 'ADP', 'ADSK', 'AEP', 'ALAB', 'ALNY', 'AMAT', 'AMD', 'AMGN', 'AMZN', 'APP', 'ARM', 'ASML', 'AVGO', 'AXON', 'BKNG', 'BKR', 'CCEP', 'CDNS', 'CEG', 'CMCSA', 'COST', 'CPRT', 'CRWD', 'CRWV', 'CSCO', 'CSX', 'CTAS', 'DASH', 'DDOG', 'DXCM', 'EXC', 'FANG', 'FAST', 'FER', 'FTNT', 'GEHC', 'GILD', 'GOOG', 'GOOGL', 'HON', 'HONA', 'IDXX', 'INTC', 'INTU', 'ISRG', 'KDP', 'KLAC', 'LIN', 'LITE', 'LRCX', 'MAR', 'MCHP', 'MDLZ', 'MELI', 'META', 'MNST', 'MPWR', 'MRNA', 'MRVL', 'MSFT', 'MSTR', 'MU', 'NBIS', 'NFLX', 'NVDA', 'NXPI', 'ODFL', 'ORLY', 'PANW', 'PAYX', 'PCAR', 'PDD', 'PEP', 'PLTR', 'PYPL', 'QCOM', 'REGN', 'RKLB', 'ROP', 'ROST', 'SBUX', 'SHOP', 'SNDK', 'SNPS', 'SPCX', 'STX', 'TER', 'TMUS', 'TRI', 'TSLA', 'TTWO', 'TXN', 'VRTX', 'WDAY', 'WDC', 'WMT', 'XEL'],
}

/**
 * 标普 100 快照：维基百科 S&P 100 成分表（标注 as of 2026-09-21，引 iShares OEF 持仓）。
 * 成分每季度才调整，且只用作期权扫描的固定名单；调整后手动更新这里并改 asOf。
 */
export const SP100_SNAPSHOT = {
  asOf: '2026-09-21', source: 'https://en.wikipedia.org/wiki/S%26P_100',
  symbols: ['AAPL', 'ABBV', 'ABT', 'ACN', 'ADBE', 'AMAT', 'AMD', 'AMGN', 'AMT', 'AMZN', 'ANET', 'AVGO', 'AXP', 'BA', 'BAC', 'BKNG', 'BLK', 'BMY', 'BNY', 'C', 'CAT', 'CMCSA', 'COF', 'COP', 'COST', 'CRM', 'CSCO', 'CVS', 'CVX', 'DE', 'DELL', 'DHR', 'DIS', 'DUK', 'EMR', 'FDX', 'GD', 'GE', 'GEV', 'GILD', 'GM', 'GOOG', 'GOOGL', 'GS', 'HD', 'IBM', 'INTC', 'INTU', 'ISRG', 'JNJ', 'JPM', 'KO', 'LIN', 'LLY', 'LMT', 'LOW', 'LRCX', 'MA', 'MCD', 'MDLZ', 'MDT', 'META', 'MMM', 'MO', 'MRK', 'MS', 'MSFT', 'MU', 'NEE', 'NFLX', 'NOW', 'NVDA', 'ORCL', 'PANW', 'PEP', 'PFE', 'PG', 'PLTR', 'PM', 'QCOM', 'RTX', 'SBUX', 'SCHW', 'SNDK', 'SO', 'T', 'TMO', 'TMUS', 'TSLA', 'TXN', 'UBER', 'UNH', 'UNP', 'UPS', 'USB', 'V', 'VZ', 'WFC', 'WMT', 'XOM'],
}
