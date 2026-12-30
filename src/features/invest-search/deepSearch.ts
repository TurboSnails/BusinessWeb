// 投资总览的深层搜索：在「页面入口」之外，按需从全站索引里找投资内的页签、章节、研究与产业公司。
// 复用 ⌘K 的 loadSiteIndex / searchEntries；索引只在第一次输入时懒加载，失败时基础搜索照常。
import { useCallback, useEffect, useRef, useState } from 'react'
import { COMPANY_MARKET_LABEL, INVEST_GROUPS, companyPath, deskOfGroup, type CompanyIndexEntry } from '../../data/siteMap'
import { loadDataJson } from '../../utils/dataJson'
import { loadSiteIndex } from '../site-search/load'
import { searchEntries } from '../site-search/search'
import { KIND_LABEL, type SiteIndex, type SiteIndexEntry } from '../site-search/types'

export interface DeepHit {
  path: string
  title: string
  /** 类型 · 所在上级 */
  kind: string
  /** 所在上级页面或章节的标题 */
  parent?: string
  /** 所属工作区 · 组 */
  where: string
  archived?: boolean
  full?: boolean
  /** 标题（或拼音）直接命中，而不是靠摘要命中 */
  strong: boolean
}

/** 每个词都出现在标题里，或是标题的拼音首字母 / 全拼前缀 */
export function titleMatches(query: string, title: string, pinyin?: string, full?: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const t = title.toLowerCase()
  return terms.length > 0 && terms.every(w =>
    t.includes(w) || (/^[a-z]{2,}$/.test(w) && (!!pinyin?.startsWith(w) || (w.length >= 3 && !!full?.startsWith(w)))))
}

/** 索引里不是投资分组 id、但属于投资的簇 → 归入的组 */
const EXTRA_CLUSTER_GROUP: Record<string, string> = { 'etf-notes': 'funds', 'trend-research': 'industry', 'company-library': 'research' }

const GROUP_IDS = new Set(INVEST_GROUPS.map(g => g.id))
const MAX_DEPTH = 4
/** 首屏先显示的条数；更多由「查看更多」展开，总数始终按去重后的真实条数计 */
export const DEEP_LIMIT = 12
const looksLikeCode = (q: string) => /^[a-z0-9][a-z0-9.-]{0,11}$/i.test(q)
const MARKET_ORDER: CompanyIndexEntry['m'][] = ['us', 'ndx', 'adr', 'hk', 'cn']

/** 条目归属的投资组：先看自己的簇，再沿父条目向上找；不属于投资返回 null */
export function investGroupOf(entry: SiteIndexEntry, entries: SiteIndexEntry[]): string | null {
  let cur: SiteIndexEntry | undefined = entry
  for (let depth = 0; cur && depth < MAX_DEPTH; depth++) {
    const id = GROUP_IDS.has(cur.c) ? cur.c : EXTRA_CLUSTER_GROUP[cur.c]
    if (id) return id
    cur = cur.up != null ? entries[cur.up] : undefined
  }
  return null
}

/**
 * 深层结果：投资内的页签、章节、研究、产业与公司条目。
 * exclude：已在页面入口组出现的地址（含带 ?tab= 的）；按地址与「标题+上级」去重。
 */
export function deepInvestHits(query: string, index: SiteIndex, exclude: ReadonlySet<string>, limit = Infinity): DeepHit[] {
  const owner = new Map<string, string>()
  const hits = searchEntries(query, index, {
    limit: Infinity,
    filter: e => {
      // 博主文章等二级页面也标为 page。只排除已有入口，其他条目沿父链判断归属。
      if (exclude.has(e.u)) return false
      const group = investGroupOf(e, index.entries)
      if (!group) return false
      owner.set(e.id, group)
      return true
    },
  })
  const seen = new Set<string>()
  const out: DeepHit[] = []
  for (const { entry } of hits) {
    const parent = entry.up != null ? index.entries[entry.up] : undefined
    const key = entry.u + '|' + entry.t
    const alt = entry.t + '|' + (parent?.t ?? '')
    if (seen.has(key) || seen.has(alt)) continue
    seen.add(key)
    seen.add(alt)
    const group = INVEST_GROUPS.find(g => g.id === owner.get(entry.id))
    out.push({
      path: entry.u,
      title: entry.t,
      kind: KIND_LABEL[entry.k],
      ...(parent ? { parent: parent.t } : {}),
      where: group ? [deskOfGroup(group.id)?.title, group.title].filter(Boolean).join(' · ') : '投资',
      ...(entry.a ? { archived: true } : {}),
      ...(entry.f ? { full: true } : {}),
      strong: titleMatches(query, entry.t, entry.p, entry.q),
    })
    if (out.length >= limit) break
  }
  return out
}

