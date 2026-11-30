// 候选池与各工具之间的连接：市场换算、带参数的工具链接、按公司汇总已保存的工具结果。
// 只读本机记录，不改动任何工具的存储格式。
import { buildDcfLink } from '../dcf/prefill'
import { autoDcfKey, type AutoDcf } from '../dcf/autoDcf'
import type { DcfSummary } from '../dcf/filter'
import { loadDcfRecords } from '../dcf/storage'
import type { DcfRecord } from '../dcf/types'
import { readRecords } from '../grid-trading/repository'
import type { SavedRecord } from '../grid-trading/types'
import { loadReports } from '../valuation/storage'
import type { ValuationReport } from '../valuation/types'
import type { CandidateMarket } from './validation'
import { codeKey, venueOf } from './markets'
import { candidateSecurityId } from './identity'
import { securityId } from '../../../scripts/lib/security-id.mjs'
import { STALE_TRADING_DAYS, tradingDaysBetween } from './priceAlert'

export { MARKET_LABEL, VENUE_LABEL, venueOf, type Venue } from './markets'

const normCode = (code: string): string => code.trim().toUpperCase()

export const valuationLink = (market: CandidateMarket, code: string): string =>
  `/valuation?${new URLSearchParams({ market: venueOf(market), code })}`

export const dcfLink = (market: CandidateMarket, code: string, name: string, price?: number | null): string =>
  buildDcfLink({ company: name, code, researchMarket: market, price })

/** 综合估值保留研究池分组（含 adr / ndx），页面按主键识别同一证券 */
export const comprehensiveValuationLink = (market: CandidateMarket, code: string): string =>
  `/invest/comprehensive-valuation?${new URLSearchParams({ market, code })}`

/** 网格只支持沪深 6 位代码（个股与场内 ETF） */
export const gridSupported = (market: CandidateMarket, code: string): boolean => market === 'cn' && /^\d{6}$/.test(code.trim())
export const gridLink = (market: CandidateMarket, code: string, name: string): string | null =>
  gridSupported(market, code) ? `/grid-trading?${new URLSearchParams({ code: code.trim(), ...(name ? { name } : {}) })}` : null

export interface ToolSources {
  dcf: DcfRecord[]
  valuation: ValuationReport[]
  grid: SavedRecord[]
  /** 预填库的自动 DCF（异步加载，可能尚未就绪） */
  auto?: Map<string, AutoDcf>
}

/** 三类记录分别读取，任何一类损坏都只当作没有记录 */
export function readToolSources(): ToolSources {
  const safe = <T,>(read: () => T[]): T[] => { try { return read() } catch { return [] } }
  return { dcf: safe(loadDcfRecords), valuation: safe(loadReports), grid: safe(readRecords) }
}

export interface ToolProgress {
  dcf?: { price: number | null; mos: number | null; currency: string; savedAt: string }
  valuation?: { low: number; high: number; currency: string; createdAt: string }
  grid?: { id: string; pnl: number; savedAt: string }
}

const time = (iso: string | undefined): number => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : 0 }
const latest = <T,>(list: T[], at: (x: T) => string | undefined): T | undefined =>
  list.reduce<T | undefined>((best, x) => (!best || time(at(x)) > time(at(best)) ? x : best), undefined)

/** 预填库里这家公司的自动 DCF 原始条目（含现价与行情日期） */
export function autoDcfOf(market: CandidateMarket, code: string, sources: ToolSources): AutoDcf | undefined {
  const venue = venueOf(market)
  return sources.auto?.get(autoDcfKey(venue, codeKey(venue, code)))
}

