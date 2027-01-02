import { confirmationSummary } from '../verdict'
import type { EvidenceItem } from '../types'

export interface DatedValue {
  date: string
  value: number
}

export interface YearlyExcess {
  year: string
  firstMonth: string
  lastMonth: string
  months: number
  top: number
  universe: number
  excess: number
}

export function cumulativeReturns(dates: string[], returns: number[]): DatedValue[] {
  let wealth = 1
  return dates.slice(0, returns.length).map((date, index) => {
    wealth *= 1 + returns[index]
    return { date, value: wealth }
  })
}

export function relativeExcessDrawdown(
  dates: string[],
  topReturns: number[],
  universeReturns: number[],
): DatedValue[] {
  let topWealth = 1
  let universeWealth = 1
  let peak = 1
  const count = Math.min(dates.length, topReturns.length, universeReturns.length)
  return dates.slice(0, count).map((date, index) => {
    topWealth *= 1 + topReturns[index]
    universeWealth *= 1 + universeReturns[index]
    const relativeWealth = topWealth / universeWealth
    peak = Math.max(peak, relativeWealth)
    return { date, value: relativeWealth / peak - 1 }
  })
}

export function rollingMean(dates: string[], values: (number | null)[], window = 12): (number | null)[] {
  return dates.map((_, index) => {
    if (index + 1 < window || index >= values.length) return null
    const sample = values.slice(index + 1 - window, index + 1).filter((value): value is number => value !== null)
    if (sample.length < 6) return null
    return sample.reduce((sum, value) => sum + value, 0) / sample.length
  })
}

export function annualExcess(
  dates: string[],
  topReturns: number[],
  universeReturns: number[],
): YearlyExcess[] {
  const years = new Map<string, { top: number; universe: number; firstMonth: string; lastMonth: string; months: number }>()
  const count = Math.min(dates.length, topReturns.length, universeReturns.length)
  for (let index = 0; index < count; index += 1) {
    const year = dates[index].slice(0, 4)
    const period = dates[index].slice(0, 7)
    const current = years.get(year) ?? { top: 1, universe: 1, firstMonth: period, lastMonth: period, months: 0 }
    current.lastMonth = period
    current.months++
    current.top *= 1 + topReturns[index]
    current.universe *= 1 + universeReturns[index]
    years.set(year, current)
  }
  return [...years.entries()].map(([year, value]) => ({
    year, firstMonth: value.firstMonth, lastMonth: value.lastMonth, months: value.months,
    top: value.top - 1,
    universe: value.universe - 1,
    excess: value.top - value.universe,
  }))
}

export function evidenceConclusion(items: EvidenceItem[]): string {
  const factors = items.filter(item => item.kind === 'factor')
  const valueTs = factors
    .filter(item => item.group === '价值')
    .map(item => item.explore.rankIcT)
    .filter((value): value is number => value !== null)
  const measured = factors.filter(item => item.explore.tmuCapT !== null)
  const positive = measured.filter(item => item.explore.tmuCapT! >= 2)
  const negative = measured.filter(item => item.explore.tmuCapT! <= -2)
  const below = measured.length - positive.length - negative.length
  const parts = ['探索区的 t 值只描述样本表现，不能替代独立确认。']
  if (valueTs.length) parts.push(`价值类 RankIC 的 t 值范围为 ${Math.min(...valueTs).toFixed(1)}–${Math.max(...valueTs).toFixed(1)}。`)
  if (positive.length) parts.push(`主口径月超额 t ≥ 2 的有${positive.map(item => item.label).join('、')}。`)
  if (negative.length) parts.push(`${negative.map(item => item.label).join('、')}的 t ≤ −2，方向与预期相反。`)
  parts.push(`${below} 个单因子的 |t| < 2，另有 ${factors.length - measured.length} 个缺少 t 值。`)
  for (const [kind, name] of [['factor', '单因子'], ['preset', '选股规则']] as const) {
    const group = items.filter(item => item.kind === kind)
    const summary = confirmationSummary(group)
    if (summary.rows.length) parts.push(`${name}中，${summary.rows.map(row => row.word + '（' + row.label + '）').join('，')}。`)
  }
  return parts.join('')
}
