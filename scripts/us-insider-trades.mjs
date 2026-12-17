// 美股数据中心「公司内部交易（全市场）」每日快照 → public/data/us-insider-trades.json
//
// 来源：OpenInsider（openinsider.com，整理自 SEC Form 4 申报）。robots.txt 只屏蔽 Semrush/dotbot/Ahrefs 爬虫；
// 每次运行只读 3 个页面（聚集买入、近 14 天单笔 ≥10 万美元的买入、近 7 天单笔 ≥100 万美元的卖出），串行、间隔几秒。
// 某一页取不到时沿用上次快照中的该部分（标 ok:false 与原取数时间），脚本以退出码 1 结束，让工作流显示失败。
//
// 用法：node scripts/us-insider-trades.mjs [--out FILE] [--dry-run]
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { daysBetween, fetchText, loadLibrary, normalizeTicker } from './lib/us-daily-common.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = resolve(ROOT, 'public/data/us-insider-trades.json')
const BASE = 'http://openinsider.com'

export const CLUSTER_WINDOW_DAYS = 10
export const LIMITS = { clusters: 40, buys: 60, sells: 60 }
export const SCREENS = {
  buys: { minValueK: 100, filedWithinDays: 14 },
  sells: { minValueK: 1000, filedWithinDays: 7 },
}

/** OpenInsider 筛选页地址（参数含义见站内 screener 表单：fd=申报日回看天数，xp/xs=只看买入/卖出，vl=最小成交额千美元）。 */
export function screenerUrl(kind) {
  const { minValueK, filedWithinDays } = SCREENS[kind]
  const params = new URLSearchParams({
    s: '', o: '', pl: '', ph: '', ll: '', lh: '', fd: String(filedWithinDays), fdr: '', td: '0', tdr: '', fdlyl: '', fdlyh: '', daysago: '',
    [kind === 'buys' ? 'xp' : 'xs']: '1', vl: String(minValueK), vh: '', ocl: '', och: '', sic1: '-1', sicl: '100', sich: '9999', grp: '0',
    nfl: '', nfh: '', nil: '', nih: '', nol: '', noh: '', v2l: '', v2h: '', oc2l: '', oc2h: '', sortcol: '0', cnt: String(LIMITS[kind]), page: '1',
  })
  return `${BASE}/screener?${params}`
}
export const CLUSTER_URL = `${BASE}/latest-cluster-buys`

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', Delta: 'Δ' }
const decode = text => text
  .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
  .replace(/&([a-zA-Z]+);/g, (whole, name) => ENTITIES[name] ?? whole)
const cellText = html => decode(html.replace(/\s(?:on\w+|title)="[^"]*"/g, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()

/** "$1,234.5" / "+$1,180,461" / "-12,000" → 数字（保留正负号）；空或无法解析 → null */
export function parseMoney(text) {
  const cleaned = String(text ?? '').replace(/[$,+\s]/g, '')
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  return Number(cleaned)
}

/** 解析 OpenInsider 的 tinytable：按表头名取列，返回 { 列名: { text, html } } 的数组。 */
export function parseTinyTable(html) {
  const start = html.indexOf('class="tinytable"')
  if (start < 0) throw new Error('页面里没有找到交易表（tinytable），页面结构可能已变')
  const table = html.slice(start, html.indexOf('</table>', start))
  const head = table.slice(0, table.indexOf('</thead>'))
  const headers = [...head.matchAll(/<h3>([\s\S]*?)<\/h3>/g)].map(match => cellText(match[1]))
  if (!headers.includes('Ticker') || !headers.includes('Trade Date')) throw new Error(`交易表表头异常：${headers.join(' | ')}`)
  const body = table.slice(table.indexOf('<tbody>'))
  return body.split(/<tr[\s>]/).slice(1).map(row => {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1])
    return Object.fromEntries(headers.map((name, index) => [name, { html: cells[index] ?? '', text: cellText(cells[index] ?? '') }]))
  }).filter(row => row.Ticker?.text)
}

const tickerOf = cell => normalizeTicker(cell.html.match(/href="\/([A-Za-z0-9.\-/]+)"/)?.[1] ?? cell.text)
const isoDate = text => text.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null
const filedAt = text => text.match(/\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}(?::\d{2})?)?/)?.[0] ?? null
const tradeKind = text => (/^P\b/.test(text) ? 'buy' : /^S\b/.test(text) ? 'sell' : 'other')

