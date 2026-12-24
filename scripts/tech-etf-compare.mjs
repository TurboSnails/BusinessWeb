#!/usr/bin/env node
// 科技 / 成长 ETF 对比页数据 public/data/tech-etf-compare.json（页面 /invest/tech-etf-compare）。
// 1. 价格：Yahoo v8 chart 全历史日线 adjclose（拆股 + 分红再投资），算各窗口收益、回撤、波动、夏普、滚动胜率、起点敏感度与周线序列；
//    无风险利率用 Yahoo ^IRX（13 周国库券）。口径见 scripts/lib/tech-etf-metrics.mjs 文件头。
// 2. 持仓：各基金公司官网的持仓文件（scripts/lib/etf-holdings.mjs），存前 15 大、持仓数、前十集中度、行业分布、与 QQQ 的重合度。
//    某家取不到时沿用上一份文件里该基金的持仓（带原持仓日期），不编造权重。
// 3. 费率与规模：Yahoo v7 报价的 netExpenseRatio / netAssets；成立日：Yahoo quoteSummary fundInceptionDate。
// 退出码：0 写盘或内容未变；1 价格整体失败（QQQ 取不到、或超过两只基金取不到）——此时不写盘。
// 用法：node scripts/tech-etf-compare.mjs [--offline <目录>]（--offline 读 <目录>/<代码>.json 的 chart 响应，测试用）
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { fetchJson, yahooJson, yahooQuotes, yahooSession } from './lib/us-daily-common.mjs'
import { parseYahooAdjusted } from './us-market-breadth.mjs'
import {
  CRISES, START_DATES, WINDOWS, bigNamesMatrix, crisisTable, fullDrawdown, holdingsSummary, makeSeries, overlap,
  rollingVs, round, startSensitivity, weeklyPanel, windowTable,
} from './lib/tech-etf-metrics.mjs'
import { FUNDS, fetchHoldings } from './lib/etf-holdings.mjs'

const OUT = fileURLToPath(new URL('../public/data/tech-etf-compare.json', import.meta.url))
const CACHE = fileURLToPath(new URL('../data-raw/tech-etf-compare/holdings.json', import.meta.url))
const BENCH = 'QQQ'
/** 公开文件里存全部持仓的基金（「我的计划」虚假分散检查的两只基准） */
export const FULL_LIST_FUNDS = new Set(['QQQ', 'SPY'])
/** 全部持仓 → [代码, 权重]，权重 6 位小数（4 位会把末尾的小权重舍成 0） */
export const fullList = holdings => holdings.map(h => [h.ticker, Math.round(h.weight * 1e6) / 1e6]).filter(([, w]) => w > 0)
const MAX_PRICE_FAILURES = 2

const chartUrl = symbol => `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${Math.floor(Date.now() / 1000)}&interval=1d&events=div%2Csplit`

async function chart(symbol, offlineDir) {
  if (offlineDir) return JSON.parse(readFileSync(join(offlineDir, `${symbol}.json`), 'utf8'))
  return fetchJson(chartUrl(symbol), { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, timeoutMs: 30_000 })
}

/** ^IRX 收盘（年化 %，芝加哥时区）→ 日期 → 日收益；缺日取之前最近一天 */
function rfFromIrx(body) {
  const r = body?.chart?.result?.[0]
  const ts = r?.timestamp ?? [], close = r?.indicators?.quote?.[0]?.close ?? []
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
  const rows = []
  ts.forEach((t, i) => { const v = Number(close[i]); if (Number.isFinite(v) && v >= 0 && v < 25) rows.push([fmt.format(new Date(t * 1000)), v]) })
  rows.sort((a, b) => a[0].localeCompare(b[0]))
  if (rows.length < 1000) return null
  const dates = rows.map(r => r[0])
  return date => {
    let lo = 0, hi = dates.length - 1, ans = 0
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (dates[mid] <= date) { ans = mid; lo = mid + 1 } else hi = mid - 1 }
    return rows[ans][1] / 100 / 252
  }
}

/** 页面要的每只基金一行：价格统计 + 元数据 */
export function buildFundRow(fund, series, bench, asOf, rf) {
  return {
    symbol: fund.symbol,
    first: series.first,
    last: series.last,
    windows: windowTable(series, bench, asOf, rf),
    crises: crisisTable(series),
    drawdown: fullDrawdown(series),
    rolling: {
      '3y': fund.symbol === BENCH ? null : rollingVs(series, bench, 3),
      '5y': fund.symbol === BENCH ? null : rollingVs(series, bench, 5),
      '10y': fund.symbol === BENCH ? null : rollingVs(series, bench, 10),
    },
    sinceStart: startSensitivity(series, bench, asOf),
  }
}

