// FINRA OTC Transparency 暗池（ATS）周度成交 → public/data/finra-ats-weekly.json（美股数据中心「暗池」页签）。
//
// 数据源：FINRA Query API 的公开数据集 otcMarket / weeklySummary（匿名可查，免密钥）：
//   POST https://api.finra.org/data/group/otcMarket/name/weeklySummary
//   summaryTypeCode = ATS_W_SMBL（按股票汇总全部 ATS），字段 issueSymbolIdentifier / weekStartDate（周一）/
//   totalWeeklyShareQuantity / totalWeeklyTradeCount / tierIdentifier。
//   FINRA 按层级延迟发布：T1（标普 500、罗素 1000 等）约晚 2 周，T2（其余 NMS 股票）约晚 4 周。
//   同一数据的网页版：https://otctransparency.finra.org/otctransparency/AtsIssueData
//   取法：先按周 + 层级（T1、T2）批量分页取；批量失败时退回逐只查询（与站内个股查询 server/stockLookup.mjs 同一请求体）。
//
// 分母：全市场合并成交量取 Yahoo Finance 日线成交量，按 FINRA 的周（周一至周五）加总。
//   暗池占比 = ATS 周成交股数 ÷ 同周全市场成交股数；「变化」= 本周占比 − 上一可得周占比（百分点）。
//
// 范围：scripts/lib/finra-universe.mjs（标普 500 + 纳斯达克 100 + 站内美股公司库）。
//
// 用法：node scripts/finra-ats-weekly.mjs [--out public/data/finra-ats-weekly.json] [--now ISO]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { addDays } from './lib/trading-calendar.mjs'
import { loadUniverse, mapPool, normalizeSymbol, round, sameExceptFetchedAt, universeMeta, yahooSymbol } from './lib/finra-universe.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const OUT_FILE = 'public/data/finra-ats-weekly.json'
/** 外壳规则登记名（--out 写到别处时也按它加外壳） */
const DATASET = 'finra-ats-weekly.json'
export const API_URL = 'https://api.finra.org/data/group/otcMarket/name/weeklySummary'
export const SOURCE_URL = 'https://otctransparency.finra.org/otctransparency/AtsIssueData'
export const HISTORY_WEEKS = 8
const LOOKBACK_WEEKS = 12
const PAGE = 5000
const FINRA_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; BusinessWeb-data/1.0)', Accept: 'application/json', 'Content-Type': 'application/json' }
const YAHOO_HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }

/** 某日所在周的周一（YYYY-MM-DD） */
export function mondayOf(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, -((day + 6) % 7))
}

/** 最近 count 个周一（降序，不含本周——本周不可能已发布） */
export function recentMondays(now = new Date(), count = LOOKBACK_WEEKS) {
  const thisMonday = mondayOf(now.toISOString().slice(0, 10))
  return Array.from({ length: count }, (_, i) => addDays(thisMonday, -7 * (i + 1)))
}

/** weeklySummary 行 → [{ symbol, week, shares, trades, tier }]；只保留 keep 里的代码 */
export function parseAtsRows(rows, keep = null) {
  const out = []
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || (r.summaryTypeCode && r.summaryTypeCode !== 'ATS_W_SMBL')) continue
    const symbol = normalizeSymbol(r.issueSymbolIdentifier ?? r.symbol)
    const week = r.weekStartDate ?? r.weekStart
    const shares = Number(r.totalWeeklyShareQuantity ?? r.shares)
    const trades = Number(r.totalWeeklyTradeCount ?? r.trades)
    if (!symbol || (keep && !keep.has(symbol)) || typeof week !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(week)) continue
    if (!Number.isFinite(shares) || shares < 0 || !Number.isFinite(trades)) continue
    out.push({ symbol, week, shares, trades, tier: typeof r.tierIdentifier === 'string' ? r.tierIdentifier : null })
  }
  return out
}

async function postFinra(body, fetchImpl) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(API_URL, { method: 'POST', headers: FINRA_HEADERS, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(60_000) })
    if (response.status >= 300 && response.status < 400) throw new Error(`FINRA API 被防火墙拦截或重定向（${response.status} → ${response.headers.get('location') ?? ''}）`)
    if ((response.status === 429 || response.status >= 500) && attempt < 3) { await delay(2_000 * 2 ** attempt); continue }
    if (response.status === 204) return { rows: [], total: 0 }
    if (!response.ok) throw new Error(`FINRA API HTTP ${response.status}`)
    const text = await response.text()
    const rows = text.trim() ? JSON.parse(text) : []
    if (!Array.isArray(rows)) throw new Error('FINRA API 返回的不是数组')
    const header = response.headers.get('record-total')
    const total = header === null || header.trim() === '' ? NaN : Number(header)
    return { rows, total: Number.isFinite(total) && total >= 0 ? total : null }
  }
}

