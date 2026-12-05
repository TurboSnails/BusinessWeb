// 持仓行 → 站内个股详情页：公司库里有的去研究页（评级、情景价、买入纪律），
// 没有但是美股代码的去美股数据中心的个股分析（K 线、新闻、评级、内部人、做空）；代码待核或认股权证不给链接。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { normalizeTicker } from './picks'

export type CompanyRef = { market: 'us' | 'ndx' | 'adr'; code: string }
/** 归一后的代码 → 公司库条目（us 优先，其次 ndx、adr） */
export type CompanyRefIndex = Map<string, CompanyRef>

type IndexItem = { c?: unknown; m?: unknown }
const MARKET_ORDER = ['us', 'ndx', 'adr'] as const

export function buildCompanyRefIndex(items: IndexItem[]): CompanyRefIndex {
  const index: CompanyRefIndex = new Map()
  for (const market of MARKET_ORDER) {
    for (const item of items) {
      if (item.m !== market || typeof item.c !== 'string' || !item.c) continue
      const key = normalizeTicker(item.c)
      if (!index.has(key)) index.set(key, { market, code: item.c })
    }
  }
  return index
}

/** undefined = 读取中，null = 读取失败（此时只给个股分析链接） */
export function useCompanyRefIndex(): CompanyRefIndex | null | undefined {
  const [index, setIndex] = useState<CompanyRefIndex | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    loadDataJson<{ items?: IndexItem[] }>('company-index.json').then(
      data => { if (alive) setIndex(buildCompanyRefIndex(Array.isArray(data.items) ? data.items : [])) },
      () => { if (alive) setIndex(null) },
    )
    return () => { alive = false }
  }, [])
  return index
}

/** 个股分析接受的美股代码：1–5 个字母，可带一位类别后缀（BRK.B） */
const LOOKUP_TICKER = /^[A-Z]{1,5}(\.[A-Z])?$/

export type HoldingLink = { href: string; kind: 'research' | 'lookup'; title: string }

export function holdingLink(
  row: { ticker: string | null; tickers?: string[] | null },
  index: CompanyRefIndex | null | undefined,
): HoldingLink | null {
  const candidates = [row.ticker, ...(row.tickers ?? [])].filter((t): t is string => Boolean(t)).map(normalizeTicker)
  for (const ticker of candidates) {
    const ref = index?.get(ticker)
    if (ref) return { href: `/research-notes/${ref.market}/${encodeURIComponent(ref.code)}`, kind: 'research', title: '打开站内研究页' }
  }
  const lookup = candidates.find(t => LOOKUP_TICKER.test(t))
  return lookup ? { href: `/invest/us-data?tab=stock&s=${encodeURIComponent(lookup)}`, kind: 'lookup', title: '打开个股分析' } : null
}