/** 持仓缓存（data-raw/tech-etf-compare/holdings.json）的一条 → 持仓对象数组 */
const fromCache = entry => (entry?.rows ?? []).map(([ticker, weight, name, sector]) => ({ ticker, weight, name, ...(sector ? { sector } : {}) }))
const toCache = (got) => ({
  asOf: got.asOf ?? null, source: got.source, sourceUrl: got.sourceUrl ?? null, fetchedAt: got.fetchedAt,
  rows: got.holdings.map(h => [h.ticker, Number(h.weight.toPrecision(6)), h.name, ...(h.sector ? [h.sector] : [])]),
})

/**
 * 持仓：本次取到的写进缓存，取不到的沿用缓存里上一次的完整持仓（标 stale + 原因）。
 * 返回页面要的摘要、算重合度用的完整持仓表、新缓存。
 */
/** 沿用的持仓在多少天内仍算最新：按季、按月末公布的在下一期出来前都算，每天公布的只容一个长周末加一天 */
const reuseDays = entry => /季度/.test(entry.source ?? '') ? 160 : /月末/.test(entry.source ?? '') ? 50 : 5
const isStale = (entry, today) => !entry.asOf || (Date.parse(today) - Date.parse(entry.asOf)) / 864e5 > reuseDays(entry)

export function mergeHoldings(fresh, cache, today = new Date().toISOString().slice(0, 10)) {
  const funds = { ...(cache?.funds ?? {}) }
  const summary = {}
  const full = {}
  for (const fund of FUNDS) {
    const got = fresh[fund.symbol]
    const ok = got?.holdings?.length > 0
    if (ok) funds[fund.symbol] = toCache(got)
    const entry = funds[fund.symbol]
    if (!entry) { summary[fund.symbol] = null; continue }
    full[fund.symbol] = fromCache(entry)
    summary[fund.symbol] = {
      ...holdingsSummary(full[fund.symbol]),
      // 两只基准额外存全部持仓 [代码, 权重]（约 10KB）：「我的计划」虚假分散检查按全量算重合，不再只用前 15 大
      ...(FULL_LIST_FUNDS.has(fund.symbol) ? { all: fullList(full[fund.symbol]) } : {}),
      asOf: entry.asOf, source: entry.source, sourceUrl: entry.sourceUrl,
      stale: !ok && isStale(entry, today),
      ...(!ok && isStale(entry, today) ? { staleReason: got?.error ?? '本次未取到' } : {}),
    }
  }
  return { summary, full, cache: { schemaVersion: 1, note: '各基金公司官网持仓的完整列表（[代码, 权重, 名称, 行业?]），scripts/tech-etf-compare.mjs 写入；取不到时沿用这里', funds } }
}

async function fundMeta(symbols, offline) {
  if (offline) return {}
  try {
    const session = await yahooSession()
    const { quotes } = await yahooQuotes(session, symbols)
    const meta = {}
    for (const symbol of symbols) {
      const q = quotes.get(symbol)
      let inception = null
      try {
        const qs = await yahooJson(session, `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${symbol}?modules=defaultKeyStatistics`)
        inception = qs?.quoteSummary?.result?.[0]?.defaultKeyStatistics?.fundInceptionDate?.fmt ?? null
      } catch { /* 成立日取不到就用价格首日 */ }
      meta[symbol] = {
        name: q?.longName ?? null,
        expenseRatio: Number.isFinite(q?.netExpenseRatio) ? round(q.netExpenseRatio / 100, 5) : null,
        aum: Number.isFinite(q?.netAssets) ? q.netAssets : null,
        inception: /^\d{4}-\d{2}-\d{2}$/.test(inception ?? '') ? inception : null,
      }
      await delay(300)
    }
    return meta
  } catch (error) {
    console.warn(`::warning::Yahoo 基金资料（费率 / 规模）取数失败：${error.message}`)
    return {}
  }
}