function baseRow(row, library) {
  const ticker = tickerOf(row.Ticker)
  const lib = library.get(ticker)
  return {
    filed: filedAt(row['Filing Date']?.text ?? ''),
    tradeDate: isoDate(row['Trade Date']?.text ?? ''),
    ticker,
    company: row['Company Name']?.text ?? '',
    type: tradeKind(row['Trade Type']?.text ?? ''),
    typeText: row['Trade Type']?.text ?? '',
    price: parseMoney(row.Price?.text),
    qty: parseMoney(row.Qty?.text),
    owned: parseMoney(row.Owned?.text),
    deltaOwn: row['ΔOwn']?.text || null,
    value: parseMoney(row.Value?.text),
    flags: row.X?.text || '',
    lib: lib?.m ?? null,
  }
}

/** 单笔交易页（最新买入 / 卖出筛选）→ 行 */
export function parseTradeRows(html, library = new Map()) {
  return parseTinyTable(html).map(row => {
    const form = row['Filing Date']?.html.match(/href="(https?:\/\/www\.sec\.gov\/[^"]+)"/)?.[1] ?? null
    return { ...baseRow(row, library), insider: row['Insider Name']?.text ?? '', title: row.Title?.text ?? '', formUrl: form }
  }).filter(row => row.ticker && row.tradeDate)
}

/** 聚集买入页（同一公司多名内部人买入，已按公司合并）→ 行 */
export function parseClusterRows(html, library = new Map()) {
  return parseTinyTable(html).map(row => ({
    ...baseRow(row, library),
    industry: row.Industry?.text ?? '',
    insiders: parseMoney(row.Ins?.text),
  })).filter(row => row.ticker && row.tradeDate)
}

// —— 聚集买入行 ↔ SEC 发行人 CIK（Form 4 可追溯）——
// 只用官方 company_tickers_exchange.json；匹配必须同时满足代码与规范全名，禁止单靠 ticker。
export const SEC_COMPANY_TICKERS_EXCHANGE_URL = 'https://www.sec.gov/files/company_tickers_exchange.json'
const SEC_UA = process.env.SEC_USER_AGENT || 'BusinessWeb/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

/** NFKC + 大小写折叠 + 常见标点归一 + 空白折叠；全名相等才算同名。 */
export function normalizeIssuerName(name) {
  return String(name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 正整数 CIK，否则 null（拒绝 0 / 负 / 小数 / 非数字）。 */
export function positiveIssuerCik(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d{1,10}$/.test(value))) return null
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 && n < 1e10 ? n : null
}

/** 代码和全名共同定位，冲突不连。只有本次没取到 SEC 表时才沿用上次相同主体的编码。 */
export function attachIssuerCiks(rows, secDoc, previousRows = []) {
  const keyOf = (ticker, name) => normalizeTicker(ticker) + '\0' + normalizeIssuerName(name)
  const matches = new Map()
  function add(ticker, name, value) {
    const cik = positiveIssuerCik(value)
    if (!cik || !normalizeTicker(ticker) || !normalizeIssuerName(name)) return
    const key = keyOf(ticker, name)
    if (!matches.has(key)) matches.set(key, new Set())
    matches.get(key).add(cik)
  }
  if (secDoc == null) {
    for (const row of previousRows) add(row.ticker, row.company, row.issuerCik)
  } else if (Array.isArray(secDoc.fields) && Array.isArray(secDoc.data)) {
    const { ticker, name, cik } = Object.fromEntries(secDoc.fields.map((field, i) => [field, i]))
    for (const row of secDoc.data) {
      if (Array.isArray(row)) add(row[ticker], row[name], row[cik])
    }
  }
  return rows.map(row => {
    const next = { ...row }
    delete next.issuerCik
    const ids = matches.get(keyOf(row.ticker, row.company))
    if (ids?.size === 1) next.issuerCik = ids.values().next().value
    return next
  })
}

