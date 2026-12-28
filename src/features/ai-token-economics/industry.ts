// 产业链公开数据：推理平台、数据平台、AI 云与资本开支、前沿实验室、各方披露的 Token 处理量。
// 数据在 industry.json，手工维护，每条带出处；这里只做查询与换算（同比、年化增速、图表序列），不插值、不估算。
import raw from './industry.json'
import type { TsPoint, TsSeries } from './series'

export type SourceType = '公司财报' | '电话会' | '公司公告' | '招股书' | '访谈' | '公开报道' | '第三方估算'

export interface IndustryPoint {
  entity: string
  metric: string
  /** 数字所指的时点：季度数据为季末日，年化收入等为披露所指日期 */
  date: string
  /** 季度名（日历季度，如 2026Q3）；公司财年不同时在 note 写原财年季度 */
  period?: string
  value: number
  unit: string
  /** 公司披露的同比增速（0.2 即 +20%）；没有披露时由 yoyOf 用一年前同一指标推算 */
  yoy?: number
  kind?: 'actual' | 'guidance'
  sourceType: SourceType
  outlet: string
  url: string
  note?: string
}

export interface FundingRound {
  entity: string
  date: string
  round: string
  amountB?: number
  postMoneyB?: number
  lead?: string
  url: string
  outlet: string
}

export interface Commentary { entity: string; date: string; point: string; url: string; outlet: string }

export interface IndustryFile {
  meta: { retrievedAt: string; notes: string[] }
  points: IndustryPoint[]
  funding: FundingRound[]
  commentary: Commentary[]
}

const file = raw as unknown as IndustryFile
export const INDUSTRY_META = file.meta
export const INDUSTRY_POINTS = file.points
export const FUNDING = file.funding
export const COMMENTARY = file.commentary

const DAY = 864e5
const ms = (t: string): number => Date.parse(`${t.slice(0, 10)}T00:00:00Z`)