export async function main(args = process.argv.slice(2)) {
  const offlineAt = args.indexOf('--offline')
  const offline = offlineAt >= 0 ? args[offlineAt + 1] : null
  const now = new Date()
  const previous = readJson(OUT, null)

  // ---- 价格
  const series = {}
  const failures = []
  for (const fund of FUNDS) {
    try {
      let rows = parseYahooAdjusted(await chart(fund.symbol, offline), fund.symbol, now, { fillLatest: true })
      if (fund.validFrom) rows = rows.filter(([d]) => d >= fund.validFrom)
      if (rows.length < 250) throw new Error(`有效日线只有 ${rows.length} 条`)
      series[fund.symbol] = makeSeries(rows)
    } catch (error) {
      failures.push(`${fund.symbol}：${error.message}`)
      console.warn(`::warning::${fund.symbol} 价格取数失败：${error.message}`)
    }
    if (!offline) await delay(400)
  }
  if (!series[BENCH] || failures.length > MAX_PRICE_FAILURES) {
    console.error(`价格取数失败过多（${failures.join('；')}），不写盘`)
    process.exitCode = 1
    return
  }
  let rf = null
  try { rf = rfFromIrx(await chart('^IRX', offline)) } catch (error) { console.warn(`::warning::^IRX 取数失败，夏普不算：${error.message}`) }

  const bench = series[BENCH]
  const asOf = bench.last
  // 白天跑时 Yahoo 偶尔把前一天的日线留空：不让已经发布的日期倒退
  if (!offline && previous?.asOf > asOf) {
    console.log(`价格只到 ${asOf}，比已发布的 ${previous.asOf} 旧，这次不改`)
    return
  }
  const funds = []
  for (const fund of FUNDS) {
    const s = series[fund.symbol]
    if (!s) {
      const prior = previous?.funds?.find(f => f.symbol === fund.symbol)
      if (prior) funds.push({ ...prior, stale: true })
      continue
    }
    funds.push({ ...buildFundRow(fund, s, bench, asOf, rf), ...(s.last < asOf ? { stale: true } : {}) })
  }

  // ---- 持仓（完整列表缓存在 data-raw，取不到的沿用缓存）
  const fresh = offline ? {} : await fetchHoldings(FUNDS.map(f => f.symbol))
  const merged = mergeHoldings(fresh, readJson(CACHE, null))
  const holdings = merged.summary
  const full = merged.full
  const overlapQqq = Object.fromEntries(FUNDS.map(f => [f.symbol, full[f.symbol] && full[BENCH] ? overlap(full[f.symbol], full[BENCH]) : null]))
  const matrix = Object.keys(full).length ? bigNamesMatrix(full) : null

  // ---- 费率、规模、成立日
  const meta = await fundMeta(FUNDS.map(f => f.symbol), offline)
  const prevMeta = Object.fromEntries((previous?.funds ?? []).map(f => [f.symbol, f.meta]))
  for (const row of funds) {
    const fund = FUNDS.find(f => f.symbol === row.symbol)
    const m = meta[row.symbol] ?? {}
    const prior = prevMeta[row.symbol] ?? {}
    row.meta = {
      name: m.name ?? prior.name ?? fund.name,
      cn: fund.cn, group: fund.group, issuer: fund.issuer, index: fund.index, note: fund.note,
      expenseRatio: m.expenseRatio ?? prior.expenseRatio ?? null,
      aum: m.aum ?? prior.aum ?? null,
      inception: m.inception ?? prior.inception ?? fund.inception ?? row.first,
      ...(fund.validFrom ? { validFrom: fund.validFrom } : {}),
    }
  }

  const weekly = weeklyPanel(Object.fromEntries(Object.entries(series)), bench, asOf)
  const holdingFailures = FUNDS.filter(f => !holdings[f.symbol] || holdings[f.symbol].stale).map(f => f.symbol)
  const payload = {
    schemaVersion: 1,
    asOf,
    fetchedAt: now.toISOString(),
    benchmark: BENCH,
    windows: WINDOWS.map(({ id, label }) => ({ id, label })),
    crises: CRISES,
    startDates: START_DATES,
    funds,
    holdings,
    overlapQqq,
    matrix,
    weekly,
    rfSource: rf ? 'Yahoo ^IRX（13 周美国国库券收益率）' : null,
    priceFailures: failures,
    holdingFailures,
  }
  if (!offline) writeJsonIfChanged(CACHE, merged.cache, { pretty: false })
  const wrote = writeDatasetFile(OUT, payload)
  console.log(`${wrote ? '已写入' : '内容未变'} ${OUT}：截至 ${asOf}，${funds.length} 只基金，价格失败 ${failures.length}，持仓沿用 / 缺失 ${holdingFailures.length}（${holdingFailures.join('、') || '无'}）`)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main().catch(error => { console.error(error.stack ?? error.message); process.exitCode = 1 })
}
