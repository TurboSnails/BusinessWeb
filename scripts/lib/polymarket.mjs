/**
 * Polymarket Gamma 公开接口：把事件 / 市场压成站内「预测市场情绪」载荷。
 * 只读发现接口，不下单、不鉴权。
 *
 * 合约形态（shape）决定怎么读，不能一律拿「Yes 最高的那档」当结论：
 * - binary：单一是否
 * - exclusive：互斥分档（次数、谁最大、增速区间），Yes 之和约 1，最大档≈众数
 * - ladder：触及 / 高过某阈值，档位不互斥，最高 Yes 往往没意义
 * - deadline：某日前是否发生，较晚截止日期概率应 ≥ 较早的
 */

export const GAMMA = 'https://gamma-api.polymarket.com'
/** 价格历史：旧的 clob.polymarket.com/prices-history 已停用（2026-12 返回 retired），改用 data-api v2 */
export const PRICE_HISTORY = 'https://data-api.polymarket.com/v2/prices-history'
export const POLYMARKET_EVENT = 'https://polymarket.com/event'

/** 日变动头条：太薄的盘不配上头条 */
export const MOVER_MIN_ABS = 0.008
export const MOVER_MIN_VOL24 = 500

/** 固定观察名单：宏观 + 股票 / 风险情绪；slug 相对稳定，过期后脚本会记 missing */
export const WATCHLIST = [
  { slug: 'fed-decision-in-january-20260729233815502', group: 'macro', labelZh: '2027 年 1 月美联储议息决定', shape: 'exclusive' },
  { slug: 'how-many-fed-rate-cuts-in-2027', group: 'macro', labelZh: '2027 年美联储降息次数', shape: 'exclusive' },
  { slug: 'what-will-the-fed-rate-be-at-the-end-of-2027', group: 'macro', labelZh: '2027 年底联邦基金利率', shape: 'exclusive' },
  { slug: 'us-recession-by-end-of-2027-20260807185409760', group: 'macro', labelZh: '2027 年底前美国衰退', shape: 'binary' },
  { slug: 'how-many-fed-rate-cuts-in-2026', group: 'macro', labelZh: '2026 年美联储降息次数', shape: 'exclusive' },
  { slug: 'what-will-fed-rate-hit-before-2027', group: 'macro', labelZh: '2027 年前联邦基金利率触及', shape: 'ladder' },
  { slug: 'us-recession-by-end-of-2026', group: 'macro', labelZh: '2026 年底前美国衰退', shape: 'binary' },
  { slug: 'how-high-will-inflation-get-in-2026', group: 'macro', labelZh: '2026 年通胀能到多高', shape: 'ladder' },
  { slug: 'how-high-will-us-unemployment-go-in-2026', group: 'macro', labelZh: '2026 年失业率能到多高', shape: 'ladder' },
  { slug: 'how-high-will-10-year-treasury-yield-go-before-2027', group: 'macro', labelZh: '2027 年前 10 年美债收益率', shape: 'ladder' },
  { slug: 'china-annual-gdp-growth-2026', group: 'macro', labelZh: '中国 2026 年 GDP 增速', shape: 'exclusive' },
  { slug: 'spx-hit-dec-2026', group: 'equity', labelZh: '标普 500 年底触及', shape: 'ladder' },
  { slug: 'largest-company-end-of-december-2026', group: 'equity', labelZh: '2026 年末市值最大公司', shape: 'exclusive' },
  { slug: 'largest-company-end-of-december-2027', group: 'equity', labelZh: '2027 年末市值最大公司', shape: 'exclusive' },
  { slug: 'sp-500-bear-market-by', group: 'equity', labelZh: '标普 500 何时进入熊市', shape: 'deadline' },
  { slug: 'nvidias-market-cap-end-of-2026', group: 'equity', labelZh: '英伟达 2026 年末市值', shape: 'exclusive' },
  { slug: 'nyse-marketwide-circuit-breaker-before-2027', group: 'equity', labelZh: '2027 年前纽交所熔断', shape: 'deadline' },
  { slug: 'crude-oil-all-time-high-by', group: 'equity', labelZh: '原油创历史新高', shape: 'deadline' },
]

export const GROUPS = [
  { id: 'macro', label: '宏观', blurb: '利率、衰退、通胀、就业、债市与中国增长' },
  { id: 'equity', label: '股市与风险', blurb: '指数、巨头市值、AI 泡沫、熔断与商品' },
]

