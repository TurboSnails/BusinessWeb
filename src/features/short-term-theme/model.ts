/** 结论数字来自 docs/research/short-term-theme-2026-12-23/ui.json（回测跑完后生成）；没有这个文件时页面显示「待算」。 */
export const STRATEGY_IDS = ['S1', 'S2', 'S3', 'S4', 'S5', 'M1', 'M2'] as const
/** 第二批（L-161），结论在 docs/research/short-term-scan-2026-12-23/ui.json */
export const SCAN_IDS = ['T1', 'B', 'C'] as const
export type StrategyId = (typeof STRATEGY_IDS)[number] | (typeof SCAN_IDS)[number]

export interface ResultRow {
  /** 第一批是分段名（「探索」「验证」），第二批是跟谁比 */
  zone: string
  n: number
  /** 扣成本后的平均收益，单位 % */
  mean: number | null
  /** 对照的平均收益，单位 % */
  control: number | null
  /** 比对照多多少，单位 %（百分点） */
  diff: number | null
  t: number | null
}

export interface StrategyResult {
  id: StrategyId
  verdict: string
  note?: string
  rows: ResultRow[]
}

export interface UiData {
  asOf?: string
  /** 一段话的总结论 */
  summary?: string
  /** 用户问题的直接回答 */
  answers: Array<{ q: string; a: string }>
  strategies: StrategyResult[]
}

const isNum = (x: unknown): boolean => x === null || (typeof x === 'number' && Number.isFinite(x))
const isRow = (r: unknown): r is ResultRow => {
  const o = r as Partial<ResultRow> | null
  return !!o && typeof o.zone === 'string' && typeof o.n === 'number' && [o.mean, o.control, o.diff, o.t].every(isNum)
}

/** 格式不对的条目丢掉，对应打法仍显示「待算」，不把半截数字摆出来 */
export function asUiData(raw: unknown, ids: readonly StrategyId[] = STRATEGY_IDS): UiData | null {
  const o = raw as Partial<UiData> | null | undefined
  if (!o || !Array.isArray(o.strategies)) return null
  const strategies = o.strategies.filter((s): s is StrategyResult =>
    !!s && ids.includes(s.id) && typeof s.verdict === 'string' && Array.isArray(s.rows) && s.rows.length > 0 && s.rows.every(isRow))
  return { asOf: typeof o.asOf === 'string' ? o.asOf : undefined, summary: typeof o.summary === 'string' ? o.summary : undefined, answers: (o.answers ?? []).filter(x => typeof x?.q === 'string' && typeof x.a === 'string'), strategies }
}

export interface Composite {
  asOf: string
  /** 近 3 天平均，0–100 */
  score: number
  /** 当天单日分 */
  today: number | null
  prev: number | null
  stage: string
  stageSince: string
  stageDays: number
  groups: Array<{ name: string; score: number | null }>
  items: Array<{ key: string; group: string; label: string; reverse: boolean; value: number | null; rank: number | null; days: number }>
  history: Array<[string, number, string]>
  metrics: { ztCount?: number | null; ztOpen?: number | null; ztSealRate?: number | null; dtCount?: number | null; volume?: number | null; lbCount?: number | null; maxBoard?: number | null; lbRate?: number | null } | null
  top5: { amount: Array<[string, number]>; turnover: Array<[string, number]> } | null
}

/** 情绪分的回测结论，来自 docs/research/mood-composite-2026-12-23/ui.json */
export interface MoodVerdict {
  verdict: string
  summary: string
  stages: Array<{ name: string; days: number; market3: number; popular3: number; first1: number }>
  answers: Array<{ q: string; a: string }>
}

/** 没有结论文件或格式不对时返回 null：页面不放结论，也不把分数说成有用 */
export function asMoodVerdict(raw: unknown): MoodVerdict | null {
  const o = raw as Partial<MoodVerdict> | null | undefined
  return o && typeof o.verdict === 'string' && typeof o.summary === 'string' && Array.isArray(o.answers) && Array.isArray(o.stages)
    && o.stages.every(s => [s.days, s.market3, s.popular3, s.first1].every(Number.isFinite)) ? (o as MoodVerdict) : null
}

export interface Reading {
  asOf: string
  /** 天数不够时没有 */
  composite?: Composite | null
  coverage: { from: string; to: string; days: number; fullWindow: number }
  mood: {
    score: number | null; itemDays: number; scoreRank: number | null; scoreDays: number
    ice: boolean | null; iceFirst: boolean; nearIce: boolean | null; lastIceDate: string | null
    limitUp: number; limitDown: number; stocks: number; prevLimitUpToday: number | null; height: number
    prevLimitUpCount?: number; prevLimitUpSourceDate?: string | null
    history: Array<[string, number, 0 | 1]>
  }
  leaders: Array<{ rank: number; code: string; name: string; industry: string | null; peak: number; peakDate: string; breakDate: string; daysSince: number; fromPeak: number | null }>
  newThemes: Array<{ industry: string; date: string; daysSince: number; count: number; gap: number | null; stocks: Array<{ code: string; name: string; boards: number }> }>
  stirring: { total: number; rows: Array<{ industry: string; members: number; share: number; baseShare: number; ret20: number }> }
}

