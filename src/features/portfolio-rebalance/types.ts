// 组合再平衡回测的共享类型（manager 维护；引擎、数据加载与页面都按此约定实现）
// 规格：docs/superpowers/specs/2026-11-21-portfolio-rebalance-lab-design.md
// 计划：docs/superpowers/plans/2026-11-22-portfolio-rebalance-lab.md

/** 单个代码的复权收盘价序列，dates 升序 YYYY-MM-DD，与 adjClose 等长 */
export type Series = { dates: string[]; adjClose: number[]; close?: number[] }
export type PriceBook = Record<string, Series>

export type Rule =
  | { kind: 'buyHold' }
  /** 每只允许区间 = 目标 ×(1 ± pct)，如 0.40 */
  | { kind: 'relative'; pct: number }
  /** 每只允许区间 = 目标 ± points，如 0.10 表示 10 个百分点 */
  | { kind: 'absolute'; points: number }
  /** 期末最后一个交易日收盘决定，次日成交 */
  | { kind: 'calendar'; every: 'month' | 'quarter' | 'year' }

/** 大跌切换：以信号指数（默认 QQQ，可选 SPY）相对本轮最高收盘的回撤为信号 */
export type SwitchRule = {
  /** 稳定资产代码，必须在组合内 */
  stable: string
  /** 进入阈值，如 0.20 表示回撤到 −20% */
  entry: number
  /** 档距，如 0.05 */
  gap: number
  /** 每步卖出比例（以进入当日稳定资产市值为基数），如 0.25 */
  step: number
  /** 恢复阈值（回撤回到 −recover 以内），或回到新高 */
  recover: number | 'newHigh'
  /** 累计卖出上限（以进入当日稳定资产市值为基数），如 0.5；省略表示不设上限 */
  cap?: number
  /** 超时恢复的月数；省略表示不启用 */
  timeoutMonths?: number
}

export type RunInput = {
  symbols: string[]
  /** 与 symbols 一一对应，合计必须为 1（容差 1e-9） */
  weights: number[]
  rule: Rule
  switch?: SwitchRule
  /** 起点；早于某只首个交易日时自动改为共同起点 */
  start?: string
  end?: string
  /** 成本率，如 0.001 */
  cost: number
  /** 初始金额（美元） */
  initial: number
  /** 大跌切换的信号指数代码，默认 'QQQ' */
  signal?: string
}

export type TradeReason = 'band' | 'calendar' | 'switchStep' | 'switchRecover' | 'switchTimeout'

export type Trade = {
  /** 成交日 */
  date: string
  reason: TradeReason
  /** 触发判断时越界（或被选中买入）的代码及当时权重 */
  trigger?: { symbol: string; weight: number }
  /** 各代码买卖金额（美元），正为买入，负为卖出 */
  amounts: Record<string, number>
}

/** enter / recover 为信号日（判断日），成交在下一交易日；未恢复时 recover 为 null */
export type Episode = { enter: string; steps: number; recover: string | null; exit: 'recover' | 'timeout' | null }

export type Distance = {
  symbol: string
  weight: number
  lower: number
  upper: number
  /** 其余不动时，该股还需上涨多少触发卖出（0.75 表示 +75%） */
  riseToUpper: number
  /** 其余不动时，该股还需下跌多少触发补仓（-0.43 表示 −43%） */
  fallToLower: number
}

export type RunResult = {
  start: string
  end: string
  startAdjusted: boolean
  dates: string[]
  /** 净值，起点为 1 */
  equity: number[]
  final: number
  finalAmount: number
  cagr: number
  vol: number
  maxDrawdown: { value: number; peak: string; trough: string }
  cer: number
  trades: Trade[]
  tradeCount: number
  annualTurnover: number
  totalCost: number
  finalWeights: Record<string, number>
  yearly: { year: number; ret: number }[]
  /** buyHold 与 calendar 规则为空数组 */
  distance: Distance[]
  episodes: Episode[]
  /** 启用大跌切换时给出；未启用则省略 */
  signalState?: SignalState
}

/** 大跌切换的信号指数在回测最后一个交易日的状态 */
export type SignalState = {
  symbol: string
  /** 回测最后一个交易日 */
  asOf: string
  /** 信号指数当日复权收盘价 */
  close: number
  /** 本轮观察期最高收盘及其日期（大跌状态中固定为进入前的高点；恢复成交日重置） */
  peak: number
  peakDate: string
  /** close / peak − 1，≤ 0 */
  drawdown: number
  inStress: boolean
  /** 本轮已成交的步数；不在大跌状态为 0。末日触发未成交的一步见 pendingAction */
  steps: number
  /** 本轮累计已卖出 ÷ 进入日稳定资产市值；不在大跌状态为 0 */
  soldFraction: number
  /** 下一步触发对应的回撤（负数，如 −0.20）；已到上限或稳定资产已卖完时为 null；pendingAction 为 step 时指该步之后的下一档 */
  nextStepDrawdown: number | null
  /** 恢复条件对应的回撤（如 −0.05；回到新高为 0）；不在大跌状态也给出 */
  recoverDrawdown: number
  /** 最后一个交易日收盘已触发、按规则应在下一交易日成交、但回测到此结束而未成交的动作；没有则为 null */
  pendingAction: 'step' | 'recover' | 'timeout' | null
}

export type CompareSet = {
  custom: { hold: RunResult; active: RunResult }
  equal: { hold: RunResult; active: RunResult }
  benchmarks: Record<'QQQ' | 'QQQE', RunResult | null>
  leaveOneOut: { dropped: string; hold: RunResult; active: RunResult }[]
}

/** public/data/portfolio-prices/index.json */
export type PriceIndex = {
  schemaVersion: 1
  generatedAt: string
  items: Array<{
    symbol: string
    name: string
    group: 'growth' | 'highVol' | 'stable' | 'benchmark'
    first: string
    last: string
    asOf: string
    status: 'ok' | 'stale'
    statusNote?: string
    dividendStatus: 'ok' | 'missing' | 'none'
    /** 腾讯交叉核对结果；unavailable 表示腾讯无响应，仅有 Yahoo 数据 */
    crossCheck?: 'ok' | 'unavailable'
    /** 知名投资人长期持有记录（来自 13F）；没有则省略 */
    holders?: Holder[]
  }>
}

/**
 * 长期持有口径：最新 13F 中该股票占组合 ≥5%，且 5 年前同季度的 13F 已持有（按 CUSIP 发行人前 6 位比对）。
 * weight 为最新 13F 中占申报市值的比例（0–1，期权行除外），asOf 为该 13F 的报告期末日。
 */
export type Holder = {
  /** 显示名，如 "伯克希尔（巴菲特）" */
  who: string
  weight: number
  asOf: string
}

/** public/data/portfolio-prices/<SYMBOL>.json */
export type PriceFile = {
  schemaVersion: 1
  symbol: string
  name: string
  currency: 'USD'
  asOf: string
  fetchedAt: string
  /** 价格与交叉核对说明（接入统一外壳后由 source 改名；顶层 source / status 是外壳字段） */
  sourceDetail: { prices: string; crossCheck: string }
  seriesStatus: 'ok' | 'stale'
  dividendStatus: 'ok' | 'missing' | 'none'
  splits: Array<[string, number]>
  dates: string[]
  adjClose: number[]
}
