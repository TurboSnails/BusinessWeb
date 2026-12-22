// 短线情绪综合分：把每日分析里的读数合成一个分。日线部分（涨停、封板率、炸板、跌停、连板、最高板、晋级率）用站内全市场日线快照重算，
// 成交额取 market-mood.json，成交额 / 换手率前五取 daily-analysis.json。算法见 docs/research/mood-composite-2026-12-23/。
import { limitPrice } from './kpl-review-lib.mjs'
import { limitRate, NEW_STOCK_DAYS } from './short-term-theme-lib.mjs'

/** 逐日读数。days: 升序 [{date, source, rows}]；meta: Map(code → {name})。首日没有昨收，不输出。 */
export function dailyCounts(days, meta) {
  const state = new Map()
  let was = new Set()
  const out = []
  days.forEach((day, i) => {
    const tol = day.source === 'sina' ? 0.0051 : 0.011
    const up = new Set()
    let n = 0, zb = 0, dt = 0, lb = 0, top = 0
    for (const [code, r] of day.rows) {
      const s = state.get(code) ?? { close: null, boards: 0, seen: 0, fresh: i > 0 }
      const prev = r.p ?? s.close
      s.close = r.c
      s.seen++
      state.set(code, s)
      if (!prev) { s.boards = 0; continue }
      const name = meta.get(code)?.name ?? code
      const rate = limitRate(code, name)
      const cap = limitPrice(prev, rate, 1), floor = limitPrice(prev, rate, -1)
      const lu = r.c >= cap - tol
      s.boards = lu ? s.boards + 1 : 0
      if (/ST/i.test(name) || (s.fresh && s.seen < NEW_STOCK_DAYS)) continue
      n++
      if (lu) { up.add(code); if (s.boards >= 2) lb++; top = Math.max(top, s.boards) }
      else if (r.h >= cap - 0.0051) zb++ // 触板用严一点的容差，回补价的舍入误差会多算炸板
      if (r.c <= floor + tol) dt++
    }
    const again = [...was].filter((c) => up.has(c)).length
    if (i > 0) out.push({ date: day.date, n, zt: up.size, zb, dt, lb, top, promo: was.size ? again / was.size : null, seal: up.size + zb ? up.size / (up.size + zb) : null })
    was = up
  })
  return out
}

export const WINDOW = 250
export const MIN_DAYS = 60 // 日线类、成交额至少 60 天才排位
export const MIN_TOP5 = 30 // 前五名单来自每日分析，积累得短
export const HIGH = 60
export const LOW = 40
export const TURN = 10
export const STAGES = { low: '低迷', repair: '修复', active: '活跃', ebb: '退潮' }

/** 计分的九项。reverse：越多越差 */
export const ITEMS = [
  { key: 'amtChg', group: '量能', label: '成交额比前 20 日均值' },
  { key: 'zt', group: '涨跌停', label: '涨停占比' },
  { key: 'dt', group: '涨跌停', label: '跌停占比', reverse: true },
  { key: 'seal', group: '封板', label: '封板率' },
  { key: 'lb', group: '连板', label: '连板占比' },
  { key: 'top', group: '连板', label: '最高板' },
  { key: 'promo', group: '连板', label: '晋级率' },
  { key: 'amt5', group: '龙头', label: '成交额前五平均涨幅' },
  { key: 'tov5', group: '龙头', label: '换手率前五平均涨幅' },
]
export const GROUPS = [...new Set(ITEMS.map((x) => x.group))]

