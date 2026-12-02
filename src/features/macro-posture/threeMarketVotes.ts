// L-117 C1 三地分仓位读数（public/data/three-market-votes.json）：解析与展示模型（纯函数）。
// 票的含义与 scripts/lib/three-market-votes.mjs 一致：votes.* 为 true = 不利，false = 有利，null = 缺数据。
// 仓位 = 有利票数 ÷ 4；任一票缺数据则算不出。这里按票重新数，不依赖文件里的 favorable / share。

export type VoteKey = 'valuation' | 'trend' | 'liquidity' | 'global'
export type Vote = boolean | null
export type VotesMarketId = 'A' | 'H'

export const VOTE_KEYS: readonly VoteKey[] = ['valuation', 'trend', 'liquidity', 'global']

export type InputPoint = { value: number | null; date: string | null }

export type MarketReading = {
  votes: Record<VoteKey, Vote>
  inputs: {
    pe: InputPoint & { percentile: number | null }
    price: InputPoint
    rate: InputPoint
    ratePrev3: InputPoint
    tier: { value: string | null; status: string | null }
  }
}

export type VotesSnapshot = {
  month: string
  markets: Partial<Record<VotesMarketId, MarketReading>>
}

export type ThreeMarketVotes = {
  since: string | null
  firstJudge: string | null
  latestFirstJudge: string | null
  /** 当月预估（不冻结） */
  current: VotesSnapshot | null
  /** 已冻结的月末读数，按月份升序 */
  rows: VotesSnapshot[]
}

// ───────── 解析 ─────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const vote = (v: unknown): Vote => (typeof v === 'boolean' ? v : null)

function point(raw: unknown): InputPoint {
  if (!isRecord(raw)) return { value: null, date: null }
  return { value: num(raw.value), date: str(raw.date) }
}

function parseReading(raw: unknown): MarketReading | undefined {
  if (!isRecord(raw) || !isRecord(raw.votes)) return undefined
  const votes = raw.votes
  const inputs = isRecord(raw.inputs) ? raw.inputs : {}
  const pe = isRecord(inputs.pe) ? inputs.pe : {}
  const tier = isRecord(inputs.tier) ? inputs.tier : {}
  return {
    votes: {
      valuation: vote(votes.valuation),
      trend: vote(votes.trend),
      liquidity: vote(votes.liquidity),
      global: vote(votes.global),
    },
    inputs: {
      pe: { ...point(pe), percentile: num(pe.percentile) },
      price: point(inputs.price),
      rate: point(inputs.rate),
      ratePrev3: point(inputs.ratePrev3),
      tier: { value: str(tier.value), status: str(tier.status) },
    },
  }
}

function parseSnapshot(raw: unknown): VotesSnapshot | null {
  if (!isRecord(raw) || !isMonth(raw.month) || !isRecord(raw.markets)) return null
  const markets: VotesSnapshot['markets'] = {}
  const a = parseReading(raw.markets.A)
  const h = parseReading(raw.markets.H)
  if (a) markets.A = a
  if (h) markets.H = h
  return { month: raw.month, markets }
}

/** 载荷（已拆外壳）→ ThreeMarketVotes；结构不对时抛错。 */
export function parseThreeMarketVotes(payload: unknown): ThreeMarketVotes {
  if (!isRecord(payload)) throw new Error('三地分仓位读数结构异常')
  const rows = (Array.isArray(payload.rows) ? payload.rows : [])
    .map(parseSnapshot)
    .filter((r): r is VotesSnapshot => r != null)
    .sort((a, b) => a.month.localeCompare(b.month))
  const current = parseSnapshot(payload.current)
  if (!current && rows.length === 0) throw new Error('三地分仓位读数为空')
  return {
    since: isMonth(payload.since) ? payload.since : null,
    firstJudge: isMonth(payload.firstJudge) ? payload.firstJudge : null,
    latestFirstJudge: isMonth(payload.latestFirstJudge) ? payload.latestFirstJudge : null,
    current,
    rows,
  }
}

