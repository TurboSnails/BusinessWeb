import type { TabItem } from '../ui/PageTabs'

export interface TabGroupSpec<T extends string> {
  group: string
  ids: readonly T[]
}

/**
 * 把平铺的页签按语义分成小组：保留全部页签，只按分组重排并写上组名（PageTabs 在组前显示组名、组间画细线）。
 * 平铺清单本身（搜索索引与测试依赖它的顺序）不改；没写进分组的页签排在最后，不会丢。
 */
export function groupTabItems<T extends string>(
  tabs: readonly { id: T; label: string }[],
  groups: readonly TabGroupSpec<T>[],
): TabItem<T>[] {
  const byId = new Map(tabs.map(t => [t.id, t] as const))
  const placed = new Set<T>()
  const out: TabItem<T>[] = []
  for (const { group, ids } of groups) {
    for (const id of ids) {
      const tab = byId.get(id)
      if (!tab || placed.has(id)) continue
      placed.add(id)
      out.push({ id: tab.id, label: tab.label, group })
    }
  }
  for (const tab of tabs) if (!placed.has(tab.id)) out.push({ id: tab.id, label: tab.label })
  return out
}
