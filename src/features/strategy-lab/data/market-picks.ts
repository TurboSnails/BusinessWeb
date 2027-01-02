// 各组合部分的历史排名首项，附作者模拟配置和 L-146 / L-147 的研究对照。
import { RANKING, type RankEntry, type Slot } from './strategy-ranking'
import { gradeRank } from './grade'
import { PLAN_BY_SLOT } from './plan-use'
import usCombo from './multi-factor-combo-us.json'
import execution from './multi-factor-execution-cn.json'
import cnCombo from './multi-factor-combo-cn.json'

export interface ComboPoint { label: string; cagr: number; mdd: number }
export interface ComboResult {
  ledger: string
  asOf: string
  window: string[]
  benchmark: ComboPoint
  current: ComboPoint
  cands: (ComboPoint & { key: string; verdict: string })[]
  beatsCurrent: boolean
}

export interface MarketPick {
  slot: Slot
  /** 从 A / B 档按综合排名取第一项，含带减号的条目。 */
  top: RankEntry | null
  /** 作者模拟方案里这一部分的配置。 */
  mine: string
  combo: ComboResult | null
}

export const PICK_SLOTS: Slot[] = ['us', 'cn', 'hk', 'satellite']

/** 这一部分排在最前的一项：只在 A / B 里挑，先比字母，同字母不带减号的在前，再按排名表顺序 */
export function topFor(slot: Slot): RankEntry | null {
  const list = RANKING.filter(r => (r.tier === 'A' || r.tier === 'B') && r.slot.includes(slot))
  return [...list].sort((a, b) => gradeRank(a) - gradeRank(b))[0] ?? null
}

const MINE: Record<Slot, string> = {
  ...PLAN_BY_SLOT,
  all: '',
}

const COMBO: Partial<Record<Slot, ComboResult>> = { us: usCombo as ComboResult, cn: cnCombo as ComboResult }

export const MARKET_PICKS: MarketPick[] = PICK_SLOTS.map(slot => ({
  slot, top: topFor(slot), mine: MINE[slot], combo: COMBO[slot] ?? null,
}))

const pct = (x: number): string => `${x.toFixed(1)}%`.replace('-', '−')

/** 三维组合探索采用的历史对照与通过情况。 */
export function comboText(c: ComboResult): string {
  if (c.ledger === 'L-147') {
    const reference = execution.rows.find(r => r.key === 'R4')!
    const candidates = c.cands.map(x => {
      const row = execution.rows.find(r => r.key === x.key)!
      return `${x.label} ${pct(row.cagr)} / ${pct(row.mdd)}`
    }).join('，')
    const result = execution.rows.some(r => r.beatsCurrent) ? '有写法对规则④过线' : '两个写法对规则④均未过线'
    return `L-147 历史探索（次日收盘卖，计入再平衡成本）：${candidates}。研究对照为单独运行的规则④ ${pct(reference.cagr)} / ${pct(reference.mdd)}。${result}。`
  }
  const candidates = c.cands.map(x => `${x.label} ${pct(x.cagr)} / ${pct(x.mdd)}`).join('，')
  const result = c.beatsCurrent ? '有写法对 R2 过线' : '两个写法对 R2 均未过线'
  return `L-146 历史探索（${c.window[0].slice(0, 4)}–${c.window[1].slice(0, 4)}，按月末净值算回撤）：${candidates}。研究对照为单独运行的 R2 ${pct(c.current.cagr)} / ${pct(c.current.mdd)}，另比${c.benchmark.label} ${pct(c.benchmark.cagr)} / ${pct(c.benchmark.mdd)}。${result}。`
}
