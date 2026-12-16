// 研究库总览「各市场首选」（2026-12-16 用户要求）：每个组合部分挑综合排名里档位最高的一项（同档取排名表里靠前的），
// 并列出作者在用的规则和三维组合回测（L-146 美股 / L-147 A 股）的结论。
// 首选由 strategy-ranking.ts 自动算出，不手写；组合回测数字读 export_ui.py 导出的 JSON，不手抄。
import { RANKING, type RankEntry, type Slot, type Tier } from './strategy-ranking'
import usCombo from './multi-factor-combo-us.json'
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
  /** 档位最高的一项；这一部分没有可用研究时为 null */
  top: RankEntry | null
  /** 作者在用的规则（「我的策略」四条，2026-12-07 定） */
  mine: string
  combo: ComboResult | null
}

export const PICK_SLOTS: Slot[] = ['us', 'cn', 'hk', 'satellite']

const TIER_ORDER: Tier[] = ['A', 'B', 'C', 'D']

/** 这一部分档位最高的一项（只在 A / B 里挑；同档按排名表顺序） */
export function topFor(slot: Slot): RankEntry | null {
  for (const t of TIER_ORDER.slice(0, 2)) {
    const hit = RANKING.find(r => r.tier === t && r.slot.includes(slot))
    if (hit) return hit
  }
  return null
}

const MINE: Record<Slot, string> = {
  us: '规则 ①（v2.2 定股票比例）+ ③（谷底回补 + 管理期货补位，就是上面这项）',
  cn: '规则 ④（宽基 ETF「择时 + 只认金叉」）',
  hk: '没有在用（2026-12-07 选规则时换成了 ③）',
  satellite: '规则 ②（可转债双低，总资金 5%–10%）',
  all: '',
}

const COMBO: Partial<Record<Slot, ComboResult>> = { us: usCombo as ComboResult, cn: cnCombo as ComboResult }

export const MARKET_PICKS: MarketPick[] = PICK_SLOTS.map(slot => ({
  slot, top: topFor(slot), mine: MINE[slot], combo: COMBO[slot] ?? null,
}))

const pct = (x: number): string => `${x.toFixed(1)}%`.replace('-', '−')

/** 组合回测一句话：候选、现行、基准的年化 / 回撤，和结论 */
export function comboText(c: ComboResult): string {
  const best = [...c.cands].sort((a, b) => b.cagr - a.cagr)[0]
  const verdict = c.beatsCurrent ? '有写法比现行更好' : '两个写法都没有比现行更好'
  return `三维组合回测（${c.ledger}，${c.window[0].slice(0, 4)}–${c.window[1].slice(0, 4)}）：${best.label} ${pct(best.cagr)} / ${pct(best.mdd)}，`
    + `现行 ${pct(c.current.cagr)} / ${pct(c.current.mdd)}，${c.benchmark.label} ${pct(c.benchmark.cagr)} / ${pct(c.benchmark.mdd)}——${verdict}，现行不改。`
}
