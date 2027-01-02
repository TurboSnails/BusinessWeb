import { fingerprintRow } from '../research-registry/nature-evidence'
import type { RegistryRow } from '../research-registry/model'
import { catalog, type ReportId } from '../short-term-theme/strategyCatalog'
import { evidenceIssues, idOf, matchesReviewedRow } from './evidence'

// 每组以主报告编号为键。包括原观察、反例与执行复核；null 表示沿用已共享的登记指纹。
const reviewedGroups: Record<number, Record<number, string | null>> = {
  267: {
    267: null, 271: '359-xnv9k4', 268: '355-epqci5', 287: '343-1si1qcy',
    290: '328-mxt2g', 326: null, 351: '360-tsm4b0',
  },
  265: { 265: null, 281: '347-1ot8riu', 315: '364-18eo2bp', 330: '333-zgabgv' },
  283: { 283: '324-xi09dj', 284: '314-yjutgv', 297: '361-1lxebt1', 412: null },
  300: { 300: '358-let2rv', 301: '343-1jae9ba', 319: '378-1hyj4yq', 322: '360-nnhc4y', 340: '326-1wgzokt' },
  333: { 333: '337-1knopvk', 335: '339-1qu58w3' },
  354: { 354: null, 356: '378-1q37lym', 357: '364-p5eulb', 361: '343-1elfw27', 401: '328-1689s2o' },
  362: { 362: '325-1epgwoz', 404: '344-6falhy' },
  364: { 364: null, 365: null },
  374: { 374: '375-is37tf' },
  378: { 378: '333-1hm8e9e', 379: '351-194r9ni', 381: '336-boqw9q', 403: '356-ojujp6' },
  385: { 385: '327-q9y9sb', 386: '347-1iut74e', 393: '356-ngnmon' },
}

const observationGroup = (primary: number) => catalog.find(group => group.sources[0] === primary && group.level === '观察中')

export function shortObservationSources(primary: ReportId): readonly ReportId[] {
  return observationGroup(primary)?.sources ?? []
}

export function shortEvidenceIssues(rows: readonly RegistryRow[], ids: readonly number[]): string[] {
  const reviewed = reviewedGroups[ids[0]]
  const group = observationGroup(ids[0])
  if (!reviewed || !group) return [ids.length ? idOf(ids[0]) + ' 观察组尚未复核' : '缺少已复核的短线观察组']

  const expectedIds = Object.keys(reviewed).map(Number)
  const expectedKeys = new Set(expectedIds.map(idOf))
  const problems = new Set(evidenceIssues(rows, expectedIds))
  const currentIds = new Set(ids)
  if (currentIds.size !== ids.length) problems.add('短线观察组包含重复依据')
  for (const id of currentIds) {
    if (!Object.hasOwn(reviewed, id)) problems.add(idOf(id) + ' 新增观察依据尚未复核')
  }
  for (const row of rows) {
    if (row.shortGroup === group.title && !expectedKeys.has(row.id)) problems.add(row.id + ' 新增观察依据尚未复核')
  }
  for (const id of expectedIds) {
    const key = idOf(id)
    if (!currentIds.has(id)) problems.add(key + ' 从观察组移除，需核对其影响')
    const row = rows.find(r => r.id === key && r.key === key)
    if (!row || row.warnings?.length) continue
    if (row.shortGroup !== group.title) problems.add(key + ' 短线明细未归入已复核的观察组')
    const expected = reviewed[id]
    const matches = expected === null ? matchesReviewedRow(row) : fingerprintRow(row) === expected
    if (!matches) problems.add(key + ' 完整登记或明细与复核时不一致')
  }
  return [...problems]
}
