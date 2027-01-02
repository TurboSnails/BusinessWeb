import { isCalendarDate } from '../../../utils/datasetEnvelope'
import type { EvidenceItem } from '../types'

type Returns = readonly (number | null)[]

export interface WealthPoint {
  date: string
  value: number
}

export interface PeriodStats {
  annualized: number | null
  maxDrawdown: number | null
}

export interface AnnualReturn {
  year: string
  firstMonth: string
  lastMonth: string
  months: number
  top: number | null
  universe: number | null
}

function consecutiveMonths(dates: readonly string[]): boolean {
  let previous: number | undefined
  return dates.length > 0 && dates.every(date => {
    if (!isCalendarDate(date)) return false
    const month = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))
    const consecutive = previous === undefined || month === previous + 1
    previous = month
    return consecutive
  })
}

export function cumulativeReturns(dates: readonly string[], returns: Returns): WealthPoint[] {
  if (dates.length !== returns.length || !consecutiveMonths(dates)) return []
  let wealth = 1
  const points: WealthPoint[] = []
  for (const [index, date] of dates.entries()) {
    const value = returns[index]
    if (value === null || !Number.isFinite(value) || value < -1) return []
    wealth *= 1 + value
    if (!Number.isFinite(wealth)) return []
    points.push({ date, value: wealth })
  }
  return points
}

function drawdowns(wealth: WealthPoint[]): WealthPoint[] {
  let peak = 1
  return wealth.map(({ date, value }) => {
    peak = Math.max(peak, value)
    return { date, value: value / peak - 1 }
  })
}

export function drawdownSeries(dates: readonly string[], returns: Returns): WealthPoint[] {
  return drawdowns(cumulativeReturns(dates, returns))
}

export function relativeDrawdownSeries(dates: readonly string[], top: Returns, universe: Returns): WealthPoint[] {
  const topWealth = cumulativeReturns(dates, top)
  const universeWealth = cumulativeReturns(dates, universe)
  if (!universeWealth.length || universeWealth.some(point => point.value <= 0)) return []
  const relative = topWealth.map(({ date, value }, index) => ({ date, value: value / universeWealth[index].value }))
  return relative.every(point => Number.isFinite(point.value)) ? drawdowns(relative) : []
}

export function worstDrawdown(points: WealthPoint[]): number | null {
  return points.length > 0 ? Math.min(...points.map(point => point.value)) : null
}

export function periodStats(dates: readonly string[], returns: Returns): PeriodStats {
  const wealth = cumulativeReturns(dates, returns)
  const last = wealth.at(-1)?.value
  const annualized = last === undefined ? NaN : last ** (12 / dates.length) - 1
  return { annualized: Number.isFinite(annualized) ? annualized : null, maxDrawdown: worstDrawdown(drawdowns(wealth)) }
}

export function splitAt2017(dates: readonly string[], returns: Returns): { before: PeriodStats; since: PeriodStats } {
  const split = (predicate: (date: string) => boolean): PeriodStats => {
    const indexes = dates.flatMap((date, index) => predicate(date) ? [index] : [])
    return periodStats(indexes.map(index => dates[index]), indexes.map(index => returns[index]))
  }
  return { before: split(date => date < '2017-01-01'), since: split(date => date >= '2017-01-01') }
}

export function annualReturns(dates: readonly string[], top: Returns, universe: Returns): AnnualReturn[] {
  const years = new Map<string, number[]>()
  for (const [index, date] of dates.entries()) {
    if (typeof date !== 'string') continue
    const year = date.slice(0, 4)
    const indexes = years.get(year) ?? []
    indexes.push(index)
    years.set(year, indexes)
  }
  return [...years.entries()].map(([year, indexes]) => {
    const yearDates = indexes.map(index => dates[index])
    const total = (returns: Returns): number | null => {
      const wealth = cumulativeReturns(yearDates, indexes.map(index => returns[index])).at(-1)
      return wealth ? wealth.value - 1 : null
    }
    return {
      year,
      firstMonth: yearDates[0].slice(0, 7),
      lastMonth: yearDates[yearDates.length - 1].slice(0, 7),
      months: yearDates.length,
      top: total(top),
      universe: total(universe),
    }
  })
}

export function comparisonGroups(items: EvidenceItem[]): EvidenceItem[][] {
  const groups: EvidenceItem[][] = []
  for (const item of items) {
    const { date, univCap } = item.series
    const { dataSnapshot, configHash } = item.explore
    const group = dataSnapshot && configHash && cumulativeReturns(date, univCap).length
      ? groups.find(([reference]) => (
        dataSnapshot === reference.explore.dataSnapshot && configHash === reference.explore.configHash
        && date.length === reference.series.date.length
        && univCap.length === reference.series.univCap.length
        && date.every((value, index) => value === reference.series.date[index])
        && univCap.every((value, index) => value === reference.series.univCap[index])
      ))
      : undefined
    if (group) group.push(item)
    else groups.push([item])
  }
  return groups
}
