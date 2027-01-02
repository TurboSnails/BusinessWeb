// 短线题材页（/invest/short-term-theme）「今天的读数」的纯计算。口径对齐 docs/research/short-term-theme-2026-12-23/signals.py，
// 差别在数据：站内全市场日线快照最多约 130 天（回测用 250 日分位），行业用东财当前行业分类（回测用时点申万二级）。
import { limitPrice } from './kpl-review-lib.mjs'

export const FULL_WINDOW = 250
export const ITEM_MIN = 60 // 情绪四项的分位至少要这么多天
export const SCORE_MIN = 20 // 综合分自己的分位至少要这么多个分数
export const ICE_Q = 0.1
export const ICE_GAP = 5
export const ICE_WINDOW = 3
export const ICE_HEIGHT = 3 // 冰点当天最高板不超过 3
export const ICE_PEAK_DAYS = 20 // 且近 20 天出现过 5 板以上
export const RUN_MIN = 5 // 周期总龙头：连板峰值 ≥ 5
export const RUN_REAL = 2 // 其中非一字板 ≥ 2
export const LEADER_LOOKBACK = 120
export const THEME_MIN = 3
export const THEME_LIFT = 3 // 行业涨停占比至少是全市场的 3 倍
export const THEME_QUIET = 60
export const RECENT = 10
export const NEW_STOCK_DAYS = 120
export const STIR_QUIET = 61 // 含当天 61 天每天涨停都少于 3 只
export const STIR_UP = 0.05
export const STIR_JUMP = 0.1 // 大涨股占比：近 2 天平均比前 3 天平均多 10 个百分点
export const STIR_STOCKS = 3 // 近 2 天至少 3 只不同的股票大涨
export const STIR_MAX_RET20 = 0.1
export const STIR_MIN_MEMBERS = 10

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)
const round = (x, n = 2) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)

export const limitRate = (code, name) => {
  if (/ST/i.test(name)) return 5
  if (/^(30|68)/.test(code)) return 20
  if (/^(4|8|92)/.test(code)) return 30
  return 10
}

/** 与 pandas rolling rank(pct=True) 一致：最后一个值在窗口里的名次（并列取平均）÷ 个数 */
export function pctRank(values, i, window, min) {
  const x = values[i]
  if (x === null || x === undefined) return { rank: null, n: 0 }
  const w = values.slice(Math.max(0, i - window + 1), i + 1).filter((v) => v !== null && v !== undefined)
  if (w.length < min) return { rank: null, n: w.length }
  let less = 0, eq = 0
  for (const v of w) { if (v < x) less++; else if (v === x) eq++ }
  return { rank: (less + (eq + 1) / 2) / w.length, n: w.length }
}

/**
 * 逐日逐股状态。days: 升序 [{date, source, rows: Map(code → {o,h,l,c,p?})}]；meta: Map(code → {name, industry})。
 * 停牌 = 当天缺行：连板数保持不变，复牌那天再判断。ST 与记录期内上市不满 120 天的股票不进任何统计。
 */
export function buildPanel(days, meta) {
  const state = new Map() // code → {close, adj, boards, seen, fresh}
  return days.map((day, i) => {
    const tol = day.source === 'sina' ? 0.0051 : 0.011 // 前复权回补的历史价有舍入误差
    const stocks = new Map()
    for (const [code, r] of day.rows) {
      let s = state.get(code)
      if (!s) state.set(code, (s = { close: null, adj: 1, boards: 0, seen: 0, fresh: i > 0 }))
      const prev = r.p ?? s.close
      const ret = prev ? r.c / prev - 1 : null
      if (ret !== null) s.adj *= 1 + ret
      s.close = r.c
      s.seen++
      const info = meta.get(code)
      const name = info?.name ?? code
      const ok = !/ST/i.test(name) && !(s.fresh && s.seen < NEW_STOCK_DAYS)
      const rate = limitRate(code, name)
      const lu = prev ? r.c >= limitPrice(prev, rate, 1) - tol : false
      const ld = prev ? r.c <= limitPrice(prev, rate, -1) + tol : false
      s.boards = lu ? s.boards + 1 : 0
      s.real = lu ? (s.real ?? 0) + (r.h > r.l ? 1 : 0) : 0 // 本轮连板里的非一字板数
      stocks.set(code, { ret, adj: s.adj, ok, lu: ok && lu, ld: ok && ld, boards: s.boards, real: s.real })
    }
    return { date: day.date, stocks }
  })
}

export function dailyMood(panel) {
  // 评分按原口径沿用上一个有效值，展示当日涨幅时必须另核对今天是否有样本。
  let lastPrem = null, premDate = null
  return panel.map((day, i) => {
    let n = 0, lu = 0, ld = 0, height = 0
    const prem = []
    for (const [code, s] of day.stocks) {
      if (i > 0 && panel[i - 1].stocks.get(code)?.lu && s.ret !== null) prem.push(s.ret)
      if (!s.ok) continue
      n++
      if (s.lu) { lu++; height = Math.max(height, s.boards) }
      if (s.ld) ld++
    }
    if (prem.length) {
      lastPrem = mean(prem)
      premDate = day.date
    }
    return { date: day.date, n, lu, ld, height, prem: lastPrem, premCount: prem.length, premDate }
  })
}

