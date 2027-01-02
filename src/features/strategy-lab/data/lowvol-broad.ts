// L-152 红利低波＋四宽基择时深入研究（2026-12-16，探索）：数字全部读 results.json，不手抄。
// 同时按新目标给出一条复算候选（L-152 base），供综合排名与总览分档使用；不计入 L-142 的 103 个候选。
import raw from '../../../../docs/research/lowvol-broad-2026-12-16/corrected.json'
import type { ObjCandidate } from './objective-rescore'

export interface LbCmp { dR: number; dD: number; passed: boolean }
export interface LbRow { ann: number; dd: number; vs: Record<string, LbCmp> }
export interface LbCase { start: string; end: string; cost: number; role: 'main' | 'start' | 'diag'; rows: Record<string, LbRow> }
interface LbScreen { vsBase: boolean; vsRefs: boolean; rolling: boolean; exStrong: boolean; qualified: boolean }

export const LB = raw as unknown as {
  end: string
  reproduce: { ann: number; dd: number }
  cases: LbCase[]
  rolling: Record<string, { windows: number; passes: Record<string, Record<string, number>> }>
  exStrong: { cut: string[]; days: number; rows: Record<string, LbRow> }
  years: Record<string, Record<string, number>>
  diagnostics: { baseAvgExposure: number; corrLvTiming: number; lvCash: { ann: number; dd: number }; baseVsLvCash: LbCmp }
  current: { asOf: string; bull: boolean; lvWeight: number; positions: Record<string, number> }
  screen: Record<string, LbScreen>
  qualified: string[]
}

export const LB_NAMES: Record<string, string> = {
  hold: '持有四宽基', timing: '规则④', lv: '单持 512890', lvHold: '512890 与四宽基持有各半',
  base: '原方案：512890 与规则④各半', w33: '红利 1/3', w67: '红利 2/3', yearly: '每年恢复各半',
  yearCash: '每年恢复各半＋空仓计息', band: '偏离 10 点才恢复', cash15: '空仓资金年化 1.5%', idleLv: '空仓改持 512890',
}
export const LB_VARIANTS = ['w33', 'w67', 'yearly', 'band', 'cash15', 'idleLv'] as const

export function lbCase(year: number, cost = 0.001): LbCase {
  const c = LB.cases.find(x => x.start.startsWith(String(year)) && x.cost === cost)
  if (!c) throw new Error(`L-152: 没有 ${year} 年起、成本 ${cost} 的窗口`)
  return c
}

export const LB_ROLLING = LB.rolling['0.001']

const main = lbCase(2020)
const r2 = (n: number): number => Math.round(n * 100) / 100
const base = main.rows.base
const vsHold = base.vs.hold
const vsTiming = base.vs.timing

export const LOWVOL_CANDIDATE: ObjCandidate = {
  study: 'L-152',
  key: 'base',
  label: '512890 与四宽基规则④各半（起点等分，不再平衡）',
  market: 'A 股',
  window: [main.start, main.end],
  cagr: r2(base.ann),
  mdd: r2(base.dd),
  hold: { label: LB_NAMES.hold, cagr: r2(main.rows.hold.ann), mdd: r2(main.rows.hold.dd) },
  dR: r2(vsHold.dR),
  dD: r2(vsHold.dD),
  status: vsHold.passed ? 'pass' : vsHold.dR > vsHold.dD ? 'guard' : 'fail',
  comparison: { kind: 'rule', label: LB_NAMES.timing, cagr: r2(main.rows.timing.ann), mdd: r2(main.rows.timing.dd), dR: r2(vsTiming.dR), dD: r2(vsTiming.dD), pass: vsTiming.passed },
  verdict: '探索，不判等级（L-152）',
}

/** 剔除红利强势期后，原方案对规则④的年化差（负数表示落后） */
export const LB_EX_STRONG_VS_TIMING = LB.exStrong.rows.base.vs.timing

/** 数据末日四只宽基规则④的持仓：按原方案净值计算漂移后的权重 */
export function currentText(): string {
  const pos = Object.entries(LB.current.positions)
  const held = pos.filter(([, p]) => p > 0).map(([c]) => c)
  const state = held.length === 0 ? `四只宽基的规则④全部空仓，2020 年起的原方案持有 512890 占 ${(LB.current.lvWeight * 100).toFixed(2)}%，现金占 ${((1 - LB.current.lvWeight) * 100).toFixed(2)}%`
    : held.length === pos.length ? '四只宽基的规则④全部持仓'
    : `规则④持有 ${held.join('、')}，其余空仓`
  return `截至 ${LB.current.asOf}，${state}。`
}
