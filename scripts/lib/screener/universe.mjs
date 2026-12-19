// 美股股票池：SEC company_tickers_exchange.json 里交易所为 NYSE、Nasdaq、Cboe 的代码（文件若单列 NYSE American 也收）；
// OTC、空值与其他交易所（如 2026 年起出现的 TXSE）不收。发行人（CIK）与证券（代码）分开：一行一个发行人，代码按表中顺序。
import { normalizeTicker } from './cover.mjs'

export const UNIVERSE_EXCHANGES = Object.freeze(['NYSE', 'Nasdaq', 'CBOE', 'NYSE American', 'NYSE MKT', 'AMEX'])

/** 交易所取值分布（含不收的），写进核对报告 */
export function exchangeDistribution(doc) {
  const idx = Object.fromEntries((doc?.fields ?? []).map((f, i) => [f, i]))
  const out = {}
  for (const row of doc?.data ?? []) { const k = String(row[idx.exchange] ?? 'null'); out[k] = (out[k] ?? 0) + 1 }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]))
}

/**
 * 交易所表 → 发行人清单（按 CIK 升序）：{ cik, name, tickers, exchanges, masterTicker }。
 * masterCodes：研究池证券主数据里的美股代码（连字符写法），用于优先选主证券。
 */
export function buildUniverse(doc, masterCodes = new Set()) {
  const idx = Object.fromEntries((doc?.fields ?? []).map((f, i) => [f, i]))
  for (const f of ['cik', 'name', 'ticker', 'exchange']) if (!(f in idx)) throw new Error(`交易所代码表缺字段 ${f}`)
  const byCik = new Map()
  for (const row of doc.data ?? []) {
    const exchange = row[idx.exchange]
    if (!UNIVERSE_EXCHANGES.includes(exchange)) continue
    const cik = String(row[idx.cik]).padStart(10, '0')
    const ticker = normalizeTicker(row[idx.ticker])
    if (!ticker) continue
    if (!byCik.has(cik)) byCik.set(cik, { cik, name: String(row[idx.name] ?? '').trim(), tickers: [], exchanges: {} })
    const it = byCik.get(cik)
    if (!it.tickers.includes(ticker)) { it.tickers.push(ticker); it.exchanges[ticker] = exchange }
  }
  return [...byCik.values()].sort((a, b) => (a.cik < b.cik ? -1 : 1)).map(it => ({
    ...it, masterTicker: it.tickers.find(t => masterCodes.has(t)) ?? null,
  }))
}

/** 股票池摘要（sha256 用于冷启动暂存键：股票池变了，暂存批次的 CIK 划分随之不同） */
export function universeCiks(issuers) {
  return issuers.map(i => i.cik)
}