/** 情绪综合分与冰点。首日没有昨收，整天跳过。 */
export function moodScores(mood) {
  const col = (f) => mood.map((m, i) => (i === 0 ? null : f(m)))
  const luShare = col((m) => m.lu / Math.max(m.n, 1)), ldShare = col((m) => m.ld / Math.max(m.n, 1))
  const prem = col((m) => m.prem), height = col((m) => m.height)
  const items = mood.map((_, i) => [luShare, ldShare, prem, height].map((v) => pctRank(v, i, FULL_WINDOW, ITEM_MIN)))
  const score = items.map((r) => (r.every((x) => x.rank !== null) ? (r[0].rank + 1 - r[1].rank + r[2].rank + r[3].rank) / 4 : null))
  const q = score.map((_, i) => pctRank(score, i, FULL_WINDOW, SCORE_MIN))
  const peak = mood.map((_, i) => Math.max(...mood.slice(Math.max(0, i - ICE_PEAK_DAYS + 1), i + 1).map((m) => m.height)))
  const low = q.map((x) => (x.rank === null ? null : x.rank <= ICE_Q))
  const ice = low.map((v, i) => (v === null ? null : v && mood[i].height <= ICE_HEIGHT && peak[i] >= RUN_MIN))
  const iceFirst = ice.map((v, i) => !!v && !ice.slice(Math.max(0, i - ICE_GAP), i).some(Boolean))
  return mood.map((m, i) => ({
    ...m, score: score[i], itemDays: items[i][0].n, scoreRank: q[i].rank, scoreDays: q[i].n, low: low[i], ice: ice[i], iceFirst: iceFirst[i],
    nearIce: iceFirst.slice(Math.max(0, i - ICE_WINDOW), i + 1).some(Boolean),
  }))
}

/**
 * 每轮行情一个总龙头：全市场最高板 ≤ 3 的日子是分界；两个分界日之间断板、连板峰值 ≥ 5 且非一字板 ≥ 2 的股票里取峰值最高的，
 * 在后一个分界日收盘确认（end）。并列时回测取峰值日成交额大的；站内日线没有成交额，这里取断板晚的。
 */
export function cycleLeaders(panel, mood) {
  const last = new Map() // code → 最近一次有成交时的状态
  const pending = []
  const out = []
  panel.forEach((day, i) => {
    for (const [code, s] of day.stocks) {
      const prev = last.get(code)
      if (prev && prev.boards >= RUN_MIN && prev.real >= RUN_REAL && prev.lu && s.boards === 0) pending.push({ code, peak: prev.boards, peakIndex: prev.i, broke: i })
      last.set(code, { boards: s.boards, real: s.real, lu: s.lu, i })
    }
    if (i === 0 || mood[i].height > ICE_HEIGHT || !pending.length) return
    pending.sort((a, b) => b.peak - a.peak || b.broke - a.broke || a.code.localeCompare(b.code))
    out.push({ ...pending[0], end: i })
    pending.length = 0
  })
  return out
}

/** 截至第 i 天的上一个 / 上上个 / 上上上个周期总龙头（按确认日从近到远、同一只股票只算一次） */
export function leadersAt(panel, list, i, meta, count = 3) {
  const out = []
  for (let k = list.length - 1; k >= 0 && out.length < count; k--) {
    const b = list[k]
    if (b.end > i || b.end <= i - LEADER_LOOKBACK || out.some((x) => x.code === b.code)) continue
    let now = null
    for (let j = i; j >= b.broke && !now; j--) now = panel[j].stocks.get(b.code) ?? null
    const top = panel[b.peakIndex].stocks.get(b.code)
    out.push({
      rank: out.length + 1, code: b.code, name: meta.get(b.code)?.name ?? b.code, industry: meta.get(b.code)?.industry || null,
      peak: b.peak, peakDate: panel[b.peakIndex].date, breakDate: panel[b.broke].date, daysSince: i - b.peakIndex, fromPeak: now && top ? round((now.adj / top.adj - 1) * 100, 1) : null,
    })
  }
  return out
}

/** 逐日逐行业：成员数、涨停的股票 */
export function industryDays(panel, meta) {
  return panel.map((day) => {
    const by = new Map()
    for (const [code, s] of day.stocks) {
      const ind = meta.get(code)?.industry
      if (!s.ok || !ind) continue
      if (!by.has(ind)) by.set(ind, { n: 0, codes: [] })
      const g = by.get(ind)
      g.n++
      if (s.lu) g.codes.push(code)
    }
    return by
  })
}

/** 行业启动：当天涨停 ≥ 3 只，且涨停占比 ≥ 全市场的 3 倍。返回 Map(行业 → [{i, codes}]) */
export function ignitions(panel, meta, mood = dailyMood(panel)) {
  const out = new Map()
  industryDays(panel, meta).forEach((by, i) => {
    for (const [ind, { n, codes }] of by) {
      if (codes.length < THEME_MIN || codes.length / n < THEME_LIFT * (mood[i].lu / Math.max(mood[i].n, 1))) continue
      if (!out.has(ind)) out.set(ind, [])
      out.get(ind).push({ i, codes })
    }
  })
  return out
}