const atsFilter = [{ fieldName: 'summaryTypeCode', compareType: 'EQUAL', fieldValue: 'ATS_W_SMBL' }]

/** 批量：每周 × 层级分页取全部 ATS_W_SMBL 行，本地按范围过滤 */
export async function fetchAtsBulk({ weeks, keep, fetchImpl = fetch, log = () => {} }) {
  const out = []
  for (const week of weeks) {
    for (const tier of ['T1', 'T2']) {
      let offset = 0
      for (let page = 0; page < 40; page++) {
        const { rows, total } = await postFinra({
          limit: PAGE, offset,
          compareFilters: [...atsFilter, { fieldName: 'tierIdentifier', compareType: 'EQUAL', fieldValue: tier }],
          dateRangeFilters: [{ fieldName: 'weekStartDate', startDate: week, endDate: week }],
        }, fetchImpl)
        out.push(...parseAtsRows(rows, keep))
        offset += rows.length
        // 有 Record-Total 头就按总数停；没有就一直翻到空页（匿名查询每页上限可能小于 PAGE）
        if (!rows.length || (total !== null && offset >= total)) break
      }
      log(`${week} ${tier}: 累计 ${out.length} 行`)
    }
  }
  return out
}

/** 逐只：与 server/stockLookup.mjs fetchAtsWeeks 同一请求体（已在线上验证可匿名查询） */
export async function fetchAtsPerSymbol({ symbols, from, to, fetchImpl = fetch }) {
  const results = await mapPool(symbols, 3, async symbol => {
    const { rows } = await postFinra({
      limit: 100,
      compareFilters: [{ fieldName: 'issueSymbolIdentifier', compareType: 'EQUAL', fieldValue: symbol }, ...atsFilter],
      dateRangeFilters: [{ fieldName: 'weekStartDate', startDate: from, endDate: to }],
    }, fetchImpl)
    return parseAtsRows(rows, new Set([symbol]))
  })
  const failed = results.filter(r => r.error).length
  if (failed === symbols.length) throw new Error(`逐只查询全部失败：${results[0]?.error}`)
  return results.flatMap(r => r.value ?? [])
}

/** Yahoo 日线 → Map(周一 → 当周成交量合计) */
export function weeklyVolumes(chart) {
  const result = chart?.chart?.result?.[0]
  const stamps = result?.timestamp ?? []
  const volumes = result?.indicators?.quote?.[0]?.volume ?? []
  const offset = Number(result?.meta?.gmtoffset ?? -18000)
  const out = new Map()
  stamps.forEach((t, i) => {
    const v = volumes[i]
    if (!Number.isFinite(t) || !Number.isFinite(v) || v < 0) return
    const date = new Date((t + offset) * 1000).toISOString().slice(0, 10)
    const week = mondayOf(date)
    out.set(week, (out.get(week) ?? 0) + v)
  })
  return out
}

