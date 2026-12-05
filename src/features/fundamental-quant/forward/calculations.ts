import type { ForwardSnapshot, PresetKey, ScreenFile } from '../types'

export interface HoldingChange {
  from: string
  to: string
  preset: PresetKey
  added: string[]
  removed: string[]
  turnover: number
}

function weightMap(holding: { code: string[]; wCap: number[] } | undefined): Map<string, number> {
  return new Map((holding?.code ?? []).map((code, index) => [code, holding?.wCap[index] ?? 0]))
}

export function holdingTurnover(
  previous: { code: string[]; wCap: number[] } | undefined,
  current: { code: string[]; wCap: number[] } | undefined,
): number {
  const before = weightMap(previous)
  const after = weightMap(current)
  const codes = new Set([...before.keys(), ...after.keys()])
  let difference = 0
  codes.forEach(code => { difference += Math.abs((after.get(code) ?? 0) - (before.get(code) ?? 0)) })
  return difference / 2
}

export function holdingChanges(snapshots: ForwardSnapshot[]): HoldingChange[] {
  const ordered = [...snapshots].sort((a, b) => a.asof.localeCompare(b.asof))
  const changes: HoldingChange[] = []
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]
    const current = ordered[index]
    const presets = [...new Set([...Object.keys(previous.holdings), ...Object.keys(current.holdings)])] as PresetKey[]
    for (const preset of presets) {
      const before = new Set(previous.holdings[preset]?.code ?? [])
      const after = new Set(current.holdings[preset]?.code ?? [])
      changes.push({
        from: previous.asof,
        to: current.asof,
        preset,
        added: [...after].filter(code => !before.has(code)),
        removed: [...before].filter(code => !after.has(code)),
        turnover: holdingTurnover(previous.holdings[preset], current.holdings[preset]),
      })
    }
  }
  return changes
}

export interface PresetRealized {
  preset: PresetKey
  monthCap: number
  monthEqual: number
  cumulativeCap: number
  cumulativeEqual: number
}

export interface RealizedMonth {
  periodEnd: string
  netOfCost: boolean
  presets: PresetRealized[]
  universe: { monthCap: number; monthEqual: number; cumulativeCap: number; cumulativeEqual: number }
}

export function realizedPerformance(snapshots: ForwardSnapshot[]): RealizedMonth[] {
  const ordered = [...snapshots].sort((a, b) => a.asof.localeCompare(b.asof))
  const cumulative = new Map<PresetKey, { cap: number; equal: number }>()
  let universeCap = 1
  let universeEqual = 1
  const months: RealizedMonth[] = []
  for (const snapshot of ordered) {
    const realized = snapshot.realized
    if (!realized) continue
    universeCap *= 1 + realized.univCap
    universeEqual *= 1 + realized.univEw
    const presets = (Object.keys(realized.byPreset) as PresetKey[]).flatMap(preset => {
      const value = realized.byPreset[preset]
      if (!value) return []
      const previous = cumulative.get(preset) ?? { cap: 1, equal: 1 }
      const next = { cap: previous.cap * (1 + value.topCap), equal: previous.equal * (1 + value.topEw) }
      cumulative.set(preset, next)
      return [{
        preset, monthCap: value.topCap, monthEqual: value.topEw,
        cumulativeCap: next.cap - 1, cumulativeEqual: next.equal - 1,
      }]
    })
    months.push({
      periodEnd: realized.periodEnd, netOfCost: realized.netOfCost, presets,
      universe: { monthCap: realized.univCap, monthEqual: realized.univEw, cumulativeCap: universeCap - 1, cumulativeEqual: universeEqual - 1 },
    })
  }
  return months
}

export function stockNames(screen: ScreenFile | null): Map<string, string> {
  if (!screen) return new Map()
  return new Map(screen.rows.code.map((code, index) => [code, screen.rows.name[index] ?? code]))
}

/** 前推 since（asof）→ 「自 YYYY-MM 起跟踪」 */
export function formatSinceTracking(since: string): string {
  const ym = since.length >= 7 ? since.slice(0, 7) : since
  return `自 ${ym} 起跟踪`
}

/** 快照 asof 早于该预设加入前推的首期 */
export function isBeforePresetSince(asof: string, since: string | undefined): boolean {
  return Boolean(since && asof.slice(0, 7) < since.slice(0, 7))   // 与导出脚本一致：按年-月比较
}