/** 抓一次 SEC 官方代码表；超时/不可达抛错，调用方应继续写交易、仅跳过/沿用 CIK。 */
export async function fetchSecCompanyTickersExchange({ fetchImpl = globalThis.fetch, timeoutMs = 30_000 } = {}) {
  const response = await fetchImpl(SEC_COMPANY_TICKERS_EXCHANGE_URL, {
    headers: { 'User-Agent': SEC_UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} ${SEC_COMPANY_TICKERS_EXCHANGE_URL}`)
  return response.json()
}

/**
 * 标记聚集买入：同一代码在 windowDays 天内（按交易日期）有 ≥2 名不同内部人买入，
 * 或该代码出现在 OpenInsider 聚集买入页且交易日期相差不超过 windowDays。
 */
export function markClusters(buys, clusters = [], windowDays = CLUSTER_WINDOW_DAYS) {
  const byTicker = new Map()
  for (const row of buys) (byTicker.get(row.ticker) ?? byTicker.set(row.ticker, []).get(row.ticker)).push(row)
  const clusterDates = new Map()
  for (const row of clusters) (clusterDates.get(row.ticker) ?? clusterDates.set(row.ticker, []).get(row.ticker)).push(row.tradeDate)
  return buys.map(row => {
    const peers = new Set((byTicker.get(row.ticker) ?? [])
      .filter(other => Math.abs(daysBetween(other.tradeDate, row.tradeDate)) <= windowDays)
      .map(other => other.insider.toLowerCase()))
    const listed = (clusterDates.get(row.ticker) ?? []).some(date => Math.abs(daysBetween(date, row.tradeDate)) <= windowDays)
    return { ...row, cluster: peers.size >= 2 || listed }
  })
}

/** 全部部分里最晚的申报日期 = 观测日期 */
export function observedDate(sections) {
  return Object.values(sections).flatMap(section => section.rows.map(row => row.filed?.slice(0, 10))).filter(Boolean).sort().at(-1) ?? null
}

export function buildSnapshot({ results, previous, fetchedAt }) {
  const sections = {}
  const errors = []
  for (const key of ['clusters', 'buys', 'sells']) {
    const result = results[key]
    if (result?.rows) sections[key] = { ok: true, fetchedAt, url: result.url, rows: result.rows }
    else {
      errors.push(`${key}: ${result?.error ?? '未取到'}`)
      const old = previous?.sections?.[key]
      sections[key] = { ok: false, fetchedAt: old?.fetchedAt ?? null, url: result?.url ?? old?.url ?? null, error: String(result?.error ?? '未取到').slice(0, 200), rows: old?.rows ?? [] }
    }
  }
  sections.buys.rows = markClusters(sections.buys.rows, sections.clusters.rows)
  return {
    snapshot: {
      schemaVersion: 1,
      source: 'OpenInsider（整理自 SEC Form 4 申报）',
      sourceUrl: `${BASE}/`,
      fetchedAt,
      asOf: observedDate(sections),
      clusterWindowDays: CLUSTER_WINDOW_DAYS,
      screens: SCREENS,
      sections,
    },
    errors,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const out = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : OUT
  const library = loadLibrary(resolve(ROOT, 'public/data/company-index.json'))
  const plan = [
    ['clusters', CLUSTER_URL, html => parseClusterRows(html, library).slice(0, LIMITS.clusters)],
    ['buys', screenerUrl('buys'), html => parseTradeRows(html, library).slice(0, LIMITS.buys)],
    ['sells', screenerUrl('sells'), html => parseTradeRows(html, library).slice(0, LIMITS.sells)],
  ]
  const results = {}
  for (const [index, [key, url, parse]] of plan.entries()) {
    if (index) await delay(3_000)
    try {
      const rows = parse(await fetchText(url, { timeoutMs: 30_000, retries: 1, backoffMs: 5_000 }))
      if (!rows.length) throw new Error('页面里没有交易行')
      results[key] = { url, rows }
      console.log(`${key}: ${rows.length} 行`)
    } catch (error) {
      results[key] = { url, error: error.message }
      console.error(`${key}: 失败 ${error.message}`)
    }
  }
  const previous = readJson(out, null)
  const { snapshot, errors } = buildSnapshot({ results, previous, fetchedAt: new Date().toISOString() })
  if (errors.length === 3) { console.error('三个页面都没取到，保留原文件'); process.exit(1) }
  if (snapshot.sections.clusters.ok) {
    const secDoc = await fetchSecCompanyTickersExchange().catch(error => {
      console.warn(`SEC 代码表不可用，沿用相同主体的历史编码：${error.message}`)
      return null
    })
    snapshot.sections.clusters.rows = attachIssuerCiks(
      snapshot.sections.clusters.rows, secDoc, previous?.sections?.clusters?.rows,
    )
  }
  if (args.includes('--dry-run')) console.log(JSON.stringify(snapshot, null, 2).slice(0, 2000))
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs）；除时间戳外没变不写
  else console.log(writeJsonIfChanged(out, envelopeFor('us-insider-trades.json', snapshot)) ? `已写入 ${out}（观测日 ${snapshot.asOf}）` : '内容未变')
  if (errors.length) { console.error(`部分页面失败：${errors.join('；')}`); process.exit(1) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exit(1) })
}
