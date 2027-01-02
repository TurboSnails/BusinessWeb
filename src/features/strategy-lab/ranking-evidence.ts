import type { RegistryRow } from '../research-registry/model'
import { decisionSources, reviewedIssue } from '../strategy-guide/evidence'
import { objectiveSources as objective, ownerPlanSources, ownerRankSources } from '../strategy-guide/ownerEvidence'

const { hk } = decisionSources

// 按排名卡及总览实际展示的主张登记依赖。只有使用了同一复核数字的卡才一起暂停。
const sources: Readonly<Record<string, readonly number[]>> = {
  benchmark: [106, 109],
  cap80: [20, 77, 142, 157],
  l098: [...hk, ...objective],
  ...ownerRankSources,
  sellmay: [96, 104, 133, ...objective],
  l117: [117, ...objective],
  l110: [110, 109, 53, 62, 153, 154],
  l087: [47, 87, 108, 128, 153, 157],
  l141: [77, 141, 142, 157],
  l039: [39, 94, 142, 157],
  l042: [42, 94, 128, 153],
  factors: [38, 43, 45, 128, 153],
  cny: [96, 142, 157],
  l069: [69, 94, 128, 153],
  l092: [92, 99, ...objective],
  spread: [57, 64, 67, 109, 153],
  decayed: [37, 26, 55, 94, 142, 157],
  failed: [103, 106, 102, 101, 83, 100, 105, 29, 19, 142, 157],
  l146: [146, 77, 78],
  l147: [147, 96, 108],
  plan: ownerPlanSources,
  'example-plan': [113, 117, 112, 98, 111, 93, 4],
}

/** 有问题时暂停排名或配置主张，登记原判继续可查阅。读取状态由页面处理。 */
export function rankingIssue(rankId: string, rows: readonly RegistryRow[]): string | null {
  if (!Object.hasOwn(sources, rankId)) return '当前条目的登记来源尚未核对'
  return reviewedIssue(rows, sources[rankId])
}
