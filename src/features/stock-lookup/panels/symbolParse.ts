import type { Market } from '../../../data/companies'
import { companyPath } from '../../../data/siteMap'
import { loadDataJson } from '../../../utils/dataJson'
import type { LookupMarket } from '../types'

export interface ParsedSymbol {
  symbol: string
  market: LookupMarket
  /** 公司库用的裸代码：美股 MRVL；港股 00700；沪深 600519 */
  code: string
}

/** 统一代码：美股裸代码；港股 hk00700；沪深 sh600519 / sz000858 */
export function parseLookupSymbol(raw: string): ParsedSymbol | null {
  const s = raw.trim()
  if (!s) return null
  const lower = s.toLowerCase()
  if (/^(sh|sz)\d{6}$/.test(lower)) {
    return { symbol: lower, market: 'cn', code: lower.slice(2) }
  }
  if (/^hk\d{1,5}$/.test(lower)) {
    const digits = lower.slice(2).padStart(5, '0')
    return { symbol: `hk${digits}`, market: 'hk', code: digits }
  }
  if (/^[A-Za-z]{1,5}(\.[A-Za-z])?$/.test(s)) {
    const code = s.toUpperCase()
    return { symbol: code, market: 'us', code }
  }
  return null
}

const US_MARKETS: Market[] = ['us', 'adr', 'ndx']

type IndexItem = { c: string; m: Market }

/** ⌘K 搜索索引里某个市场的公司（scripts/build-company-index.mjs 按公司库同一合并口径生成，约 140KB） */
async function indexedCompanies(market: Market): Promise<{ code: string; market: Market }[]> {
  const data = await loadDataJson<{ items?: unknown }>('company-index.json')
  const items = Array.isArray(data?.items) ? data.items as IndexItem[] : []
  return items.filter(x => x && x.m === market && typeof x.c === 'string').map(x => ({ code: x.c, market: x.m }))
}

/** 本站公司库是否有研究页；读搜索索引，不为判断「有没有」整套加载公司库 */
export async function findResearchPath(lookupSymbol: string): Promise<string | null> {
  const parsed = parseLookupSymbol(lookupSymbol)
  if (!parsed) return null
  try {
    if (parsed.market === 'us') {
      for (const m of US_MARKETS) {
        const list = await indexedCompanies(m)
        const hit = list.find(c => c.code.toUpperCase() === parsed.code)
        if (hit) return companyPath({ c: hit.code, m: hit.market })
      }
      return null
    }
    const list = await indexedCompanies(parsed.market)
    const hit = list.find(c => {
      if (parsed.market === 'hk') {
        const a = c.code.replace(/^0+/, '')
        const b = parsed.code.replace(/^0+/, '')
        return a === b || c.code === parsed.code
      }
      return c.code === parsed.code
    })
    return hit ? companyPath({ c: hit.code, m: hit.market }) : null
  } catch {
    return null
  }
}

export const EXAMPLE_SYMBOLS: { symbol: string; label: string }[] = [
  { symbol: 'MRVL', label: 'MRVL' },
  { symbol: 'NVDA', label: 'NVDA' },
  { symbol: 'sh600519', label: '贵州茅台' },
  { symbol: 'hk00700', label: '腾讯控股' },
]
