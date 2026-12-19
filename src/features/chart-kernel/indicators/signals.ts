// 均线金叉死叉与成交量突增（工作台「常见指标」打点）。原样搬自 stock-lookup/chart/indicators.ts，行为不变。

import { sma } from './core'

export type CrossKind = 'golden' | 'death'

export interface MaCross {
  index: number
  kind: CrossKind
  /** 发生交叉的两根均线周期 */
  fast: number
  slow: number
}

/** 快线上穿慢线 = 金叉，下穿 = 死叉；两端均线都有值才判定 */
export function detectMaCrosses(
  fastLine: readonly (number | null)[],
  slowLine: readonly (number | null)[],
  fastPeriod: number,
  slowPeriod: number,
): MaCross[] {
  const out: MaCross[] = []
  const n = Math.min(fastLine.length, slowLine.length)
  for (let i = 1; i < n; i++) {
    const f0 = fastLine[i - 1], s0 = slowLine[i - 1]
    const f1 = fastLine[i], s1 = slowLine[i]
    if (f0 == null || s0 == null || f1 == null || s1 == null) continue
    const prev = f0 - s0
    const curr = f1 - s1
    if (prev <= 0 && curr > 0) out.push({ index: i, kind: 'golden', fast: fastPeriod, slow: slowPeriod })
    else if (prev >= 0 && curr < 0) out.push({ index: i, kind: 'death', fast: fastPeriod, slow: slowPeriod })
  }
  return out
}

/**
 * 常见均线交叉：在已启用的均线里，对相邻周期对（如 5×10、10×20…）检测金叉死叉。
 * periods 会排序去重。
 */
export function commonMaCrosses(
  closes: readonly number[],
  periods: readonly number[],
): MaCross[] {
  const sorted = [...new Set(periods.filter(p => p > 0))].sort((a, b) => a - b)
  if (sorted.length < 2) return []
  const lines = new Map(sorted.map(p => [p, sma(closes, p)] as const))
  const out: MaCross[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const fast = sorted[i], slow = sorted[i + 1]
    out.push(...detectMaCrosses(lines.get(fast)!, lines.get(slow)!, fast, slow))
  }
  return out
}

/**
 * 成交量突增：当前量 > 前 lookback 根均量 × multiple（不含当前根）。
 * 返回突增的下标。
 */
export function volumeSpikes(
  volumes: readonly number[],
  lookback = 20,
  multiple = 2,
): number[] {
  const out: number[] = []
  if (lookback <= 0 || multiple <= 0) return out
  for (let i = lookback; i < volumes.length; i++) {
    let sum = 0
    for (let j = i - lookback; j < i; j++) sum += volumes[j]
    const avg = sum / lookback
    if (avg > 0 && volumes[i] > avg * multiple) out.push(i)
  }
  return out
}