/**
 * 精确证券代码（TSM、AVGO、700）直达公司研究页，排在拼音与全文命中之前。
 * 只认完整代码；us / ndx / adr 同一代码只留一条，港股与 A 股各自保留。
 */
export function companyCodeHits(query: string, companies: readonly CompanyIndexEntry[] | null | undefined): DeepHit[] {
  const q = query.trim().toLowerCase()
  if (!companies || !looksLikeCode(q)) return []
  const found = companies.filter(c => c.c.toLowerCase() === q || (c.m === 'hk' && /^\d{1,5}$/.test(q) && c.c === q.padStart(5, '0')))
    .sort((a, b) => MARKET_ORDER.indexOf(a.m) - MARKET_ORDER.indexOf(b.m))
  let usTaken = false
  const out: DeepHit[] = []
  for (const c of found) {
    if (c.m === 'us' || c.m === 'ndx' || c.m === 'adr') { if (usTaken) continue; usTaken = true }
    out.push({ path: companyPath(c), title: `${c.c} ${c.n}`, kind: '公司', where: `${deskOfGroup('research')?.title} · ${COMPANY_MARKET_LABEL[c.m]}`, strong: true })
  }
  return out
}

/** 合并：代码直达在前，其余按原顺序，同地址只留第一条 */
export function mergeDeepHits(first: DeepHit[], rest: DeepHit[]): DeepHit[] {
  const seen = new Set<string>()
  return [...first, ...rest].filter(h => {
    if (seen.has(h.path)) return false
    seen.add(h.path)
    return true
  })
}

async function loadCompanies(options: { fresh: boolean }) {
  const data = await loadDataJson<{ items: CompanyIndexEntry[] }>('company-index.json', options)
  if (!Array.isArray(data?.items) || !data.items.every(c => typeof c?.c === 'string' && MARKET_ORDER.includes(c.m))) {
    throw new Error('公司索引格式不对')
  }
  return data.items
}

export function useCompanyCodes(query: string) {
  const enabled = looksLikeCode(query)
  const index = useSearchIndex(enabled ? query : '', loadCompanies)
  return { ...index, failed: enabled && index.state.status === 'error' }
}

export function useDeepIndex(query: string) {
  return useSearchIndex(query, loadSiteIndex)
}

type IndexState<T> = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; index: T }

/** 首次输入才请求。失败后可换词、恢复联网或手动重试，加载中始终复用同一请求。 */
function useSearchIndex<T>(query: string, load: (options: { fresh: boolean }) => Promise<T>) {
  const [state, setState] = useState<IndexState<T>>({ status: 'idle' })
  const status = useRef<IndexState<T>['status']>('idle')
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const retry = useCallback(() => {
    if (status.current === 'loading' || status.current === 'ready') return
    const set = (next: IndexState<T>) => {
      status.current = next.status
      if (mounted.current) setState(next)
    }
    const fresh = status.current === 'error'
    set({ status: 'loading' })
    load({ fresh }).then(index => set({ status: 'ready', index }), () => set({ status: 'error' }))
  }, [load])
  useEffect(() => {
    if (query) retry()
  }, [query, retry])
  useEffect(() => {
    if (!query || state.status !== 'error') return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [query, state.status, retry])
  return { state, retry }
}