const validQuoteDay = (date: string | null | undefined, today: string): date is string => {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const time = Date.parse(`${date}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date && date <= today
}

/**
 * 列表里展示与筛选用的 DCF：本人保存的记录优先，否则用预填库的自动估值。
 * 本人记录只在同币种、带日期且新鲜的现价下重算 MOS；否则保留保存时 MOS 和日期，但不参与当前方向。
 */
export function dcfOf(market: CandidateMarket, code: string, sources: ToolSources, today = new Date().toLocaleDateString('en-CA')): DcfSummary | undefined {
  const auto = autoDcfOf(market, code, sources)
  const mine = toolProgress(market, code, sources).dcf
  if (mine) {
    const sameCurrency = !!auto && auto.currency === mine.currency && Number.isFinite(auto.current) && auto.current > 0
    const current = auto && sameCurrency ? auto.current : null
    const currentDate = auto?.priceDate ?? null
    const currentFresh = current !== null && validQuoteDay(currentDate, today) && tradingDaysBetween(currentDate, today) <= STALE_TRADING_DAYS
    const mos = mine.price != null && current !== null && currentFresh ? (mine.price - current) / current : mine.mos
    return { price: mine.price, mos, source: 'mine', savedAt: mine.savedAt, current, currentFresh, currentDate, buyBelow: null, status: 'ok', currency: mine.currency }
  }
  if (!auto) return undefined
  return {
    price: auto.fair, mos: auto.fair != null ? (auto.fair - auto.current) / auto.current : null, source: 'auto',
    current: auto.current, buyBelow: auto.buyBelow, status: auto.status, credibility: auto.credibility, currency: auto.currency,
    ...(auto.model ? { model: auto.model } : {}),
  }
}

/** 某家公司最近一次的 DCF、估值报告与网格记录 */
export function toolProgress(market: CandidateMarket, code: string, sources: ToolSources): ToolProgress {
  const venue = venueOf(market)
  const key = codeKey(venue, code)
  // 同一证券按主键比对（港股 700 / 00700、美股 BRK.B / BRK-B 都算同一家）；对不上主键的代码按交易地 + 代码比对
  const id = candidateSecurityId(market, code)
  const same = (m: string, c: string): boolean => m === venue && (id ? securityId({ market: m, code: c }) === id : codeKey(venue, c) === key)
  const out: ToolProgress = {}

  const dcf = latest(sources.dcf.filter(r => same(r.market, r.code)), r => r.savedAt)
  if (dcf) out.dcf = { price: dcf.result.price, mos: dcf.result.mos, currency: dcf.input.currency, savedAt: dcf.savedAt }

  const report = latest(sources.valuation.filter(r => same(r.snapshot.security.market, r.snapshot.security.code)), r => r.createdAt)
  if (report) {
    const prices = Object.values(report.results.base ?? {})
      .filter(m => m?.status === 'calculated' && typeof m.price === 'number' && Number.isFinite(m.price))
      .map(m => m.price as number)
    if (prices.length) out.valuation = { low: Math.min(...prices), high: Math.max(...prices), currency: report.snapshot.security.quoteCurrency, createdAt: report.createdAt }
  }

  if (venue === 'cn') {
    const grid = latest(sources.grid.filter(r => normCode(r.row.code) === key), r => r.updatedAt ?? r.savedAt)
    if (grid) out.grid = { id: grid.id, pnl: grid.result.pnl, savedAt: grid.updatedAt ?? grid.savedAt }
  }
  return out
}

// 非美国交易所的后缀（BRK.B 这类美股份额类别不算）
const FOREIGN_SUFFIX = /\.(KS|KQ|PA|TW|TWO|T|L|DE|AS|SW|TO|V|HK|SS|SZ|CO|ST|MI|MC|AX|OL|HE|BR|VI|SA|MX|NS|BO|JK|SI|IL)$/

export interface ResearchRef { key: string; code: string }

/**
 * 研究筛出的公司 → 我的候选池条目。
 * 研究索引的键形如「中国:688256」「中国:0700.HK」「海外:NVDA」，代码可能带「/」分隔的第二上市地。
 * 美股按公司库判断属于标普、纳指还是非标普；无法对应到四个市场（如台股、韩股）的返回 null。
 */
export function researchToCandidate(ref: ResearchRef, usLists: { us: Set<string>; ndx: Set<string> }): { market: CandidateMarket; code: string } | null {
  const region = ref.key.split(':')[0]
  const primary = ref.code.split(/\s*[/（(]\s*/)[0].trim().toUpperCase()
  if (region === '中国') {
    if (/^\d{6}$/.test(primary)) return { market: 'cn', code: primary }
    const hk = primary.match(/^(\d{1,5})\.HK$/)
    if (hk) return { market: 'hk', code: hk[1].padStart(5, '0') }
    return null
  }
  if (region === '海外' && /^[A-Z][A-Z.-]{0,9}$/.test(primary) && !FOREIGN_SUFFIX.test(primary)) {
    if (usLists.us.has(primary)) return { market: 'us', code: primary }
    if (usLists.ndx.has(primary)) return { market: 'ndx', code: primary }
    return { market: 'adr', code: primary }
  }
  return null
}
