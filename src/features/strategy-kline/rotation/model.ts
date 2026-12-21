// 轮动视图的纯计算：期次排序、日期转毫秒、色带布局、对照曲线。不碰 DOM。
import { barsClose, decimate } from '../model'
import type { BarSeries, Day, RotationPeriod } from '../types'

/** 'YYYY-MM' 当月 1 日 0 点（UTC）；'YYYY-MM-DD' 当日 0 点 */
export const dayMs = (d: Day): number => (d.length === 7 ? Date.parse(`${d}-01`) : Date.parse(d))

/** 期次区间的右端（毫秒，开区间）：月度写法到下月 1 日，日写法到次日 0 点；未结束的期次延伸到 openEnd */
export function periodEndMs(p: RotationPeriod, openEnd: Day | null): number {
  const start = dayMs(p.from)
  const to = p.to ?? openEnd
  if (!to) return start + 86400000
  const t = dayMs(to)
  if (to.length === 7) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) }
  return Math.max(t + 86400000, start + 86400000)
}

/** 按生效日升序（同一决策日不会重复，重复时稳定保留输入顺序） */
export const sortPeriods = (periods: RotationPeriod[] | undefined): RotationPeriod[] =>
  [...(periods ?? [])].sort((a, b) => dayMs(a.from) - dayMs(b.from))

export type Outcome = 'gain' | 'loss' | 'flat' | 'open'
/** 色带按这一期的收益涨跌上色；没有收益读数（前推刚开始）为 open */
export const outcomeOf = (p: RotationPeriod): Outcome => (p.ret == null ? 'open' : p.ret > 0 ? 'gain' : p.ret < 0 ? 'loss' : 'flat')

/** 不同代码不超过这个数就按「每个标的一条泳道」画（风格轮动 10 条腿），否则只画整期的涨跌色带（转债每期 20 只、名单天天换） */
export const MAX_LANES = 12

export interface Lane { code: string; name: string }
/** 泳道：按首次出现的先后；超过 MAX_LANES 返回 null（走整期色带） */
export function lanesOf(periods: RotationPeriod[]): Lane[] | null {
  const seen = new Map<string, string>()
  for (const p of periods) for (const k of p.picks) if (!seen.has(k.code)) seen.set(k.code, k.name)
  if (seen.size > MAX_LANES) return null
  return [...seen].map(([code, name]) => ({ code, name }))
}

/** 超额：这一期策略收益 − 同期对照收益；缺任一为 null */
export const excessOf = (p: RotationPeriod): number | null => (p.ret == null || p.benchRet == null ? null : p.ret - p.benchRet)

/** 背景行情：按条目窗口裁剪、抽稀，返回毫秒与收盘；少于 2 点返回 null */
export function backdropLine(bars: BarSeries | null, fromMs: number, toMs: number, max = 300): Array<[number, number]> | null {
  if (!bars) return null
  const rows = barsClose(bars).filter(([d]) => { const t = dayMs(d); return t >= fromMs && t <= toMs })
  if (rows.length < 2) return null
  return decimate(rows, max).map(([d, c]) => [dayMs(d), c])
}

/** 这一期持有区间的文字：同月写一个月 */
export const rangeText = (p: RotationPeriod): string => (p.to == null ? `${p.from} 起（持有中）` : p.to === p.from ? p.from : `${p.from} 至 ${p.to}`)

/** 权重合计（0–1），picks 里没有权重的不计 */
export const weightSum = (p: RotationPeriod): number => p.picks.reduce((s, k) => s + (Number.isFinite(k.weight) ? k.weight : 0), 0)

/** 概览：期数、赢对照的期数（两边都有读数才算） */
export function overview(periods: RotationPeriod[]): { total: number; withBench: number; beat: number; gainPeriods: number; withRet: number } {
  let withBench = 0, beat = 0, gain = 0, withRet = 0
  for (const p of periods) {
    if (p.ret != null) { withRet += 1; if (p.ret > 0) gain += 1 }
    const e = excessOf(p)
    if (e != null) { withBench += 1; if (e > 0) beat += 1 }
  }
  return { total: periods.length, withBench, beat, gainPeriods: gain, withRet }
}