const num = (x) => typeof x === 'number' && Number.isFinite(x)
const mean = (xs) => { const v = xs.filter(num); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
const round = (x, n = 1) => (num(x) ? Math.round(x * 10 ** n) / 10 ** n : null)

/** 前五名单的平均涨幅；剔除上市初期（N / C 开头）和 ST，不足 3 只不算 */
export function topFive(list) {
  const v = (list ?? []).filter((r) => !/^[NC][\u4e00-\u9fa5]/.test(r.name ?? '') && !/ST/i.test(r.name ?? '')).map((r) => r.change).filter(num)
  return v.length >= 3 ? mean(v) : null
}

/**
 * 合并成逐日原始读数（升序）。counts: dailyCounts；amounts: [{date, total}]；tops: Map(date → {amount, turnover})；
 * old: 已存档的读数，本次算不出的日子沿用，历史不随日线快照滚动丢失。
 */
export function mergeReadings(counts, amounts, tops, old = []) {
  const amt = new Map()
  amounts.forEach((r, i) => {
    const w = amounts.slice(Math.max(0, i - 20), i).map((x) => x.total)
    if (w.length === 20) amt.set(r.date, r.total / mean(w) - 1)
  })
  const by = new Map(old.map((r) => [r.date, r]))
  const put = (date, v) => by.set(date, { ...by.get(date), date, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined)) })
  for (const c of counts) put(c.date, { zt: c.zt / c.n, dt: c.dt / c.n, lb: c.lb / c.n, zb: c.zb / c.n, seal: c.seal, top: c.top, promo: c.promo })
  for (const [date, x] of amt) put(date, { amtChg: x })
  for (const [date, t] of tops) put(date, { amt5: topFive(t.amount), tov5: topFive(t.turnover) })
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-400).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, num(v) ? round(v, 5) : v])))
}

/** 截至第 i 天的分位 0–100：（中间名次 − 0.5）÷ 有效天数，与 features.py 一致 */
export function rankAt(values, i, min) {
  const x = values[i]
  const w = values.slice(Math.max(0, i - WINDOW + 1), i + 1).filter(num)
  if (!num(x) || w.length < min) return { rank: null, days: w.length }
  const less = w.filter((v) => v < x).length, eq = w.filter((v) => v === x).length
  return { rank: ((less + (eq + 1) / 2 - 0.5) / w.length) * 100, days: w.length }
}

/** 逐日分数 → 阶段。60 / 40 缓冲定高低，回升 / 回落 10 分定方向；起始为低位下行 */
export function stagesOf(scores) {
  let high = false, up = false, ext = null, last = null
  return scores.map((x) => {
    if (!num(x)) return last
    high = x >= HIGH ? true : x <= LOW ? false : high
    ext = ext === null ? x : up ? Math.max(ext, x) : Math.min(ext, x)
    if ((up && x <= ext - TURN) || (!up && x >= ext + TURN)) { up = !up; ext = x }
    last = high ? (up ? STAGES.active : STAGES.ebb) : up ? STAGES.repair : STAGES.low
    return last
  })
}

export function composite(readings) {
  const cols = ITEMS.map((it) => ({ ...it, v: readings.map((r) => r[it.key] ?? null), min: it.group === '龙头' ? MIN_TOP5 : MIN_DAYS }))
  const days = readings.map((r, i) => {
    const items = cols.map((c) => { const q = rankAt(c.v, i, c.min); return { key: c.key, group: c.group, days: q.days, rank: q.rank === null ? null : c.reverse ? 100 - q.rank : q.rank } })
    const groups = GROUPS.map((g) => mean(items.filter((x) => x.group === g).map((x) => x.rank)))
    return { date: r.date, items, groups, raw: groups.filter(num).length >= 4 ? mean(groups) : null }
  })
  const S = days.map((_, i) => (i >= 2 && days.slice(i - 2, i + 1).every((d) => d.raw !== null) ? mean(days.slice(i - 2, i + 1).map((d) => d.raw)) : null))
  const stage = stagesOf(S)
  // 成交额与前五名单可能比日线晚到：取最近一个算得全的日子，页面写明是哪天
  let i = S.length - 1
  while (i >= 0 && S[i] === null) i--
  if (i < 0) return null
  let since = i
  while (since > 0 && S[since - 1] !== null && stage[since - 1] === stage[i]) since--
  return {
    asOf: days[i].date, score: round(S[i]), today: round(days[i].raw), prev: round(S[i - 1]), stage: stage[i], stageSince: days[since].date, stageDays: i - since + 1,
    groups: GROUPS.map((g, k) => ({ name: g, score: round(days[i].groups[k]) })),
    items: ITEMS.map((it, k) => ({ key: it.key, group: it.group, label: it.label, reverse: !!it.reverse, value: readings[i][it.key] ?? null, rank: round(days[i].items[k].rank), days: days[i].items[k].days })),
    history: days.map((d, k) => [d.date, round(S[k]), stage[k]]).filter((r) => r[1] !== null).slice(-60),
  }
}
