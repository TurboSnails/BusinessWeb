/**
 * Polymarket Gamma 公开接口：把事件 / 市场压成站内「预测市场情绪」载荷。
 * 只读发现接口，不下单、不鉴权。
 */

export const GAMMA = 'https://gamma-api.polymarket.com'
export const POLYMARKET_EVENT = 'https://polymarket.com/event'

/** 固定观察名单：宏观 + 股票 / 风险情绪；slug 相对稳定，过期后脚本会记 missing */
export const WATCHLIST = [
  { slug: 'how-many-fed-rate-cuts-in-2026', group: 'macro', labelZh: '2026 年美联储降息次数' },
  { slug: 'what-will-fed-rate-hit-before-2027', group: 'macro', labelZh: '2027 年前联邦基金利率触及' },
  { slug: 'us-recession-by-end-of-2026', group: 'macro', labelZh: '2026 年底前美国衰退' },
  { slug: 'how-high-will-inflation-get-in-2026', group: 'macro', labelZh: '2026 年通胀能到多高' },
  { slug: 'how-high-will-us-unemployment-go-in-2026', group: 'macro', labelZh: '2026 年失业率能到多高' },
  { slug: 'how-high-will-10-year-treasury-yield-go-before-2027', group: 'macro', labelZh: '2027 年前 10 年美债收益率' },
  { slug: 'china-annual-gdp-growth-2026', group: 'macro', labelZh: '中国 2026 年 GDP 增速' },
  { slug: 'spx-hit-dec-2026', group: 'equity', labelZh: '标普 500 年底触及' },
  { slug: 'largest-company-end-of-december-2026', group: 'equity', labelZh: '2026 年末市值最大公司' },
  { slug: 'ai-bubble-burst-by', group: 'equity', labelZh: 'AI 泡沫何时破裂' },
  { slug: 'nvidias-market-cap-end-of-2026', group: 'equity', labelZh: '英伟达 2026 年末市值' },
  { slug: 'nyse-marketwide-circuit-breaker-before-2027', group: 'equity', labelZh: '2027 年前纽交所熔断' },
  { slug: 'crude-oil-all-time-high-by', group: 'equity', labelZh: '原油创历史新高' },
]

export const GROUPS = [
  { id: 'macro', label: '宏观', blurb: '利率、衰退、通胀、就业、债市与中国增长' },
  { id: 'equity', label: '股市与风险', blurb: '指数、巨头市值、AI 泡沫、熔断与商品' },
]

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
  return {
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

/**
 * 事件 → 展示行。单市场用 binary；多市场用 multi（按 Yes 价排序，最多留 8 个活跃桶）。
 */
export function normalizeEvent(event, meta = {}) {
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

  const base = {
    slug,
    title,
    labelZh: meta.labelZh ?? null,
    group: meta.group ?? 'macro',
    url: `${POLYMARKET_EVENT}/${slug}`,
    volume,
    volume24hr,
    liquidity,
    endDate,
  }

  if (markets.length === 1) {
    const m = markets[0]
    return {
      ...base,
      kind: 'binary',
      price: m.price,
      change1d: m.change1d,
      change1w: m.change1w,
      change1m: m.change1m,
      markets: [m],
    }
  }

  const ranked = [...markets].sort((a, b) => (b.price ?? -1) - (a.price ?? -1))
  const top = ranked.slice(0, 8)
  return {
    ...base,
    kind: 'multi',
    // 多结果：用当前最高隐含概率那一档的日变动代表「主导情景在漂移」
    price: top[0]?.price ?? null,
    change1d: top[0]?.change1d ?? null,
    change1w: top[0]?.change1w ?? null,
    change1m: top[0]?.change1m ?? null,
    markets: top.map(m => ({
      ...m,
      label: m.groupItemTitle || m.question,
    })),
  }
}

/** 日变动绝对值最大的若干条（含 multi 里每一档），用来做「情绪变化」头条 */
export function pickMovers(events, limit = 8) {
  const rows = []
  for (const ev of events) {
    if (!ev) continue
    if (ev.kind === 'binary') {
      if (ev.change1d == null || ev.price == null) continue
      rows.push({
        slug: ev.slug,
        title: ev.labelZh || ev.title,
        label: null,
        url: ev.url,
        group: ev.group,
        price: ev.price,
        change1d: ev.change1d,
      })
      continue
    }
    for (const m of ev.markets ?? []) {
      if (m.change1d == null || m.price == null) continue
      rows.push({
        slug: ev.slug,
        title: ev.labelZh || ev.title,
        label: m.label || m.groupItemTitle || m.question,
        url: ev.url,
        group: ev.group,
        price: m.price,
        change1d: m.change1d,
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
  for (const id of Object.keys(byGroup)) {
    byGroup[id].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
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
