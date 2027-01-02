import { useMemo } from 'react'
import { registryProblem } from '../research-registry/model'
import { useRegistryList } from '../research-registry/useRegistry'
import { IN_PLAN } from './data/plan-use'
import { RANKING } from './data/strategy-ranking'
import { rankingIssue } from './ranking-evidence'

export type IssueFor = (id: string) => string | null
const reviewIds = [...RANKING.map(r => r.id), 'plan', 'example-plan', 'l146', 'l147']

/** 总览与排名共用同一轮核对。重试期间即使保留了旧列表，也不沿用上一轮建议。 */
export function useRankingReview(enabled: boolean) {
  const { data, loading = false, error, retry } = useRegistryList(enabled)
  const issueFor = useMemo<IssueFor>(() => {
    if (!enabled || loading) return () => '正在核对研究登记'
    if (error || !data) return () => '研究登记暂时无法读取'
    const issue = registryProblem(data)
    if (issue) return () => issue
    const issues = new Map(reviewIds.map(id => [id, rankingIssue(id, data.rows)]))
    return id => {
      const problem = issues.get(id)
      return problem === undefined ? '当前条目的登记来源尚未核对' : problem
    }
  }, [enabled, loading, error, data])

  // 若某个组成部分待核对，不能把其余部分当作完整方案展示。
  const planIssue = issueFor('plan') ?? IN_PLAN.map(issueFor).find(Boolean) ?? null
  const needsReview = !!planIssue || reviewIds.some(issueFor)
  return { issueFor, planIssue, needsReview, loading, retry }
}