/** 某实体某指标的全部实际值（不含指引），按日期升序 */
export function pointsOf(entity: string, metric: string, points = INDUSTRY_POINTS, { guidance = false } = {}): IndustryPoint[] {
  return points
    .filter(p => p.entity === entity && p.metric === metric && (guidance ? p.kind === 'guidance' : p.kind !== 'guidance'))
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function latestOf(entity: string, metric: string, points = INDUSTRY_POINTS): IndustryPoint | undefined {
  const list = pointsOf(entity, metric, points)
  return list[list.length - 1]
}

/** 离 date 最近、且相差不超过 tolDays 天的一点 */
export function pointNear(entity: string, metric: string, date: string, tolDays = 20, points = INDUSTRY_POINTS): IndustryPoint | undefined {
  let best: IndustryPoint | undefined, bestGap = Infinity
  for (const p of pointsOf(entity, metric, points)) {
    const gap = Math.abs(ms(p.date) - ms(date)) / DAY
    if (gap <= tolDays && gap < bestGap) { best = p; bestGap = gap }
  }
  return best
}

/** 同比：优先用公司披露的 yoy，否则找一年前（±20 天）的同一指标相除 */
export function yoyOf(p: IndustryPoint, points = INDUSTRY_POINTS): number | undefined {
  if (p.yoy !== undefined) return p.yoy
  const ago = new Date(ms(p.date) - 365 * DAY).toISOString().slice(0, 10)
  const prev = pointNear(p.entity, p.metric, ago, 20, points)
  return prev && prev.value > 0 ? p.value / prev.value - 1 : undefined
}

/** 两次披露之间折算成的年增速：(v1 / v0)^(365 / 天数) − 1；间隔太短（< 60 天）时不算，免得放大噪声 */
export function annualizedGrowth(a: Pick<IndustryPoint, 'date' | 'value'>, b: Pick<IndustryPoint, 'date' | 'value'>): number | undefined {
  const days = (ms(b.date) - ms(a.date)) / DAY
  if (days < 60 || a.value <= 0 || b.value <= 0) return undefined
  return (b.value / a.value) ** (365 / days) - 1
}

/** 近一年的倍数：最新值 ÷ 一年前（±tolDays 天）最近一点；找不到返回 undefined */
export function yearMultiple(entity: string, metric: string, tolDays = 75, points = INDUSTRY_POINTS): { from: IndustryPoint; to: IndustryPoint; multiple: number } | undefined {
  const to = latestOf(entity, metric, points)
  if (!to) return undefined
  const ago = new Date(ms(to.date) - 365 * DAY).toISOString().slice(0, 10)
  const from = pointNear(entity, metric, ago, tolDays, points)
  return from && from.value > 0 ? { from, to, multiple: to.value / from.value } : undefined
}

/** 最近一个月的变化：最新值对比约 30 天前（±5 天）那一点；没有合适的点返回 undefined */
export function monthMove(entity: string, metric: string, points = INDUSTRY_POINTS): { from: IndustryPoint; to: IndustryPoint; change: number } | undefined {
  const to = latestOf(entity, metric, points)
  if (!to) return undefined
  const from = pointNear(entity, metric, new Date(ms(to.date) - 30 * DAY).toISOString().slice(0, 10), 5, points)
  return from && from.value > 0 ? { from, to, change: to.value / from.value - 1 } : undefined
}

export interface SeriesDef { entity: string; metric: string; label?: string; tone: number; dashed?: boolean; hidden?: boolean }

/** 一组「实体 × 指标」画成折线；value 换成 as 指定的量（原值 / 同比百分数） */
export function industrySeries(defs: SeriesDef[], { as = 'value', gapDays = 120, points = INDUSTRY_POINTS }: { as?: 'value' | 'yoy'; gapDays?: number; points?: IndustryPoint[] } = {}): TsSeries[] {
  return defs.map(d => {
    const list = pointsOf(d.entity, d.metric, points)
    const pts: TsPoint[] = []
    for (const p of list) {
      const v = as === 'yoy' ? yoyOf(p, points) : p.value
      if (v === undefined) continue
      pts.push({ t: p.date, v: as === 'yoy' ? v * 100 : v, note: `${p.period ? `${p.period} · ` : ''}${p.outlet}（${p.sourceType}）` })
    }
    return { key: `${d.entity}-${d.metric}`, label: d.label ?? d.entity, tone: d.tone, dashed: d.dashed, hidden: d.hidden, gapDays, source: '见各点出处', points: pts }
  })
}

/** 同比增速的变化方向：最近一期与前一期（同比口径）比，差距不到 thresholdPp 个百分点算持平 */
export function trendOf(entity: string, metric: string, thresholdPp = 1.5, points = INDUSTRY_POINTS): { now?: number; prev?: number; dir: '加速' | '持平' | '放缓' | '—' } {
  const list = pointsOf(entity, metric, points).map(p => ({ p, y: yoyOf(p, points) })).filter(x => x.y !== undefined)
  if (list.length < 2) return { now: list[0]?.y, dir: '—' }
  const now = list[list.length - 1].y!, prev = list[list.length - 2].y!
  const diff = (now - prev) * 100
  return { now, prev, dir: diff > thresholdPp ? '加速' : diff < -thresholdPp ? '放缓' : '持平' }
}

/** 页面底部的出处列表 */
export function sourcesOf(entities: string[], points = INDUSTRY_POINTS): IndustryPoint[] {
  return points.filter(p => entities.includes(p.entity)).sort((a, b) => a.entity.localeCompare(b.entity) || a.metric.localeCompare(b.metric) || a.date.localeCompare(b.date))
}

// ---------- 各方披露的 Token 处理量：统一折算成「万亿 Token / 月」 ----------

/** 每种口径换算到「万亿 / 月」的系数（一个月按 30 天） */
const PER_MONTH: Record<string, number> = {
  '万亿 / 月': 1,
  '万亿 / 天': 30,
  '万亿token/天': 30,
  '十亿 / 分钟': 60 * 24 * 30 / 1000,
  '万亿token/月': 1,
}
export const toTrillionPerMonth = (value: number, unit: string): number | undefined => PER_MONTH[unit] === undefined ? undefined : value * PER_MONTH[unit]

export interface VolumeDef { entity: string; metric: string; label: string; tone: number; dashed?: boolean }
export const VOLUME_DEFS: VolumeDef[] = [
  { entity: 'Google', metric: '每月处理 token（全部产品）', label: 'Google 全部产品', tone: 4 },
  { entity: 'Google', metric: 'API 每分钟处理 token', label: 'Google API', tone: 4, dashed: true },
  { entity: '豆包', metric: '日均 token', label: '字节豆包', tone: 1 },
  { entity: 'OpenAI', metric: 'API 每分钟处理 token', label: 'OpenAI API', tone: 2 },
  { entity: 'Fireworks', metric: '日处理 token', label: 'Fireworks', tone: 6 },
]

/** 折算后的处理量序列；OpenRouter 用周度总量 × 30 / 7 另行传入 */
export function tokenVolumeSeries(openRouterWeekly: Array<{ week: string; tokens: number }> = [], points = INDUSTRY_POINTS): TsSeries[] {
  const out: TsSeries[] = VOLUME_DEFS.map(d => ({
    key: `${d.entity}-${d.metric}`, label: d.label, tone: d.tone, dashed: d.dashed, source: '见各点出处', gapDays: 400,
    points: pointsOf(d.entity, d.metric, points).flatMap(p => {
      const v = toTrillionPerMonth(p.value, p.unit)
      return v === undefined ? [] : [{ t: p.date, v, note: `${p.value} ${p.unit} · ${p.outlet}（${p.sourceType}）` }]
    }),
  }))
  if (openRouterWeekly.length) {
    out.push({ key: 'openrouter', label: 'OpenRouter', tone: 3, source: 'OpenRouter 周度总量 × 30 ÷ 7', gapDays: 8,
      points: openRouterWeekly.map(r => ({ t: r.week, v: r.tokens / 1e12 * 30 / 7 })) })
  }
  return out
}

/** 每百万 Token 收入（可复算）：年化收入 ÷（日处理量 × 365） */
export function revenuePerMillionTokens(arrBillion: number, trillionPerDay: number): number {
  return arrBillion * 1e9 / (trillionPerDay * 1e12 * 365 / 1e6)
}

/** 季度环比 */
export const qoq = (now: number, prev: number): number => now / prev - 1

// ---------- 资本开支 ----------

export const CAPEX_COMPANIES = ['Amazon', 'Microsoft', 'Alphabet', 'Meta'] as const

/** 同一季度（季末日）四家资本开支合计；缺任何一家返回 undefined */
export function capexSum(date: string, points = INDUSTRY_POINTS): number | undefined {
  let sum = 0
  for (const e of CAPEX_COMPANIES) {
    const p = pointsOf(e, '季度资本开支', points).find(x => x.date === date)
    if (!p) return undefined
    sum += p.value
  }
  return sum
}

/** 四家最新的 2026 年资本开支指引合计（区间取中值） */
export function capexGuideSum(points = INDUSTRY_POINTS): number {
  return CAPEX_COMPANIES.reduce((s, e) => s + (pointsOf(e, '2026 年资本开支指引', points, { guidance: true }).pop()?.value ?? 0), 0)
}
