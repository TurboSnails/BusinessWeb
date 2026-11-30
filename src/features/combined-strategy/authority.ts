// 一个权威状态机（TODO 5.2，2026-12-01）：美股仓位只有一个结论——综合策略（= 宏观攻守 v2.2 的最终档位，说明书现行版）。
// 站内其他页面的攻守读数一律是诊断：这里把它们统一换算成「偏攻 / 中性 / 偏守」，和主结论比，标出一致或分歧。
// 只做展示与对账，不改任何信号逻辑或阈值；分歧时照档位执行，月中不动。
import type { TierId } from '../macro-posture/composite/types'
import { SPX_TREND, type TrendDefinition } from '../macro/indicatorRegistry'
import type { Stage } from '../macro/stages'
import { tierLabel } from './labels'

export type Side = 'offense' | 'neutral' | 'defense'
export type Agreement = 'agree' | 'disagree' | 'included' | 'other-question' | 'na'

export interface DiagnosticRow {
  id: 'ten-month' | 'two-hundred-day' | 'radar' | 'market-cycle' | 'risk-stage'
  /** 读数名，如「市场雷达综合档」 */
  name: string
  /** 在哪个页面 */
  where: string
  href: string
  /** 现在读到什么 */
  reading: string
  /** 读数日期（可读文字） */
  asOf: string | null
  side: Side | null
  agreement: Agreement
  /** 页面上的标签：一致 / 分歧 / 已计入主结论 / 不同问题 / 暂无读数 */
  label: string
  /** 为什么不进入仓位、分歧时怎么办 */
  note: string
  trend?: TrendDefinition['id']
}

const SIDE_TEXT: Record<Side, string> = { offense: '偏攻', neutral: '中性', defense: '偏守' }

export function sideOfTier(tier: TierId | null | undefined): Side | null {
  if (!tier) return null
  if (tier === 'offense' || tier === 'lean-offense') return 'offense'
  if (tier === 'defense' || tier === 'lean-defense') return 'defense'
  return 'neutral'
}

export function sideText(side: Side | null): string {
  return side ? SIDE_TEXT[side] : '暂无'
}

/** 诊断与主结论同侧为一致，否则为分歧；任一侧缺读数为「暂无读数」 */
export function compareSides(primary: Side | null, diagnostic: Side | null): { agreement: Agreement; label: string } {
  if (!primary || !diagnostic) return { agreement: 'na', label: '暂无读数' }
  if (primary === diagnostic) return { agreement: 'agree', label: '一致' }
  return { agreement: 'disagree', label: `分歧：本项${SIDE_TEXT[diagnostic]}，主结论${SIDE_TEXT[primary]}` }
}

/** 十个月均线：主结论的一部分（战术修正层），只标「已计入」，并说明现在是否触发 */
export function tenMonthRow(tactical: { below: boolean | null; display: string; mtd?: { display: string; below: boolean } } | null | undefined): DiagnosticRow {
  const def = SPX_TREND['ten-month']
  const below = tactical?.below ?? null
  const side: Side | null = below == null ? null : below ? 'defense' : 'offense'
  const reading = tactical
    ? [tactical.display, tactical.mtd?.display].filter(Boolean).join(' ')
    : '读数暂缺。'
  return {
    id: 'ten-month', trend: 'ten-month',
    name: `标普${def.name}`, where: '综合策略 / 宏观攻守', href: '/invest/macro-posture',
    reading, asOf: null, side,
    agreement: tactical ? 'included' : 'na',
    label: tactical ? '已计入主结论' : '暂无读数',
    note: `${def.rule}这是三种趋势定义里唯一进入仓位的一种。`,
  }
}

/** 200 日线：宏观攻守外圈「标普日线与 200 日均线」（宏观大师短线档位用同一定义） */
export function twoHundredDayRow(outer: { status: string; value?: string; observedOn?: string } | null | undefined, primary: Side | null): DiagnosticRow {
  const def = SPX_TREND['two-hundred-day']
  const side: Side | null = !outer || outer.status === 'na' ? null : outer.status === 'warn' ? 'defense' : 'offense'
  const cmp = compareSides(primary, side)
  return {
    id: 'two-hundred-day', trend: 'two-hundred-day',
    name: `标普${def.name}`, where: '宏观大师 · 短线档位；宏观攻守外圈预警', href: '/invest/macro-masters',
    reading: outer?.value ? `${outer.value}（${side === 'defense' ? '在均线下方' : '不低于均线'}）` : '读数暂缺。',
    asOf: outer?.observedOn ?? null,
    side, ...cmp,
    note: `${def.rule}只作诊断：${def.evidence}`,
  }
}