export const SHAPE_BLURB = {
  exclusive: '互斥分档：Yes 价最高的那档，是眼下钱押得最多的结果。',
  ladder: '台阶合约：问的是「会不会碰到某条线」，各档不互斥，别把最高那档当成唯一答案。',
  deadline: '期限合约：较晚的截止日期，概率通常不低于较早的；看的是「最晚到哪天」。',
  binary: '是否合约：Yes 价就是「会发生」的隐含概率。',
}

const num = v => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

const parseJsonArray = raw => {
  if (Array.isArray(raw)) return raw
  if (typeof raw !== 'string' || !raw) return []
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** 取 Yes / Up 一侧的隐含概率；多结果市场取第一个 outcome 价 */
export function primaryPrice(market) {
  const outcomes = parseJsonArray(market?.outcomes).map(String)
  const prices = parseJsonArray(market?.outcomePrices).map(num)
  if (!outcomes.length || !prices.length) return num(market?.lastTradePrice)
  const idx = outcomes.findIndex(o => /^(yes|up)$/i.test(o.trim()))
  return prices[idx >= 0 ? idx : 0]
}

export function normalizeMarket(market) {
  if (!market || typeof market !== 'object') return null
  const slug = typeof market.slug === 'string' ? market.slug : null
  const question = typeof market.question === 'string' ? market.question : null
  if (!slug || !question) return null
  const outcomes = parseJsonArray(market.outcomes).map(String)
  const prices = parseJsonArray(market.outcomePrices).map(num)
  const price = primaryPrice(market)
  const tokens = parseJsonArray(market.clobTokenIds).map(String)
  const yesIdx = outcomes.findIndex(o => /^(yes|up)$/i.test(o.trim()))
  return {
    // 只给抓价格历史用，写盘前由 attachHistory 去掉
    tokenId: tokens[yesIdx >= 0 ? yesIdx : 0] ?? null,
    id: String(market.id ?? slug),
    slug,
    question,
    groupItemTitle: typeof market.groupItemTitle === 'string' ? market.groupItemTitle : null,
    outcomes: outcomes.map((label, i) => ({ label, price: prices[i] ?? null })),
    price,
    change1d: num(market.oneDayPriceChange),
    change1w: num(market.oneWeekPriceChange),
    change1m: num(market.oneMonthPriceChange),
    volume: num(market.volumeNum ?? market.volume) ?? 0,
    volume24hr: num(market.volume24hr) ?? 0,
    liquidity: num(market.liquidityNum ?? market.liquidity) ?? 0,
    endDate: typeof market.endDate === 'string' ? market.endDate.slice(0, 10) : null,
    closed: Boolean(market.closed),
    active: market.active !== false,
  }
}

/** Yes 价之和：≈1 视为互斥分档；明显偏离则多半是台阶 / 期限 */
export function sumYes(markets) {
  return markets.reduce((s, m) => s + (m.price ?? 0), 0)
}

export function inferShape(markets, hinted) {
  if (hinted === 'binary' || hinted === 'exclusive' || hinted === 'ladder' || hinted === 'deadline') return hinted
  if (markets.length <= 1) return 'binary'
  const s = sumYes(markets)
  if (s >= 0.85 && s <= 1.15) return 'exclusive'
  return 'ladder'
}

/** 从标签里抠可排序的键：日期、百分数、金额、次数 */
export function sortKey(label) {
  const t = String(label || '')
  const iso = t.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return Date.parse(`${iso[1]}-${iso[2]}-${iso[3]}`) || 0
  const mon = t.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})/i)
  if (mon) return Date.parse(`${mon[1]} ${mon[2]}, ${mon[3]}`) || 0
  const pct = t.match(/(-?\d+(?:\.\d+)?)\s*%/)
  if (pct) return Number(pct[1])
  const money = t.match(/\$?\s*([\d,]+(?:\.\d+)?)\s*([KMBT])?/i)
  if (money) {
    const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[(money[2] || '').toUpperCase()] || 1
    return Number(money[1].replace(/,/g, '')) * mult
  }
  const n = t.match(/^-?\d+/)
  return n ? Number(n[0]) : Number.POSITIVE_INFINITY
}

