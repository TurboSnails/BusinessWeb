import type { Market } from '../../data/companies'
import type { ListCompany as Company } from '../../data/companyList'
import { scenarioPoint, scenarioPriceForCalc, type ScenarioPrice } from '../../data/scenarioPrice'
import type { CandidateMarket } from '../candidates/validation'
import { parseRating } from '../research/rating'
import { actionLabel } from './freshness'
import type { HoldingAction, HoldingRow, MasterEntry } from './types'

/** 取某档情景价；全量公司回退时带 change，暂停情景在此剥离（精简列表投影已剥过） */
function livePrice(company: Company | undefined, name: string): ScenarioPrice | undefined {
  const s = company?.scenarios?.find(item => item.name === name)
  return s ? scenarioPriceForCalc(s) : undefined
}

export type PickHolder = {
  slug: string
  name: string
  /** 这位持有人实际持有的类别代码（如段永平持 GOOG，代表代码为 GOOGL） */
  ticker: string | null
  weight: number
  action: string
  /** 有上季可比；false 时 action 为「无上季对比」 */
  compared: boolean
  quartersHeld: number
}

export type Pick = {
  ticker: string | null
  issuer: string
  holders: PickHolder[]
  sumWeight: number
  maxQuartersHeld: number
  addedThisQuarter: boolean
  company: { market: CandidateMarket; code: string; name: string; rating: string } | null
  price: number | null
  /** 现价对应的行情日（公司库 marketRefresh.priceDate） */
  priceDate: string | null
  bear: number | null
  base: number | null
  ratio: number | null
  threshold: number | null
  tier: 'buy' | 'wait' | 'unresearched' | 'avoid'
  candidate: { market: CandidateMarket; code: string } | null
}

type SourceRow = { master: MasterEntry; row: HoldingRow }

const COMPANY_MARKETS = ['us', 'ndx', 'adr'] as const
const TIER_ORDER: Record<Pick['tier'], number> = { buy: 0, wait: 1, unresearched: 2, avoid: 3 }
const ACTION_TEXT: Record<HoldingAction, string> = { new: '新进', add: '加仓', trim: '减仓', hold: '持平' }
export const NO_COMPARISON = '无上季对比'

export const normalizeTicker = (ticker: string): string => ticker.trim().toUpperCase().replace(/[-/]/g, '.')
const finite = (value: number | null | undefined): number | null => value != null && Number.isFinite(value) ? value : null

/** 这一行有没有上季可比：数据给了 compared 就用；旧数据以「持平且变化值为空」表示没有比较 */
export function hasComparison(row: HoldingRow): boolean {
  if (row.compared != null) return row.compared
  return !(row.action === 'hold' && row.sharesChangePct == null)
}

function previousPeriod(period: string): string | null {
  const match = /^(\d{4})-(03|06|09|12)-(?:30|31)$/.exec(period)
  if (!match) return null
  const year = Number(match[1])
  const previous: Record<string, string> = {
    '03': `${year - 1}-12-31`,
    '06': `${year}-03-31`,
    '09': `${year}-06-30`,
    '12': `${year}-09-30`,
  }
  return previous[match[2]]
}

function sourceAction(master: MasterEntry, rows: HoldingRow[]): { action: string; compared: boolean } {
  const kind: HoldingAction = rows.some(row => row.action === 'add')
    ? 'add'
    : rows.some(row => row.action === 'new')
      ? 'new'
      : rows.some(row => row.action === 'trim') ? 'trim' : 'hold'
  if (kind === 'hold' && !rows.some(hasComparison)) return { action: NO_COMPARISON, compared: false }
  if (!master.period) return { action: ACTION_TEXT[kind], compared: true }
  const previous = previousPeriod(master.period)
  return { action: previous ? actionLabel(previous, master.period, kind) : ACTION_TEXT[kind], compared: true }
}

function findCompany(companies: Company[], ticker: string): Company | undefined {
  for (const market of COMPANY_MARKETS) {
    const match = companies.find(company => company.market === market && normalizeTicker(company.code) === ticker)
    if (match) return match
  }
  return undefined
}

function includesTicker(list: Set<string>, ticker: string): boolean {
  for (const code of list) if (normalizeTicker(code) === ticker) return true
  return false
}

function companyCandidate(company: Company): { market: CandidateMarket; code: string } {
  return { market: company.market as Extract<Market, CandidateMarket>, code: company.code }
}

/**
 * 同一发行人（CUSIP 前 6 位）的代表代码：各类别代码按合计权重从高到低排，
 * 第一个在公司库命中的胜出；都没命中则取合计权重最大的那个。
 */