// ───────── 展示模型 ─────────

export type VoteState = 'favorable' | 'unfavorable' | 'missing'

export const VOTE_STATE_LABEL: Record<VoteState, string> = {
  favorable: '有利',
  unfavorable: '不利',
  missing: '缺数据',
}

export const VOTE_LABEL: Record<VoteKey, string> = {
  valuation: '本地估值',
  trend: '本地趋势',
  liquidity: '本地资金面',
  global: '全球（美国宏观攻守）',
}

const TIER_LABEL: Record<string, string> = {
  offense: '进攻',
  'lean-offense': '偏进攻',
  neutral: '中性',
  'lean-defense': '偏防守',
  defense: '防守',
}

type MarketCopy = { label: string; index: string; pe: string; rate: string; weight: number }

const MARKET_COPY: Record<VotesMarketId, MarketCopy> = {
  A: { label: 'A股', index: '沪深300', pe: '沪深300 滚动 PE', rate: '3M Shibor', weight: 0.36 },
  H: { label: '港股', index: '恒指', pe: '恒指 PE', rate: '1M HIBOR', weight: 0.21 },
}

export type VoteRowView = {
  key: VoteKey
  label: string
  state: VoteState
  stateLabel: string
  detail: string
}

export type ShareView = {
  month: string
  favorable: number | null
  missing: number
  share: number | null
  /** 「75%」或「暂缺 1 张票，算不出」 */
  shareText: string
}

export type MarketVotesView = ShareView & {
  marketLabel: string
  monthLabel: string
  /** true = 当月预估（未冻结）；false = 已冻结的月末读数 */
  estimate: boolean
  rows: VoteRowView[]
  /** 换算到 43 / 36 / 21 组合里的一句话；算不出时为 null */
  portfolioText: string | null
  /** 当前展示的是预估时，附上最近一次冻结读数 */
  frozen: ShareView | null
  since: string | null
  firstJudge: string | null
  latestFirstJudge: string | null
}

export function voteState(v: Vote): VoteState {
  if (v == null) return 'missing'
  return v ? 'unfavorable' : 'favorable'
}

/** 按票数出仓位：任一票缺数据 → share 为 null。 */
export function shareFromVotes(votes: Record<VoteKey, Vote>): Omit<ShareView, 'month' | 'shareText'> {
  const missing = VOTE_KEYS.filter(k => votes[k] == null).length
  if (missing > 0) return { favorable: null, missing, share: null }
  const favorable = VOTE_KEYS.filter(k => votes[k] === false).length
  return { favorable, missing: 0, share: favorable / VOTE_KEYS.length }
}

const pct = (ratio: number): string => `${Math.round(ratio * 100)}%`
const fixed2 = (v: number): string => v.toFixed(2)
const at = (date: string | null): string => (date ? `（${date}）` : '')

export function monthLabel(month: string): string {
  const [y, m] = month.split('-')
  return `${y} 年 ${Number(m)} 月`
}

function shareView(month: string, votes: Record<VoteKey, Vote>): ShareView {
  const s = shareFromVotes(votes)
  return {
    month,
    ...s,
    shareText: s.share == null ? `暂缺 ${s.missing} 张票，算不出` : pct(s.share),
  }
}

function valuationDetail(copy: MarketCopy, pe: MarketReading['inputs']['pe']): string {
  if (pe.value == null) return `${copy.pe}暂无读数`
  const head = `${copy.pe} ${fixed2(pe.value)} 倍${at(pe.date)}`
  if (pe.percentile == null) return `${head}，近 10 年数据不够，算不出分位（≥ 80% 才算偏贵）`
  return `${head}，近 10 年分位 ${pct(pe.percentile)}（≥ 80% 才算偏贵）`
}