/** 市场雷达综合档：五个维度等权，套宏观攻守的分档线 */
export function radarRow(radarTier: TierId | null | undefined, primary: Side | null): DiagnosticRow {
  const side = sideOfTier(radarTier)
  const cmp = compareSides(primary, side)
  return {
    id: 'radar',
    name: '市场雷达综合档', where: '市场雷达', href: '/invest/market-radar',
    reading: radarTier ? tierLabel(radarTier) : '读数暂缺。',
    asOf: null, side, ...cmp,
    note: '雷达单独定仓位或并入宏观攻守的写法都没通过检验（L-008、L-009、L-022）；综合策略只用其中估值与拥挤度决定「做法」，不改仓位。',
  }
}

const CYCLE_SIDE: Record<string, Side | null> = {
  趋势防守: 'defense', 顶部风险候选: 'defense',
  右侧修复候选: 'offense', 趋势持有观察: 'offense', 底部候选: 'offense',
  震荡观察: 'neutral', 信号分歧: 'neutral', 等待证据: null,
}

/** 牛熊周期面板（标普 500）：周报里的状态；技术维度用 20 周线 */
export function marketCycleRow(record: { state: string | null; weekEnding: string | null } | null, primary: Side | null): DiagnosticRow {
  const def = SPX_TREND['twenty-week']
  const side = record?.state ? CYCLE_SIDE[record.state] ?? null : null
  const cmp = compareSides(primary, side)
  return {
    id: 'market-cycle', trend: 'twenty-week',
    name: '牛熊周期面板（标普 500）', where: '宏观温度 · 牛熊周期', href: '/monitor?tab=market-cycle&market=spx',
    reading: record?.state ?? '读数暂缺。',
    asOf: record?.weekEnding ?? null,
    side, ...cmp,
    note: `技术维度用${def.name}：${def.rule}${def.evidence}`,
  }
}

/** 风险预算阶段：管主动额度与备用金，不管美股总仓位；防御及以上与进攻侧档位方向相反时标分歧 */
export function riskStageRow(stage: Stage | null | undefined, primary: Side | null): DiagnosticRow {
  const base = {
    id: 'risk-stage' as const,
    name: '风险预算阶段（阶段灯）', where: '宏观温度 · 方法', href: '/monitor?tab=method',
    asOf: null,
    note: '萨姆规则、初请、高收益债利差、VIX、回撤、区域银行 6 项信号计分；回答主动额度与备用金怎么用，不回答美股总仓位。',
  }
  if (!stage) return { ...base, reading: '读数暂缺。', side: null, agreement: 'na', label: '暂无读数' }
  const side: Side = stage.level >= 2 ? 'defense' : 'neutral'
  if (side === 'defense' && primary === 'offense') {
    return { ...base, reading: stage.name, side, agreement: 'disagree', label: `分歧：阶段${stage.name}，主结论偏攻` }
  }
  return { ...base, reading: stage.name, side, agreement: 'other-question', label: '不同问题' }
}

export function disagreements(rows: DiagnosticRow[]): DiagnosticRow[] {
  return rows.filter(row => row.agreement === 'disagree')
}

/** 一句话：主结论 + 有几项诊断分歧 */
export function reconcileSummary(primaryTier: TierId | null | undefined, rows: DiagnosticRow[]): string {
  const primary = tierLabel(primaryTier)
  const split = disagreements(rows)
  if (!split.length) return `仓位只按综合策略：${primary}。下面的诊断读数目前没有和它相反的。`
  return `仓位只按综合策略：${primary}。${split.length} 项诊断和它不一致（${split.map(row => row.name).join('、')}）——照档位执行，月中不动；它们回答的问题或口径不同，见每行说明。`
}
