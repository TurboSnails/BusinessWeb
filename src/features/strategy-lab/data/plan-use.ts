// 研究库每一项在作者最终方案（ownerPlan.ts，L-157）里的位置。档位只说历史回测，不等于要买；这里写清进没进方案。
// 比例从 OWNER_PLAN 读，不手抄；没列出的一律是「不在方案里」。
import { OWNER_PLAN } from '../../investment-plan/ownerPlan'

export interface PlanUse { inPlan: boolean; text: string }

const pct = (id: string): string => {
  const part = OWNER_PLAN.find(p => p.id === id)
  if (!part) throw new Error(`最终方案里找不到 ${id}`)
  return `${part.pct}%`
}

const USE: Record<string, PlanUse> = {
  l078: { inPlan: true, text: `按月调整的部分，占 ${pct('us-refill')}；另有 ${pct('us-hold')} 一直持有标普 500。` },
  v22: { inPlan: true, text: '只用来定按月调整那部分的股票比例，不单独下单。' },
  l093: { inPlan: true, text: `规则②，占 ${pct('cbond')}。` },
  l152: { inPlan: true, text: `拆成两块：红利低波 ETF 一直持有 ${pct('cn-lowvol')}，规则④ ${pct('cn-broad')}，每年恢复一次比例。` },
  l004: { inPlan: true, text: `规则④，占 ${pct('cn-broad')}。` },
  l098: { inPlan: false, text: '模拟方案未配港股。已有港股配置需求时，可比较基金的跟踪差距、费用和行业集中度。' },
  sellmay: { inPlan: false, text: '2020 年起比一直持有少赚，好处主要来自两次大跌。' },
}

/** 进了方案的几条，按占比从大到小（就是上表的书写顺序） */
export const IN_PLAN: string[] = Object.keys(USE).filter(id => USE[id].inPlan)

export const planUse = (rankId: string): PlanUse => USE[rankId] ?? { inPlan: false, text: '' }

/** 「在最终方案里（模拟）：…」或「不在最终方案里（模拟）。…」 */
export function planUseText(rankId: string): string {
  const u = planUse(rankId)
  return u.inPlan ? `在最终方案里（模拟）：${u.text}` : `不在最终方案里（模拟）。${u.text}`
}

/** 总览「各市场历史回测排名第一」每一部分现在用什么 */
export const PLAN_BY_SLOT = {
  us: `标普 500 一直持有 ${pct('us-hold')}，按月调整 ${pct('us-refill')}（股票比例由规则①定）`,
  cn: `红利低波 ETF 一直持有 ${pct('cn-lowvol')}，规则④ ${pct('cn-broad')}`,
  hk: '没有配置',
  satellite: `规则②可转债双低 ${pct('cbond')}`,
} as const
