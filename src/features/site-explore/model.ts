// 全站蒲公英的数据模型：把站点索引 + 公司索引拼成一张图，并决定同屏显示哪些种子（≤ 90）。纯函数。
import { COMPANY_MARKET_LABEL, companyPath, searchCompanies, type CompanyIndexEntry } from '../../data/siteMap'
import { searchEntries } from '../site-search/search'
import { KIND_LABEL, type SiteCluster, type SiteIndex } from '../site-search/types'

export const COMPANY_CLUSTER = 'companies'
export const SEEDS_PER_PAGE = 90

export interface ExploreNode {
  path: string
  title: string
  cluster: string
  kindLabel: string
  summary?: string
  full?: boolean
  archived?: boolean
  /** 公司代码 */
  code?: string
  /** 页面优先：0 页面/页签，1 内容，2 公司 */
  tier: number
}

export interface ExploreGraph {
  nodes: ExploreNode[]
  byPath: Map<string, ExploreNode>
  edges: { source: string; target: string }[]
  neighbors: Map<string, Set<string>>
  clusters: SiteCluster[]
  /** 研究公司库原始条目，搜索公司时用 */
  companies: CompanyIndexEntry[]
}

const PAGE_TIER = new Set(['page', 'tab'])

export function buildExploreGraph(index: SiteIndex, companies: CompanyIndexEntry[]): ExploreGraph {
  const nodes: ExploreNode[] = index.entries.map(e => ({
    path: e.id,
    title: e.t,
    cluster: e.c,
    kindLabel: KIND_LABEL[e.k] ?? e.k,
    summary: e.s,
    ...(e.f ? { full: true } : {}),
    ...(e.a ? { archived: true } : {}),
    tier: PAGE_TIER.has(e.k) ? 0 : 1,
  }))
  const byPath = new Map(nodes.map(n => [n.path, n]))
  const edges: { source: string; target: string }[] = []
  for (const [a, b] of index.edges) {
    const s = index.entries[a]?.id, t = index.entries[b]?.id
    if (s && t && s !== t) edges.push({ source: s, target: t })
  }
  // 层级边：子条目 → 父条目（脚本已收进 edges 的话这里去重）
  const seen = new Set(edges.map(e => `${e.source}\u0000${e.target}`))
  const addEdge = (s: string, t: string) => {
    if (s === t || seen.has(`${s}\u0000${t}`) || seen.has(`${t}\u0000${s}`)) return
    seen.add(`${s}\u0000${t}`); edges.push({ source: s, target: t })
  }
  index.entries.forEach(e => { if (e.up != null && index.entries[e.up]) addEdge(e.id, index.entries[e.up].id) })
  const hub = byPath.has('/research-notes') ? '/research-notes' : ''
  for (const c of companies) {
    const path = companyPath(c)
    if (byPath.has(path)) continue
    const node: ExploreNode = {
      path, title: c.n, code: c.c, cluster: COMPANY_CLUSTER, tier: 2, kindLabel: '公司研究',
      summary: [COMPANY_MARKET_LABEL[c.m] ?? c.m.toUpperCase(), c.s].filter(Boolean).join(' · '),
    }
    nodes.push(node); byPath.set(path, node)
    if (hub) addEdge(path, hub)
  }
  for (const [i, path] of index.companyEdges ?? []) {
    const from = index.entries[i]?.id
    if (from && byPath.has(path)) addEdge(from, path)
  }
  const neighbors = new Map<string, Set<string>>()
  for (const { source, target } of edges) {
    if (!neighbors.has(source)) neighbors.set(source, new Set())
    if (!neighbors.has(target)) neighbors.set(target, new Set())
    neighbors.get(source)!.add(target); neighbors.get(target)!.add(source)
  }
  const clusters = [...index.clusters]
  if (companies.length && !clusters.some(c => c.id === COMPANY_CLUSTER)) clusters.push({ id: COMPANY_CLUSTER, label: '公司库' })
  // 只留有种子的团
  const used = new Set(nodes.map(n => n.cluster))
  return { nodes, byPath, edges, neighbors, clusters: clusters.filter(c => used.has(c.id)), companies }
}

const degreeOf = (g: ExploreGraph, path: string) => g.neighbors.get(path)?.size ?? 0

/** 团内排序：页面优先、度数高优先、已舍弃最后，同分保持索引顺序 */
function ranked(g: ExploreGraph, list: ExploreNode[]): ExploreNode[] {
  return list
    .map((n, i) => ({ n, i }))
    .sort((a, b) => Number(!!a.n.archived) - Number(!!b.n.archived) || a.n.tier - b.n.tier || degreeOf(g, b.n.path) - degreeOf(g, a.n.path) || a.i - b.i)
    .map(x => x.n)
}

/** 轮流从每个团取一颗，让全景里每个团都看得到 */
function interleave(groups: ExploreNode[][]): ExploreNode[] {
  const out: ExploreNode[] = []
  for (let i = 0; i < Math.max(0, ...groups.map(g => g.length)); i++) for (const g of groups) if (g[i]) out.push(g[i])
  return out
}

export interface SeedQuery { query: string; cluster: string; focus: string; page: number }
export interface SeedSelection { filtered: ExploreNode[]; visible: ExploreNode[]; pageCount: number; focused?: ExploreNode }

export function selectSeeds(g: ExploreGraph, index: Pick<SiteIndex, 'entries' | 'clusters'>, { query, cluster, focus, page }: SeedQuery): SeedSelection {
  const focused = focus ? g.byPath.get(focus) : undefined
  let filtered: ExploreNode[]
  if (focused) {
    const around = [...(g.neighbors.get(focused.path) ?? [])].map(p => g.byPath.get(p)).filter((n): n is ExploreNode => !!n)
    filtered = [focused, ...ranked(g, around)]
  } else if (query.trim()) {
    const pages = searchEntries(query, index, { limit: Number.POSITIVE_INFINITY, filter: cluster ? e => e.c === cluster : undefined })
      .map(h => g.byPath.get(h.entry.id)).filter((n): n is ExploreNode => !!n)
    const firms = !cluster || cluster === COMPANY_CLUSTER
      ? searchCompanies(query, g.companies, 200).map(c => g.byPath.get(companyPath(c))).filter((n): n is ExploreNode => !!n && n.cluster === COMPANY_CLUSTER)
      : []
    filtered = [...pages, ...firms]
  } else if (cluster) {
    filtered = ranked(g, g.nodes.filter(n => n.cluster === cluster))
  } else {
    // 全景：公司库太多，只放几家代表，其余选团或搜索时再出现
    filtered = interleave(g.clusters.map(c => {
      const list = ranked(g, g.nodes.filter(n => n.cluster === c.id))
      return c.id === COMPANY_CLUSTER ? list.slice(0, 6) : list
    }))
  }
  if (focused) {
    const rest = filtered.slice(1)
    const size = SEEDS_PER_PAGE - 1
    const pageCount = Math.max(1, Math.ceil(rest.length / size))
    const p = Math.min(page, pageCount - 1)
    return { filtered, visible: [focused, ...rest.slice(p * size, (p + 1) * size)], pageCount, focused }
  }
  const pageCount = Math.max(1, Math.ceil(filtered.length / SEEDS_PER_PAGE))
  const p = Math.min(page, pageCount - 1)
  return { filtered, visible: filtered.slice(p * SEEDS_PER_PAGE, (p + 1) * SEEDS_PER_PAGE), pageCount }
}
