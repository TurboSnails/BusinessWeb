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
  const { snapshot, errors } = buildSnapshot({ results, previous: readJson(out, null), fetchedAt: new Date().toISOString() })
  if (errors.length === 3) { console.error('三个页面都没取到，保留原文件'); process.exit(1) }
  if (args.includes('--dry-run')) console.log(JSON.stringify(snapshot, null, 2).slice(0, 2000))
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs）；除时间戳外没变不写
  else console.log(writeJsonIfChanged(out, envelopeFor('us-insider-trades.json', snapshot)) ? `已写入 ${out}（观测日 ${snapshot.asOf}）` : '内容未变')
  if (errors.length) { console.error(`部分页面失败：${errors.join('；')}`); process.exit(1) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exit(1) })
}
