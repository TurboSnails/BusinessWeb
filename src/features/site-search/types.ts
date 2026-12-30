// 全站统一索引的契约（scripts/build-site-index.mjs 生成 public/data/site-index.json 与 site-text-<kind>.json）。
// 设计见 docs/superpowers/specs/2026-12-01-site-dandelion-search-design.md §3.2。

export type EntryKind =
  | 'page' | 'tab' | 'chapter' | 'note' | 'master' | 'study' | 'strategy'
  | 'trend' | 'trend-company' | 'solid-company' | 'industry' | 'ai' | 'section'

export interface SiteIndexEntry {
  /** 稳定唯一；页面就是 u */
  id: string
  /** 不含 base 的站内地址，可带 ?tab= / #anchor */
  u: string
  t: string
  k: EntryKind
  /** cluster id */
  c: string
  /** 摘要 ≤ 140 字 */
  s?: string
  /** 拼音首字母（标题含汉字时） */
  p?: string
  /** 全拼，无声调无空格 */
  q?: string
  /** 父条目下标 */
  up?: number
  /** 已舍弃 */
  a?: 1
  /** 需整页跳转 */
  f?: 1
}

export interface SiteCluster { id: string; label: string }

export interface SiteTextShardRef { kind: string; file: string; chunks: number }

export interface SiteIndex {
  version: 1
  generatedAt: string
  clusters: SiteCluster[]
  entries: SiteIndexEntry[]
  /** entries 下标，真实站内链接（去重，无向） */
  edges: [number, number][]
  /** [entries 下标, 研究公司页路径 companyPath()]：研究公司库节点在前端合成，按路径接合 */
  companyEdges?: [number, string][]
  text: SiteTextShardRef[]
  /** 独立的全文分片筛选表，旧站点索引没有此项。 */
  textFilter?: string
}

export interface SiteTextChunk {
  /** 条目 id；公司全文用公司页路径（不在 entries 里） */
  e: string
  /** 条目不在 entries 里时的标题（如研究公司库） */
  t?: string
  /** 小节标题 */
  h?: string
  /** 小节地址（带 #anchor），缺省用条目地址 */
  u?: string
  /** 纯文本 */
  x: string
}

export interface SiteTextShard { kind: string; chunks: SiteTextChunk[] }

export const KIND_LABEL: Record<EntryKind, string> = {
  page: '页面',
  tab: '页签',
  chapter: '书 · 章节',
  note: 'ETF 笔记',
  master: '宏观大师',
  study: '策略研究',
  strategy: '已验证策略',
  trend: '主题',
  'trend-company': '主题研究公司',
  'solid-company': '固态电池公司',
  industry: '产业格局',
  ai: 'AI 实验室',
  section: '小节',
}

/** ⌘K「页面与页签」组收这些类型，其余进「研究与文章」 */
export const PAGE_KINDS: ReadonlySet<EntryKind> = new Set(['page', 'tab', 'trend', 'industry'])
