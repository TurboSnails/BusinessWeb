import { useEffect, useMemo, useRef, useState } from 'react'
import { createTextLoader, loadTextFilter, type TextCorpus } from './load'
import { queryTerms, searchText } from './search'
import { selectTextShards } from './textFilter'
import type { SiteIndex } from './types'

/** 停顿后只下载可能命中的分片。换词时沿用相同分片的请求，清空或关面板就中止。 */
export function useTextSearch(query: string, index: SiteIndex | null, exclude: Set<string>) {
  const [settled, setSettled] = useState('')
  const [filter, setFilter] = useState<{ index: SiteIndex; bits: string[] | null }>()
  const [loaded, setLoaded] = useState<{ index: SiteIndex; selection: string; data: TextCorpus }>()
  const [attempt, setAttempt] = useState(0)
  const [enabled, setEnabled] = useState(() => !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)
  const q = query.trim()
  const eligible = !!index?.text.length && q.replace(/\s+/g, '').length >= 2
  useEffect(() => {
    if (!eligible || !enabled) {
      setSettled('')
      return
    }
    const timer = setTimeout(() => setSettled(q), 200)
    return () => clearTimeout(timer)
  }, [q, eligible, enabled])

  const source = eligible && enabled && settled ? index : null
  const loader = useRef<ReturnType<typeof createTextLoader> | null>(null)
  useEffect(() => {
    if (!source) return
    const controller = new AbortController()
    loader.current = createTextLoader(source, controller.signal)
    if (source.textFilter) void loadTextFilter(source, controller.signal).then(bits => {
      if (!controller.signal.aborted) setFilter({ index: source, bits })
    })
    return () => controller.abort()
  }, [source])

  // null 表示筛选表还没到，空串表示完整检索。
  const selection = useMemo(() => {
    if (!source?.textFilter) return ''
    if (filter?.index !== source) return null
    return filter.bits ? selectTextShards(filter.bits, queryTerms(settled)) : ''
  }, [source, filter, settled])
  useEffect(() => {
    if (!source || selection === null || !loader.current) return
    let active = true
    void loader.current(selection)
      .catch(() => ({ chunks: [], failed: source.text.length }))
      .then(data => { if (active) setLoaded({ index: source, selection, data }) })
    return () => { active = false }
  }, [source, selection, attempt])

  const byId = useMemo(() => new Map(index?.entries.map(e => [e.id, e])), [index])
  const ready = source && settled === q && loaded?.index === source && loaded.selection === selection ? loaded.data : null
  const hits = useMemo(() => ready ? searchText(q, ready.chunks, byId, { exclude }) : [], [q, ready, byId, exclude])
  return {
    hits,
    loading: eligible && enabled && !ready,
    partial: !!ready?.failed,
    needsOptIn: eligible && !enabled,
    enable: () => setEnabled(true),
    retry: () => { setLoaded(undefined); setAttempt(n => n + 1) },
  }
}
