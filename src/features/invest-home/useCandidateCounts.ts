import { useEffect, useState } from 'react'
import { lookupByResearchKey } from '../candidates/identity'
import { candidateKey, type CandidateItem } from '../candidates/validation'
import { useToolSources } from '../candidates/useToolSources'
import { candidateAlerts, countAlerts, type AlertKind } from '../candidates/alerts'
import { localDay } from '../../utils/date'
import { loadDataJson } from '../../utils/dataJson'

type RefsState = { status: 'idle' | 'loading' | 'ready' | 'error'; values: Map<string, boolean>; complete: boolean }
const hasResearchAnchor = (item: CandidateItem): boolean => item.alert?.anchor.type === 'research-bear' || item.alert?.anchor.type === 'research-base'

/** 候选池今天需要动手的事项计数；明细（含评级变化）在候选池页 */
export function useCandidateCounts(items:CandidateItem[]) {
  const tools = useToolSources(items.length > 0)
  const researchItems = items.filter(hasResearchAnchor)
  const [refs, setRefs] = useState<RefsState>(() => ({ status: researchItems.length ? 'loading' : 'idle', values: new Map(), complete: false }))
  useEffect(() => {
    const research = items.filter(hasResearchAnchor)
    if (!research.length) return
    let active = true
    setRefs({ status: 'loading', values: new Map(), complete: false })
    const load = async (): Promise<void> => {
      try {
        const body = await loadDataJson<{ version?: unknown; items?: unknown }>('company-refs.json')
        if (body.version !== 1 || !body.items || typeof body.items !== 'object' || Array.isArray(body.items)) throw new Error('invalid')
        const records = new Map(Object.entries(body.items as Record<string, { v?: unknown }>))
        const values = new Map<string, boolean>()
        let complete = true
        for (const item of research) {
          const key = candidateKey(item)
          const value = lookupByResearchKey(records, item)?.v
          if (typeof value === 'boolean') values.set(key, value)
          else { values.set(key, false); complete = false }
        }
        if (active) setRefs({ status: 'ready', values, complete })
      } catch {
        if (active) setRefs({ status: 'error', values: new Map(), complete: false })
      }
    }
    void load()
    return () => { active = false }
  }, [items])
  const reliability = researchItems.length
    ? new Map(researchItems.map(item => [candidateKey(item), refs.status === 'ready' ? refs.values.get(candidateKey(item)) ?? false : false]))
    : undefined
  const counts = countAlerts(candidateAlerts(items, tools, localDay(), undefined, undefined, reliability))
  const kinds = (Object.keys(counts) as AlertKind[])
  const dcfGap = !tools.auto ? '自动 DCF 读取中，进入买入区稍后核对' : !tools.auto.size ? '自动 DCF 暂无可用数据，进入买入区只按本机 DCF 核对' : ''
  const researchGap = refs.status === 'loading' ? '研究条件价依据读取中，相关命中暂停，请到候选池核对'
    : refs.status === 'error' ? '研究条件价依据读取失败，相关命中暂停，请到候选池核对'
    : researchItems.length && !refs.complete ? '研究条件价依据不完整，相关命中暂停，请到候选池核对' : ''
  const coverageGap = [dcfGap, researchGap].filter(Boolean).join('；')
  return {counts,kinds,coverageGap}
}
