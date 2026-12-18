/** Polymarket 预测市场情绪（public/data/polymarket-sentiment.json） */

export type PolyShape = 'binary' | 'exclusive' | 'ladder' | 'deadline'

export type PolyOutcome = { label: string; price: number | null }

export type PolyMarket = {
  id: string
  slug: string
  question: string
  groupItemTitle: string | null
  label?: string
  outcomes: PolyOutcome[]
  price: number | null
  change1d: number | null
  change1w: number | null
  change1m: number | null
  volume: number
  volume24hr: number
  liquidity: number
  endDate: string | null
  /** 周度隐含概率历史 [YYYY-MM-DD, 0–1]，旧数据没有 */
  history?: [string, number][]
}

export type PolyEvent = {
  slug: string
  title: string
  labelZh: string | null
  group: string
  url: string
  kind: 'binary' | 'multi'
  /** 合约形态：决定能不能把「最高 Yes」当成结论 */
  shape: PolyShape
  /** exclusive 的众数档标签；ladder/deadline 为 null */
  leadLabel: string | null
  price: number | null
  change1d: number | null
  change1w: number | null
  change1m: number | null
  volume: number
  volume24hr: number
  liquidity: number
  endDate: string | null
  yesSum?: number | null
  nearResolved?: boolean
  busyLabel?: string | null
  busyPrice?: number | null
  busyChange1d?: number | null
  markets: PolyMarket[]
}

export type PolyGroup = {
  id: string
  label: string
  blurb: string
  events: PolyEvent[]
}

export type PolyMover = {
  slug: string
  title: string
  label: string | null
  url: string
  group: string
  shape?: PolyShape
  price: number
  change1d: number
  volume24hr?: number
  liquidity?: number
}