function trendDetail(copy: MarketCopy, price: InputPoint, v: Vote, month: string): string {
  if (price.value == null) return `${copy.index}还没有 ${Number(month.slice(5))} 月的收盘价，这张票暂缺`
  const head = `${copy.index} ${fixed2(price.value)} 点${at(price.date)}`
  if (v == null) return `${head}，近 10 个月的月末价不齐，算不出均线`
  return v
    ? `${head}，低于近 10 个月月末均价（跌破才算不利）`
    : `${head}，不低于近 10 个月月末均价（跌破才算不利）`
}

function liquidityDetail(copy: MarketCopy, rate: InputPoint, prev: InputPoint): string {
  if (rate.value == null || prev.value == null) return `${copy.rate}缺本月或 3 个月前的读数，这张票暂缺`
  const delta = rate.value - prev.value
  const move = Math.abs(delta) < 0.005
    ? '基本持平'
    : `${delta > 0 ? '升' : '降'} ${fixed2(Math.abs(delta))} 个百分点`
  return `${copy.rate} ${fixed2(rate.value)}%${at(rate.date)}，3 个月前 ${fixed2(prev.value)}%${at(prev.date)}，${move}（升 1 个百分点以上才算不利）`
}

function globalDetail(tier: MarketReading['inputs']['tier']): string {
  if (!tier.value) return '美国宏观攻守暂无档位，这张票暂缺'
  const name = TIER_LABEL[tier.value] ?? tier.value
  const status = tier.status === 'official' ? '月末正式定档' : '估计，等月末正式定档'
  return `美国宏观攻守：${name}（${status}）；偏防守或防守才算不利`
}

export function voteRows(id: VotesMarketId, reading: MarketReading, month: string): VoteRowView[] {
  const copy = MARKET_COPY[id]
  const { inputs, votes } = reading
  const detail: Record<VoteKey, string> = {
    valuation: valuationDetail(copy, inputs.pe),
    trend: trendDetail(copy, inputs.price, votes.trend, month),
    liquidity: liquidityDetail(copy, inputs.rate, inputs.ratePrev3),
    global: globalDetail(inputs.tier),
  }
  return VOTE_KEYS.map(key => {
    const state = voteState(votes[key])
    return { key, label: VOTE_LABEL[key], state, stateLabel: VOTE_STATE_LABEL[state], detail: detail[key] }
  })
}

function portfolioText(id: VotesMarketId, share: number | null): string | null {
  if (share == null) return null
  const copy = MARKET_COPY[id]
  const total = Math.round(copy.weight * 100)
  // share 只取 0 / 0.25 / 0.5 / 0.75 / 1，乘整数百分比是精确值
  const held = total * share
  const trim = (v: number): string => String(Number(v.toFixed(2)))
  return `组合按美股 43% / A股 36% / 港股 21% 分，${copy.label}那 ${total}% 里拿 ${trim(held)}%，其余 ${trim(total - held)}% 放人民币现金；美股不受影响。`
}

/** 当前读数（优先当月预估，没有则用最近冻结行）→ 某一市场的展示模型；该市场无读数时返回 null。 */
export function buildMarketVotesView(data: ThreeMarketVotes, market: 'cn' | 'hk'): MarketVotesView | null {
  const id: VotesMarketId = market === 'cn' ? 'A' : 'H'
  const latestFrozen = [...data.rows].reverse().find(r => r.markets[id]) ?? null
  const currentReading = data.current?.markets[id]
  const snapshot = currentReading ? data.current : latestFrozen
  const reading = snapshot?.markets[id]
  if (!snapshot || !reading) return null
  const estimate = snapshot === data.current
  const main = shareView(snapshot.month, reading.votes)
  const frozenReading = estimate ? latestFrozen?.markets[id] : undefined
  return {
    ...main,
    marketLabel: MARKET_COPY[id].label,
    monthLabel: monthLabel(snapshot.month),
    estimate,
    rows: voteRows(id, reading, snapshot.month),
    portfolioText: portfolioText(id, main.share),
    frozen: estimate && latestFrozen && frozenReading ? shareView(latestFrozen.month, frozenReading.votes) : null,
    since: data.since,
    firstJudge: data.firstJudge,
    latestFirstJudge: data.latestFirstJudge,
  }
}
