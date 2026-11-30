export type CorporateActionEntry = {
  ccy: string | null
  s: [string, number, number][]
  d: [string, number][]
  ttm: number | null
  checkedAt: string
  err?: string
}
export type CorporateActionData = { securities: Record<string, CorporateActionEntry> }
export const DIVIDEND_YEARS: number
export function splitFactor(entry: CorporateActionEntry | null | undefined, from: string, to?: string): number
