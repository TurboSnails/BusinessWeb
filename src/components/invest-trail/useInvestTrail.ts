import { useEffect, useMemo, useState } from 'react'
import { loadSiteIndex } from '../../features/site-search/load'
import type { SiteIndex } from '../../features/site-search/types'
import { refineTrail, resolveInvestTrail, type InvestTrail } from './investTrail'

/**
 * 同步给出面包屑；只有公司、笔记、章节、未识别页签这类需要真名的页面，才再异步取站点索引精修。
 * 取不到时保持短回退名，不显示内部编号，也不打断页面。
 */
export function useInvestTrail(pathname: string, search: string): InvestTrail | null {
  const base = useMemo(() => resolveInvestTrail(pathname, search), [pathname, search])
  const need = !!base?.needsIndex
  const [index, setIndex] = useState<SiteIndex | null>(null)

  useEffect(() => {
    if (!need || index) return
    let live = true
    loadSiteIndex().then(data => { if (live) setIndex(data) }, () => undefined)
    return () => { live = false }
  }, [need, index])

  return useMemo(() => (base && need && index ? refineTrail(base, index, pathname, search) : base), [base, need, index, pathname, search])
}