function orderMarkets(markets, shape) {
  const withLabel = markets.map(m => ({
    ...m,
    label: m.groupItemTitle || m.question,
  }))
  if (shape === 'exclusive') {
    return [...withLabel].sort((a, b) => (b.price ?? -1) - (a.price ?? -1)).slice(0, 8)
  }
  // ladder / deadline：按阈值或日期排，最多 8 档；不够再按成交补。
  // 期限档的标签常常不带年份（June 30 / December 31），按合约自己的截止日排。
  const key = shape === 'deadline' ? m => Date.parse(m.endDate ?? '') || sortKey(m.label) : m => sortKey(m.label)
  const ordered = [...withLabel].sort((a, b) => key(a) - key(b))
  if (ordered.length <= 8) return ordered
  // 太多时：保留排序两端 + 成交额最大的中间档
  const byVol = [...withLabel].sort((a, b) => (b.volume24hr + b.volume * 0.01) - (a.volume24hr + a.volume * 0.01))
  const keep = new Map()
  for (const m of ordered.slice(0, 2)) keep.set(m.id, m)
  for (const m of ordered.slice(-2)) keep.set(m.id, m)
  for (const m of byVol) {
    if (keep.size >= 8) break
    keep.set(m.id, m)
  }
  return [...keep.values()].sort((a, b) => key(a) - key(b))
}

export function isNearResolved(shape, price, endDate, asOf = new Date()) {
  if (price != null && (price >= 0.9 || price <= 0.1)) return true
  if (!endDate) return false
  const end = Date.parse(endDate)
  if (!Number.isFinite(end)) return false
  const days = (end - asOf.getTime()) / 86_400_000
  return days >= 0 && days <= 21
}

/**
 * 事件 → 展示行。
 * exclusive：事件价 = 众数档 Yes；ladder/deadline：事件价留空，避免把「最高档」误读成结论。
 */
export function normalizeEvent(event, meta = {}, asOf = new Date()) {
  if (!event || typeof event !== 'object') return null
  const slug = typeof event.slug === 'string' ? event.slug : null
  const title = typeof event.title === 'string' ? event.title : null
  if (!slug || !title) return null
  const markets = (Array.isArray(event.markets) ? event.markets : [])
    .map(normalizeMarket)
    .filter(Boolean)
    .filter(m => !m.closed && m.active)
  if (!markets.length) return null

  const volume = num(event.volume) ?? markets.reduce((s, m) => s + m.volume, 0)
  const volume24hr = markets.reduce((s, m) => s + m.volume24hr, 0)
  const liquidity = num(event.liquidity) ?? markets.reduce((s, m) => s + m.liquidity, 0)
  const endDate = typeof event.endDate === 'string'
    ? event.endDate.slice(0, 10)
    : markets.map(m => m.endDate).filter(Boolean).sort().at(-1) ?? null

  const shape = markets.length === 1 ? 'binary' : inferShape(markets, meta.shape)
  const ordered = orderMarkets(markets, shape)
  const yesSum = sumYes(ordered)

  const base = {
    slug,
    title,
    labelZh: meta.labelZh ?? null,
    group: meta.group ?? 'macro',
    url: `${POLYMARKET_EVENT}/${slug}`,
    shape,
    yesSum: Math.round(yesSum * 1000) / 1000,
    volume,
    volume24hr,
    liquidity,
    endDate,
  }

  if (shape === 'binary') {
    const m = ordered[0]
    return {
      ...base,
      kind: 'binary',
      leadLabel: null,
      price: m.price,
      change1d: m.change1d,
      change1w: m.change1w,
      change1m: m.change1m,
      nearResolved: isNearResolved('binary', m.price, endDate, asOf),
      markets: ordered,
    }
  }

  if (shape === 'exclusive') {
    const top = ordered[0]
    return {
      ...base,
      kind: 'multi',
      leadLabel: top?.label ?? null,
      price: top?.price ?? null,
      change1d: top?.change1d ?? null,
      change1w: top?.change1w ?? null,
      change1m: top?.change1m ?? null,
      nearResolved: isNearResolved('exclusive', top?.price, endDate, asOf),
      markets: ordered,
    }
  }

  // ladder / deadline：不给事件级「结论价」，只展示分档
  const busiest = [...ordered].sort((a, b) => (b.volume24hr - a.volume24hr) || (b.volume - a.volume))[0]
  return {
    ...base,
    kind: 'multi',
    leadLabel: null,
    price: null,
    change1d: null,
    change1w: null,
    change1m: null,
    nearResolved: isNearResolved(shape, null, endDate, asOf),
    // 给 UI 一个「今天最活跃档」提示，不当结论
    busyLabel: busiest?.label ?? null,
    busyPrice: busiest?.price ?? null,
    busyChange1d: busiest?.change1d ?? null,
    markets: ordered,
  }
}