export type PolymarketSentiment = {
  fetchedAt: string
  groups: PolyGroup[]
  movers: PolyMover[]
  missing: Array<{ slug: string; reason: string }>
  counts: { events: number; markets: number; missing: number }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

function asShape(v: unknown): PolyShape {
  return v === 'exclusive' || v === 'ladder' || v === 'deadline' || v === 'binary' ? v : 'binary'
}

function asMarket(raw: unknown): PolyMarket | null {
  if (!isRecord(raw)) return null
  const slug = str(raw.slug)
  const question = str(raw.question)
  const id = str(raw.id) ?? slug
  if (!slug || !question || !id) return null
  const outcomes = Array.isArray(raw.outcomes)
    ? raw.outcomes.flatMap(o => {
        if (!isRecord(o)) return []
        const label = str(o.label)
        return label ? [{ label, price: num(o.price) }] : []
      })
    : []
  return {
    id,
    slug,
    question,
    groupItemTitle: str(raw.groupItemTitle),
    label: str(raw.label) ?? undefined,
    outcomes,
    price: num(raw.price),
    change1d: num(raw.change1d),
    change1w: num(raw.change1w),
    change1m: num(raw.change1m),
    volume: num(raw.volume) ?? 0,
    volume24hr: num(raw.volume24hr) ?? 0,
    liquidity: num(raw.liquidity) ?? 0,
    endDate: str(raw.endDate),
    history: Array.isArray(raw.history)
      ? raw.history.flatMap(p => Array.isArray(p) && typeof p[0] === 'string' && num(p[1]) != null ? [[p[0], num(p[1])!] as [string, number]] : [])
      : [],
  }
}

function asEvent(raw: unknown): PolyEvent | null {
  if (!isRecord(raw)) return null
  const slug = str(raw.slug)
  const title = str(raw.title)
  const url = str(raw.url)
  const kind = raw.kind === 'multi' ? 'multi' : raw.kind === 'binary' ? 'binary' : null
  if (!slug || !title || !url || !kind) return null
  const markets = (Array.isArray(raw.markets) ? raw.markets : []).map(asMarket).filter((m): m is PolyMarket => Boolean(m))
  if (!markets.length) return null
  const shape = asShape(raw.shape ?? (kind === 'binary' ? 'binary' : 'exclusive'))
  return {
    slug,
    title,
    labelZh: str(raw.labelZh),
    group: str(raw.group) ?? 'macro',
    url,
    kind,
    shape,
    leadLabel: str(raw.leadLabel),
    price: num(raw.price),
    change1d: num(raw.change1d),
    change1w: num(raw.change1w),
    change1m: num(raw.change1m),
    volume: num(raw.volume) ?? 0,
    volume24hr: num(raw.volume24hr) ?? 0,
    liquidity: num(raw.liquidity) ?? 0,
    endDate: str(raw.endDate),
    yesSum: num(raw.yesSum),
    nearResolved: Boolean(raw.nearResolved),
    busyLabel: str(raw.busyLabel),
    busyPrice: num(raw.busyPrice),
    busyChange1d: num(raw.busyChange1d),
    markets,
  }
}

export function parsePolymarketSentiment(raw: unknown): PolymarketSentiment {
  if (!isRecord(raw)) throw new Error('polymarket-sentiment：根节点不是对象')
  const fetchedAt = str(raw.fetchedAt)
  if (!fetchedAt) throw new Error('polymarket-sentiment：缺 fetchedAt')
  const groups = (Array.isArray(raw.groups) ? raw.groups : []).flatMap(g => {
    if (!isRecord(g)) return []
    const id = str(g.id)
    const label = str(g.label)
    if (!id || !label) return []
    return [{
      id,
      label,
      blurb: str(g.blurb) ?? '',
      events: (Array.isArray(g.events) ? g.events : []).map(asEvent).filter((e): e is PolyEvent => Boolean(e)),
    }]
  })
  const movers = (Array.isArray(raw.movers) ? raw.movers : []).flatMap(m => {
    if (!isRecord(m)) return []
    const slug = str(m.slug)
    const title = str(m.title)
    const url = str(m.url)
    const price = num(m.price)
    const change1d = num(m.change1d)
    if (!slug || !title || !url || price == null || change1d == null) return []
    return [{
      slug,
      title,
      label: str(m.label),
      url,
      group: str(m.group) ?? '',
      shape: m.shape ? asShape(m.shape) : undefined,
      price,
      change1d,
      volume24hr: num(m.volume24hr) ?? undefined,
      liquidity: num(m.liquidity) ?? undefined,
    }]
  })
  const missing = (Array.isArray(raw.missing) ? raw.missing : []).flatMap(m => {
    if (!isRecord(m)) return []
    const slug = str(m.slug)
    const reason = str(m.reason)
    return slug && reason ? [{ slug, reason }] : []
  })
  const countsRaw = isRecord(raw.counts) ? raw.counts : {}
  return {
    fetchedAt,
    groups,
    movers,
    missing,
    counts: {
      events: num(countsRaw.events) ?? groups.reduce((s, g) => s + g.events.length, 0),
      markets: num(countsRaw.markets) ?? 0,
      missing: num(countsRaw.missing) ?? missing.length,
    },
  }
}

export const pct = (x: number | null | undefined, digits = 1): string => {
  if (x == null || !Number.isFinite(x)) return '—'
  return `${(x * 100).toFixed(digits)}%`
}

export const signedPctPts = (x: number | null | undefined, digits = 1): string => {
  if (x == null || !Number.isFinite(x)) return '—'
  const pts = x * 100
  const sign = pts > 0 ? '+' : ''
  return `${sign}${pts.toFixed(digits)}pt`
}

export const money = (x: number | null | undefined): string => {
  if (x == null || !Number.isFinite(x)) return '—'
  if (x >= 1e6) return `$${(x / 1e6).toFixed(1)}M`
  if (x >= 1e3) return `$${(x / 1e3).toFixed(0)}K`
  return `$${x.toFixed(0)}`
}

export const changeTone = (x: number | null | undefined): 'up' | 'down' | 'flat' => {
  if (x == null || !Number.isFinite(x) || x === 0) return 'flat'
  return x > 0 ? 'up' : 'down'
}
