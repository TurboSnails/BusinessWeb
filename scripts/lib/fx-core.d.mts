// 前端用到的导出声明（实现见 fx-core.mjs）。
export type FxRateEntry = { cny: number; date: string; source: 'cfets-ccpr' | 'ecb' | 'yahoo'; via?: 'USD' }
export type FxHistory = { dates: string[]; series: Record<string, (number | null)[]> }
export type FxTable = { date?: string | null; rates: Record<string, FxRateEntry>; history?: FxHistory | null }
export type FxMatch = 'exact' | 'prior-session'
export type FxQuote = { cny: number; date: string | null; source: string; exact: boolean; match: FxMatch }
export type FxRateResult = { rate: number; date: string | null; sources: string[]; exact: boolean; match: FxMatch }
export const FX_SOURCES: Record<string, { label: string; url: string }>
export function cnyPer(table: FxTable, currency: string, date?: string | null): FxQuote | null
export function fxRate(table: FxTable, from: string, to: string, options?: { date?: string | null }): FxRateResult | null
export type FxRateOnResult = FxRateResult & { basis: 'history' | 'latest' | 'mixed' }
export function fxRateOn(table: FxTable, from: string, to: string, date: string): FxRateOnResult | null
export function convertAmount(table: FxTable, amount: number, from: string, to: string, options?: { date?: string | null }): number | null
