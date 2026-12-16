// 研究库总览「各市场首选」（2026-12-16 用户要求）：每个组合部分挑 A / B 里排最前的一项（先比字母，同字母不带减号的在前，再按排名表顺序），
// 并列出作者在用的规则和三维组合回测（L-146 美股 / L-147 A 股）的结论。
// 首选由 strategy-ranking.ts 自动算出，不手写；组合回测数字读 export_ui.py 导出的 JSON，不手抄。
import { RANKING, type RankEntry, type Slot } from './strategy-ranking'
import { gradeRank } from './grade'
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
  /** 档位最高的一项；这一部分没有可用研究时为 null */
  top: RankEntry | null
  /** 作者在用的规则（「我的策略」四条，2026-12-07 定） */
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
  us: '规则 ①（v2.2 定股票比例，B−）+ ③（谷底回补 + 管理期货补位，就是上面这项）',
  cn: '规则 ④（宽基 ETF「择时 + 只认金叉」；原研究只报各指数中位数，没法按新标准打分，在 C 档）',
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
  if (c.ledger === 'L-147') {
    const current = execution.rows.find(r => r.key === 'R4')!
    const candidate = execution.rows.find(r => r.key === best.key)!
    const result = execution.rows.some(r => r.beatsCurrent) ? '有写法对④过线' : '两个写法对④均不过线'
    return `三维组合回测（L-147 执行对照，次日收盘卖，计入再平衡成本）：${best.label} ${pct(candidate.cagr)} / ${pct(candidate.mdd)}，规则④ ${pct(current.cagr)} / ${pct(current.mdd)}，${result}。`
  }
  return `三维组合回测（${c.ledger}，${c.window[0].slice(0, 4)}–${c.window[1].slice(0, 4)}）：${best.label} ${pct(best.cagr)} / ${pct(best.mdd)}，`
    + `现行 ${pct(c.current.cagr)} / ${pct(c.current.mdd)}，${c.benchmark.label} ${pct(c.benchmark.cagr)} / ${pct(c.benchmark.mdd)}——${verdict}，现行不改。`
}
