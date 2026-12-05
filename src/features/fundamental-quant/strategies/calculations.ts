import type { EvidenceItem } from '../types'

export interface WealthPoint {
  date: string
  value: number
}

export interface PeriodStats {
  months: number
  annualized: number | null
  maxDrawdown: number | null
  excessDrawdown: number | null
}

export interface AnnualReturn {
  year: string
  top: number
  universe: number
}

export function cumulativeReturns(dates: string[], returns: number[]): WealthPoint[] {
  let wealth = 1
  return dates.slice(0, returns.length).map((date, index) => {
    wealth *= 1 + returns[index]
    return { date, value: wealth }
  })
}

export function drawdownSeries(dates: string[], returns: number[]): WealthPoint[] {
  let wealth = 1
  let peak = 1
  return dates.slice(0, returns.length).map((date, index) => {
    wealth *= 1 + returns[index]
    peak = Math.max(peak, wealth)
    return { date, value: wealth / peak - 1 }
  })
}

export function relativeDrawdownSeries(dates: string[], top: number[], universe: number[]): WealthPoint[] {
  let topWealth = 1
  let universeWealth = 1
  let peak = 1
  const count = Math.min(dates.length, top.length, universe.length)
  return dates.slice(0, count).map((date, index) => {
    topWealth *= 1 + top[index]
    universeWealth *= 1 + universe[index]
    const relative = topWealth / universeWealth
    peak = Math.max(peak, relative)
    return { date, value: relative / peak - 1 }
  })
}

export function periodStats(dates: string[], top: number[], universe: number[]): PeriodStats {
  const count = Math.min(dates.length, top.length, universe.length)
  if (count === 0) return { months: 0, annualized: null, maxDrawdown: null, excessDrawdown: null }
  const selectedDates = dates.slice(0, count)
  const selectedTop = top.slice(0, count)
  const selectedUniverse = universe.slice(0, count)
  const wealth = cumulativeReturns(selectedDates, selectedTop)
  const finalWealth = wealth[wealth.length - 1].value
  const drawdowns = drawdownSeries(selectedDates, selectedTop)
  const excessDrawdowns = relativeDrawdownSeries(selectedDates, selectedTop, selectedUniverse)
  return {
    months: count,
    annualized: finalWealth >= 0 ? Math.pow(finalWealth, 12 / count) - 1 : null,
    maxDrawdown: Math.min(...drawdowns.map(point => point.value)),
    excessDrawdown: Math.min(...excessDrawdowns.map(point => point.value)),
  }
}

export function splitAt2017(item: EvidenceItem): { before: PeriodStats; since: PeriodStats } {
  const beforeIndexes = item.series.date.map((date, index) => date < '2017-01-01' ? index : -1).filter(index => index >= 0)
  const sinceIndexes = item.series.date.map((date, index) => date >= '2017-01-01' ? index : -1).filter(index => index >= 0)
  const select = (indexes: number[]): { dates: string[]; top: number[]; universe: number[] } => ({
    dates: indexes.map(index => item.series.date[index]),
    top: indexes.map(index => item.series.topCap[index]),
    universe: indexes.map(index => item.series.univCap[index]),
  })
  const before = select(beforeIndexes)
  const since = select(sinceIndexes)
  return {
    before: periodStats(before.dates, before.top, before.universe),
    since: periodStats(since.dates, since.top, since.universe),
  }
}

export function annualReturns(dates: string[], top: number[], universe: number[]): AnnualReturn[] {
  const years = new Map<string, { top: number; universe: number }>()
  const count = Math.min(dates.length, top.length, universe.length)
  for (let index = 0; index < count; index += 1) {
    const year = dates[index].slice(0, 4)
    const current = years.get(year) ?? { top: 1, universe: 1 }
    current.top *= 1 + top[index]
    current.universe *= 1 + universe[index]
    years.set(year, current)
  }
  return [...years.entries()].map(([year, value]) => ({ year, top: value.top - 1, universe: value.universe - 1 }))
}
