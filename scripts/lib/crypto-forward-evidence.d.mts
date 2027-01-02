export function validSignalDates(row: { date?: unknown; marketDate?: unknown; effectiveDate?: unknown }): boolean
export function timelyK1Signal(row: {
  date?: unknown
  effectiveDate?: unknown
  sources?: unknown
  k1OnTime?: unknown
  close?: unknown
  ma200?: unknown
  k1Signal?: unknown
  marketDate?: unknown
  bitstampCandle?: unknown
}): 'btc' | 'cash' | null
export const CRYPTO_START: '2026-12-01'
export const CRYPTO_END: '2029-12-01'
export function isCryptoArchiveDay(value: unknown, today: string, previous?: string): value is string
