// 公司库评级索引：public/data/company-refs.json（scripts/build-company-index.mjs 生成，与公司页同一合并口径），
// 键 market:code → 评级原文。研究筛出等不加载整份公司库的页面，用它判断与主题研究的评级冲突。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'

export type CompanyRatings = ReadonlyMap<string, string>

/** company-refs.json 的 items → market:code → 评级；格式不对返回 null */
export function parseCompanyRatings(body: unknown): CompanyRatings | null {
  const items = (body as { items?: unknown } | null)?.items
  if (!items || typeof items !== 'object' || Array.isArray(items)) return null
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(items as Record<string, { r?: unknown }>)) {
    if (typeof value?.r === 'string' && value.r.trim()) out.set(key, value.r)
  }
  return out
}

/** enabled 为真时读取一次（会话内共享缓存）；读取失败时为 null，不影响页面其余部分 */
export function useCompanyRatings(enabled = true): CompanyRatings | null {
  const [ratings, setRatings] = useState<CompanyRatings | null>(null)
  useEffect(() => {
    if (!enabled || ratings) return
    let alive = true
    loadDataJson('company-refs.json').then(
      body => { if (alive) setRatings(parseCompanyRatings(body)) },
      () => { if (alive) setRatings(null) },
    )
    return () => { alive = false }
  }, [enabled, ratings])
  return ratings
}

/** 公司库代码 → 主题研究库代码写法（港股 00700 → 0700.HK，其余原样） */
export const themeResearchCode = (market: string, code: string): string =>
  market === 'hk' && /^\d{1,5}$/.test(code) ? `${String(Number(code)).padStart(4, '0')}.HK` : code

/** 公司页：按需加载主题研究索引，返回同一家公司的主题研究评级（没有收录或加载失败为 undefined） */
export function useThemeResearchRating(company: { name: string; market: string; code: string } | undefined): string | undefined {
  const [rating, setRating] = useState<string | undefined>()
  const name = company?.name
  const market = company?.market
  const code = company?.code
  useEffect(() => {
    setRating(undefined)
    if (!name || !market || !code) return
    let alive = true
    // 只要评级：读精简查找索引（约 60KB），不下载完整主题研究索引
    import('../../data/futureTrendsLookup').then(
      m => { if (alive) setRating(m.lookupResearchForCompany(name, themeResearchCode(market, code))?.rating) },
      () => { /* 主题研究读不到不影响公司页 */ },
    )
    return () => { alive = false }
  }, [name, market, code])
  return rating
}
