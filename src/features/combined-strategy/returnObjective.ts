// 按收益目标（美股 × 1.3）：页面数据由 scripts/export-return-objective.mjs 从
// docs/research/return-objective-2026-11-28/results.json 导出，前端只做格式化，不重算。
import raw from '../../data/return-objective.json'
import type { TierId } from '../macro-posture/composite/types'
import type { CombinedStrategyFile } from './types'

export type ReturnObjectiveRow = {
  id: 'M13' | 'v22' | 'buyhold'
  label: string
  full: { cagr: number; maxDd: number; sharpe: number; avgExposure: number }
  early: { cagr: number; maxDd: number }
  late: { cagr: number; maxDd: number }
}

export type ReturnObjectiveCnRow = {
  id: string
  study: string
  rule: string
  window: string
  ann: number
  maxDd: number
  benchAnn: number
  benchMaxDd: number
  meets: boolean
  verdict: string
}

export type ReturnObjectiveData = {
  study: string
  /** A 股（不加杠杆）：已有研究在已看过窗口上的摘录，只作描述 */
  cn?: { rows: ReturnObjectiveCnRow[]; indexCounts: { l056: { n: number; meets: number }; l004: { n: number; meets: number } } } | null
  source: { path: string; sha256: string }
  macroGeneratedAt: string
  ruleVersion: string
  range: { from: string; to: string; months: number }
  multiplier: number
  cap: number
  spreadMain: number
  spreadHigh: number
  mapping: { tier: TierId; label: string; v22: number; m13: number }[]
  rows: ReturnObjectiveRow[]
  facts: {
    excessFull: number
    excessEarly: number
    excessLate: number
    tFull: number
    leveredShare: number
    financingCostPerYear: number
    spreadHighExcess: number
    dailyExcess: number
    dailyCostExcess: number
    crash2020DailyDd: number
    crash2020BuyholdDailyDd: number
  }
}

export const RETURN_OBJECTIVE = raw as ReturnObjectiveData

export const RETURN_OBJECTIVE_TITLE = '按收益目标（美股 × 1.3）：不采用，留作对照'

/** 用户决定（2026-11-29）：默认不借钱；只有能确定是股市底部时才考虑加仓，最多 1.3 倍；判断不了就不加 */
export const NO_LEVERAGE_DECISION =
  '你的决定（2026-11-29）：默认不借钱。只有能确定是股市底部时才考虑加仓，最多到 1.3 倍；判断不了就不加。目前没有通过检验的底部信号（深跌后加杠杆 L-049、金银比 + 波动双高 L-060 都不通过），所以现在不加。'

/** 现在应持有的档位：读数与月底官方档不同时先按官方档持有 */
export function holdTier(current: CombinedStrategyFile['current']): { tier: TierId | null; pending: TierId | null } {
  const cur = current.macroTier ?? null
  const off = current.official?.tier ?? null
  if (off && cur && off !== cur) return { tier: off, pending: cur }
  return { tier: cur ?? off, pending: null }
}

/** 当月档位 → 按收益目标的仓位（美股资金的倍数）；档位缺失返回 null */
export function m13Share(tier: TierId | null | undefined, data: ReturnObjectiveData = RETURN_OBJECTIVE): number | null {
  if (!tier) return null
  return data.mapping.find(row => row.tier === tier)?.m13 ?? null
}

/** 1.105 → 「110.5%」，0.91 → 「91%」 */
export function shareText(share: number): string {
  return `${(Math.round(share * 1000) / 10).toFixed(1).replace(/\.0$/, '')}%`
}

/** 年化差（小数）→ 「0.55 个百分点」 */
function pp(diff: number, digits = 2): string {
  return `${Math.abs(diff * 100).toFixed(digits)} 个百分点`
}

/** 回撤深度之比 → 「约减半」「浅约三成」 */
function shallowerText(rule: number, hold: number): string {
  const ratio = rule / hold
  if (ratio >= 0.4 && ratio <= 0.6) return '约减半'
  const tenths = Math.round((1 - ratio) * 10)
  return `浅约${'〇一二三四五六七八九十'[tenths]}成`
}

function pct1(x: number): string {
  return `${x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`
}

/** 白话限制条目：数字全部来自导出数据 */
export function returnObjectiveLimits(data: ReturnObjectiveData = RETURN_OBJECTIVE): string[] {
  const { facts, rows, spreadMain, spreadHigh } = data
  const m13 = rows.find(r => r.id === 'M13')!
  const hold = rows.find(r => r.id === 'buyhold')!
  const spreadMainPct = `${(spreadMain * 100).toFixed(1)}%`
  const spreadHighPct = `${(spreadHigh * 100).toFixed(0)}%`
  return [
    `年化只比一直持有标普高约 ${pp(facts.excessFull)}，统计上不显著；而且全部来自 2000 年以后（高 ${pp(facts.excessLate)}），1973–1999 年反而低 ${pp(facts.excessEarly)}。`,
    `回撤更浅在各段都成立：全期最大回撤 ${pct1(m13.full.maxDd)}，一直持有 ${pct1(hold.full.maxDd)}，${shallowerText(m13.full.maxDd, hold.full.maxDd)}；2000 年以后 ${pct1(m13.late.maxDd)} 对 ${pct1(hold.late.maxDd)}，${shallowerText(m13.late.maxDd, hold.late.maxDd)}；1973–1999 年 ${pct1(m13.early.maxDd)} 对 ${pct1(hold.early.maxDd)}，${shallowerText(m13.early.maxDd, hold.early.maxDd)}。`,
    `融资利率更高或按日执行时，优势继续缩小到基本消失：借款利率提高到无风险利率 + ${spreadHighPct}，年化只高约 ${pp(facts.spreadHighExcess)}；按每天收盘执行并计交易成本，只高约 ${pp(facts.dailyCostExcess)}。`,
    `像 2020 年那样的突然暴跌，如果之前正处在进攻或偏进攻档，会带着 1.1–1.3 倍仓位全额吃到下跌：按每天收盘算，2020 年最深跌 ${pct1(facts.crash2020DailyDd)}，和一直持有（${pct1(facts.crash2020BuyholdDailyDd)}）几乎一样深。`,
    `需要能融资的保证金账户；回测按无风险利率 + ${spreadMainPct} 计借款成本，零售券商的融资利率通常更高。没有计税，也看不到月内追加保证金。`,
    '这是同一批已经反复用过的 1973 年以来的数据上的描述，不是独立检验；映射也是在目标改变之后才定的。真正能检验的只有今后的前推记录。',
    'A 股不加杠杆，按这版目标（年化高于大盘且回撤更浅）没有可采用的方案。',
  ]
}
