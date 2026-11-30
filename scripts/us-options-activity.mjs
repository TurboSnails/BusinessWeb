// 美股期权成交异常（收盘后近似）：每个美股交易日收盘后扫描一次，写 public/data/us-options-activity.json。
//
// 固定名单：标普 100（快照，见 scripts/lib/us-scan-common.mjs）∪ Nasdaq-100（当日收盘成分，失败退回快照），
// GOOG 与 GOOGL 只取 GOOGL，约 160 只。数据源：Yahoo Finance 期权链（v7/finance/options，cookie + crumb，免密钥）。
// 每只股票取最近 6 个、且在 45 个自然日内到期的合约链（近月成交最集中；远月不在统计内）。
//
// 口径：
//   - 只计收盘交易日当天有成交的合约（lastTradeDate 的纽约日期 = 交易日），避免把旧成交量算进来；
//   - 持仓量是交易所前一交易日结算后的数据，当日成交 ÷ 持仓量 高说明今天新开或换手的合约多；
//   - 异常合约：当日成交 ≥ 1000 张且 ≥ 5 倍持仓量（持仓为 0 时只看成交量）；
//   - 成交额估算 = 成交量 × 最新成交价 × 100（每张 100 股，迷你合约不计）。
// 只看成交量相对持仓量，不能判断成交是买入还是卖出。
//
// 用法：node scripts/us-options-activity.mjs [--force] [--limit N]
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import {
  SP100_SNAPSHOT, getJson, latestUsSession, libraryIndex, mapPool, ndxSymbols, nyDate, readJson, round, yahooAuth,
} from './lib/us-scan-common.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUTPUT = resolve(ROOT, 'public/data/us-options-activity.json')

export const THRESHOLDS = { volOiMultiple: 5, minContractVolume: 1000, windowDays: 45, maxExpirations: 6, tickerLimit: 30, contractLimit: 50 }

/** 名单：去重、GOOG 并入 GOOGL（两者期权都很活跃但对应同一公司，只扫一个） */
export function buildUniverse(sp100, ndx) {
  return [...new Set([...sp100, ...ndx])].filter(s => s !== 'GOOG').sort()
}

const utcDate = seconds => new Date(seconds * 1000).toISOString().slice(0, 10)

/** 选要取的到期日：不早于交易日、在 windowDays 自然日内，最多 maxExpirations 个（升序） */
export function pickExpirations(expirations, session, { windowDays = THRESHOLDS.windowDays, maxExpirations = THRESHOLDS.maxExpirations } = {}) {
  const last = new Date(`${session}T00:00:00Z`).getTime() / 1000 + windowDays * 86_400
  return [...new Set(expirations)].filter(ts => Number.isFinite(ts) && utcDate(ts) >= session && ts <= last).sort((a, b) => a - b).slice(0, maxExpirations)
}

export function parseChain(body, symbol) {
  const result = body?.optionChain?.result?.[0]
  if (!result || String(result.underlyingSymbol ?? '').toUpperCase() !== symbol) throw new Error(`${symbol}: option chain identity mismatch`)
  const q = result.quote ?? {}
  return {
    expirations: Array.isArray(result.expirationDates) ? result.expirationDates : [],
    options: Array.isArray(result.options) ? result.options : [],
    quote: {
      name: q.longName || q.shortName || null,
      price: Number.isFinite(q.regularMarketPrice) ? q.regularMarketPrice : null,
      changePct: Number.isFinite(q.regularMarketChangePercent) ? q.regularMarketChangePercent : null,
      marketDate: nyDate(q.regularMarketTime),
    },
  }
}

/**
 * 一只股票的期权汇总。chains 为若干到期日的 { expirationDate, calls, puts }。
 * 只计 session 当天成交的标准合约；返回 null 表示当天没有任何可计成交。
 */
export function summarizeTicker(symbol, chains, session, t = THRESHOLDS) {
  const s = { callVolume: 0, putVolume: 0, callOi: 0, putOi: 0, callPremium: 0, putPremium: 0, contracts: 0 }
  const unusual = []
  for (const chain of chains) {
    for (const type of ['call', 'put']) {
      for (const c of chain?.[`${type}s`] ?? []) {
        const volume = Number.isFinite(c?.volume) ? c.volume : 0
        const oi = Number.isFinite(c?.openInterest) && c.openInterest > 0 ? c.openInterest : 0
        if (c?.contractSize && c.contractSize !== 'REGULAR') continue
        // 持仓量与当天是否成交无关，全部计入；成交量只计当天成交的合约
        s[`${type}Oi`] += oi
        if (volume <= 0 || nyDate(c.lastTradeDate) !== session) continue
        const last = Number.isFinite(c.lastPrice) && c.lastPrice > 0 ? c.lastPrice : 0
        const premium = volume * last * 100
        s[`${type}Volume`] += volume
        s[`${type}Premium`] += premium
        s.contracts += 1
        if (volume >= t.minContractVolume && (oi === 0 || volume >= t.volOiMultiple * oi)) {
          unusual.push({
            symbol, contract: String(c.contractSymbol ?? ''), type, strike: c.strike,
            expiry: utcDate(c.expiration ?? chain.expirationDate), volume, openInterest: oi,
            volOi: oi > 0 ? round(volume / oi, 1) : null, lastPrice: round(last, 2), premium: Math.round(premium),
            iv: Number.isFinite(c.impliedVolatility) ? round(c.impliedVolatility * 100, 1) : null,
          })
        }
      }
    }
  }
  const volume = s.callVolume + s.putVolume
  if (!volume) return null
  const oi = s.callOi + s.putOi
  unusual.sort((a, b) => b.volume - a.volume || b.premium - a.premium)
  return {
    symbol,
    callVolume: s.callVolume, putVolume: s.putVolume,
    putCallRatio: s.callVolume > 0 ? round(s.putVolume / s.callVolume, 2) : null,
    openInterest: oi,
    volOi: oi > 0 ? round(volume / oi, 2) : null,
    premium: Math.round(s.callPremium + s.putPremium),
    callPremium: Math.round(s.callPremium), putPremium: Math.round(s.putPremium),
    unusualCount: unusual.length,
    unusualVolume: unusual.reduce((sum, c) => sum + c.volume, 0),
    unusual,
  }
}

