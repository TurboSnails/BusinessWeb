// 美股上限对照（说明书 v1.3.4 第二章）：现行规则 v2.2 乘不同上限，与一直持有标普比。
// 口径：1973–2026，次月第 3 个交易日收盘成交，按日净值。数字全部从研究结果读取，不手抄：
//   各上限：docs/research/vol-target-confirm-2026-11-25/cap-table.json、cap-intervals.json
//   持有标普与最深回撤日期：docs/research/month-end-close-2026-11-25/results.json（E1 主口径）
// 2026-12-06 目标：相对持有标普，年化多出的百分点要大于最大回撤加深的百分点（回撤变浅记负），
// 并且年化最多比持有标普少 1 个百分点；不设回撤上限，但要报告 2008 级别危机里的最深回撤。
import capTable from '../../../../docs/research/vol-target-confirm-2026-11-25/cap-table.json'
import capIntervals from '../../../../docs/research/vol-target-confirm-2026-11-25/cap-intervals.json'
import monthEnd from '../../../../docs/research/month-end-close-2026-11-25/results.json'

/** 护栏：年化最多比基准少这么多个百分点 */
export const CAGR_GUARD_PP = 1

export const CAP_KEYS = ['1', '0.8', '0.7', '0.6'] as const
export type CapKey = (typeof CAP_KEYS)[number]

export interface CapRow {
  /** 上限，百分数（100 / 80 / 70 / 60） */
  cap: number
  cagr: number
  /** 按日最大回撤，负数 */
  maxDd: number
  /** 分块自助法较差 5% 情形的最大回撤，负数 */
  worse5: number
  /** 年化减持有标普，百分点 */
  dCagrPp: number
  /** 回撤加深的百分点（按回撤幅度算，变浅为负） */
  dDdPp: number
  /** 年化多出的大于回撤加深的 */
  beatsDd: boolean
  /** 年化最多少 1 个百分点 */
  guardOk: boolean
}

export const SPX_HOLD = {
  cagr: monthEnd.table.E1.buyhold.cagr,
  maxDd: monthEnd.e1DailyDrawdown.buyhold.maxDd,
}

/** 不设上限（100%）时的最深回撤与日期：2020 年 2–3 月 */
export const WORST_DRAWDOWN = {
  maxDd: capTable['1973–2026']['1'].dailyMaxDd,
  peak: monthEnd.e1DailyDrawdown.strategy.peak,
  trough: monthEnd.e1DailyDrawdown.strategy.trough,
  worse5: capIntervals.caps['1'].dailyMaxDd.p5,
}

export const CAP_ROWS: CapRow[] = CAP_KEYS.map(key => {
  const row = capTable['1973–2026'][key]
  const dCagrPp = (row.cagr - SPX_HOLD.cagr) * 100
  const dDdPp = (Math.abs(row.dailyMaxDd) - Math.abs(SPX_HOLD.maxDd)) * 100
  return {
    cap: Math.round(Number(key) * 100),
    cagr: row.cagr,
    maxDd: row.dailyMaxDd,
    worse5: capIntervals.caps[key].dailyMaxDd.p5,
    dCagrPp,
    dDdPp,
    beatsDd: dCagrPp > dDdPp,
    guardOk: dCagrPp >= -CAGR_GUARD_PP,
  }
})

/** 0.1031 → 「10.3%」，−0.33 → 「−33.0%」 */
export const pct1 = (x: number): string => `${x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`
/** 百分点差：−0.79 → 「−0.8」，3.2 → 「+3.2」 */
export const pp1 = (x: number): string => {
  const r = Math.round(x * 10) / 10
  return `${r < 0 ? '−' : r > 0 ? '+' : ''}${Math.abs(r).toFixed(1)}`
}

export const worstDrawdownText = (): string =>
  `${pct1(WORST_DRAWDOWN.maxDd)}（按日，${WORST_DRAWDOWN.trough.slice(0, 4)} 年 ${Number(WORST_DRAWDOWN.peak.slice(5, 7))}–${Number(WORST_DRAWDOWN.trough.slice(5, 7))} 月）`

const rowOf = (cap: number): CapRow => {
  const row = CAP_ROWS.find(r => r.cap === cap)
  if (!row) throw new Error(`缺少上限 ${cap}% 的对照`)
  return row
}

/**
 * 「为什么不设上限」的说明，综合策略换算卡与宏观攻守结论卡共用。
 * 只有 100% 守住「年化最多少 1 个百分点」；四档都满足「多出的年化大于加深的回撤」（回撤都更浅）。
 */
export function capWhyText(): string {
  const full = rowOf(100)
  const failing = CAP_ROWS.filter(r => !r.guardOk)
  return [
    `2026-12-06 起的目标：和一直持有标普比，年化多出的百分点要大于最大回撤加深的百分点（回撤变浅算负），并且年化最多少 ${CAGR_GUARD_PP} 个百分点；不设回撤上限，但要说清最坏会跌多少。`,
    `1973 年以来（次月第 3 个交易日成交、按日净值），不设上限时年化 ${pct1(full.cagr)}、最大回撤 ${pct1(full.maxDd)}，持有标普 ${pct1(SPX_HOLD.cagr)}、${pct1(SPX_HOLD.maxDd)}：年化只少 ${Math.abs(full.dCagrPp).toFixed(1)} 个百分点，回撤浅 ${Math.abs(full.dDdPp).toFixed(1)} 个百分点。`,
    `${failing.map(r => `上限 ${r.cap}% 年化少 ${Math.abs(r.dCagrPp).toFixed(1)}`).join('、')} 个百分点，都越过护栏，所以不再建议压低上限。`,
    `要有心理准备：历史最深回撤 ${worstDrawdownText()}，2008 年那一轮比这浅；把历史重新抽样，较差 5% 的情形约 ${pct1(WORST_DRAWDOWN.worse5)}。`,
  ].join('')
}
