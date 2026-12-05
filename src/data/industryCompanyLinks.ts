import { useEffect, useMemo, useState } from 'react'
import { RESEARCH_LOOKUP, lookupResearchPath } from './futureTrendsLookup'
import { MCP } from './solidState/mcpResearch'
import { solidCompanyPath } from './solidState/companyResearch'
import type { Market } from './companies'
import { loadDataJson } from '../utils/dataJson'

/** 节点标题里的公司名：取括号、冒号、顿号之前的部分 */
export const companyNameOf = (text: string): string =>
  text.split('\n')[0].split(/[（(：:、]/)[0].replace(/[.\s]+$/, '').trim()

const NOTE_MARKETS: Market[] = ['cn', 'us', 'hk']

type CompanyIndexItem = { c?: unknown; n?: unknown; m?: unknown }

/**
 * 公司名 → 公司研究笔记页。读 ⌘K 搜索索引 company-index.json（约 140KB，scripts/build-company-index.mjs 按公司库同一合并口径生成），
 * 不再为了名称映射整套加载 companyCore、cn.json 与 A 股研究分册。同名时按 NOTE_MARKETS 顺序先到先得，市场内按索引顺序。
 */
export function noteLinksFromIndex(items: readonly CompanyIndexItem[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const market of NOTE_MARKETS) {
    for (const item of items) {
      if (item.m !== market || typeof item.n !== 'string' || typeof item.c !== 'string') continue
      if (!map.has(item.n)) map.set(item.n, `/research-notes/${market}/${encodeURIComponent(item.c)}`)
    }
  }
  return map
}

/** 公司名 → 站内公司分析页。优先级：固态电池专题 > 未来趋势研究 > 公司研究笔记 */
export function useCompanyLinks(): (text: string) => string | undefined {
  const [notes, setNotes] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let alive = true
    loadDataJson<{ items?: unknown }>('company-index.json').then(
      (data) => { if (alive) setNotes(noteLinksFromIndex(Array.isArray(data?.items) ? data.items as CompanyIndexItem[] : [])) },
      () => { /* 搜索索引读不到：只少了公司笔记链接 */ },
    )
    return () => {
      alive = false
    }
  }, [])
  const base = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of RESEARCH_LOOKUP) map.set(c.name, lookupResearchPath(c.key))
    for (const c of MCP.companies) map.set(c.name, solidCompanyPath(c))
    return map
  }, [])
  return useMemo(
    () => (text: string) => {
      const name = companyNameOf(text)
      return name ? base.get(name) ?? notes.get(name) : undefined
    },
    [base, notes],
  )
}