export async function fetchWeeklyVolumes({ symbols, fetchImpl = fetch, log = () => {} }) {
  const results = await mapPool(symbols, 4, async symbol => {
    for (let attempt = 0; ; attempt++) {
      const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?range=6mo&interval=1d`
      const response = await fetchImpl(url, { headers: YAHOO_HEADERS, signal: AbortSignal.timeout(20_000) })
      if (response.status === 429 && attempt < 3) { await delay(3_000 * 2 ** attempt); continue }
      if (!response.ok) throw new Error(`Yahoo HTTP ${response.status}`)
      return weeklyVolumes(await response.json())
    }
  })
  const map = new Map()
  let failed = 0
  results.forEach((r, i) => { if (r.value) map.set(symbols[i], r.value); else failed++ })
  if (failed) log(`Yahoo 成交量 ${failed}/${symbols.length} 只没取到，这些股票只显示暗池股数`)
  return map
}

/**
 * atsRows：parseAtsRows 的结果；volumes：Map(symbol → Map(week → 全市场成交量))。
 * 每只股票取自己最新可得的一周（T1 / T2 发布延迟不同），与上一可得周比较。
 */
export function buildAtsWeekly({ atsRows, volumes, universe, fetchedAt }) {
  const bySymbol = new Map()
  for (const r of atsRows) {
    const weeks = bySymbol.get(r.symbol) ?? new Map()
    const prior = weeks.get(r.week)
    // 同一周重复行（分页重叠）以股数大的为准
    if (!prior || r.shares > prior.shares) weeks.set(r.week, r)
    bySymbol.set(r.symbol, weeks)
  }
  const allWeeks = [...new Set(atsRows.map(r => r.week))].sort()
  const weeks = allWeeks.slice(-HISTORY_WEEKS)
  const latestWeek = allWeeks.at(-1) ?? null
  const shareOf = (symbol, entry) => {
    const total = volumes.get(symbol)?.get(entry.week)
    return Number.isFinite(total) && total > 0 && entry.shares <= total * 1.05 ? { total, share: entry.shares / total * 100 } : { total: null, share: null }
  }
  const rows = []
  for (const [symbol, meta] of [...universe.symbols.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const series = bySymbol.get(symbol)
    if (!series?.size) continue
    const ordered = [...series.values()].sort((a, b) => a.week.localeCompare(b.week))
    const last = ordered.at(-1), prev = ordered.at(-2) ?? null
    const now = shareOf(symbol, last), before = prev ? shareOf(symbol, prev) : { share: null }
    rows.push({
      symbol,
      ...(meta.name && { name: meta.name }),
      tier: last.tier,
      week: last.week,
      atsShares: Math.round(last.shares),
      atsTrades: Math.round(last.trades),
      avgTradeSize: last.trades > 0 ? Math.round(last.shares / last.trades) : null,
      totalVolume: now.total === null ? null : Math.round(now.total),
      share: round(now.share, 1),
      prevWeek: prev?.week ?? null,
      prevShare: round(before.share, 1),
      change: now.share !== null && before.share !== null ? round(now.share - before.share, 1) : null,
      history: weeks.map(week => {
        const entry = series.get(week)
        return entry ? round(shareOf(symbol, entry).share, 1) : null
      }),
    })
  }
  return {
    schemaVersion: 1,
    latestWeek,
    weeks,
    source: 'FINRA OTC Transparency · ATS 周度成交（weeklySummary / ATS_W_SMBL）',
    sourceUrl: SOURCE_URL,
    apiUrl: API_URL,
    volumeSource: 'Yahoo Finance 日线成交量（全市场合并成交）按周一至周五加总',
    fetchedAt,
    method: '暗池占比 = 该周全部 ATS 成交股数 ÷ 同周全市场成交股数；变化 = 本周占比 − 上一可得周占比（百分点）。T1 约晚 2 周、T2 约晚 4 周发布，各股按自己最新可得的一周显示',
    universe: { ...universeMeta(universe), covered: rows.length },
    rows,
  }
}

function readPrevious(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

export function shouldWrite(previous, next) {
  if (previous?.latestWeek && next.latestWeek && next.latestWeek < previous.latestWeek) return false
  return !sameExceptFetchedAt(previous, next)
}

async function main(argv = process.argv.slice(2)) {
  const arg = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const out = resolve(ROOT, arg('--out') ?? OUT_FILE)
  const now = arg('--now') ? new Date(arg('--now')) : new Date()
  const log = message => console.log(`  ${message}`)
  const universe = loadUniverse(ROOT)
  const symbols = [...universe.symbols.keys()]
  const keep = new Set(symbols)
  const weeks = recentMondays(now)
  let atsRows = []
  try {
    atsRows = await fetchAtsBulk({ weeks, keep, log })
  } catch (error) {
    log(`批量查询失败（${error.message}），改为逐只查询`)
  }
  if (new Set(atsRows.map(r => r.symbol)).size < symbols.length * 0.5) {
    log(`批量结果只覆盖 ${new Set(atsRows.map(r => r.symbol)).size} 只，改为逐只查询`)
    atsRows = await fetchAtsPerSymbol({ symbols, from: weeks.at(-1), to: weeks[0] })
  }
  const covered = new Set(atsRows.map(r => r.symbol))
  if (covered.size < symbols.length * 0.5) throw new Error(`ATS 只覆盖 ${covered.size}/${symbols.length} 只，不写盘`)
  const volumes = await fetchWeeklyVolumes({ symbols: [...covered], log })
  const document = buildAtsWeekly({ atsRows, volumes, universe, fetchedAt: new Date().toISOString() })
  const previous = readPrevious(out)
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs；source 改名 sourceNote），与旧文件比较时忽略生成 / 取数时间
  const enveloped = envelopeFor(DATASET, document)
  if (!shouldWrite(previous, enveloped)) {
    console.log(`finra-ats-weekly: 无变化或周次未前进（旧 ${previous?.latestWeek ?? '无'}，新 ${document.latestWeek}），不写盘`)
    return
  }
  writeFileSync(out, JSON.stringify(enveloped) + '\n')
  console.log(`finra-ats-weekly: 最新周 ${document.latestWeek} · ${document.rows.length}/${symbols.length} 只 → ${out}`)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(`finra-ats-weekly: ${error.message}`); process.exit(1) })
}
