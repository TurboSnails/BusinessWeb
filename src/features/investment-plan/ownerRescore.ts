// 现组合按 2026-12-06 目标的重算结果，方法同 L-142；数据由
// docs/research/owner-portfolio-rescore-2026-12-22/scripts/build_site.py 生成，页面只读，不手抄数字。
import type { ObjectiveData } from '../strategy-lab/data/objective-rescore'
import raw from './ownerRescore.json'

export type OwnerRescore = ObjectiveData['owner'] & {
  holdings: Record<string, number>
  cashUsd: number
  /** 所有持仓都有真实价格的共同窗口：太短，只给累计、不年化也不判定 */
  common: { start: string; end: string; days: number; portfolio: { total: number; mdd: number }; spy: { total: number; mdd: number }; status: 'insufficient' }
}

export const OWNER_RESCORE = raw as unknown as OwnerRescore

/** 重算用的股数和现在的持仓是否一致；不一致说明之后调过仓，数字要重算 */
export function rescoreMatches(lines: readonly { code: string; shares?: string }[], holdings: Record<string, number> = OWNER_RESCORE.holdings): boolean {
  return lines.length === Object.keys(holdings).length && lines.every(l => Number(l.shares) === holdings[l.code])
}
