import { useMemo } from 'react'
import { registryProblem } from '../../research-registry/model'
import { useRegistryList } from '../../research-registry/useRegistry'
import { allowSimulation, forwardFile, forwardMap, type ForwardMap } from '../../strategy-guide/forwardEvidence'
import { ownerIssues } from '../../strategy-guide/ownerEvidence'
import { currentRefill, useRuleFile, type RefillFile } from './refillReading'

/** 原始账本供公告匹配与历史对照。只有当月、登记一致且允许模拟的读数才可用于金额。 */
export function useOwnerEvidence(now: Date, attempt: number, enabled: boolean, needBond: boolean, fetcher?: typeof fetch) {
  const record = useRuleFile<RefillFile>(enabled ? forwardFile('refill') + '.json' : null, fetcher, attempt)
  const forward = useRuleFile<unknown>(enabled && needBond ? forwardFile('cbond') + '.json' : null, fetcher, attempt)
  const { data, error, loading } = useRegistryList(enabled, fetcher, attempt)
  const registry = useMemo(() => ({
    rows: data?.rows ?? [],
    issue: !enabled || loading ? '正在核对研究登记'
      : error || !data ? '登记簿暂时无法读取' : registryProblem(data),
  }), [enabled, loading, data, error])
  const issues = useMemo(() => ownerIssues(registry.rows, registry.issue), [registry])
  const reviews = useMemo<ForwardMap>(() => {
    if (!enabled || loading) return {}
    const keys = (['refill', 'cbond'] as const).filter(key => key === 'refill' ? record !== undefined : needBond && forward !== undefined)
    return forwardMap({ refill: record, cbond: forward }, now, keys, registry)
  }, [enabled, loading, registry, record, forward, needBond, now])
  const refill = allowSimulation(reviews.refill) ? currentRefill(record, now) : null
  return { record, forward, reviews, issues, refill, loading: enabled && (!!loading || record === undefined || (needBond && forward === undefined)) }
}
