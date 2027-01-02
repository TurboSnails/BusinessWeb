import type { ForwardSnapshot, PresetKey, ScreenFile } from '../types'

export interface HoldingChange {
  from: string
  to: string
  preset: PresetKey
  added: string[]
  removed: string[]
  turnover: number
}

type Holding = NonNullable<ForwardSnapshot['holdings'][PresetKey]>

function weightMap(holding: Holding): Map<string, number> {
  return new Map(holding.code.map((code, index) => [code, holding.wCap[index]]))
}

function monthNumber(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
}

export function nextCalendarMonth(date: string): string {
  const next = monthNumber(date) + 1
  return `${Math.floor(next / 12)}-${String(next % 12 + 1).padStart(2, '0')}`
}

const freezeMonth = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' })

export function frozenBeforeObservationMonth(snapshot: ForwardSnapshot): boolean {
  const parts = freezeMonth.formatToParts(new Date(snapshot.frozenAt))
  const year = Number(parts.find(part => part.type === 'year')?.value)
  const month = Number(parts.find(part => part.type === 'month')?.value)
  return year * 12 + month - 1 <= monthNumber(snapshot.asof)
}

export function holdingTurnover(
  previous: Holding,
  current: Holding,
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
    if (nextCalendarMonth(previous.asof) !== current.asof.slice(0, 7)) continue
    const presets = Object.keys(current.holdings) as PresetKey[]
    for (const preset of presets) {
      const previousHolding = previous.holdings[preset]
      const currentHolding = current.holdings[preset]
      if (!previousHolding?.code.length || !currentHolding?.code.length) continue
      const before = new Set(previousHolding.code)
      const after = new Set(currentHolding.code)
      changes.push({
        from: previous.asof,
        to: current.asof,
        preset,
        added: [...after].filter(code => !before.has(code)),
        removed: [...before].filter(code => !after.has(code)),
        turnover: holdingTurnover(previousHolding, currentHolding),
      })
    }
  }
  return changes
}

export interface RealizedReturns {
  monthCap: number
  monthEqual: number
  cumulative: { fromMonth: string; cap: number; equal: number } | null
}

interface PresetRealized extends RealizedReturns {
  preset: PresetKey
}

export interface RealizedMonth {
  periodEnd: string
  netOfCost: boolean
  frozenBeforeMonth: boolean
  presets: PresetRealized[]
  universe: RealizedReturns
}

function appendReturns(
  periodEnd: string,
  monthCap: number,
  monthEqual: number,
  frozenBeforeMonth: boolean,
  previous?: RealizedReturns['cumulative'],
): RealizedReturns {
  return {
    monthCap,
    monthEqual,
    cumulative: frozenBeforeMonth ? {
      fromMonth: previous?.fromMonth ?? periodEnd.slice(0, 7),
      cap: previous ? (1 + previous.cap) * (1 + monthCap) - 1 : monthCap,
      equal: previous ? (1 + previous.equal) * (1 + monthEqual) - 1 : monthEqual,
    } : null,
  }
}

export function realizedPerformance(snapshots: ForwardSnapshot[]): RealizedMonth[] {
  const ordered = [...snapshots].sort((a, b) => a.asof.localeCompare(b.asof))
  let previous: RealizedMonth | undefined
  const months: RealizedMonth[] = []
  for (const snapshot of ordered) {
    const realized = snapshot.realized
    if (!realized) continue
    const { periodEnd, netOfCost } = realized
    const frozenBeforeMonth = frozenBeforeObservationMonth(snapshot)
    const contiguous = previous?.netOfCost === netOfCost
      && nextCalendarMonth(previous.periodEnd) === periodEnd.slice(0, 7) ? previous : undefined
    const previousRows = new Map(contiguous?.presets.map(row => [row.preset, row]))
    const presets = (Object.keys(realized.byPreset) as PresetKey[]).flatMap(preset => {
      const value = realized.byPreset[preset]
      if (!value || !snapshot.holdings[preset]?.code.length) return []
      return [{
        preset,
        ...appendReturns(periodEnd, value.topCap, value.topEw, frozenBeforeMonth, previousRows.get(preset)?.cumulative),
      }]
    })
    previous = {
      periodEnd,
      netOfCost,
      frozenBeforeMonth,
      presets,
      universe: appendReturns(periodEnd, realized.univCap, realized.univEw, frozenBeforeMonth, contiguous?.universe.cumulative),
    }
    months.push(previous)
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
