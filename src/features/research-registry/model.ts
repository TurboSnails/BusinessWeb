/** 「查研究」的筛选与计数。数据由 scripts/build-research-registry.mjs 生成 */
export const VERDICTS = ['通过类', '部分成立', '不通过', '样本不足', '线索', '进行中', '未能归类'] as const
export const MARKETS = ['A股', '美股', '港股', '其他市场', '跨市场', '未注明'] as const
export const NATURES = ['分项判定', '复核或描述', '探索', '撤回或停止', '审计含探索', '待复核'] as const
export const REGISTRY_VERSION = 3
export type Verdict = (typeof VERDICTS)[number]
export type Market = (typeof MARKETS)[number]
export type Nature = (typeof NATURES)[number]

export interface RegistryRevision {
  registryVersion?: number
  ledgerSha256?: string
  studiesSha256?: string | null
}

export const isSourceHash = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

/** 不完整的索引仍可查阅，不能据此给出选题和策略建议。 */
export function registryProblem(list: RegistryRevision & { status?: string; rows: RegistryRow[] }): string | undefined {
  if (list.registryVersion !== REGISTRY_VERSION) return '登记索引版本不匹配'
  if (list.status !== 'complete' || !list.rows.length) return '登记索引不完整'
  if (!isSourceHash(list.ledgerSha256) || !isSourceHash(list.studiesSha256)) return '登记簿或短线明细的来源标记不完整'
}

export interface RegistryRow {
  key: string
  id: string
  sourceSha256?: string
  date: string
  title: string
  market: Market
  shortGroup?: string
  verdict: Verdict
  conclusion: string
  links: { label: string; path: string }[]
  structured?: boolean
  confirm?: number | null
  explore?: number | null
  method?: string | null
  warnings?: string[]
}

export interface Filters { q: string; market: string; verdict: string; year: string; nature: string }

export const NO_FILTERS: Filters = { q: '', market: '', verdict: '', year: '', nature: '' }
const KEYS = ['q', 'market', 'verdict', 'year', 'nature'] as const

/** 认不出的值当没填。years 由数据决定：数据没到时不认任何年份 */
export function readFilters(params: URLSearchParams, years: readonly string[]): Filters {
  const known = (key: string, options: readonly string[]): string => {
    const value = params.get(key) ?? ''
    return options.includes(value) ? value : ''
  }
  const verdict = known('verdict', VERDICTS)
  const nature = !verdict || verdict === '未能归类' ? known('nature', NATURES) : ''
  return { q: params.get('q') ?? '', market: known('market', MARKETS), year: known('year', years),
    verdict: nature ? '未能归类' : verdict, nature }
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

export function filterRows(rows: readonly RegistryRow[], f: Filters, texts: Record<string, string> | null,
  additional?: (r: RegistryRow) => string): RegistryRow[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter(r => {
    if (f.market && r.market !== f.market) return false
    if (f.verdict && r.verdict !== f.verdict) return false
    if (f.year && !r.date.startsWith(f.year)) return false
    if (!words.length) return true
    // 总览深链用 = 精确定位一条登记，保留普通编号的全文搜索。
    if (/^=l-\d+(#\d+)?$/.test(words[0]) && words.length === 1) return r.key.toLowerCase() === words[0].slice(1)
    const haystack = [r.id, r.title, r.market, r.method, r.verdict, r.conclusion, texts?.[r.key], additional?.(r)]
      .join(' ').toLowerCase()
    return words.every(w => haystack.includes(w))
  })
}
