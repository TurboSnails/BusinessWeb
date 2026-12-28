// 作者持仓的日线：市值和结论只用建仓日之后的收盘价，先读构建时合好的一小份（publicSlices.mjs）。
// 读不到、或小份和当前持仓对不上时，照旧逐只读完整价格文件。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { isOfflineError } from '../../../utils/dataSlice'
import type { PriceSeries } from '../modelPortfolio'
import { OWNER_ENTRY } from '../ownerPortfolio'
import { usePriceData, type PriceData } from './usePriceData'

type Recent = { from?: unknown; series?: Record<string, { dates?: unknown; close?: number[] }> }

export function recentBook(body: unknown, codes: readonly string[], start: string): Record<string, PriceSeries> | null {
  const { from, series } = (body ?? {}) as Recent
  if (from !== start || !series) return null
  const book: Record<string, PriceSeries> = {}
  for (const code of codes) {
    const one = series[code]
    if (!Array.isArray(one?.dates)) return null
    const dates = one.dates as string[]
    // ownerMarks 只读 dates 和 close
    book[code] = { dates, adjClose: one.close ?? [], ...(one.close && { close: one.close }) }
  }
  return book
}

export function useOwnerHistory(codes: readonly string[], active: boolean): Pick<PriceData, 'status' | 'book'> {
  // undefined = 还没读到，null = 改读完整文件，'offline' = 断网
  const [recent, setRecent] = useState<Record<string, PriceSeries> | 'offline' | null>()
  useEffect(() => {
    if (!active) return
    let alive = true
    loadDataJson<unknown>('owner-marks-prices.json').then(
      body => { if (alive) setRecent(recentBook(body, codes, OWNER_ENTRY.asOf.slice(0, 10))) },
      (error: unknown) => { if (alive) setRecent(isOfflineError(error) ? 'offline' : null) },
    )
    return () => { alive = false }
  }, [codes, active])
  const full = usePriceData(codes, active && recent === null)
  if (recent === null) return full
  if (recent === 'offline') return { status: 'error', book: full.book }
  return recent ? { status: 'done', book: recent } : { status: active ? 'loading' : 'idle', book: full.book }
}
