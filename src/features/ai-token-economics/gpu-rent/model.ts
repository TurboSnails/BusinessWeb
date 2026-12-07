import type { TsPoint, TsSeries } from '../series'
import { usd } from './format'
import type { History, HistoryRow, Model, Quote } from './types'

const DAY = 86_400_000
const dateOf = (stamp: string) => stamp.slice(0, 10)
const dayTime = (date: string) => Date.parse(`${date}T00:00:00Z`)
export const usablePrice = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

export const modelLabel = (model: Model) => model.replace('_', ' ')
export const modelUnit = (model: Model) => model.startsWith('TPU_') ? 'chip_hour' : 'gpu_hour'
export const hourlyLabel = (model: Model) => modelUnit(model) === 'chip_hour' ? '每芯片小时' : '每 GPU 小时'

export function priceLadder(series: readonly Quote[], model: Model): Quote[] {
  return series.filter(quote => quote.model === model && quote.unit === modelUnit(model)
    && quote.kind !== 'index' && usablePrice(quote.value))
    .sort((a, b) => a.value - b.value || a.id.localeCompare(b.id))
}

export const thinMarket = (quote: Quote) => quote.kind === 'market' && quote.n != null && quote.n < 3
const isMarket = (quote: Quote) => quote.kind === 'market' && !thinMarket(quote)
const isCloud = (quote: Quote) => (quote.kind === 'hyperscaler' || quote.kind === 'tpu')
  && quote.pricingModel === 'on_demand'
export const cloudQuotes = (ladder: readonly Quote[]) => ladder.filter(isCloud)

export function defaultQuote(ladder: readonly Quote[]): Quote | undefined {
  return ladder.find(isMarket)
    ?? ladder.find(quote => quote.kind === 'neocloud' && quote.pricingModel === 'on_demand')
    ?? ladder.find(quote => quote.kind === 'neocloud' && quote.pricingModel === 'community')
    ?? ladder.find(quote => quote.kind === 'neocloud' && quote.pricingModel === 'secure')
}

/** 用同一条报价，比它自己 30 天前的价格。目标日前最多往回找一周。 */
export function change30d(quote: Quote | undefined, rows: readonly HistoryRow[]) {
  if (!quote || !usablePrice(quote.value)) return null
  const target = dayTime(dateOf(quote.observedAt)) - 30 * DAY
  let baseline: HistoryRow | undefined
  for (const row of rows) {
    if (row[1] !== quote.id || !usablePrice(row[2]) || (quote.kind === 'market' && row[3] !== null && row[3] < 3)) continue
    const lag = target - dayTime(row[0])
    if (lag >= 0 && lag <= 7 * DAY && (!baseline || row[0] > baseline[0])) baseline = row
  }
  if (!baseline || !usablePrice(baseline[2])) return null
  return { percent: (quote.value / baseline[2] - 1) * 100, dollars: quote.value - baseline[2], baselineDate: baseline[0] }
}

export function priceOneYearAgo(quote: Quote | undefined, rows: readonly HistoryRow[]): number | null {
  if (!quote || !usablePrice(quote.value)) return null
  const target = dayTime(dateOf(quote.observedAt)) - 365 * DAY
  let closest = 20 * DAY
  let value: number | null = null
  let date = ''
  for (const [t, id, price, n] of rows) {
    if (id !== quote.id || !usablePrice(price) || (quote.kind === 'market' && n !== null && n < 3)) continue
    const distance = Math.abs(dayTime(t) - target)
    if (distance < closest || (distance === closest && (!date || t < date))) {
      closest = distance
      value = price
      date = t
    }
  }
  return value
}

const pricingNames: Record<string, string> = {
  on_demand: '按需', spot: 'Spot', community: '社区云按需', secure: '机房云按需',
  dws_flex: '等有空位再开机', dws_flex_start: '等有空位再开机', dws_calendar: '提前约时间', reserved_1y: '预留一年', reserved_3y: '预留三年',
}
export function pricingLabel(quote: Pick<Quote, 'kind' | 'pricingModel'>) {
  if (quote.kind === 'market') return '现货中位价'
  if (quote.kind === 'index') return '第三方指数'
  return pricingNames[quote.pricingModel] ?? '其他租用方式'
}

