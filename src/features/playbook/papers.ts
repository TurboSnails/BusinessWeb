import raw from './data/papers.json'
import type { Paper } from './types'

export const PAPERS = raw as Paper[]
export const PAPER_CHECKED = { fulltext: '核对过原文', abstract: '只核对了摘要', secondary: '只见二手引用' } as const

const BY_ID = new Map(PAPERS.map(p => [p.id, p]))
export function paperById(id: string): Paper {
  const p = BY_ID.get(id)
  if (!p) throw new Error(`论文清单里没有 ${id}`)
  return p
}

/** 「Bessembinder 等 2023」 */
export function shortCite(p: Paper): string {
  const names = p.authors.split(/[,，;；、]|\band\b|&|和/).map(s => s.trim()).filter(Boolean)
  const first = names[0].split(/\s+/).at(-1)!
  return `${first}${names.length > 1 ? ' 等' : ''} ${p.year}`
}
