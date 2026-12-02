export type CorporateActionEntry = {
  ccy: string | null
  s: [string, number, number][]
  d: [string, number][]
  ttm: number | null
  /** yahoo = Yahoo chart；eastmoney-bonus = 东财 F10 分红（A 股备用） */
  source?: 'yahoo' | 'eastmoney-bonus' | null
  /** 最近一次成功拉取日；失败不推进；首次失败可为 null */
  lastSuccessfulAt?: string | null
  /** 最近一次尝试日（含失败） */
  attemptedAt?: string | null
  /** 与 lastSuccessfulAt 同义（旧字段）；首次失败可为 null */
  checkedAt: string | null
  err?: string
  /** 主源与备用不一致时的说明；不改主源数值 */
  warning?: string
}
export type CorporateActionData = { securities: Record<string, CorporateActionEntry> }
export const DIVIDEND_YEARS: number
export const SOURCE_YAHOO: 'yahoo'
export const SOURCE_EASTMONEY: 'eastmoney-bonus'
export function splitFactor(entry: CorporateActionEntry | null | undefined, from: string, to?: string): number
export function parseBonusPlan(plan: string | null | undefined): { base: number, cash: number, bonus: number, transfer: number } | null
export function parseEastmoneyBonus(body: unknown): { ccy: 'CNY', splits: [string, number, number][], dividends: [string, number][] }
export function adjustDividendsForSplits(dividends: [string, number][], splits: [string, number, number][]): [string, number][]
export function diffCorporateActions(
  primary: { splits?: [string, number, number][], dividends?: [string, number][] } | null | undefined,
  backup: { splits?: [string, number, number][], dividends?: [string, number][] } | null | undefined,
  opts?: { since?: string },
): string | null
