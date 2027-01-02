import type { RegistryRow } from '../research-registry/model'
import { evidenceIssues, idOf } from '../strategy-guide/evidence'

// 各页签共用可靠度复核、按新目标复算和重测更正。三者都不能替代原研究的分项判定。
const shared = [128, 142, 157]

// 首项是页签主研究。只关联该页签实际使用的比较、复核和前推，不按市场或相同档位连带。
const studies = [
  [37, 12, 40, 94, 107], // 同批行业样本、日线复核、近期体检、影子复查
  [26, 40, 94, 107],
  [42, 94, 107, 153], // 风格确认记在原登记，年化与回撤另有补充
  [55, 78, 86, 94], // 区分加杠杆的卫星和另行前推的不借钱组合
  [78, 55, 74, 77, 86, 94],
  [92, 99], // 原池通过，换池未通过
  [96, 79, 104, 133], // 美股对照、两批海外复核
  [98, 111], // 境内基金跟踪差距
  [117, 83], // 港股趋势单票对照，四票前推沿用 L-117
] as const

export function verifiedIssue(ledger: string, entries: readonly RegistryRow[]): string | null {
  const sources = studies.find(([primary]) => idOf(primary) === ledger)
  if (!sources) return '当前页签的登记编号尚未核对'
  return evidenceIssues(entries, [...sources, ...shared])[0] ?? null
}
