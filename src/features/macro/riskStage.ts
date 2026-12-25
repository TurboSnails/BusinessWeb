// 「要不要新买个股」的预警：市场快览、宏观温度和每日决策共用同一个判断和同一句话。完整规则在 stages.ts。
import { stageFromSnapshot, type MacroSnapshot } from './indicators'
import { checkQuality } from './quality'

/** 每个阶段一句结论、一句做什么 */
export const STAGE_PLAIN = [
  { title: '没有出事的苗头', action: '照平时的规则做，不用为它动。' },
  { title: '美国市场出现预警，先暂停新买个股', action: '已经拿着的不用因此卖。' },
  { title: '出事的苗头不少', action: '不再加个股。该卖的，按买入前写好的条件卖。' },
  { title: '已经在出事', action: '留着生活用的钱别动。指数按写好的规则分批买，别一次买满。' },
] as const

export function riskAssessment(snap: MacroSnapshot) {
  const reading = stageFromSnapshot(snap)
  const { us, stageAffected } = checkQuality(snap, null)
  return { ...reading, us, valid: !!reading.stage && !stageAffected.length }
}