/** 最近 10 个交易日里新启动的行业：启动日之前 60 个交易日没有启动过（记录不足 60 天的启动日无法判断，不列） */
export function newThemes(panel, ign, meta, i) {
  const out = []
  for (const [industry, list] of ign) {
    for (let k = 0; k < list.length; k++) {
      const e = list[k]
      if (e.i > i || e.i <= i - RECENT) continue
      const gap = k > 0 ? e.i - list[k - 1].i : null
      if (gap === null ? e.i < THEME_QUIET : gap <= THEME_QUIET) continue
      out.push({
        industry, date: panel[e.i].date, daysSince: i - e.i, count: e.codes.length, gap,
        stocks: e.codes.map((code) => ({ code, name: meta.get(code)?.name ?? code, boards: panel[e.i].stocks.get(code).boards })).sort((a, b) => b.boards - a.boards).slice(0, 6),
      })
    }
  }
  return out.sort((a, b) => a.daysSince - b.daysSince || b.count - a.count)
}

/**
 * 有异动但还没启动（回测 S5 的 main 口径，少了成交额一项）：含当天 61 天每天涨停都少于 3 只；涨超 5% 的成员占比近 2 天平均比前 3 天平均
 * 多至少 10 个百分点，涉及至少 3 只股票；行业 20 日涨幅（成员日收益等权累乘）< 10%。站内日线没有成交额，所以这里会比回测口径多一些。
 */
export function stirring(panel, meta, i) {
  if (i < STIR_QUIET - 1) return []
  const byDay = industryDays(panel.slice(i - STIR_QUIET + 1, i + 1), meta)
  const members = new Map()
  for (const [code, info] of meta) {
    if (!info.industry) continue
    if (!members.has(info.industry)) members.set(info.industry, [])
    members.get(info.industry).push(code)
  }
  const out = []
  for (const [industry, codes] of members) {
    if (byDay.some((d) => (d.get(industry)?.codes.length ?? 0) >= THEME_MIN)) continue
    const stats = Array.from({ length: 20 }, (_, k) => {
      const day = panel[i - 19 + k]
      const live = codes.filter((c) => { const s = day.stocks.get(c); return s?.ok && s.ret !== null })
      const strong = live.filter((c) => day.stocks.get(c).ret > STIR_UP)
      return { n: live.length, strong, share: strong.length / Math.max(live.length, 1), ret: mean(live.map((c) => day.stocks.get(c).ret)) ?? 0 }
    })
    if (stats.some((s) => s.n < STIR_MIN_MEMBERS)) continue
    const share = mean(stats.slice(-2).map((s) => s.share)), base = mean(stats.slice(-5, -2).map((s) => s.share))
    const names = new Set(stats.slice(-2).flatMap((s) => s.strong))
    const ret20 = stats.reduce((p, s) => p * (1 + s.ret), 1) - 1
    if (share - base < STIR_JUMP - 1e-12 || names.size < STIR_STOCKS || !(ret20 < STIR_MAX_RET20)) continue
    out.push({ industry, members: stats.at(-1).n, share: round(share * 100, 1), baseShare: round(base * 100, 1), ret20: round(ret20 * 100, 1) })
  }
  return out.sort((a, b) => b.share - b.baseShare - (a.share - a.baseShare) || a.industry.localeCompare(b.industry))
}

export function buildReading(days, meta) {
  const panel = buildPanel(days, meta)
  const mood = moodScores(dailyMood(panel))
  const i = panel.length - 1
  const m = mood[i]
  const ign = ignitions(panel, meta, mood)
  const stir = stirring(panel, meta, i)
  const lastIce = mood.findLast((x) => x.ice)
  return {
    asOf: m.date,
    coverage: { from: days[0].date, to: m.date, days: days.length, fullWindow: FULL_WINDOW },
    mood: {
      score: round(m.score === null ? null : m.score * 100, 1), itemDays: m.itemDays,
      scoreRank: round(m.scoreRank === null ? null : m.scoreRank * 100, 1), scoreDays: m.scoreDays,
      low: m.low, ice: m.ice, iceFirst: m.iceFirst, nearIce: m.ice === null ? null : m.nearIce, lastIceDate: lastIce?.date ?? null,
      limitUp: m.lu, limitDown: m.ld, stocks: m.n, height: m.height,
      prevLimitUpToday: m.premCount ? round(m.prem * 100) : null,
      prevLimitUpCount: m.premCount, prevLimitUpSourceDate: m.premDate,
      history: mood.filter((x) => x.score !== null).map((x) => [x.date, round(x.score * 100, 1), x.ice ? 1 : 0]),
    },
    leaders: leadersAt(panel, cycleLeaders(panel, mood), i, meta),
    newThemes: newThemes(panel, ign, meta, i),
    stirring: { total: stir.length, rows: stir.slice(0, 10) },
    limitUpByDay: mood.map((x) => [x.date, x.lu]),
  }
}