export function asReading(raw: unknown): Reading | null {
  const o = raw as Partial<Reading> | null
  return o && typeof o.asOf === 'string' && o.mood && Array.isArray(o.mood.history) && o.coverage
    && Array.isArray(o.leaders) && Array.isArray(o.newThemes) && Array.isArray(o.stirring?.rows) ? (o as Reading) : null
}

export function iceState(m: Reading['mood']): string {
  if (m.ice === null) return '还算不出'
  if (m.ice) return m.iceFirst ? '是冰点（刚进入）' : '是冰点'
  return m.nearIce ? '不是，但刚过 3 天内' : '不是冰点'
}

export interface StrategyText {
  id: StrategyId
  title: string
  signal: string
  trade: string
  control: string
}

/** 打法写法：照冻结的 PLAN.md 翻成大白话 */
export const STRATEGIES: StrategyText[] = [
  { id: 'S1', title: '冰点买上上个龙头', signal: '市场刚进入冰点（前 5 天没有过冰点）。每轮行情只认一个总龙头，从近到远数第 2 个，在最近 120 天内确认。', trade: '第二天开盘买，拿 3 天。', control: '同一天、市值和前 20 天涨幅相近的股票。' },
  { id: 'S2', title: '冰点买新题材首板', signal: '刚进入冰点的当天或之后 3 天内，某个行业当天 3 只以上涨停、涨停占比到全市场的 3 倍，且此前 60 天没这样热过。买这个行业里当天涨停、前一天没涨停、又不是一字板的股票。', trade: '第二天开盘买，拿 3 天。', control: '同一天、市值和前 20 天涨幅相近的股票。' },
  { id: 'S3', title: '情绪低谷买、恢复就卖', signal: '市场刚进入冰点。', trade: '第二天开盘把合格的股票都买一点（等权）。情绪分回到过去一年的中位数以上，第二天开盘卖，最多拿 20 天；拿着的时候不再加仓。', control: '同一时期、市场涨跌和波动相近的非冰点日子，买同样一篮子、拿同样天数。' },
  { id: 'S4', title: '新题材吃一小口', signal: '任何一天出现的新题材首板（不含一字板），不管市场情绪。', trade: '第二天开盘买，拿 1 天。', control: '同一天、市值和前 20 天涨幅相近的股票。' },
  { id: 'S5', title: '预埋下一个题材', signal: '行业 61 天里每天涨停都少于 3 只、20 天涨幅不到 10%；涨超 5% 的股票突然变多（近 2 天占比比前 3 天多 10 个百分点、至少 3 只），成交额占比放大到平时的 1.25 倍。', trade: '第二天开盘买整个行业（等权），拿 10 天。', control: '同一天 3 个同样安静、没有异动、股票数最接近的行业。' },
  { id: 'M1', title: '中线票反复做 T', signal: '处在中线上升趋势的股票，底仓拿 60 天。收盘冲出布林线上轨，算一次高抛信号。', trade: '第二天开盘卖三分之一，等收盘回到 20 日均线再买回来，满 20 天还没回来也买回；涨停或停牌买不到就顺延。', control: '同一只股票、同一段时间、同样的本金，一直拿着不动（两边都扣成本）。' },
  { id: 'M2', title: '缠论日线三买', signal: '日线走出中枢后回踩、没有跌回中枢，并且等下一笔走出来、回踩低点不会再变才算确认。', trade: '第二天开盘买，拿 60 天；拿着的时候不再加仓。', control: '同一天、市值和前 20 天涨幅相近的股票。' },
]

/** 第二批：照 docs/research/short-term-scan-2026-12-23/PLAN.md 翻成大白话 */
export const SCANS: StrategyText[] = [
  { id: 'T1', title: '首板次日低开，低吸', signal: '昨天首次涨停（不是一字板）的股票，今天开盘比昨天收盘低 2% 以上。', trade: '竞价时提前挂低 2% 的限价单，开盘没成交就撤。当天收盘没封涨停，第二天开盘卖；封住就继续拿，最多 5 天。', control: '一是同一天市值、涨幅、换手和低开幅度最像的股票；二是同样低开、但昨天没涨停的股票。两个都要赢。' },
  { id: 'B', title: '跌的时候想买，等第二天开盘', signal: '成交额大的股票当天收跌 1% 以上、没跌停。', trade: '本来想在收盘买，改成第二天开盘买，看平均能便宜多少。这是下单习惯，不是选股方法。', control: '同一天收涨 1% 以上的股票，也推迟到第二天开盘买。' },
  { id: 'C', title: '转债一周跌过头', signal: '每周最后一天，把转债一周的涨跌和它正股带来的影响相减，取最便宜的一成，10 到 20 只。快强赎、快到期、低于 90 元的不买。', trade: '下一个交易日开盘买，过 5 个交易日开盘卖。', control: '一是价格和溢价率相近的其他转债；二是同样跌了、但跌幅能用正股解释的转债。两个都要赢。' },
]
