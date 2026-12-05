import type { FactorKey, PresetKey, ScreenFile } from '../types'
import { FLAG } from '../types'
import { hasFlag } from './format'

export interface ScreenRow {
  index: number
  code: string
  name: string
  industry: string
  mcap: number | null
  mcapFloat: number | null
  sizeTier: 0 | 1 | 2 | null
  flags: number
  reportPeriod: string | null
  f8: number | null
  display: Record<FactorKey, number | null>
  pct: Record<FactorKey, number | null>
  pctScope: Record<FactorKey, 0 | 1>
  scores: Record<PresetKey, number | null>
  ranks: Record<PresetKey, number | null>
  top: Record<PresetKey, 0 | 1>
}

export function expandRows(data: ScreenFile): ScreenRow[] {
  const n = data.rows.code.length
  const factorKeys = data.factors.map(f => f.key)
  const presetKeys = data.presets.map(p => p.key)
  const out: ScreenRow[] = []
  for (let i = 0; i < n; i++) {
    const display = {} as Record<FactorKey, number | null>
    const pct = {} as Record<FactorKey, number | null>
    const pctScope = {} as Record<FactorKey, 0 | 1>
    for (const key of factorKeys) {
      display[key] = data.rows.display[key]?.[i] ?? null
      pct[key] = data.rows.pct[key]?.[i] ?? null
      pctScope[key] = data.rows.pctScope[key]?.[i] ?? 0
    }
    const scores = {} as Record<PresetKey, number | null>
    const ranks = {} as Record<PresetKey, number | null>
    const top = {} as Record<PresetKey, 0 | 1>
    for (const key of presetKeys) {
      scores[key] = data.rows.scores[key]?.[i] ?? null
      ranks[key] = data.rows.rank[key]?.[i] ?? null
      top[key] = data.rows.top[key]?.[i] ?? 0
    }
    const ind = data.rows.ind[i]
    out.push({
      index: i,
      code: data.rows.code[i],
      name: data.rows.name[i],
      industry: ind >= 0 ? (data.industries[ind] ?? '未知') : '未知',
      mcap: data.rows.mcap[i],
      mcapFloat: data.rows.mcapFloat[i],
      sizeTier: data.rows.sizeTier[i],
      flags: data.rows.flags[i],
      reportPeriod: data.rows.reportPeriod[i],
      f8: data.rows.f8[i],
      display,
      pct,
      pctScope,
      scores,
      ranks,
      top,
    })
  }
  return out
}

/** 主口径：在股票池内，且非流通市值最小 30% */
export function inMainUniverse(row: ScreenRow): boolean {
  return !hasFlag(row.flags, FLAG.OUT_OF_UNIVERSE) && !hasFlag(row.flags, FLAG.SIZE_CUT)
}
