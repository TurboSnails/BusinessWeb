// 轮动视图测试夹具（符合 types.ts）。
import { summary, timingTrack } from '../fixtures'
import type { BarSeries, RotationPeriod, StrategyTrack } from '../types'

const month = (i: number): string => { const m = i % 12; return `${2020 + Math.floor(i / 12)}-${String(m + 1).padStart(2, '0')}` }
const dayOf = (i: number): string => new Date(Date.UTC(2020, 0, 1) + i * 30 * 86400000).toISOString().slice(0, 10)

/** 转债式：每期 20 只、名单每期不同，日期到日 */
export function cellPeriods(n = 30): RotationPeriod[] {
  return Array.from({ length: n }, (_, i) => ({
    decided: dayOf(i), from: dayOf(i + 1), to: i === n - 1 ? null : dayOf(i + 2),
    picks: Array.from({ length: 20 }, (_, k) => ({ code: `1${String(i * 3 + k).padStart(5, '0')}`, name: `转债${i}-${k}`, weight: 0.05, ret: (k - 10) / 100, why: `第${k + 1}名；双低${100 + k}` })),
    ret: i % 3 === 0 ? -0.02 : 0.01 * (i % 5), benchRet: 0.005, turnover: 0.6 + i / 100,
  }))
}

/** 风格轮动式：10 条腿，月度（'YYYY-MM'），同月起止 */
export function lanePeriods(n = 40): RotationPeriod[] {
  const legs = ['V+', 'V-', 'M+', 'M-', 'P+', 'P-', 'I+', 'I-', 'S+', 'S-']
  return Array.from({ length: n }, (_, i) => ({
    decided: month(i), from: month(i + 1), to: month(i + 1),
    picks: [0, 1, 2, 3, 4].map(pair => { const leg = legs[pair * 2 + ((i + pair) % 3 === 0 ? 1 : 0)]; return { code: leg, name: `腿${leg}`, weight: 0.2, ret: 0.01 - (i % 4) / 100, why: `近 12 月差 ${i}` } }),
    ret: 0.004 * (i % 7) - 0.01, benchRet: 0.002, turnover: 0.3,
  }))
}

export const cnyBars = (n = 400): BarSeries => ({
  seriesId: 'cb-index', code: '000832', name: '中证转债指数 000832', currency: 'CNY', adjust: 'none', freq: 'D', shape: 'close',
  bars: Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2020, 0, 1) + i * 3 * 86400000).toISOString().slice(0, 10), 100 + i * 0.2 + Math.sin(i / 7) * 3] as [string, number]),
  source: '夹具',
})

const base = (over: Partial<StrategyTrack>): StrategyTrack => timingTrack({
  entryId: 'fx-rot', view: 'rotation', segments: [{ kind: 'research', from: '2020-01-01', to: '2030-12-31', label: '原研究' }], trades: undefined, positions: undefined, overlays: undefined, ...over,
})

export const cellsTrack = (): StrategyTrack => base({
  entryId: 'fx-cells', periods: cellPeriods(),
  series: [{ seriesId: 'cb-index', code: '000832', name: '中证转债指数 000832', role: 'benchmark' }],
  summary: summary({ benchmark: { label: '中证转债指数', cagr: 0.05, mdd: -0.2 }, ruleText: '每月取双低最低的 20 只转债等权持有。', tradeCount: null, winCount: null }),
})
export const lanesTrack = (): StrategyTrack => base({
  entryId: 'fx-lanes', periods: lanePeriods(), series: [],
  summary: summary({ benchmark: { label: 'B0 十腿等权', cagr: 0.05, mdd: -0.5 }, tradeCount: null, winCount: null }),
})
/** 前推只有读数：没有净值，cagr/mdd 为 null */
export const readingsRotationTrack = (): StrategyTrack => base({
  entryId: 'fx-rot-fwd', periods: cellPeriods(1).map(p => ({ ...p, from: '2026-12-01', decided: '2026-11-30', to: null })), series: [], nav: undefined,
  summary: summary({ strategy: { cagr: null, mdd: null }, benchmark: { label: '中证转债指数', cagr: null, mdd: null }, currentAsOf: '2026-12-18', tradeCount: null, winCount: null }),
  segments: [{ kind: 'forward', from: '2026-12-01', to: null, label: '前推' }],
  reconcile: { mode: 'readings-only', ref: 'fx', expected: { cagr: null, mdd: null, firstDay: '2026-12-01', lastDay: '2026-12-18' }, recomputed: { cagr: null, mdd: null, firstDay: '2026-12-01', lastDay: '2026-12-18' }, tol: 0.0005, checks: [{ name: '读数条数', ok: true }], basis: 'readings' },
})
