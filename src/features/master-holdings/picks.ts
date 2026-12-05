import type { Company, Market } from '../../data/companies'
import { scenarioPoint } from '../../data/scenarioPrice'
import type { CandidateMarket } from '../candidates/validation'
import { parseRating } from '../research/rating'
import { actionLabel } from './freshness'
import type { HoldingAction, HoldingRow, MasterEntry } from './types'

export type Pick = {
  ticker: string | null
  issuer: string
  holders: { slug: string; name: string; weight: number; action: string; quartersHeld: number }[]
  sumWeight: number
  maxQuartersHeld: number
  addedThisQuarter: boolean
  company: { market: CandidateMarket; code: string; name: string; rating: string } | null
  price: number | null
  bear: number | null
  base: number | null
  ratio: number | null
  threshold: number | null
  tier: 'buy' | 'wait' | 'unresearched' | 'avoid'
  candidate: { market: CandidateMarket; code: string } | null
}

type SourceRow = { master: MasterEntry; row: HoldingRow }
type Bucket = { ticker: string | null; issuer: string; rows: SourceRow[] }

const COMPANY_MARKETS = ['us', 'ndx', 'adr'] as const
const TIER_ORDER: Record<Pick['tier'], number> = { buy: 0, wait: 1, unresearched: 2, avoid: 3 }
const ACTION_TEXT: Record<HoldingAction, string> = { new: '新进', add: '加仓', trim: '减仓', hold: '持平' }

const normalizeTicker = (ticker: string): string => ticker.trim().toUpperCase().replace(/-/g, '.')
const finite = (value: number | null | undefined): number | null => value != null && Number.isFinite(value) ? value : null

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

function sourceAction(master: MasterEntry, rows: HoldingRow[]): string {
  const kind: HoldingAction = rows.some(row => row.action === 'add')
    ? 'add'
    : rows.some(row => row.action === 'new')
      ? 'new'
      : rows.some(row => row.action === 'trim') ? 'trim' : 'hold'
  if (!master.period) return ACTION_TEXT[kind]
  const previous = previousPeriod(master.period)
  return previous ? actionLabel(previous, master.period, kind) : ACTION_TEXT[kind]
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

export function buildPicks(
  masters: MasterEntry[],
  companies: Company[],
  lists: { us: Set<string>; ndx: Set<string> },
): Pick[] {
  const buckets = new Map<string, Bucket>()

  for (const master of masters) {
    if (master.group !== 'value' || master.status === 'no-filing') continue
    for (const row of master.holdings) {
      const ticker = row.ticker ? normalizeTicker(row.ticker) : null
      const bucketKey = ticker ? `ticker:${ticker}` : `key:${row.key}`
      const bucket = buckets.get(bucketKey) ?? { ticker, issuer: row.issuer, rows: [] }
      bucket.rows.push({ master, row })
      buckets.set(bucketKey, bucket)
    }
  }

  const picks = [...buckets.values()].map((bucket): Pick => {
    const { ticker, rows } = bucket
    const hasUsListing = rows.some(({ row }) => row.exchCode === 'US')
    const nonUsOnly = !hasUsListing && rows.some(({ row }) => row.exchCode != null && row.exchCode !== 'US')
    const company = ticker && !nonUsOnly ? findCompany(companies, ticker) : undefined
    const companyInfo = company
      ? { market: company.market as CandidateMarket, code: company.code, name: company.name, rating: company.rating }
      : null

    const price = finite(company?.marketRefresh?.price)
    const bear = finite(scenarioPoint(company?.scenarios?.find(item => item.name === '悲观')?.price))
    const base = finite(scenarioPoint(company?.scenarios?.find(item => item.name === '基准')?.price))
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
    const holders = [...byMaster.values()].map(({ master, rows: masterRows }) => ({
      slug: master.slug,
      name: master.name,
      weight: masterRows.reduce((sum, row) => sum + row.weight, 0),
      action: sourceAction(master, masterRows),
      quartersHeld: Math.max(...masterRows.map(row => row.quartersHeld)),
    }))

    return {
      ticker,
      issuer: bucket.issuer,
      holders,
      sumWeight: rows.reduce((sum, { row }) => sum + row.weight, 0),
      maxQuartersHeld: Math.max(...rows.map(({ row }) => row.quartersHeld)),
      addedThisQuarter: rows.some(({ row }) => row.action === 'add'),
      company: companyInfo,
      price,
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
