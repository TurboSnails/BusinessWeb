// 分档规则（2026-12-16 作者定）：字母看回测、减号看证据。
// 字母只看「按新目标对一直持有」的复算读数（objective-rescore.json，L-142）：
//   A 过线且年化不低于持有；B 过线但年化比持有低（最多 1 个百分点）；C 原研究没法按这个标准打分；D 不过线或被护栏挡。
//   已知有毛病（事后挑池、近期失效、要借钱、原研究不通过又没按新目标建前推）直接 D，不看回测（hardD）；hardD 优先于回测字母。
// 减号「−」：只加在 A / B 上，表示「回测好，但证据不足」——反证优先，其次看独立确认与 DSR。
// 排名表里每行仍手写 tier（字母），测试核对它与这里算出的一致；减号不手写，一律由 evidence 算出。
import { findCandidate } from './objective-rescore'
import type { RankEntry, Tier } from './strategy-ranking'

export const DSR_BAR = 0.5

export interface Backtest { dR: number; dD: number; status: 'pass' | 'guard' | 'fail'; source: string }

/** 这一行用来定字母的回测读数；没法打分返回 null */
export function backtestOf(r: RankEntry): Backtest | null {
  if (!r.objRef) return null
  const c = findCandidate(r.objRef.study, r.objRef.key)
  return { dR: c.dR, dD: c.dD, status: c.status, source: `${c.study} ${c.key}` }
}

/** 按回测算出的字母（hardD 优先） */
export function letterOf(r: RankEntry): Tier {
  if (r.tier === 'base') return 'base'
  if (r.hardD) return 'D'
  const b = backtestOf(r)
  if (!b) return 'C'
  if (b.status !== 'pass') return 'D'
  return b.dR >= 0 ? 'A' : 'B'
}

/** 是否带减号：A / B 档里，先查反证，再看独立确认与 DSR */
export function hasMinus(r: RankEntry): boolean {
  if (r.tier !== 'A' && r.tier !== 'B') return false
  const e = r.evidence
  if (!e || !r.objRef || e.candidate !== `${r.objRef.study}/${r.objRef.key}`) return true
  if (e.conflict) return true
  if (typeof e.confirmed === 'string' && e.confirmed.trim()) return false
  return e.dsr == null || !Number.isFinite(e.dsr) || e.dsr < DSR_BAR || e.dsr > 1
}

/** 页面上显示的档位：A、A−、B− …；基准写「基准」 */
export function gradeLabel(r: RankEntry): string {
  if (r.tier === 'base') return '基准'
  return `${r.tier}${hasMinus(r) ? '−' : ''}`
}

/** 减号后面那句：缺什么、什么时候能补上 */
export function gapText(r: RankEntry): string | null {
  if (!hasMinus(r)) return null
  if (r.objRef && r.evidence?.candidate !== `${r.objRef.study}/${r.objRef.key}`) return '缺少该候选的同口径证据'
  return r.evidence?.conflict ?? r.evidence?.gap ?? '缺少证据'
}

/** 同一部分里谁更靠前：先比字母，同字母不带减号的在前，再按排名表顺序 */
export function gradeRank(r: RankEntry): number {
  const order: Tier[] = ['A', 'B', 'C', 'D', 'base']
  return order.indexOf(r.tier) * 2 + (hasMinus(r) ? 1 : 0)
}
