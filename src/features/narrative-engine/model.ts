// 市场叙事引擎（/invest/narrative）的数据形状与文案。数据：public/data/narrative-engine.json（scripts/narrative-engine.mjs）
export const SCORE_MAX = 100
export type ThemeState = 'emerging' | 'validating' | 'expanding' | 'overheated' | 'declining' | 'ended' | 'dormant'
export type GapKind = 'underGrowth' | 'overRisk' | 'overGrowth' | 'underRisk'
export type WorryStatus = 'rising' | 'easing' | 'realized' | 'falsified' | 'steady'

export interface Scores { potential: number; heat: number; support: number; worry: number; risk: number; pricing: number; gap: number }

export interface Theme {
  code: string; name: string; state: ThemeState; horizon: 'long' | 'mid' | 'short' | null; gap: GapKind | null
  opportunity: number; scores: Scores
  ex4: number | null; ex13: number | null; ex26: number | null; ex52: number | null; vr: number | null; dd: number | null
  persist26: number | null; rank13: number | null; parent: string | null; since: string; firstSeen: string | null
  definition: string | null; members: { code: string; name: string; floatCapYi: number | null; pe: number | null }[]
  spark: number[] | null
}

export interface PolyRef { title: string; url: string; label: string; price: number; change1w: number | null }
export interface Exposure { code: string; name: string; corr: number }
export interface Worry {
  id: string; label: string; scope: string; indicator: string; intensity: number | null; status: WorryStatus | null; statusLabel: string | null
  change4w: number | null; history: (number | null)[]; target: string; threshold: number
  actualRisk: { probability: number | null; sample: number; baseRate: number | null; episodeMedianWeeks: number | null; ongoingWeeks: number; expectedWeeksLeft: number | null }
  confirm: string; falsify: string; exposure: { hurt: Exposure[]; benefit: Exposure[] }; polymarket: PolyRef[]; dataAsOf: string | null
}
export interface SectorWorry { code: string; name: string; worry: number; risk: number; ex13: number; dd: number; vr: number; state: ThemeState; trend: 'rising' | 'easing' | 'steady' }

export interface Outcome { hit: boolean; excess: number | null; benchRet?: number; stopHit?: boolean; reason: string | null }
export interface Forecast {
  id: string; week: string; kind: string; horizon: number; horizonLabel: string; code: string; subject: string; state: string
  claim: string; basis: string; invalidation: string; confidence: number; calibN: number; verifyDate: string
  direction: number | null; outcome: Outcome | null; engine?: string; frozenAt?: string
}
export interface StatRow { kind: string; horizon: number; direction: number; n: number; distinct: number; hitRate: number; brier: number; avgSignedExcess: number | null; reasons: Record<string, number> }
export interface PortfolioStats { years: number; cagr: number; benchCagr: number; excessCagr: number; maxDd: number; benchMaxDd: number }

export interface NarrativeData {
  engine: string; week: string; weekComplete: boolean; universe: number; catalogSize: number; catalogUpdated: string | null; benchmark: string; benchWeek: number
  sources: { id: string; label: string; url: string | null; kind: 'fact' | 'opinion' | 'inference'; reliability: string; asOf: string | null }[]
  rules: {
    lifecycle: { state: ThemeState; label: string; desc: string }[]
    gap: Record<GapKind, { label: string; outcome: string; direction: number; horizon: number; desc: string }>
    variants: Record<string, { potential: number; support: number; gap: number; coolness: number; note: string }>
    currentVariant: string; splitDate: string; horizons: number[]
  }
  overview: {
    headline: string[]; stateCounts: Record<ThemeState, number>
    changes: { code: string; name: string; from: ThemeState; to: ThemeState; opportunity: number }[]
    events: { code: string; name: string; ex1: number; sigma: number; state: ThemeState }[]
  }
  themes: Theme[]
  clusters: { leader: string; members: string[] }[]
  worries: Worry[]; sectorWorries: SectorWorry[]
  gaps: Record<GapKind, string[]>
  forecasts: Forecast[]
  timeline: { month: string; top: string[]; emerging: string[]; worries: { id: string; intensity: number; status: WorryStatus }[]; counts: Record<ThemeState, number> }[]
  backtest: {
    from: string; to: string; weeks: number; predictions: number; design: StatRow[]; oos: StatRow[]
    calibration: { bucket: number; n: number; avgConfidence: number; hitRate: number }[]
    reasons: { reason: string; label: string; n: number }[]
    lead: { episodes: number; flagged: number; coverage: number; baseline: number; lift: number; medianLeadWeeks: number | null; beforeStart: number; window: { before: number; after: number; top: number }; recent: { code: string; name: string; date: string; lead: number | null; fwd: number }[] }
    portfolio: { all: PortfolioStats | null; oos: PortfolioStats | null }
    curve: [string, number, number][]
    variantLog: { from: string; variant: string }[]
    recentMisses: Forecast[]
  }
  live: { files: number; predictions: number; resolved: number; hitRate: number | null; stats: StatRow[]; recent: Forecast[] }
}

