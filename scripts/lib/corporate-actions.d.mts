export type CorporateActionEntry = {
  ccy: string | null
  s: [string, number, number][]
  d: [string, number][]
  ttm: number | null
  /** 最近一次成功拉取日；失败不推进；首次失败可为 null */
  lastSuccessfulAt?: string | null
  /** 最近一次尝试日（含失败） */
  attemptedAt?: string | null
  /** 与 lastSuccessfulAt 同义（旧字段）；首次失败可为 null */
  checkedAt: string | null
  err?: string
}
export type CorporateActionData = { securities: Record<string, CorporateActionEntry> }
export const DIVIDEND_YEARS: number
export function splitFactor(entry: CorporateActionEntry | null | undefined, from: string, to?: string): number
