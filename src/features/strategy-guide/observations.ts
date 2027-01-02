import type { RegistryRow } from '../research-registry/model'
import { catalog, type ReportId } from '../short-term-theme/strategyCatalog'
import { shortEvidenceIssues } from './shortEvidence'

// 原始分组只表示当时的审阅结论。今日可跟踪数量同时取决于每一组的登记复核。
export function observationStatus(rows: readonly RegistryRow[], issue?: string) {
  const blocked = new Map<ReportId, string>()
  let total = 0
  for (const group of catalog) {
    if (group.level !== '观察中') continue
    total++
    const reason = issue || shortEvidenceIssues(rows, group.sources).join('，')
    if (reason) blocked.set(group.sources[0], reason)
  }
  return { blocked, total, active: total - blocked.size }
}
