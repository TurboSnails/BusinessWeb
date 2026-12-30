/** 「查研究」的筛选与计数。数据由 scripts/build-research-registry.mjs 生成 */
export const VERDICTS = ['通过类', '部分成立', '不通过', '样本不足', '线索', '进行中', '未能归类'] as const
export const MARKETS = ['A股', '美股', '港股', '其他市场', '跨市场', '未注明'] as const
export type Verdict = (typeof VERDICTS)[number]
export type Market = (typeof MARKETS)[number]

export interface RegistryRow {
  key: string
  id: string
  date: string
  title: string
  market: Market
  verdict: Verdict
  conclusion: string
  links: { label: string; path: string }[]
}

export interface Filters { q: string; market: string; verdict: string; year: string }

export const NO_FILTERS: Filters = { q: '', market: '', verdict: '', year: '' }
const KEYS = ['q', 'market', 'verdict', 'year'] as const

/** 认不出的值当没填。years 由数据决定：数据没到时不认任何年份 */
export function readFilters(params: URLSearchParams, years: readonly string[]): Filters {
  const known = (key: string, options: readonly string[]): string => {
    const value = params.get(key) ?? ''
    return options.includes(value) ? value : ''
  }
  return { q: params.get('q') ?? '', market: known('market', MARKETS), verdict: known('verdict', VERDICTS), year: known('year', years) }
}

export function writeFilters(params: URLSearchParams, filters: Filters): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const k of KEYS) {
    if (filters[k]) next.set(k, filters[k])
    else next.delete(k)
  }
  return next
}

/** 新的在前；同一天里，登记簿靠后的（后登记的）在前 */
export const newestFirst = (rows: readonly RegistryRow[]): RegistryRow[] =>
  [...rows].reverse().sort((a, b) => b.date.localeCompare(a.date))

export function filterRows(rows: readonly RegistryRow[], f: Filters, texts: Record<string, string> | null): RegistryRow[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter(r => {
    if (f.market && r.market !== f.market) return false
    if (f.verdict && r.verdict !== f.verdict) return false
    if (f.year && !r.date.startsWith(f.year)) return false
    if (!words.length) return true
    // 总览深链用 = 精确定位一条登记，保留普通编号的全文搜索。
    if (/^=l-\d+(#\d+)?$/.test(words[0]) && words.length === 1) return r.key.toLowerCase() === words[0].slice(1)
    const haystack = `${r.id} ${r.title} ${texts?.[r.key] ?? r.conclusion}`.toLowerCase()
    return words.every(w => haystack.includes(w))
  })
}
