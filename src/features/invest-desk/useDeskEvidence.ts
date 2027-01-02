import { useMemo } from 'react'
import { registryProblem } from '../research-registry/model'
import { useRegistryList } from '../research-registry/useRegistry'
import { ownerIssues } from '../strategy-guide/ownerEvidence'

export function useDeskEvidence(enabled: boolean, refresh = 0) {
  const { data, error, loading, retry } = useRegistryList(enabled, undefined, refresh)
  const postureIssue = useMemo(() => {
    if (!enabled || loading) return '正在核对研究登记'
    const issue = error || !data ? '登记簿暂时无法读取' : registryProblem(data)
    return ownerIssues(data?.rows ?? [], issue).posture
  }, [data, enabled, error, loading])
  return { postureIssue, loading: !enabled || loading, retry }
}
