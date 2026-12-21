// 策略 K 线数据契约（2026-12-21 定稿，manager 冻结；改动需经 manager）。
// 依据：.dev-team/runs/kline/reports/requirements.md 与两份设计评审（Codex 数据正确性、Kimi 可读性）。
//
// 文件布局（public/data/strategy-kline/）：
//   index.json                        目录：排名卡 id → 可展示的条目（一张卡可有多条：多候选 / 多标的 / 历史与前推分段）
//   <entryId>.json                    一个条目的策略轨迹（事件、仓位、净值、对账），统一数据外壳 writeDatasetFile
//   bars/<seriesId>.json              共享行情分片（按 标的+数据源+复权口径+冻结版本 区分），多个条目可复用
// 前端：排名卡折叠时只读 index.json 里的 summary（四问速览）；点开才拉 <entryId>.json 和所需 bars。

/** 日期一律 YYYY-MM-DD（交易所当地交易日）；月度用 YYYY-MM */
export type Day = string

/** 视图类型：决定前端用哪种图（Kimi 评审「按认知任务分四种视图」） */
export type ViewKind =
  | 'timing'   // 择时买卖图：单标的日 K + 信号/成交标记 + 持仓带 + 仓位阶梯
  | 'tiers'    // 档位时间线：多档仓位，复用站内 TimelineView
  | 'events'   // 短窗口事件图：少量窗口（春节、白银切换），小倍数窗口图 + 逐笔表
  | 'rotation' // 轮动/替代：基准 K 线作背景 + 每期持仓色带 + 持仓表

/** 一条结果的身份（Codex：研究版本 + 候选 + 窗口 + 对照，排名卡 id 只负责查目录） */
export interface ResultIdentity {
  /** 研究编号与版本，如 'L-004 / L-151 修正版' */
  study: string
  /** 研究目录（docs/research/ 下）与导出用的引擎入口，供复核 */
  researchDir: string
  engine: string
  /** 候选/写法名，如 'K1'、'C1'、'R2'、'S1' */
  candidate: string
  /** 对照名（与原研究命名一致，例如 BTC 的 B0 满仓持有与 M 等波动月度调仓要分开） */
  benchmark: string
}

/** 一段：暖机 / 原研究 / 锁箱 / 代理回放 / 正式前推 / 空档。各段独立起算，不拼成一条净值 */
export interface Segment {
  kind: 'warmup' | 'research' | 'lockbox' | 'proxy-replay' | 'forward' | 'gap'
  from: Day
  to: Day | null
  label: string
}

/** 汇总：折叠态四问速览与展开顶部共用；数字来自导出时独立对账通过的值 */
export interface StrategySummary {
  /** 规则白话（一两句） */
  ruleText: string
  /** 结果窗口文字，如 '2018-01 至 2026-11（研究主窗口）' */
  windowLabel: string
  tradeCount: number | null
  winCount?: number | null
  /** 当前仓位/状态的一句话（如「现金」「持有 3 只」），没有前推时写明 */
  current: string | null
  /** current 的截至日（快照日）。派生文件是静态快照，不随前推自动刷新，前端要显示「截至某日」（2026-12-21 修订） */
  currentAsOf?: Day | null
  strategy: { cagr: number | null; mdd: number | null }
  benchmark: { label: string; cagr: number | null; mdd: number | null }
  /** 证据提醒（档位减号的缺口、事后挑选等），原样展示 */
  caveat?: string
}

/** 对账：导出脚本从原引擎输出独立计算期末财富、CAGR、峰谷回撤，与冻结研究值比较；超差不写文件 */
export interface Reconcile {
  /**
   * performance = 有净值，按 CAGR/回撤对账；readings-only = 前推只有读数或冻结状态、还没有收益，
   * 此时 expected/recomputed 的 cagr/mdd 为 null（不得写 0），checks 里核对读数条数与日期（2026-12-21 修订）
   */
  mode?: 'performance' | 'readings-only'
  /** 研究冻结值的出处：文件 + JSON 字段 */
  ref: string
  expected: { cagr: number | null; mdd: number | null; firstDay: Day; lastDay: Day }
  recomputed: { cagr: number | null; mdd: number | null; firstDay: Day; lastDay: Day }
  /** 允许误差（小数，0.0005 = 0.05 个百分点） */
  tol: number
  /** 其他逐期核对项（切换次数、首末仓、关键变更日等），每项 ok */
  checks: Array<{ name: string; ok: boolean; detail?: string }>
  /** 回撤频率与费用口径，如 'daily, net of 0.1% one-way' */
  basis: string
}

