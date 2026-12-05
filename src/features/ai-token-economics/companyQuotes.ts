// 投资建议页签用的公司行情与研究库评级：读 public/data/company-refs.json（每日由数据流水线生成，与公司页同一口径），
// 键 market:code → { 评级原文, 最新价, 行情日 }。按需加载、会话内共享缓存；读取失败时页面退回观点日价格。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'

export interface CompanyQuote { rating?: string; price?: number; priceDate?: string }
export type CompanyQuotes = ReadonlyMap<string, CompanyQuote>

/** company-refs.json 的 items → market:code → 评级与报价；格式不对返回 null */
export function parseCompanyQuotes(body: unknown): CompanyQuotes | null {
  const items = (body as { items?: unknown } | null)?.items
  if (!items || typeof items !== 'object' || Array.isArray(items)) return null
  const out = new Map<string, CompanyQuote>()
  for (const [key, value] of Object.entries(items as Record<string, { r?: unknown; q?: { price?: unknown; priceDate?: unknown } }>)) {
    const price = typeof value?.q?.price === 'number' && Number.isFinite(value.q.price) && value.q.price > 0 ? value.q.price : undefined
    const priceDate = typeof value?.q?.priceDate === 'string' ? value.q.priceDate : undefined
    const rating = typeof value?.r === 'string' && value.r.trim() ? value.r : undefined
    if (price !== undefined || rating) out.set(key, { rating, price, priceDate: price !== undefined ? priceDate : undefined })
  }
  return out
}

/** 读取一次；加载中与失败都是 null */
export function useCompanyQuotes(): CompanyQuotes | null {
  const [quotes, setQuotes] = useState<CompanyQuotes | null>(null)
  useEffect(() => {
    let alive = true
    loadDataJson('company-refs.json').then(
      body => { if (alive) setQuotes(parseCompanyQuotes(body)) },
      () => { if (alive) setQuotes(null) },
    )
    return () => { alive = false }
  }, [])
  return quotes
}
