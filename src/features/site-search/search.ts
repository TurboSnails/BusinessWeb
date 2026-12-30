// 全站索引的前端检索：元数据（标题/摘要/拼音）与全文（中文直接子串匹配）。纯函数，便于单测。
import type { EntryKind, SiteIndex, SiteIndexEntry, SiteTextShard } from './types'

/** 查询词：按空白切开、小写，去空 */
export const queryTerms = (query: string): string[] => query.trim().toLowerCase().split(/\s+/).filter(Boolean)

// 同分时页面在前，内容条目在后
const KIND_ORDER: Record<EntryKind, number> = {
  page: 0, tab: 1, trend: 2, industry: 2, strategy: 3, study: 3, master: 3, chapter: 4, note: 4, ai: 4,
  'solid-company': 5, 'trend-company': 6, section: 7,
}

export interface EntryHit { entry: SiteIndexEntry; index: number; rank: number }

type SearchIndex = Pick<SiteIndex, 'entries' | 'clusters'>
// 索引只读；标题、所属和摘要的大小写归一化只做一次，三个搜索入口共用。
const normalized = new WeakMap<SearchIndex, { title: string; hay: string }[]>()

function searchFields(index: SearchIndex) {
  const cached = normalized.get(index)
  if (cached) return cached
  const labels = new Map(index.clusters.map(c => [c.id, c.label]))
  const fields = index.entries.map(entry => ({
    title: entry.t.toLowerCase(),
    hay: `${entry.t} ${entry.s ?? ''} ${labels.get(entry.c) ?? ''} ${entry.u}`.toLowerCase(),
  }))
  normalized.set(index, fields)
  return fields
}

/**
 * 与 searchPages 同一套规则推广到全站条目：每个词都要命中；
 * 标题开头 > 标题包含 > 拼音首字母（精确 > 前缀）> 全拼前缀 > 摘要/地址/所属；已舍弃永远最后。
 */
export function searchEntries(
  query: string,
  index: SearchIndex,
  { limit = 20, filter }: { limit?: number; filter?: (e: SiteIndexEntry) => boolean } = {},
): EntryHit[] {
  const terms = queryTerms(query)
  if (!terms.length) return []
  const first = terms[0]
  const py = /^[a-z]+$/.test(first) && first.length >= 2 ? first : ''
  const fields = searchFields(index)
  const hits: EntryHit[] = []
  index.entries.forEach((entry, i) => {
    if (filter && !filter(entry)) return
    const { title, hay } = fields[i]
    if (!terms.every(t => hay.includes(t) || !!entry.p?.includes(t) || (t.length >= 3 && !!entry.q?.includes(t)))) return
    const rank = title.startsWith(first) ? 0
      : title.includes(first) ? 1
      : py && entry.p === py ? 2
      : py && entry.p?.startsWith(py) ? 3
      : py && py.length >= 3 && entry.q?.startsWith(py) ? 4
      : 5
    hits.push({ entry, index: i, rank: rank + (entry.a ? 10 : 0) })
  })
  return hits
    .sort((a, b) => a.rank - b.rank || KIND_ORDER[a.entry.k] - KIND_ORDER[b.entry.k] || a.index - b.index)
    .slice(0, limit)
}

/** 片段：命中词前后各 radius 字；返回交替的普通/命中段，供渲染 <mark> */
export interface SnippetPart { text: string; hit: boolean }