/** 两张股票榜 + 一张合约榜 */
export function rankActivity(summaries, t = THRESHOLDS) {
  const lean = ({ unusual, ...rest }) => ({ ...rest, topContract: unusual[0] ?? null })
  const byUnusual = summaries.filter(s => s.unusualCount > 0)
    .sort((a, b) => b.unusualCount - a.unusualCount || b.unusualVolume - a.unusualVolume || a.symbol.localeCompare(b.symbol))
    .slice(0, t.tickerLimit).map(lean)
  const byPremium = [...summaries].sort((a, b) => b.premium - a.premium || a.symbol.localeCompare(b.symbol)).slice(0, t.tickerLimit).map(lean)
  const contracts = summaries.flatMap(s => s.unusual)
    .sort((a, b) => b.volume - a.volume || b.premium - a.premium || a.contract.localeCompare(b.contract))
    .slice(0, t.contractLimit)
  const callVolume = summaries.reduce((sum, s) => sum + s.callVolume, 0)
  const putVolume = summaries.reduce((sum, s) => sum + s.putVolume, 0)
  return {
    byUnusual, byPremium, contracts,
    totals: { callVolume, putVolume, putCallRatio: callVolume > 0 ? round(putVolume / callVolume, 2) : null, unusualContracts: summaries.reduce((n, s) => n + s.unusualCount, 0) },
  }
}

async function fetchTicker(symbol, session, auth) {
  const base = `https://query2.finance.yahoo.com/v7/finance/options/${encodeURIComponent(symbol)}`
  const headers = { cookie: auth.cookie }
  const first = parseChain(await getJson(`${base}?crumb=${encodeURIComponent(auth.crumb)}`, { headers }), symbol)
  if (first.quote.marketDate !== session) throw new Error(`${symbol}: quote date ${first.quote.marketDate} ≠ ${session}`)
  const wanted = pickExpirations(first.expirations, session)
  const chains = first.options.filter(o => wanted.includes(o.expirationDate))
  for (const ts of wanted) {
    if (chains.some(o => o.expirationDate === ts)) continue
    const next = parseChain(await getJson(`${base}?${new URLSearchParams({ date: String(ts), crumb: auth.crumb })}`, { headers }), symbol)
    chains.push(...next.options.filter(o => o.expirationDate === ts))
  }
  return { quote: first.quote, chains, expirations: wanted.length }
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
  const ndx = await ndxSymbols(session)
  if (!ndx.live) issues.push(`Nasdaq-100 名单现取失败，用 ${ndx.asOf} 快照：${ndx.error}`)
  const universe = buildUniverse(SP100_SNAPSHOT.symbols, ndx.symbols).slice(0, limit)
  const library = libraryIndex(JSON.parse(await readFile(resolve(ROOT, 'public/data/company-index.json'), 'utf8')))
  const auth = await yahooAuth()
  const results = await mapPool(universe, 4, async symbol => {
    const { quote, chains, expirations } = await fetchTicker(symbol, session, auth)
    const summary = summarizeTicker(symbol, chains, session)
    if (!summary) return null
    const lib = library.get(symbol)
    return { ...summary, name: lib?.name ?? quote.name ?? symbol, market: lib?.market ?? null, code: lib?.code ?? null, close: quote.price, changePct: round(quote.changePct, 2), expirations }
  }, 80)
  const summaries = results.map(r => r.value).filter(Boolean)
  const failed = results.filter(r => r.error)
  if (failed.length) issues.push(`${failed.length} 只股票期权链未取到或日期不符：${failed.slice(0, 5).map(r => r.error).join('；')}`)
  if (summaries.length < universe.length * 0.8) throw new Error(`Only ${summaries.length}/${universe.length} option chains for ${session}; not publishing`)
  const ranked = rankActivity(summaries)
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs；source 改名 sourceNote）
  writeDatasetFile(OUTPUT, {
    schemaVersion: 1,
    asOf: session,
    generatedAt: now.toISOString(),
    source: 'Yahoo Finance 期权链（收盘后快照）',
    thresholds: THRESHOLDS,
    universe: {
      sp100: SP100_SNAPSHOT.symbols.length, sp100AsOf: SP100_SNAPSHOT.asOf, ndx: ndx.symbols.length, ndxAsOf: ndx.asOf,
      total: universe.length, covered: summaries.length,
    },
    ...ranked,
    issues,
  })
  console.log(JSON.stringify({ asOf: session, covered: summaries.length, total: universe.length, unusualTickers: ranked.byUnusual.length, contracts: ranked.contracts.length, issues }))
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