type TrendGroup = 'market' | 'neocloud' | 'cloud' | 'index' | 'spot' | 'other'
function trendGroup(meta: Pick<Quote, 'kind' | 'pricingModel'>): TrendGroup {
  if (meta.kind === 'index' || meta.kind === 'market') return meta.kind
  if (meta.pricingModel === 'spot') return 'spot'
  if (meta.pricingModel === 'on_demand') return meta.kind === 'neocloud' ? 'neocloud' : 'cloud'
  if (meta.kind === 'neocloud' && ['community', 'secure'].includes(meta.pricingModel)) return 'neocloud'
  return 'other'
}

const ladderChannels = [
  { id: 'market', label: '市场现货' },
  { id: 'neocloud', label: '新兴云按需' },
  { id: 'cloud', label: '大型云按需' },
  { id: 'other', label: 'Spot 与其他租法' },
] as const
export type LadderChannel = typeof ladderChannels[number]['id']

export function ladderGroups(ladder: readonly Quote[]) {
  return ladderChannels.map(channel => {
    const quotes = ladder.filter(quote => {
      const group = trendGroup(quote)
      return group === channel.id || (channel.id === 'other' && group === 'spot')
    }).sort((a, b) => Number(thinMarket(a)) - Number(thinMarket(b)) || a.value - b.value)
    const sources = new Map<string, Quote[]>()
    for (const quote of quotes) {
      const existing = sources.get(quote.source)
      if (existing) existing.push(quote)
      else sources.set(quote.source, [quote])
    }
    return { ...channel, quotes, providers: [...sources.values()] }
  }).filter(channel => channel.quotes.length)
}

const TREND_GROUP_ORDER: readonly TrendGroup[] = ['market', 'neocloud', 'cloud', 'index', 'spot', 'other']

const groupTone: Record<TrendGroup, number> = { market: 2, neocloud: 4, cloud: 1, index: 5, spot: 6, other: 3 }

interface RentTrend extends TsSeries { group: TrendGroup }
type PricedPoint = TsPoint & { v: number }
const pricedPoints = (points: TsPoint[]) => points.filter((point): point is PricedPoint => point.v !== null)

export function trendSeries(model: Model, history: History | null, quotes: readonly Quote[]): RentTrend[] {
  const metadata = new Map<string, History['series'][string]>(Object.entries(history?.series ?? {}))
  const byId = new Map<string, Map<string, HistoryRow>>()
  for (const row of history?.rows ?? []) {
    const meta = metadata.get(row[1])
    if (meta?.model !== model || meta.unit !== modelUnit(model)) continue
    const days = byId.get(row[1]) ?? new Map()
    days.set(row[0], row)
    byId.set(row[1], days)
  }
  // 即时报价可加入当前图中的最后一天。汇总历史仍来自每日留存的数据。
  for (const quote of priceLadder(quotes, model)) {
    const date = dateOf(quote.observedAt)
    if (!Number.isFinite(dayTime(date))) continue
    metadata.set(quote.id, { ...quote, archive: metadata.get(quote.id)?.archive })
    const days = byId.get(quote.id) ?? new Map()
    days.set(date, [date, quote.id, quote.value, quote.n ?? null])
    byId.set(quote.id, days)
  }

  const ranked = [...byId.entries()].flatMap(([id, rows]) => {
    const meta = metadata.get(id)
    if (!meta) return []
    const group = trendGroup(meta)
    const points = [...rows.values()].sort(([a], [b]) => a.localeCompare(b)).map(([t, , value, n]) => ({
      t,
      v: usablePrice(value) && (group !== 'market' || n === null || n >= 3) ? value : null,
      note: n !== null ? `${n} 条报价` : undefined,
    }))
    const valid = pricedPoints(points)
    if (!valid.length) return []
    const span = dayTime(valid[valid.length - 1].t) - dayTime(valid[0].t)
    // 指数和原有的 AWS 季度报价沿用各自的间隔。
    const gapDays = group === 'index' ? 400 : meta.source === 'aws' && !meta.archive ? 120 : 3
    const gapDaysUntil = meta.archive && group !== 'index' ? { t: meta.archive.until, days: 100 } : undefined
    const line: RentTrend = {
      key: id, group, label: [meta.label, meta.region].filter(Boolean).join(' · '), points,
      source: meta.sourceUrl ?? meta.label, tone: groupTone[group], dashed: group === 'index',
      dotsOnly: valid.length === 1, gapDays, gapDaysUntil,
    }
    return [{ line, span, count: valid.length }]
  }).sort((a, b) => {
    // 先按组排（比较函数要可传递），组内：指数按点数挑（每日指数比一月一点的转录更能代表走势），其他按覆盖跨度挑
    const byGroup = TREND_GROUP_ORDER.indexOf(a.line.group) - TREND_GROUP_ORDER.indexOf(b.line.group)
    if (byGroup) return byGroup
    if (a.line.group === 'index') return b.count - a.count || b.span - a.span || a.line.key.localeCompare(b.line.key)
    // 跨度和点数都一样时（同一家的几种规格），默认亮最常见的 SXM 版
    const sxm = Number(b.line.key.includes(':SXM:')) - Number(a.line.key.includes(':SXM:'))
    return b.span - a.span || b.count - a.count || sxm || a.line.key.localeCompare(b.line.key)
  })

  const seen = new Set<TrendGroup>()
  return ranked.map(({ line }) => {
    const hidden = line.group === 'spot' || line.group === 'other' || seen.has(line.group)
    seen.add(line.group)
    return { ...line, hidden }
  })
}

