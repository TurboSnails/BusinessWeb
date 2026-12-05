import type { PresetKey, ScreenFile } from '../types'
import { SIZE_TIER_LABEL } from './format'
import { inMainUniverse, type ScreenRow } from './rows'

export interface DistItem {
  label: string
  topShare: number
  poolShare: number
  topCount: number
  poolCount: number
}

export interface ExposureSummary {
  industry: DistItem[]
  sizeTier: DistItem[]
  overlap: { keys: PresetKey[]; matrix: number[][] }
  top30: ScreenRow[]
  top20Count: number
  poolCount: number
}

function shareMap(rows: ScreenRow[], keyOf: (r: ScreenRow) => string): Map<string, number> {
  const map = new Map<string, number>()
  for (const row of rows) {
    const key = keyOf(row)
    map.set(key, (map.get(key) ?? 0) + 1)
  }
  return map
}

function toDist(top: Map<string, number>, pool: Map<string, number>, topN: number, poolN: number): DistItem[] {
  const labels = new Set([...top.keys(), ...pool.keys()])
  const items: DistItem[] = []
  for (const label of labels) {
    const topCount = top.get(label) ?? 0
    const poolCount = pool.get(label) ?? 0
    items.push({
      label,
      topCount,
      poolCount,
      topShare: topN ? topCount / topN : 0,
      poolShare: poolN ? poolCount / poolN : 0,
    })
  }
  items.sort((a, b) => b.topCount - a.topCount || b.poolCount - a.poolCount || a.label.localeCompare(b.label, 'zh-CN'))
  return items
}

export function buildExposure(rows: ScreenRow[], data: ScreenFile, preset: PresetKey): ExposureSummary {
  const pool = rows.filter(inMainUniverse)
  const top20 = pool.filter(r => r.top[preset] === 1)
  const industry = toDist(
    shareMap(top20, r => r.industry),
    shareMap(pool, r => r.industry),
    top20.length,
    pool.length,
  )
  const sizeTier = toDist(
    shareMap(top20, r => (r.sizeTier == null ? '未知' : SIZE_TIER_LABEL[r.sizeTier])),
    shareMap(pool, r => (r.sizeTier == null ? '未知' : SIZE_TIER_LABEL[r.sizeTier])),
    top20.length,
    pool.length,
  )

  const keys = data.presets.map(p => p.key)
  const topSets = keys.map(key => new Set(pool.filter(r => r.top[key] === 1).map(r => r.code)))
  const matrix = keys.map((_, i) => keys.map((__, j) => {
    let n = 0
    for (const code of topSets[i]) if (topSets[j].has(code)) n++
    return n
  }))

  const top30 = [...top20]
    .sort((a, b) => {
      const ra = a.ranks[preset]
      const rb = b.ranks[preset]
      if (ra == null && rb == null) return a.code.localeCompare(b.code)
      if (ra == null) return 1
      if (rb == null) return -1
      return ra - rb || a.code.localeCompare(b.code)
    })
    .slice(0, 30)

  return {
    industry,
    sizeTier: sizeTier,
    overlap: { keys, matrix },
    top30,
    top20Count: top20.length,
    poolCount: pool.length,
  }
}
