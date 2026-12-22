import type { Currency } from '../return-attribution/types'

/** Positions are valued in CNY cents. Weights are fractions of total assets including cash. */
export type Holding = { symbol: string; currency: Currency; value: bigint }
export type PlanRef = { id: string; revision: number }
export type Portfolio = { planRef?: PlanRef; asOf: string; total: bigint; cash: bigint; cashByCurrency?: Partial<Record<Currency, bigint>>; holdings: Holding[] }
export type Security = { key: string; symbol: string; name: string; sector: string | null }
export type Disclosure = { reportedCount?: number; unparsedCount?: number; tailRoundedCount?: number }
export type Fund = Disclosure & {
  symbol: string; asOf: string; full: boolean; name?: string; source?: string
  members: { security: Security; weight: number }[]
}
export type Catalog = {
  security: (symbol: string, currency: Currency) => Security | undefined
  funds: Map<string, Fund>
  domestic?: Map<string, Fund>
  /** 有清单但校验不过、不能用来穿透的基金：键为「币种:代码」，值为给读者看的原因 */
  rejected?: Map<string, string>
  sectorAsOf: string | null
}
export type Source = { symbol: string; currency: Currency; viaFund: boolean; weight: number }
export type Exposure = Security & { weight: number; direct: number; indirect: number; sources: Source[]; listings?: Exposure[]; evidence?: string }
export type Coverage = Disclosure & {
  symbol: string; currency: Currency; weight: number; covered: number
  kind: 'full' | 'partial' | 'direct' | 'unknown' | 'future' | 'rejected'
  reason?: string
  asOf?: string; count?: number; name?: string; source?: string
}
export type Breakdown = {
  companies: Exposure[]
  sectors: { name: string; weight: number; companies: Exposure[] }[]
  coverage: Coverage[]
  cash: number; unknown: number; unclassified: number
}