/** 交易事件：至少三种时点（信号可知、模拟成交、新仓开始承担收益）。没有单一成交价的（月度模型权重）不填 price */
export interface TradeEvent {
  /** 信号可知日（收盘后） */
  signal: Day
  /** 模拟成交日；待成交/取消时为 null */
  exec: Day | null
  /** 成交时点 */
  execAt: 'open' | 'close' | 'month-model' | null
  /** 新仓开始承担收益的首日 */
  effective: Day | null
  side: 'buy' | 'sell' | 'switch' | 'adjust'
  /** 调整后目标权重（0–1）；多腿时见 legs */
  targetWeight?: number
  legs?: Array<{ code: string; weight: number }>
  /** 成交价（与 bars 同一复权坐标）；原价另给 rawPrice */
  price?: number | null
  rawPrice?: number | null
  status: 'filled' | 'pending' | 'cancelled' | 'delayed'
  /** 为什么：由引擎信号字段拼的固定句式，如「收盘 59,539 跌破 200 日均线 71,500」 */
  reason: string
  /** 这一段持有的收益（卖出/切换事件上给出，扣成本）与同窗口一直持有的收益 */
  ret?: number | null
  benchRet?: number | null
  segment: Segment['kind']
}

/**
 * 仓位：只存变更点；weight 是收盘后实际暴露（0–1），与目标权重分开。
 * 多账户合计时实际暴露每天随涨跌漂移，必须按日给出（不能只给换仓日快照）；月度模型只有目标权重时不要用这个字段，放 tiers（2026-12-21 修订）
 */
export type PositionPoint = [Day, number]

/** 档位（tiers 视图）：只存变更点 */
export interface TierChange {
  date: Day
  from: string | null
  to: string
  /** 本地满配比例（该市场按档位/票数拿几成，0–1） */
  equityShare: number
  /** 占整个组合的目标权重（0–1），可选；与 equityShare 是两个口径（2026-12-21 修订） */
  portfolioWeight?: number
  reason: string
}

/** 轮动（rotation 视图）：每期持仓 */
export interface RotationPeriod {
  /** 排序/决策日与生效区间 */
  decided: Day
  from: Day
  to: Day | null
  picks: Array<{ code: string; name: string; weight: number; ret?: number | null; why?: string }>
  ret?: number | null
  benchRet?: number | null
  turnover?: number | null
}

/** <entryId>.json 的载荷（外层是统一数据外壳） */
export interface StrategyTrack {
  entryId: string
  rankId: string
  view: ViewKind
  identity: ResultIdentity
  summary: StrategySummary
  segments: Segment[]
  /**
   * 主图行情：引用 bars/<seriesId>.json；多标的时给多条，第一条是默认。
   * 同一标的按年代拆成多个分片时，列出覆盖本条目窗口的全部分片（code 相同），前端按 code 合并、按日期去重并裁到条目窗口（2026-12-21 修订）
   */
  series: Array<{ seriesId: string; code: string; name: string; role: 'traded' | 'reference' | 'benchmark' }>
  trades?: TradeEvent[]
  positions?: PositionPoint[]
  tiers?: TierChange[]
  periods?: RotationPeriod[]
  /** 净值：策略与对照，按日或按月；用于净值对照小图 */
  nav?: { freq: 'D' | 'M'; strategy: Array<[Day, number]>; benchmark: Array<[Day, number]> }
  /** 副图（如 MA200、比值、z 分数） */
  overlays?: Array<{ id: string; label: string; type: 'line' | 'step'; points: Array<[Day, number]>; pane: 'main' | 'sub' }>
  reconcile: Reconcile
  /** 口径说明：复权方式、指数是全收益还是价格、缺高低价时的处理 */
  notes: string[]
}

/** bars/<seriesId>.json 的载荷 */
export interface BarSeries {
  seriesId: string
  code: string
  name: string
  currency: string
  /** none = 原价；ratio-dividend = 分红比例复权（L-095）；adjclose = Yahoo 复权收盘；tr = 全收益指数收盘 */
  adjust: 'none' | 'ratio-dividend' | 'adjclose' | 'tr'
  /** 单一频率，禁止周/日混排 */
  freq: 'D' | 'W' | 'M'
  /** ohlc = [日,开,高,低,收,量?]；close = [日,收]（缺高低价时退折线，不伪造 OHLC） */
  shape: 'ohlc' | 'close'
  bars: Array<[Day, number, number, number, number, number?]> | Array<[Day, number]>
  source: string
  /** 冻结版本：研究输入文件 + 摘要（sha256 前 12 位） */
  frozen?: { file: string; sha: string }
}

/** index.json 的载荷 */
export interface KlineIndex {
  /** 排名卡 id → 条目 */
  ranks: Record<string, {
    entries: Array<{ entryId: string; label: string; view: ViewKind; summary: StrategySummary }>
    /** 暂时只能给汇总、不画图时的原因（受限数据、缺 OHLC、待第二批） */
    pending?: string
  }>
}