/** 日变动绝对值最大的若干条；滤掉薄盘噪声 */
export function pickMovers(events, limit = 8, {
  minAbs = MOVER_MIN_ABS,
  minVol24 = MOVER_MIN_VOL24,
} = {}) {
  const rows = []
  for (const ev of events) {
    if (!ev) continue
    if (ev.kind === 'binary') {
      if (ev.change1d == null || ev.price == null) continue
      if (Math.abs(ev.change1d) < minAbs) continue
      if ((ev.volume24hr ?? 0) < minVol24) continue
      rows.push({
        slug: ev.slug,
        title: ev.labelZh || ev.title,
        label: null,
        url: ev.url,
        group: ev.group,
        shape: ev.shape,
        price: ev.price,
        change1d: ev.change1d,
        volume24hr: ev.volume24hr ?? 0,
        liquidity: ev.liquidity ?? 0,
      })
      continue
    }
    for (const m of ev.markets ?? []) {
      if (m.change1d == null || m.price == null) continue
      if (Math.abs(m.change1d) < minAbs) continue
      if ((m.volume24hr ?? 0) < minVol24) continue
      rows.push({
        slug: ev.slug,
        title: ev.labelZh || ev.title,
        label: m.label || m.groupItemTitle || m.question,
        url: ev.url,
        group: ev.group,
        shape: ev.shape,
        price: m.price,
        change1d: m.change1d,
        volume24hr: m.volume24hr ?? 0,
        liquidity: m.liquidity ?? 0,
      })
    }
  }
  return rows
    .sort((a, b) => Math.abs(b.change1d) - Math.abs(a.change1d))
    .slice(0, limit)
}

export function buildPayload({ events, missing = [], fetchedAt }) {
  const list = events.filter(Boolean)
  const byGroup = Object.fromEntries(GROUPS.map(g => [g.id, []]))
  for (const ev of list) {
    const g = byGroup[ev.group] ? ev.group : 'macro'
    byGroup[g].push(ev)
  }
  // 快到期 / 基本定了的沉底，先看还有悬念的
  const rank = ev => {
    const resolved = ev.nearResolved ? 0 : 1
    return resolved * 1e15 + (ev.volume24hr || 0) * 1e3 + (ev.volume || 0)
  }
  for (const id of Object.keys(byGroup)) {
    byGroup[id].sort((a, b) => rank(b) - rank(a))
  }
  return {
    fetchedAt,
    groups: GROUPS.map(g => ({
      id: g.id,
      label: g.label,
      blurb: g.blurb,
      events: byGroup[g.id] ?? [],
    })),
    movers: pickMovers(list),
    missing,
    counts: {
      events: list.length,
      markets: list.reduce((s, e) => s + (e.markets?.length ?? 0), 0),
      missing: missing.length,
    },
  }
}

/** data-api 日度价格 → 每周最后一个观测 + 最新一点，[YYYY-MM-DD, 概率]，四位小数。 */
export function weeklyHistory(rows) {
  const points = (Array.isArray(rows) ? rows : [])
    .map(r => [Number(r?.timestamp), Number(r?.price)])
    .filter(([t, p]) => Number.isFinite(t) && t > 0 && Number.isFinite(p) && p >= 0 && p <= 1)
    .sort((a, b) => a[0] - b[0])
  if (!points.length) return []
  const byWeek = new Map()
  for (const [t, p] of points) {
    const day = new Date(t * 1000)
    const monday = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - ((day.getUTCDay() + 6) % 7)))
    byWeek.set(monday.toISOString().slice(0, 10), [t, p])
  }
  return [...byWeek.values()].map(([t, p]) => [new Date(t * 1000).toISOString().slice(0, 10), Math.round(p * 1e4) / 1e4])
}

/** 给事件里每个展示的合约挂上价格历史；拿不到就留空数组，不影响其余字段。 */
export async function attachHistory(event, fetchHistory) {
  const markets = []
  for (const { tokenId, ...m } of event.markets) {
    let history = []
    if (tokenId) {
      try { history = weeklyHistory(await fetchHistory(tokenId)) } catch { history = [] }
    }
    markets.push({ ...m, history })
  }
  return { ...event, markets }
}