function sixMonthsBefore(date: string): number {
  const end = new Date(dayTime(date))
  const year = end.getUTCFullYear(), month = end.getUTCMonth() - 6
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return Date.UTC(year, month, Math.min(end.getUTCDate(), lastDay))
}

const monthLabel = (date: string) => `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月`

export function longTrendSummary(trends: readonly RentTrend[]): string | null {
  // 有每日综合指数（SemiAnalysis，多家报价汇总、2023 年起）就用它讲长期；没有再用最长的市场或新兴云线
  const composite = trends.find(({ key }) => key.startsWith('semianalysis:') && key.includes(':composite:'))
  const spanOf = (trend: RentTrend) => {
    const priced = pricedPoints(trend.points)
    return priced.length ? dayTime(priced[priced.length - 1].t) - dayTime(priced[0].t) : -1
  }
  const longest = trends.filter(({ group }) => group === 'market' || group === 'neocloud')
    .reduce<RentTrend | undefined>((best, trend) => (!best || spanOf(trend) > spanOf(best) ? trend : best), undefined)
  const line = composite ?? longest
  if (!line) return null
  const name = composite ? `把多家报价汇在一起的 ${line.key.split(':')[1]} 租价指数（SemiAnalysis）` : line.label
  const points = pricedPoints(line.points)
  const first = points[0], last = points[points.length - 1]
  if (!first || !last) return null
  const halfYear = sixMonthsBefore(last.t)
  if (dayTime(first.t) > halfYear) return null

  const total = (last.v / first.v - 1) * 100
  const percent = Math.round(Math.abs(total))
  const change = percent === 0 ? '价格基本没变' : `${total > 0 ? '贵' : '便宜'}了 ${percent}%`
  const lead = `${name}，${monthLabel(first.t)}每小时 ${usd(first.v)}，到 ${monthLabel(last.t)}是 ${usd(last.v)}，${change}`
  let baseline = first
  for (const point of points) {
    if (Math.abs(dayTime(point.t) - halfYear) < Math.abs(dayTime(baseline.t) - halfYear)) baseline = point
  }
  if (baseline === first || Math.abs(dayTime(baseline.t) - halfYear) > 31 * DAY) return `${lead}。`

  const recent = last.v - baseline.v
  const recentPct = Math.round(Math.abs(recent / baseline.v) * 100)
  const again = total * recent < 0 ? '又' : ''
  const direction = recent === 0 || recentPct === 0 ? '基本没变' : `${again}${recent > 0 ? '涨' : '降'}了 ${recentPct}%（从 ${usd(baseline.v)} 到 ${usd(last.v)}）`
  return `${lead}；近半年${direction}。`
}
