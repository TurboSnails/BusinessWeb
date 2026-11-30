// scripts/lib/fcf.mjs 的类型声明，供 src/features/dcf 复用同一套自由现金流口径。
export const FCF_FORMULA: string
export const FCF_TAX_DEFAULT: number
export const FCF_TAX_RANGE: readonly [number, number]
export function shieldTaxRate(tax: number | null | undefined, pretax: number | null | undefined): number
export function fcff(p: { ocf: number | null | undefined; capex: number | null | undefined; sbc?: number | null; interestInOcf?: number | null; taxRate?: number }): number | null
export const INTEREST_CLASSIFICATION: Record<'cn' | 'hk' | 'us', string>