export function parseNarrative(v: unknown): NarrativeData {
  const d = v as NarrativeData
  if (!d || typeof d !== 'object') throw new Error('不是对象')
  for (const k of ['themes', 'worries', 'forecasts', 'timeline'] as const) if (!Array.isArray(d[k])) throw new Error(`缺少 ${k}`)
  if (!d.backtest || !d.overview || !d.rules) throw new Error('缺少 backtest / overview / rules')
  return d
}

export const STATE_LABEL: Record<ThemeState, string> = { emerging: '萌芽', validating: '验证', expanding: '扩张', overheated: '过热', declining: '衰退', ended: '结束', dormant: '沉寂' }
export const STATE_ORDER: ThemeState[] = ['emerging', 'validating', 'expanding', 'overheated', 'declining', 'ended', 'dormant']
export const HORIZON_TERM: Record<'long' | 'mid' | 'short', string> = { long: '长期', mid: '中期', short: '短期' }
export const WORRY_TREND: Record<SectorWorry['trend'], string> = { rising: '增强', easing: '减弱', steady: '平稳' }

export const KIND_LABEL: Record<string, string> = {
  'theme.excess': '主题强弱', 'theme.form': '新主题成形', 'theme.fade': '主题退潮', rotation: '资金轮动',
  'worry.realize': '担忧兑现', 'worry.ease': '担忧解除', 'worry.escalate': '担忧升级',
  'gap.underGrowth': '预期差·低估增长', 'gap.overRisk': '预期差·高估风险', 'gap.overGrowth': '预期差·高估增长', 'gap.underRisk': '预期差·低估风险',
}
export const kindLabel = (k: string, direction?: number | null): string => {
  const base = KIND_LABEL[k] ?? k
  if (k === 'theme.excess') return direction != null && direction < 0 ? '主题跑输' : '主题跑赢'
  return base
}

export const SCORE_LABEL: { key: keyof Scores; label: string; hint: string }[] = [
  { key: 'potential', label: '潜力', hint: '13 周强度、持续性与「之前没涨过」的组合' },
  { key: 'heat', label: '热度', hint: '量能放大与 4 周强度' },
  { key: 'support', label: '持续性', hint: '基本面支持度的 v1 代理：26 周里跑赢的周数占比与跑赢的平稳度' },
  { key: 'worry', label: '担忧', hint: '市场担忧程度：近期弱势、回撤与放量下跌' },
  { key: 'risk', label: '风险', hint: '实际风险程度：相对回撤与周波动' },
  { key: 'pricing', label: '定价', hint: '市场定价程度：52 周涨幅排名与偏离 26 周均值' },
  { key: 'gap', label: '预期差', hint: '持续性 − 定价：正数 = 证据多于定价' },
]

export const pct = (x: number | null | undefined, digits = 1): string => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(digits)}%`)
export const prob = (x: number | null | undefined): string => (x == null || !Number.isFinite(x) ? '—' : `${Math.round(x * 100)}%`)
export const tone = (x: number | null | undefined): 'up' | 'down' | 'flat' => (x == null || !Number.isFinite(x) || Math.abs(x) < 1e-9 ? 'flat' : x > 0 ? 'up' : 'down')

/** 预测结果文字 */
export function outcomeText(o: Outcome | null, verifyDate: string, today: string): string {
  if (!o) return verifyDate > today ? `待验证（${verifyDate}）` : '待结算'
  return o.hit ? '命中' : '未中'
}

/** 某类预测的样本外命中率，用于预期差等页签的「历史上这么判断对了几次」 */
export function oosHit(stats: StatRow[], kind: string, horizon?: number): StatRow | null {
  return stats.find(s => s.kind === kind && (horizon == null || s.horizon === horizon)) ?? null
}
