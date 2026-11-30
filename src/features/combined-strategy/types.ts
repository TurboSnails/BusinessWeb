// 综合策略页的数据契约：public/data/combined-strategy.json。
// 设计见 docs/superpowers/specs/2026-11-24-combined-strategy-design.md。
import type { TierId } from '../macro-posture/composite/types'

/** 宏观档位分组：进攻、偏进攻归进攻侧；偏防守、防守归防守侧。 */
export type MacroSide = 'offense' | 'neutral' | 'defense'
/** 雷达热度：估值与拥挤度两个维度分的均值，≤ −0.5 偏热，≥ +0.5 偏冷。 */
export type Heat = 'cold' | 'mid' | 'hot'

export type StrategyMetrics = {
  cagr: number
  maxDd: number
  sharpe: number
  avgEquity: number
  switchesPerYear: number
}

/** 按周记账指标；月度字段仍在 fusion.rows 里，这里是并行口径。 */
export type WeeklyStrategyMetrics = StrategyMetrics & {
  vol: number
  maxDdWeeks: number
  worstWeek: number
  worstMonth: number
  weeks: number
}

export type WeeklyFusionRow = {
  id: string
  label: string
  rule: string
  train: WeeklyStrategyMetrics
  test: WeeklyStrategyMetrics
  full: WeeklyStrategyMetrics
}

/** 某一格（或某一格在 2000 年以后）的历史统计；months 为 0 时其余为 null。 */
export type CellStats = {
  months: number
  fwd12: number | null       // 之后 12 个月标普总回报均值
  neg12: number | null       // 之后 12 个月为负的比例
  maxDd12: number | null     // 之后 12 个月内的平均最大回撤（负数）
}

export type MatrixCell = {
  macroSide: MacroSide
  heat: Heat
  all: CellStats             // 1973 年起
  since2000: CellStats       // 信号月在 2000-01 及以后
  /** 这一格的名字，如「扩张后段」 */
  name: string
  /** 一句话说明这一格是什么情况，如「经济和信用还好，但市场已经偏贵、偏挤。」 */
  meaning: string
  /** 这一格的做法（不含数字），如「按档位持有，不因为贵提前减仓。…」 */
  action: string
  /** 由统计生成的一句话，如「这一格历史上有 122 个月，之后 12 个月标普平均 13.5%，…」 */
  evidence: string
  /** all.months < 30 */
  thin: boolean
}

export type FusionRow = {
  id: 'macro' | 'radar' | 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6'
  label: string
  /** 规则的一句话说明；基线与雷达行也要有 */
  rule: string
  train: StrategyMetrics
  test: StrategyMetrics
  full: StrategyMetrics
  /** 训练期是否过线（基线与雷达行为 null） */
  passTrain: boolean | null
}

/** 一项输入的数据日（TODO 5.6）。scored = 进入本页结论（宏观档位或市场冷热）。 */
export type InputFreshness = {
  group: string
  label: string
  /** ISO 日期；旧版宏观攻守文件没有逐项 ISO 日期时为 null，只有 dateText */
  observedOn: string | null
  dateText: string
  frequency: string | null
  frequencyText?: string | null
  scored: boolean
  status: string | null
  ageDays?: number | null
}

/** 主口径的一行（TODO 5.7）：maxDd 按日净值，maxDdMonthly 同一成交时点按月记账 */
export type CaliberRow = {
  id: 'strategy' | 'static70' | 'buyhold'
  label: string
  cagr: number
  sharpe: number
  vol: number
  maxDd: number
  maxDdMonthly: number
  peak: string | null
  trough: string | null
  period: string | null
}

/** 回撤主口径：次月第 3 个交易日收盘成交、按日净值（L-014 的 E1）。全站引用回撤以它为准。 */
export type PrimaryCaliber = {
  label: string
  signals: string
  source: string
  rows: CaliberRow[]
}

export type CombinedStrategyFile = {
  generatedAt: string
  ruleVersion: 'fusion-v1'
  current: {
    /** 宏观攻守当前最终档位与仓位比例（取自 macro-posture.json 的 current.final） */
    macroTier: TierId | null
    equityShare: number | null
    macroSide: MacroSide | null
    /** 雷达当前综合档位与热度（取自雷达当前读数） */
    radarTier: TierId | null
    heatScore: number | null
    heat: Heat | null
    /** 一句话结论，如「宏观偏进攻、市场偏热：股票仓位按自设上限的 85%，…」 */
    headline: string
    /** 当前所在格的做法与统计；任一侧缺失时为 null */
    cell: MatrixCell | null
    /** 数据日期说明，如 [{ label: '宏观攻守', date: '2026 年 11 月 23 日' }, …] */
    dates: { label: string; date: string }[]
    /** 每项输入的数据日；2026-12 起新增，旧文件没有 */
    inputs?: InputFreshness[]
    /** 计分输入里最旧的数据日（页面日期取它，不取生成日）与对应项 */
    inputsAsOf?: { date: string; labels: string[] } | null
    /** 一句话指令，如「股票仓位保持在你上限的 85%，本月不用调。」 */
    instruction: string
    /** 这个月要做的事，三条：仓位、做法、下次定档 */
    steps: { title: string; text: string }[]
    /** 最近一次月末正式定档的月份与档位，及再上一个月的档位（用于判断要不要调仓） */
    official: { month: string; tier: TierId | null; previousTier: TierId | null } | null
    /** 下次正式定档日（本月最后一个交易日，ISO 日期）；算不出时为 null */
    nextReview: string | null
  }
  /** 回撤主口径（2026-12 起新增；旧文件没有） */
  caliber?: PrimaryCaliber | null
  /** 为什么这么做：每条一个道理加一句由数据生成的证据 */
  rationale: { title: string; theory: string; evidence: string }[]
  /** 九格，顺序：进攻侧 → 中性 → 防守侧；每组内 偏冷 → 居中 → 偏热 */
  matrix: MatrixCell[]
  fusion: {
    start: string; end: string
    trainRange: string; testRange: string
    /** 顺序：macro（基线）、radar、m1 … m6 */
    rows: FusionRow[]
    /** 是否有候选被采用；目前为 null（都未采用） */
    adopted: FusionRow['id'] | null
    verdict: string
    disclosures: string[]
  }
  /**
   * 按周记账（规则与按月调仓不变），只作对照；
   * fusion 里是月度口径，caliber 是按日净值主口径。缺数据时为 null / 省略。
   */
  weekly?: {
    start: string
    end: string
    weeks: number
    rows: WeeklyFusionRow[]
    controls: WeeklyFusionRow[]
    note: string
    disclosures: string[]
    spxDaily: { source: string; from: string | null; to: string | null; note: string }
    monthEndNavCheck: { maxAbsDiff: number; at: string | null; monthsChecked: number; ok: boolean }
  } | null
  /** 月度：宏观档位（即仓位）、雷达档位、热度、标普月末收盘 */
  timeline: { d: string; macro: TierId | null; radar: TierId | null; heat: Heat | null; spx: number }[]
}
