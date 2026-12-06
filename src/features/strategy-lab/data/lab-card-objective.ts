// 研究中 · 研究卡片的「按新目标」读数：卡片 id（锚点）→ 全部汇总里链到这张卡的研究编号 → 复算候选（L-142）。
// 只读汇总与复算数据，不另判；卡片没有可打分的候选时返回 null（页面不显示）。
import { STRATEGY_SUMMARY } from './strategy-summary'
import { bestOf, candidatesFor, type EntryObjective, type ObjCandidate } from './objective-rescore'

const LAB_PATH = '/invest/strategy-lab'

/** 卡片 id → 链到它的研究编号；aliases 把已合并的旧锚点指到现在的卡片 */
export function labCardLedgers(aliases: Record<string, string> = {}): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const e of STRATEGY_SUMMARY) {
    if (e.link?.path !== LAB_PATH || !e.link.hash) continue
    const card = aliases[e.link.hash] ?? e.link.hash
    const ids = map.get(card) ?? []
    if (!ids.includes(e.id)) ids.push(e.id)
    map.set(card, ids)
  }
  return map
}

/** 一张卡片里所有可打分的候选（按研究编号 + 写法去重）中最好的一个 */
export function objectiveOfLedgers(ids: readonly string[]): EntryObjective | null {
  const seen = new Set<string>()
  const list: ObjCandidate[] = []
  for (const id of ids) {
    for (const c of candidatesFor(id)) {
      const k = `${c.study}|${c.key}`
      if (seen.has(k)) continue
      seen.add(k)
      list.push(c)
    }
  }
  const best = bestOf(list)
  return best ? { best, total: list.length, passCount: list.filter(c => c.status === 'pass').length } : null
}

export function labCardObjectives(aliases: Record<string, string> = {}): Map<string, EntryObjective> {
  const out = new Map<string, EntryObjective>()
  for (const [card, ids] of labCardLedgers(aliases)) {
    const o = objectiveOfLedgers(ids)
    if (o) out.set(card, o)
  }
  return out
}