export function snippet(text: string, terms: string[], radius = 30): SnippetPart[] {
  const lower = text.toLowerCase()
  const present = terms.filter(t => lower.includes(t))
  if (!present.length) return [{ text: text.slice(0, radius * 2), hit: false }]
  const at = Math.min(...present.map(t => lower.indexOf(t)))
  const start = Math.max(0, at - radius)
  const end = Math.min(text.length, at + present[0].length + radius * 2)
  const window = text.slice(start, end)
  const wLower = window.toLowerCase()
  // 窗口内所有命中位置（不重叠，长词优先）
  const marks: [number, number][] = []
  const sorted = [...present].sort((a, b) => b.length - a.length)
  for (const t of sorted) {
    let from = 0
    for (;;) {
      const i = wLower.indexOf(t, from)
      if (i < 0) break
      if (!marks.some(([s, e]) => i < e && i + t.length > s)) marks.push([i, i + t.length])
      from = i + t.length
    }
  }
  marks.sort((a, b) => a[0] - b[0])
  const parts: SnippetPart[] = []
  let cursor = 0
  for (const [s, e] of marks) {
    if (s > cursor) parts.push({ text: window.slice(cursor, s), hit: false })
    parts.push({ text: window.slice(s, e), hit: true })
    cursor = e
  }
  if (cursor < window.length) parts.push({ text: window.slice(cursor), hit: false })
  if (start > 0) parts[0] = { ...parts[0], text: `…${parts[0].text}` }
  if (end < text.length) parts[parts.length - 1] = { ...parts[parts.length - 1], text: `${parts[parts.length - 1].text}…` }
  return parts
}

/** 预处理过的全文分片：小写副本只算一次 */
export interface PreparedChunk { e: string; t?: string; h?: string; u?: string; x: string; lower: string; lowerH: string }

export function prepareShard(shard: SiteTextShard): PreparedChunk[] {
  return shard.chunks.map(c => {
    const lower = c.x.toLowerCase()
    // 中文正文多半没有大写：相同就复用原字符串，不多占一份内存
    return { ...c, lower: lower === c.x ? c.x : lower, lowerH: (c.h ?? '').toLowerCase() }
  })
}

export interface TextHit {
  /** 条目 id */
  e: string
  title: string
  /** 跳转地址（小节地址优先） */
  u: string
  heading?: string
  parts: SnippetPart[]
  /** 条目在索引里则带上，便于显示类型 */
  entry?: SiteIndexEntry
  score: number
}

const countOf = (hay: string, needle: string, cap = 5): number => {
  let n = 0
  for (let i = hay.indexOf(needle); i >= 0 && n < cap; i = hay.indexOf(needle, i + needle.length)) n++
  return n
}

/**
 * 全文：每个词都要出现在同一块里；每个条目只留最好的一块。
 * 分数 = 标题命中 8 + 小节标题命中 4 + 各词出现次数（每词封顶 5）。
 */
export function searchText(
  query: string,
  chunks: PreparedChunk[],
  entriesById: Map<string, SiteIndexEntry>,
  { limit = 12, exclude }: { limit?: number; exclude?: Set<string> } = {},
): TextHit[] {
  const terms = queryTerms(query)
  if (!terms.length || terms.join('').length < 2) return []
  const best = new Map<string, { chunk: PreparedChunk; score: number }>()
  for (const chunk of chunks) {
    if (!terms.every(t => chunk.lower.includes(t) || chunk.lowerH.includes(t))) continue
    const entry = entriesById.get(chunk.e)
    // 按最终地址排除：上面已列出的是整篇时不吞掉它更具体的小节
    if (exclude?.has(chunk.u ?? entry?.u ?? chunk.e)) continue
    const title = (entry?.t ?? chunk.t ?? '').toLowerCase()
    const heading = chunk.lowerH
    const score = terms.reduce((s, t) => s + (title.includes(t) ? 8 : 0) + (heading.includes(t) ? 4 : 0) + countOf(chunk.lower, t), 0)
    const prev = best.get(chunk.e)
    if (!prev || score > prev.score) best.set(chunk.e, { chunk, score })
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ chunk, score }) => {
      const entry = entriesById.get(chunk.e)
      return {
        e: chunk.e,
        title: entry?.t ?? chunk.t ?? chunk.e,
        u: chunk.u ?? entry?.u ?? chunk.e,
        heading: chunk.h,
        parts: snippet(chunk.x, terms),
        entry,
        score,
      }
    })
}