export function representativeTicker(rows: HoldingRow[], inLibrary: (ticker: string) => boolean = () => false): string | null {
  const weights = new Map<string, number>()
  for (const row of rows) {
    const own = row.ticker ? normalizeTicker(row.ticker) : null
    if (own) weights.set(own, (weights.get(own) ?? 0) + row.weight)
    for (const other of row.tickers ?? []) {
      const code = normalizeTicker(other)
      if (!weights.has(code)) weights.set(code, 0)
    }
  }
  const ordered = [...weights.entries()].sort((a, b) => b[1] - a[1]).map(([code]) => code)
  return ordered.find(inLibrary) ?? ordered[0] ?? null
}

/** 按发行人分桶的股票行（股数为 0 的纯期权、只有 PRN 的记录不算） */
export function issuerBuckets(masters: MasterEntry[]): Map<string, SourceRow[]> {
  const buckets = new Map<string, SourceRow[]>()
  for (const master of masters) {
    for (const row of master.holdings) {
      if (!(row.shares > 0)) continue
      const bucket = buckets.get(row.key) ?? []
      bucket.push({ master, row })
      buckets.set(row.key, bucket)
    }
  }
  return buckets
}

export function buildPicks(
  masters: MasterEntry[],
  companies: Company[],
  lists: { us: Set<string>; ndx: Set<string> },
): Pick[] {
  const value = masters.filter(master => master.group === 'value' && master.status !== 'no-filing')
  const picks = [...issuerBuckets(value).values()].map((rows): Pick => {
    const hasUsListing = rows.some(({ row }) => row.exchCode === 'US')
    const nonUsOnly = !hasUsListing && rows.some(({ row }) => row.exchCode != null && row.exchCode !== 'US')
    const ticker = representativeTicker(rows.map(({ row }) => row), code => !nonUsOnly && !!findCompany(companies, code))
    const company = ticker && !nonUsOnly ? findCompany(companies, ticker) : undefined
    const companyInfo = company
      ? { market: company.market as CandidateMarket, code: company.code, name: company.name, rating: company.rating }
      : null

    const price = finite(company?.marketRefresh?.price)
    const bear = finite(scenarioPoint(livePrice(company, '悲观')))
    const base = finite(scenarioPoint(livePrice(company, '基准')))
    const threshold = bear != null && base != null ? (base + 2 * bear) / 3 : null
    const ratio = price != null && bear != null && base != null && bear < price && price < base
      ? (base - price) / (price - bear)
      : null

    let tier: Pick['tier']
    if (!company || nonUsOnly) tier = 'unresearched'
    else if (parseRating(company.rating).level === 'avoid') tier = 'avoid'
    else if (price != null && threshold != null && (price <= threshold || (ratio ?? 0) >= 2)) tier = 'buy'
    else tier = 'wait'

    const candidate: Pick['candidate'] = nonUsOnly
      ? null
      : company
        ? companyCandidate(company)
        : ticker && hasUsListing
          ? { market: includesTicker(lists.us, ticker) ? 'us' : includesTicker(lists.ndx, ticker) ? 'ndx' : 'adr', code: ticker }
          : null

    const byMaster = new Map<string, { master: MasterEntry; rows: HoldingRow[] }>()
    for (const source of rows) {
      const current = byMaster.get(source.master.slug) ?? { master: source.master, rows: [] }
      current.rows.push(source.row)
      byMaster.set(source.master.slug, current)
    }
    const holders = [...byMaster.values()].map(({ master, rows: masterRows }): PickHolder => {
      const top = [...masterRows].sort((a, b) => b.weight - a.weight)[0]
      return {
        slug: master.slug,
        name: master.name,
        ticker: top.ticker ? normalizeTicker(top.ticker) : null,
        weight: masterRows.reduce((sum, row) => sum + row.weight, 0),
        ...sourceAction(master, masterRows),
        quartersHeld: Math.max(...masterRows.map(row => row.quartersHeld)),
      }
    })

    return {
      ticker,
      issuer: rows[0].row.issuer,
      holders,
      sumWeight: rows.reduce((sum, { row }) => sum + row.weight, 0),
      maxQuartersHeld: Math.max(...rows.map(({ row }) => row.quartersHeld)),
      addedThisQuarter: rows.some(({ row }) => row.action === 'add'),
      company: companyInfo,
      price,
      priceDate: price != null ? company?.marketRefresh?.priceDate ?? null : null,
      bear,
      base,
      ratio,
      threshold,
      tier,
      candidate,
    }
  })

  return picks.sort((a, b) =>
    TIER_ORDER[a.tier] - TIER_ORDER[b.tier]
    || b.sumWeight - a.sumWeight
    || b.holders.length - a.holders.length
    || b.maxQuartersHeld - a.maxQuartersHeld
    || Number(b.addedThisQuarter) - Number(a.addedThisQuarter),
  )
}
