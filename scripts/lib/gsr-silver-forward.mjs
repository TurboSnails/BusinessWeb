// L-069 前推记录的纯计算部分：金银比 + VIX 双高信号、全仓白银固定两个月的逐笔记账。
// 口径与 docs/research/gsr-silver-forward-2026-11-30/SPEC.md 一致：信号与 L-066 相同，
// 信号日次个交易日收盘买入 SLV（对照同日买入 SPY），买入日加两个月（无对应日取月末），遇休市顺延，到期日收盘卖出。
// 已写入的日读数与已结算的交易只追加、不重算（复权价会随分红整体变动，重算会产生假的改写告警）。
import { repairAdjusted } from './yahoo-dividend-gaps.mjs'

export const LEDGER = 'L-069'
export const SINCE = '2026-12-01'
export const COST = 0.001
export const RANK_WINDOW = 2520
export const RANK_MIN = 1260
export const VIX_LEVEL = 30
export const RANK_LEVEL = 0.9

export function addTwoMonths(day) {
  const [y, m, d] = day.split('-').map(Number)
  const index = y * 12 + (m - 1) + 2
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** 金银比分位：在金、银都有收盘的日子上，取含当天最近 2,520 个读数（至少 1,260 个）中 ≤ 当天比值的占比 */
export function gsrRanks(gold, silver) {
  const rows = [...gold.keys()].filter(d => silver.has(d)).sort()
  const ratios = rows.map(d => gold.get(d) / silver.get(d))
  const out = new Map()
  rows.forEach((day, i) => {
    if (i + 1 < RANK_MIN) return
    const from = Math.max(0, i - RANK_WINDOW + 1)
    let count = 0
    for (let j = from; j <= i; j += 1) if (ratios[j] <= ratios[i]) count += 1
    out.set(day, { ratio: ratios[i], rank: count / (i - from + 1) })
  })
  return out
}

const net = (buy, sell) => (sell / buy) * (1 - COST) ** 2 - 1
const round = (value, digits) => (value == null ? null : Math.round(value * 10 ** digits) / 10 ** digits)

/**
 * 生成新的记录。previous 为已有文件（可为 null）；prices: { spy, slv, gold, silver, vix } 均为 Map(date → close)。
 * 交易日以 SPY 有收盘的日子为准。
 */
export function buildRecord({ previous, prices, generatedAt, since = SINCE }) {
  const days = [...prices.spy.keys()].sort()
  const ranks = gsrRanks(prices.gold, prices.silver)
  const reading = day => {
    const g = ranks.get(day)
    const vix = prices.vix.get(day)
    if (!g || vix == null) return null
    return { ratio: g.ratio, rank: g.rank, vix, on: vix >= VIX_LEVEL && g.rank >= RANK_LEVEL }
  }

  const readings = [...(previous?.readings ?? [])]
  const trades = (previous?.trades ?? []).map(t => ({ ...t }))
  let active = previous ? previous.active : null
  if (active == null) {
    // 首次运行：用起点前的历史确定信号是否已经处在成立状态，持续成立的旧信号不算新信号
    active = false
    for (const day of days) {
      if (day >= since) break
      const r = reading(day)
      if (r) active = r.on
    }
  }
  const lastRecorded = readings.at(-1)?.[0] ?? null
  const indexOf = new Map(days.map((d, i) => [d, i]))

  for (const day of days) {
    if (day < since || (lastRecorded && day <= lastRecorded)) continue
    const r = reading(day)
    if (!r) continue
    const fresh = r.on && !active
    active = r.on
    readings.push([day, round(r.vix, 2), round(r.ratio, 2), round(r.rank, 4), r.on ? 1 : 0, fresh ? 1 : 0])
    if (!fresh) continue
    // 持仓中（卖出日之前）出现的新信号跳过；卖出当天的新信号可以开新的一笔（与 L-066 相同）
    const open = trades.find(t => {
      if (t.status === 'closed') return day < t.sell
      const i = indexOf.get(t.signal)
      const buy = i == null ? undefined : days[i + 1]
      if (!buy) return true
      const sell = days.find(d => d >= addTwoMonths(buy))
      return !sell || day < sell
    })
    if (open) {
      open.skipped = [...(open.skipped ?? []), day]
      continue
    }
    trades.push({ signal: day, vix: round(r.vix, 2), ratio: round(r.ratio, 2), rank: round(r.rank, 4), status: 'pending' })
  }

  for (const trade of trades) {
    if (trade.status === 'closed') continue
    const signalIndex = indexOf.get(trade.signal)
    const buy = signalIndex == null ? undefined : days[signalIndex + 1]
    if (!buy) continue
    if (trade.status === 'pending') {
      Object.assign(trade, {
        status: 'open', buy, expiry: addTwoMonths(buy),
        slvBuy: prices.slv.get(buy) ?? null, spyBuy: prices.spy.get(buy) ?? null,
      })
    }
    // 收益用同一份最新复权序列的两端计算（SPY 分红会让早先存下的复权价整体变动）
    const slvAt = prices.slv.get(trade.buy)
    const spyAt = prices.spy.get(trade.buy)
    if (slvAt == null || spyAt == null) continue
    const sell = days.find(d => d >= trade.expiry)
    if (sell && prices.slv.has(sell)) {
      Object.assign(trade, {
        status: 'closed', sell, slvSell: prices.slv.get(sell), spySell: prices.spy.get(sell),
        slvReturn: round(net(slvAt, prices.slv.get(sell)), 6), spyReturn: round(net(spyAt, prices.spy.get(sell)), 6),
      })
      delete trade.mark
    } else {
      const last = days.filter(d => d >= trade.buy && prices.slv.has(d)).at(-1)
      trade.mark = last ? {
        date: last,
        slvReturn: round(net(slvAt, prices.slv.get(last)), 6),
        spyReturn: round(net(spyAt, prices.spy.get(last)), 6),
      } : null
    }
  }

  return {
    ledger: LEDGER,
    since,
    generatedAt,
    rule: '金银比（GC=F ÷ SI=F）在最近 2,520 个读数的最高 10% 且 VIX ≥ 30，首次成立的次个交易日收盘买入 SLV，固定持有两个月后收盘卖出、换回标普 500；对照同日买卖 SPY。买卖各扣 0.1%。',
    active,
    latest: readings.at(-1) ?? null,
    readings,
    trades,
  }
}

/** 已写入的日读数与已结算交易不得改动 */
export function frozenViolations(previous, next) {
  if (!previous) return []
  const errors = []
  const after = new Map(next.readings.map(r => [r[0], JSON.stringify(r)]))
  for (const row of previous.readings ?? []) {
    if (after.get(row[0]) !== JSON.stringify(row)) errors.push(`读数 ${row[0]}`)
  }
  const trades = new Map(next.trades.map(t => [t.signal, JSON.stringify(t)]))
  for (const trade of previous.trades ?? []) {
    if (trade.status === 'closed' && trades.get(trade.signal) !== JSON.stringify(trade)) errors.push(`交易 ${trade.signal}`)
    if (!trades.has(trade.signal)) errors.push(`交易 ${trade.signal} 被删除`)
  }
  return errors
}

const nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
const nyHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' })

/**
 * Yahoo 日线 → [[纽约日期, 收盘]]。优先复权收盘（SPY 含分红），没有就用收盘。
 * 纽约时间 17 点以前不收当天的 K 线（VIX 16:15 收盘，避免把盘中价当收盘）。
 */
export function parseCloses(body, symbol, now = new Date()) {
  const row = body?.chart?.result?.[0]
  if (row?.meta?.symbol !== symbol || !Array.isArray(row.timestamp)) throw new Error(`${symbol}：Yahoo 返回的品种不符`)
  const adjusted = row.indicators?.adjclose?.[0]?.adjclose
  const close = row.indicators?.quote?.[0]?.close
  const values = Array.isArray(adjusted) && adjusted.length === row.timestamp.length ? adjusted : close
  if (!Array.isArray(values) || values.length !== row.timestamp.length) throw new Error(`${symbol}：缺收盘价`)
  const today = nyDate.format(now)
  const closedToday = Number(nyHour.format(now)) >= 17
  const out = new Map()
  row.timestamp.forEach((ts, i) => {
    const value = values[i]
    if (!Number.isFinite(ts) || !Number.isFinite(value) || value <= 0) return
    const day = nyDate.format(new Date(ts * 1000))
    if (day < today || (day === today && closedToday)) out.set(day, { day, adjusted: value, close: close?.[i] })
  })
  const points = [...out.values()].sort((a, b) => a.day.localeCompare(b.day))
  const prices = values === adjusted ? repairAdjusted(symbol, points) : points.map(p => p.adjusted)
  return points.map((p, i) => [p.day, prices[i]])
}
