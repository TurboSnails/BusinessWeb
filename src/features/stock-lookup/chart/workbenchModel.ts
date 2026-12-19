// 工作台的纯计算：按指标实例算出要画的线（只用已取到的 K 线，不发请求）、读数格式、副图高度。
import {
  availability, computeInstance, getIndicatorDef, linesOf,
  type IndicatorDef, type IndicatorInstance, type IndicatorLine, type KBar, type Series,
} from '../../chart-kernel'
import { fmtPrice, fmtVolume } from './time'

export interface PlannedLine extends IndicatorLine { data: Series }

export interface PlannedInstance {
  inst: IndicatorInstance
  def: IndicatorDef
  lines: PlannedLine[]
}

export interface ChartPlan {
  overlays: PlannedInstance[]
  panes: PlannedInstance[]
  /** 当前数据或周期下不能画的实例与原因（无成交量、VWAP 只用于分钟线） */
  skipped: { inst: IndicatorInstance; def: IndicatorDef; reason: string }[]
  /** 结构签名：线的集合变了才重建图表；只改参数（线不变）时只更新数据 */
  structure: string
}

export function buildPlan(
  bars: readonly KBar[],
  indicators: readonly IndicatorInstance[],
  opts: { intraday: boolean; dayKey?: (t: number) => string },
): ChartPlan {
  const overlays: PlannedInstance[] = []
  const panes: PlannedInstance[] = []
  const skipped: ChartPlan['skipped'] = []
  for (const inst of indicators) {
    const def = getIndicatorDef(inst.key)
    const ok = availability(inst, bars, { intraday: opts.intraday })
    if (!ok.ok) { skipped.push({ inst, def, reason: ok.reason }); continue }
    const out = computeInstance(inst, bars, { dayKey: opts.dayKey })
    const planned: PlannedInstance = {
      inst, def, lines: linesOf(inst).map(l => ({ ...l, data: out[l.id] ?? bars.map(() => null) })),
    }
    if (def.placement === 'overlay') overlays.push(planned)
    else panes.push(planned)
  }
  const sig = (p: PlannedInstance) => `${p.inst.key}:${p.lines.map(l => l.id).join('.')}`
  return {
    overlays, panes, skipped,
    structure: `${overlays.map(sig).join(',')}|${panes.map(sig).join(',')}`,
  }
}

/** 读数栏里一条线的值 */
export function fmtIndicatorValue(key: IndicatorInstance['key'], lineId: string, v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  if (key === 'vol' || key === 'obv') return fmtVolume(v)
  if (key === 'sma' || key === 'ema' || key === 'boll' || key === 'vwap') return fmtPrice(v)
  if (key === 'macd' || key === 'atr') return Math.abs(v) >= 100 ? v.toFixed(2) : v.toFixed(3)
  void lineId
  return v.toFixed(2)
}

/** 比较模式的百分比读数 */
export function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  const p = v * 100
  return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(2)}%`
}

/** 副图每个最少 64 px（design 第 5 节）；副图合计不超过 60% */
export const MIN_PANE_PX = 64

/**
 * 主图、副图的拉伸系数。ratio 为用户设定的副图合计占比；height 为图表实际高度（量不到时按比例分）。
 * 返回 [主图, 副图1, 副图2, …]。
 */
export function paneStretch(paneCount: number, ratio: number, height: number): number[] {
  if (paneCount <= 0) return [1]
  let sub = Math.max(0.12, ratio)
  if (height > 0) sub = Math.max(sub, (MIN_PANE_PX * paneCount) / height)
  sub = Math.min(0.6, sub)
  const each = sub / paneCount
  return [Math.max(0.4, 1 - sub), ...Array.from({ length: paneCount }, () => each)]
}
