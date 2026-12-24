import type { EvidenceItem } from '../types'

export interface DatedValue {
  date: string
  value: number
}

export interface YearlyExcess {
  year: string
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
  const years = new Map<string, { top: number; universe: number }>()
  const count = Math.min(dates.length, topReturns.length, universeReturns.length)
  for (let index = 0; index < count; index += 1) {
    const year = dates[index].slice(0, 4)
    const current = years.get(year) ?? { top: 1, universe: 1 }
    current.top *= 1 + topReturns[index]
    current.universe *= 1 + universeReturns[index]
    years.set(year, current)
  }
  return [...years.entries()].map(([year, value]) => ({
    year,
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
  const significant = factors.some(item => (item.explore.rankIcT ?? -Infinity) >= 2)
  const capSignificant = factors.filter(item => Math.abs(item.explore.tmuCapT ?? 0) >= 2)
  const watched = (verdict: EvidenceItem['verdict']) => items.filter(item => item.verdict === verdict && (
    item.kind === 'preset' || item.group === '盈余惊喜'
  ))
  const candidates = watched('lockbox_pending')
  const weak = watched('lockbox_weak')

  const parts: string[] = []
  if (significant) {
    const range = valueTs.length > 0
      ? `价值类 RankIC 的 t 值约为 ${Math.min(...valueTs).toFixed(1)}–${Math.max(...valueTs).toFixed(1)}`
      : '具体强度见总表'
    parts.push(`部分单个基本面因子有显著排序能力（${range}）`)
  } else {
    parts.push('现有单因子记录没有显示一致的显著排序能力')
  }
  parts.push(capSignificant.length > 0
    ? `主口径月超额 |t| ≥ 2 的只有${capSignificant.map(item => item.label).join('、')}，共 ${capSignificant.length} 个；其余 ${factors.length - capSignificant.length} 个未达到`
    : `没有因子达到主口径月超额 |t| ≥ 2，${factors.length} 个均未达到`)
  if (candidates.length > 0) {
    parts.push(`${candidates.map(item => item.label).join('、')}仍处于锁箱待确认，是下一步重点，不代表已确认收益`)
  } else if (weak.length > 0) {
    parts.push(`${weak.map(item => item.label).join('、')}在没看过的数据上方向一致、但证据不足，继续记账，不代表已确认收益`)
  } else {
    parts.push('目前没有可称为锁箱待确认的方向，不能把探索区结果当成已确认收益')
  }
  return `${parts.join('；')}。`
}
