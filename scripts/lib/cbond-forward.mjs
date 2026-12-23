// L-093 前推记录的纯计算部分：A 股可转债「双低」轮动（L-093 C1 原样）月度名单、逐日账与判定。
// 口径见 docs/research/cbond-forward-2026-11-30/SPEC.md：
//   排序日 T = 每月最后一个交易日；双低值 = 收盘价 + 转股溢价率（%）；资格池内取最低 20 只，同值按代码；
//   成交日 e = T 的下一个交易日收盘，等权 1/k，期间不再平衡；单边成本 0.15%（按 Σ|新权重 − 漂移后旧权重|）。
//   单只财富：日收益 = (P_d + 票息_d) / P_{d−1} − 1；最后交易日之后按终值转现金（现金年化 1.5%，按交易日平摊）。
//   对照：中证转债 000832（中证官网收盘，缺日用东财补）。
// 已写入的名单、漏记月份、债券静态信息、逐日收盘、指数收盘、退出与终值只追加、不改写；
// 净值、分期收益、汇总与判定每次由这些重新推出（确定性）。

import { addDays, hasHolidayCalendar, isTradingDay } from './trading-calendar.mjs'

export const LEDGER = 'L-093'
export const SINCE = '2026-11-30' // 第一个排序日
export const N = 20
export const COST = 0.0015
export const CASH_ANNUAL = 0.015
export const CASH = CASH_ANNUAL / 252
export const KNOWN_END_WEEKDAYS = 13 // 已公告的到期 / 赎回登记 / 摘牌日在 T 之后 13 个工作日内（含）→ 不入选
export const STALE_DAYS = 5 // 截至 T 连续 6 个交易日收盘完全相同视为停牌
export const MIN_COVERAGE = 0.97 // 排序日 / 记账日的数据行至少覆盖在市转债的 97%
export const DECISION_MONTHS = 36
export const FINAL_MONTHS = 60
export const MAX_MISSED_SHARE = 1 / 6
export const RULE = '每月最后一个交易日收盘后，在可入选的可转债里取「收盘价 + 转股溢价率（%）」最低的 20 只，下一个交易日收盘等权买入、持有到下次调仓；单边成本 0.15%；对照中证转债指数。'

/** null / 空串 / '-' / 非数字一律视为缺失 */
export const num = (x) => (x === null || x === undefined || typeof x === 'boolean' || ['', '-'].includes(String(x).trim()) || !Number.isFinite(Number(x)) ? null : Number(x))
export const round = (x, n) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)
export const day10 = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null)

const DAY = 86_400_000
const ms = (d) => Date.parse(`${d}T00:00:00Z`)
const iso = (t) => new Date(t).toISOString().slice(0, 10)

/** a 之后（不含）到 b（含）之间的工作日数（周一至周五，不扣节假日） */
export function weekdaysBetween(a, b) {
  let n = 0
  for (let t = ms(a) + DAY; t <= ms(b); t += DAY) if (new Date(t).getUTCDay() % 6) n += 1
  return n
}

/** 月末判断：d 之后同月没有工作日了，d 一定是该月最后一个交易日 */
export function noWeekdayLeftInMonth(d) {
  for (let t = ms(d) + DAY; iso(t).slice(0, 7) === d.slice(0, 7); t += DAY) if (new Date(t).getUTCDay() % 6) return false
  return true
}

/**
 * 交易日历里已经能确定的月末排序日（升序）：下一个交易日已在另一个月，或 d 之后同月没有工作日。
 * calendar 为升序交易日，closedDay 为最近一个已收盘的交易日。
 */
export function monthEnds(calendar, closedDay) {
  const out = []
  for (let i = 0; i < calendar.length; i++) {
    const d = calendar[i]
    if (d > closedDay) break
    const next = calendar[i + 1]
    if (next && next.slice(0, 7) === d.slice(0, 7)) continue
    if (hasHolidayCalendar('cn', d)) {
      let session = addDays(d, 1)
      while (!isTradingDay('cn', session)) session = addDays(session, 1)
      if (isTradingDay('cn', d) && session.slice(0, 7) !== d.slice(0, 7)) out.push(d)
    } else if (next || noWeekdayLeftInMonth(d)) out.push(d)
  }
  return out
}

// ---------- 票息（与 L-093 common_data.coupon_schedule 相同） ----------

/** Python round（银行家舍入） */
function pyRound(x) {
  const f = Math.floor(x)
  const r = x - f
  if (Math.abs(r - 0.5) < 1e-12) return f % 2 === 0 ? f : f + 1
  return Math.round(x)
}

/** 票面利率表（每 100 元面值，第 k 年顺序）；期限 = 起息日到到期日的年数四舍五入；解析失败返回 [] */
export function couponSchedule(row) {
  const txt = String(row?.INTEREST_RATE_EXPLAIN ?? '')
  const rates = [...txt.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]))
  const vd = day10(row?.VALUE_DATE), ed = day10(row?.EXPIRE_DATE)
  if (!vd || !ed) return []
  const years = pyRound((ms(ed) - ms(vd)) / DAY / 365.25)
  if (years <= 0 || rates.length < years) return []
  return rates.slice(0, years)
}

/** 票息周年日（最后一年除外，含在到期价里）：[[周年日, 每 100 元票息]]；2 月 29 日起息的按 28 日 */
export function couponDates(valueDate, rates) {
  const vd = day10(valueDate)
  if (!vd || !rates?.length) return []
  const [y, m, d] = vd.split('-').map(Number)
  const out = []
  for (let k = 1; k < rates.length; k++) {
    let t = Date.UTC(y + k, m - 1, d)
    if (new Date(t).getUTCMonth() !== m - 1) t = Date.UTC(y + k, m - 1, 28)
    out.push([iso(t), rates[k - 1]])
  }
  return out
}

/** 记录里存的债券静态信息（首次入选时写入，之后冻结） */
export function bondInfo(row) {
  return {
    name: String(row?.SECURITY_NAME_ABBR ?? ''),
    listingDate: day10(row?.LISTING_DATE),
    valueDate: day10(row?.VALUE_DATE),
    expireDate: day10(row?.EXPIRE_DATE),
    rates: couponSchedule(row),
  }
}

// ---------- 资格与排序 ----------

/**
 * 排序日 T 的资格（前推口径，SPEC 第 2.2 节）。
 * row：{ code, name, close, premium }（T 日数据中心行）；info：东财转债清单行；closes6：T−5 … T 的收盘（缺行为 null）。
 * 返回不入选的原因（字符串）或 null（可入选）。
 */
export function ineligibleReason(T, row, info, closes6) {
  const code = String(row?.code ?? '')
  if (!info) return '不在转债清单'
  if (code.startsWith('404')) return '退债'
  const listing = day10(info.LISTING_DATE)
  if (!listing || listing > T) return '未上市'
  if (!(num(row.close) > 0) || num(row.premium) === null) return '缺收盘或溢价率'
  if (String(row.name ?? '').includes('退') || String(info.SECURITY_NAME_ABBR ?? '').includes('退')) return '退市整理'
  const ends = [day10(info.DELIST_DATE), day10(info.EXPIRE_DATE)]
  const rec = day10(info.RECORD_DATE_SH), notice = day10(info.NOTICE_DATE_SH)
  if (rec && notice && notice <= T && rec > T) ends.push(rec)
  for (const x of ends) if (x && (x <= T || weekdaysBetween(T, x) <= KNOWN_END_WEEKDAYS)) return '临近最后交易日'
  if (Array.isArray(closes6) && closes6.length === STALE_DAYS + 1 && closes6.every((c) => c !== null && c === closes6.at(-1))) return '停牌'
  return null
}

/** 双低排序：收盘 + 溢价率（%）最低的 n 只，同值按代码 */
export function rank(candidates, n = N) {
  return [...candidates]
    .map((c) => ({ ...c, score: num(c.close) + num(c.premium) }))
    .sort((a, b) => a.score - b.score || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .slice(0, n)
}

/**
 * 一个排序日的名单。rows：T 日数据中心行 [{code, name, close, premium}]；list：Map(code → 清单行)；
 * history：Map(code → T−5 … T 收盘数组)。返回 { listed, rows, eligible, picks, reasons }。
 */
export function buildRanking(T, rows, list, history) {
  const listed = [...list.values()].filter((r) => {
    const code = String(r.SECURITY_CODE ?? '')
    const l = day10(r.LISTING_DATE), dl = day10(r.DELIST_DATE)
    return !code.startsWith('404') && l && l <= T && (!dl || dl > T)
  }).length
  const matched = rows.filter((r) => list.has(r.code) && !String(r.code).startsWith('404') && num(r.close) > 0)
  if (matched.length < listed * MIN_COVERAGE) throw new Error(`${T} 数据中心只有 ${matched.length} 行，在市转债 ${listed} 只，数据不完整`)
  const reasons = {}
  const ok = []
  for (const r of rows) {
    const why = ineligibleReason(T, r, list.get(r.code), history.get(r.code))
    if (why) reasons[why] = (reasons[why] ?? 0) + 1
    else ok.push(r)
  }
  const picks = rank(ok).map((c) => [c.code, c.name, num(c.close), num(c.premium), round(c.score, 4)])
  return { listed, rows: matched.length, eligible: ok.length, picks, reasons }
}

// ---------- 逐日账 ----------

/** 「记录在成交日收盘之前」：北京时间 e 日 15:00 */
export const execDeadline = (e) => Date.parse(`${e}T15:00:00+08:00`)

/**
 * 由名单、逐日收盘、指数收盘、退出与终值推出净值与分期收益。
 * days：记账日（升序）；pricesByDay：Map(date → {code: close})；indexByDay：Map(date → close)；
 * rankings：[{rankDate, recordedAt, picks}]；bonds：{code: {listingDate, valueDate, rates}}；
 * ended：[[code, 最后交易日, kind, 起算现金日]]；recoveries：[[code, 日期, 终值比例, 说明]]；cashOf(i) 第 i 个记账日的现金日收益。
 * strict：是否检查「名单在成交日 15:00 前写入」（历史核对时关掉）。
 */
export function ledger({ days, pricesByDay, indexByDay, rankings, bonds, ended = [], recoveries = [], cashOf = () => CASH, strict = true }) {
  const pos = new Map(days.map((d, i) => [d, i]))
  const endMap = new Map(ended.map((e) => [e[0], { lb: e[1], kind: e[2], from: e[3] }]))
  const recMap = new Map(recoveries.map((r) => [r[0], { date: r[1], ratio: r[2] }]))
  // 有效名单：成交日 = 排序日之后第一个记账日；须在成交日 15:00 前写入
  const periods = []
  for (const r of [...rankings].sort((a, b) => a.rankDate.localeCompare(b.rankDate))) {
    const e = days.find((d) => d > r.rankDate) ?? null
    if (e && strict && !(Date.parse(r.recordedAt) < execDeadline(e))) continue
    periods.push({ ...r, execDate: e })
  }
  // 账本从第一个有效名单的成交日开始；之后每天都要有指数收盘（缺一天就停在缺口前）
  const first = periods.find((p) => p.execDate)
  if (!first) return { nav: [], hold: [], from: null, executed: [], pending: periods.at(-1) ?? null, holdings: [], sleeves: [] }
  const i0 = pos.get(first.execDate)
  let iEnd = i0
  while (iEnd + 1 < days.length && indexByDay.has(days[iEnd + 1]) && pricesByDay.has(days[iEnd + 1])) iEnd += 1
  if (!indexByDay.has(days[i0])) return { nav: [], hold: [], from: null, executed: [], pending: first, holdings: [], sleeves: [] }

  // 单只债券在记账日 i 的收盘（向前填充）与「相对前一记账日」的增长
  const closeCache = new Map()
  function closes(code, seed) {
    if (closeCache.has(code)) return closeCache.get(code)
    const arr = new Array(days.length).fill(null)
    let last = seed ?? null
    for (let i = 0; i < days.length; i++) {
      const p = num(pricesByDay.get(days[i])?.[code])
      if (p > 0) last = p
      arr[i] = last
    }
    closeCache.set(code, arr)
    return arr
  }
  const couponCache = new Map()
  function coupons(code) {
    if (couponCache.has(code)) return couponCache.get(code)
    const b = bonds[code]
    const m = new Map()
    if (b?.rates?.length) {
      const il = b.listingDate ? days.findIndex((d) => d >= b.listingDate) : -1
      for (const [anniv, amt] of couponDates(b.valueDate, b.rates)) {
        const ip = days.findIndex((d) => d >= anniv)
        if (ip >= 0 && (il < 0 || ip > il)) m.set(ip, (m.get(ip) ?? 0) + amt)
      }
    }
    couponCache.set(code, m)
    return m
  }
  /** 第 i 日相对第 i−1 日的增长倍数 */
  function growth(code, i, seed) {
    const c = closes(code, seed)
    const end = endMap.get(code)
    const d = days[i]
    if (end && d > end.lb) {
      const rec = recMap.get(code)
      if (end.kind === 'credit') {
        if (!rec || d < rec.date) return 1 // 终值未定：按最后收盘冻结
        if (days[i - 1] < rec.date) return rec.ratio * (1 + cashOf(i)) // 终值确定的那天按比例入账
        return 1 + cashOf(i)
      }
      if (end.from && d < end.from) return 1
      return 1 + cashOf(i)
    }
    if (c[i] === null || c[i - 1] === null) return 1
    return (c[i] + (coupons(code).get(i) ?? 0)) / c[i - 1]
  }
  /** 第 i 日已知「不再交易且终值已定」→ 已转现金 */
  function settled(code, i) {
    const end = endMap.get(code)
    if (!end || !(days[i] > end.lb)) return false
    if (end.kind === 'credit') { const rec = recMap.get(code); return !!rec && rec.date <= days[i] }
    return !end.from || end.from <= days[i]
  }
  const stillTrading = (code, i) => { const end = endMap.get(code); return !end || !(end.lb < days[i]) || (end.from && end.from > days[i]) }

  const nav = new Array(days.length).fill(null)
  const executed = periods.filter((p) => p.execDate && pos.get(p.execDate) <= iEnd)
  let navVal = 1
  let prevW = null // 漂移后的可交易权重 {code: w}
  let sleeves = [] // 不能卖出的仓位：[{code, value（执行日绝对值）, base（执行日下标）}]
  const periodRows = []
  for (let p = 0; p < executed.length; p++) {
    const r = executed[p]
    const ex = pos.get(r.execDate)
    const nxt = p + 1 < executed.length ? pos.get(executed[p + 1].execDate) : iEnd
    // 上期的不能卖出仓位：终值已定的转现金（不计成本），其余继续留着
    const navBefore = navVal
    const keep = sleeves.filter((s) => !settled(s.code, ex))
    const stuck = keep.map((s) => ({ code: s.code, value: s.value }))
    const stuckValue = stuck.reduce((a, s) => a + s.value, 0)
    const seeds = new Map(r.picks.map((x) => [x[0], num(x[2])]))
    const sel = r.picks.map((x) => x[0])
    const k = sel.length
    const share = navBefore > 0 ? 1 - stuckValue / navBefore : 1
    const newW = Object.fromEntries(sel.map((b) => [b, share / k]))
    let tr
    if (prevW === null) tr = Object.values(newW).reduce((a, b) => a + b, 0)
    else tr = [...new Set([...Object.keys(newW), ...Object.keys(prevW)])].reduce((a, b) => a + Math.abs((newW[b] ?? 0) - (prevW[b] ?? 0)), 0)
    navVal = navBefore * (1 - COST * tr)
    const invest = navVal - stuckValue
    const g = new Map(sel.map((b) => [b, 1]))
    const gs = stuck.map(() => 1)
    let cashG = 1
    nav[ex] = navVal
    for (let i = ex + 1; i <= nxt; i++) {
      for (const b of sel) g.set(b, g.get(b) * growth(b, i, seeds.get(b)))
      stuck.forEach((s, q) => { gs[q] *= growth(s.code, i) })
      cashG *= 1 + cashOf(i)
      const inv = k ? invest * [...g.values()].reduce((a, v) => a + v, 0) / k : invest * cashG
      nav[i] = inv + stuck.reduce((a, s, q) => a + s.value * gs[q], 0)
    }
    const end = nav[nxt]
    // 漂移后权重：仍在交易的计入（卖出要成本）；已退出且终值已定的是现金；已退出但终值未定的转为不能卖出仓位
    prevW = {}
    sleeves = stuck.map((s, q) => ({ code: s.code, value: s.value * gs[q] }))
    for (const b of sel) {
      const v = k ? invest * g.get(b) / k : 0
      if (stillTrading(b, nxt)) prevW[b] = v / end
      else if (!settled(b, nxt)) sleeves.push({ code: b, value: v })
    }
    navVal = end
    periodRows.push({ rankDate: r.rankDate, execDate: r.execDate, until: days[nxt], closed: p + 1 < executed.length, picks: k, stuck: stuck.map((s) => s.code), turnover: round(tr, 6), ex, nxt })
  }
  const hold = new Array(days.length).fill(null)
  for (let i = i0; i <= iEnd; i++) hold[i] = indexByDay.get(days[i]) / indexByDay.get(days[i0])
  const last = executed.at(-1)
  const lastG = periodRows.at(-1)
  const holdings = last ? last.picks.map((x) => {
    const c = closes(x[0], num(x[2]))
    let g = 1
    for (let i = lastG.ex + 1; i <= lastG.nxt; i++) g *= growth(x[0], i, num(x[2]))
    return { code: x[0], name: x[1], rankClose: num(x[2]), premium: num(x[3]), score: num(x[4]), last: c[lastG.nxt], ret: round(g - 1, 6), ended: endMap.get(x[0]) ?? null }
  }) : []
  const pending = periods.filter((p) => !p.execDate || pos.get(p.execDate) > iEnd).at(-1) ?? null
  return { nav, hold, from: days[i0], i0, iEnd, executed: periodRows, pending, holdings, sleeves: sleeves.map((s) => s.code) }
}

// ---------- 指标 ----------

/**
 * L-093 口径：年化 = 期末 ^ (365.25 / 自然日) − 1；最大回撤用日净值；夏普 = 月度超额均值 / 月收益标准差 × √12
 * （月末取每个自然月最后一个记账日的净值，首日净值放在最前；月现金 rfOf(月) 默认年化 1.5% / 12）。
 */
export function stats(dates, values, rfOf = () => CASH_ANNUAL / 12) {
  const n = values.length
  if (n < 2) return null
  const days = (ms(dates[n - 1]) - ms(dates[0])) / DAY
  const total = values[n - 1] / values[0]
  let peak = values[0], mdd = 0
  for (const v of values) { peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1) }
  const monthly = [values[0]]
  const labels = [dates[0].slice(0, 7)]
  for (let i = 0; i < n; i++) {
    const m = dates[i].slice(0, 7)
    if (i + 1 === n || dates[i + 1].slice(0, 7) !== m) { monthly.push(values[i]); labels.push(m) }
  }
  const mr = [], ex = []
  for (let i = 1; i < monthly.length; i++) { const r = monthly[i] / monthly[i - 1] - 1; mr.push(r); ex.push(r - rfOf(labels[i])) }
  let sharpe = null
  if (mr.length >= 2) {
    const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
    const mu = mean(mr)
    const sd = Math.sqrt(mr.reduce((s, x) => s + (x - mu) ** 2, 0) / (mr.length - 1))
    sharpe = sd > 0 ? mean(ex) / sd * Math.sqrt(12) : null
  }
  return { from: dates[0], through: dates[n - 1], days: n - 1, annual: days > 0 ? total ** (365.25 / days) - 1 : null, maxDrawdown: mdd, sharpe, total: total - 1, months: mr.length }
}

/** 门槛（SPEC 第 5 节，L-093 O1–O3 口径）与结论 */
export function gates(c, h) {
  const excess = c.annual - h.annual
  const O1 = excess >= 0.02
  const O2 = c.maxDrawdown - h.maxDrawdown >= -0.03
  const O3 = c.sharpe !== null && h.sharpe !== null && c.sharpe >= h.sharpe
  const fail = excess <= 0 || (!O1 && !O3)
  return { O1, O2, O3, excess, ddDiff: c.maxDrawdown - h.maxDrawdown, sharpeDiff: c.sharpe !== null && h.sharpe !== null ? c.sharpe - h.sharpe : null, verdict: O1 && O2 && O3 ? '前推确认' : fail ? '前推不成立' : '不确定' }
}

/** 起点月 + m 个月的最后一天（YYYY-MM-DD） */
export function monthCutoff(startDate, m) {
  const [y, mo] = startDate.split('-').map(Number)
  return iso(Date.UTC(y, mo - 1 + m + 1, 0))
}

const r6 = (o) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? round(v, 6) : v])) : null)

/** 由记录推出净值、分期、汇总、判定（每次运行重新推出） */
export function derive(record) {
  const days = (record.prices ?? []).map((r) => r[0])
  const pricesByDay = new Map((record.prices ?? []).map((r) => [r[0], r[1]]))
  const indexByDay = new Map((record.index ?? []).map((r) => [r[0], r[1]]))
  const L = ledger({ days, pricesByDay, indexByDay, rankings: record.rankings ?? [], bonds: record.bonds ?? {}, ended: record.ended ?? [], recoveries: record.recoveries ?? [] })
  const empty = { latestRanking: (record.rankings ?? []).at(-1) ?? null, holdings: [], sleeves: [], periods: [], summary: null, current: null, decision: null, daily: [] }
  if (!L.from) return { ...empty, holdings: L.holdings }
  const dates = days.slice(L.i0, L.iEnd + 1)
  const navC = L.nav.slice(L.i0, L.iEnd + 1)
  const navH = L.hold.slice(L.i0, L.iEnd + 1)
  const daily = dates.map((d, q) => [d, round(navC[q], 6), round(navH[q], 6)])
  const periods = L.executed.map((p) => ({
    rankDate: p.rankDate, execDate: p.execDate, until: p.until, closed: p.closed, picks: p.picks, turnover: p.turnover, stuck: p.stuck,
    strategyReturn: round(L.nav[p.nxt] / L.nav[p.ex] - 1, 6), holdReturn: round(L.hold[p.nxt] / L.hold[p.ex] - 1, 6),
  }))
  // 分期收益不含成交日当天的调仓成本；全期净值含成本
  const sc = stats(dates, navC), sh = stats(dates, navH)
  const summary = sc && sh ? { from: L.from, through: dates.at(-1), days: sc.days, months: sc.months, strategy: r6(sc), hold: r6(sh), closedPeriods: periods.filter((p) => p.closed).length } : null
  const current = sc && sh ? r6((({ verdict, ...g }) => g)(gates(sc, sh))) : null
  // 判定：起点月 + 36 个月之后的第一个记账日按截至当天的数据判一次；未确认也未否定的，+ 60 个月再判最后一次
  const startMonth = L.executed[0].rankDate
  const missed = (record.missedRankings ?? []).filter((d) => d > startMonth)
  const evalAt = (m, kind) => {
    const cut = monthCutoff(startMonth, m)
    const q = dates.findIndex((d) => d > cut)
    if (q < 0) return null
    const c = stats(dates.slice(0, q + 1), navC.slice(0, q + 1)), h = stats(dates.slice(0, q + 1), navH.slice(0, q + 1))
    const g = gates(c, h)
    const miss = missed.filter((d) => d <= cut).length
    if (miss > m * MAX_MISSED_SHARE) g.verdict = '漏记过多，只描述不判定'
    return { kind, date: dates[q], months: m, missed: miss, strategy: r6(c), hold: r6(h), ...r6(g) }
  }
  let decision = evalAt(DECISION_MONTHS, 'first')
  if (decision && !['前推确认', '前推不成立'].includes(decision.verdict)) {
    const fin = evalAt(FINAL_MONTHS, 'final')
    if (fin) {
      if (!['前推确认', '前推不成立', '漏记过多，只描述不判定'].includes(fin.verdict)) fin.verdict = '前推部分成立'
      decision = { ...fin, first: decision }
    }
  }
  return { latestRanking: (record.rankings ?? []).at(-1) ?? null, holdings: L.holdings, sleeves: L.sleeves, periods, summary, current, decision, daily }
}

/** 已写入的内容不得改动或删除 */
export function frozenViolations(previous, next) {
  if (!previous) return []
  const errors = []
  const check = (label, before, after, key) => {
    const map = new Map((after ?? []).map((r) => [key(r), JSON.stringify(r)]))
    for (const row of before ?? []) if (map.get(key(row)) !== JSON.stringify(row)) errors.push(`${label} ${key(row)}`)
  }
  check('名单', previous.rankings, next.rankings, (r) => r.rankDate)
  check('漏记月份', previous.missedRankings, next.missedRankings, (d) => d)
  check('逐日收盘', previous.prices, next.prices, (r) => r[0])
  check('指数收盘', previous.index, next.index, (r) => r[0])
  check('退出', previous.ended, next.ended, (r) => r[0])
  check('终值', previous.recoveries, next.recoveries, (r) => r[0])
  for (const [code, info] of Object.entries(previous.bonds ?? {})) {
    if (JSON.stringify(next.bonds?.[code]) !== JSON.stringify(info)) errors.push(`债券信息 ${code}`)
  }
  return errors
}

// ---------- 解析 ----------

/** 东财 K 线（只要日期）→ 升序交易日 */
export function parseKlineDates(body) {
  const kl = body?.data?.klines
  if (body?.rc !== 0 || !Array.isArray(kl) || kl.length < 30) throw new Error('交易日历（中证转债日线）返回异常')
  const dates = kl.map((s) => String(s).slice(0, 10))
  if (dates.some((d, i) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || (i && d <= dates[i - 1]))) throw new Error('交易日历日期异常')
  return dates
}

/** 东财 K 线（日期, 收盘）→ Map */
export function parseKlineCloses(body) {
  const kl = body?.data?.klines
  if (body?.rc !== 0 || !Array.isArray(kl)) throw new Error('东财中证转债日线返回异常')
  const out = new Map()
  for (const s of kl) {
    const [d, c] = String(s).split(',')
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && num(c) > 0) out.set(d, num(c))
  }
  return out
}

/** 中证指数官网 index-perf → Map(date → close)；只收工作日、收盘为正的行（起始日补行由交易日历过滤） */
export function parseCsindex(body, code = '000832') {
  if (String(body?.code) !== '200' || !Array.isArray(body?.data)) throw new Error('中证指数返回异常')
  const out = new Map()
  for (const r of body.data) {
    if (r?.indexCode !== code) throw new Error(`中证指数返回的指数不符：${r?.indexCode}`)
    const d = String(r.tradeDate ?? '')
    const close = num(r.close)
    if (!/^\d{8}$/.test(d) || !(close > 0)) continue
    const dd = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    if ([0, 6].includes(new Date(`${dd}T00:00:00Z`).getUTCDay())) continue
    out.set(dd, close)
  }
  return out
}

/** 东财数据中心 RPTA_WEB_KZZ_LS 行 → { code, name, date, close, premium } */
export function parseDailyRows(body, date = null) {
  if (!body?.result) {
    if (body?.code === 9201) return [] // 该日没有数据（休市或尚未更新）
    throw new Error(`数据中心返回异常：${body?.message ?? ''}`)
  }
  const rows = (body.result.data ?? []).map((r) => ({
    code: String(r.ZCODE ?? r.SECURITY_CODE ?? ''),
    name: String(r.BOND_NAME_ABBR ?? ''),
    date: day10(r.DATE),
    close: num(r.FCLOSE),
    premium: num(r.SWAPOR),
  }))
  if (date && rows.some((r) => r.date !== date)) throw new Error(`数据中心返回的日期不是 ${date}`)
  return rows
}

/** 单只转债的最后交易日：上市后收盘价最后一次变化的日期（L-093 SPEC 2.1）；rows 为该券全部逐日行 */
export function lastTradeDate(rows, listingDate) {
  let lb = null, prev = null
  for (const r of [...rows].filter((x) => x.close !== null && (!listingDate || x.date >= listingDate)).sort((a, b) => a.date.localeCompare(b.date))) {
    if (prev === null || r.close !== prev) lb = r.date
    prev = r.close
  }
  return lb
}

/** 退出类型：已公告强赎 / 到期赎回，或摘牌日距到期日 15 天以内 → redeem；其余（退市等）→ credit */
export function endKind(info) {
  const reason = String(info?.EXECUTE_REASON_SH ?? '')
  if (['4', '5', '6'].includes(reason) && day10(info?.NOTICE_DATE_SH)) return 'redeem'
  const dl = day10(info?.DELIST_DATE), ed = day10(info?.EXPIRE_DATE)
  if (dl && ed && Math.abs(ms(ed) - ms(dl)) <= 15 * DAY) return 'redeem'
  return 'credit'
}

/** 信用事件转债对应的 404 退债：起息日、到期日、发行规模都相同 */
export function successorOf(info, list) {
  for (const r of list.values()) {
    if (!String(r.SECURITY_CODE ?? '').startsWith('404')) continue
    if (day10(r.VALUE_DATE) === day10(info.VALUE_DATE) && day10(r.EXPIRE_DATE) === day10(info.EXPIRE_DATE) && num(r.ACTUAL_ISSUE_SCALE) === num(info.ACTUAL_ISSUE_SCALE)) return r
  }
  return null
}

// ---------- 记录维护（纯函数，抓取在 scripts/cbond-forward-record.mjs） ----------

export const PARAMS = { n: N, cost: COST, cashAnnual: CASH_ANNUAL, knownEndWeekdays: KNOWN_END_WEEKDAYS, staleDays: STALE_DAYS + 1, minCoverage: MIN_COVERAGE, index: '000832', decisionMonths: DECISION_MONTHS, finalMonths: FINAL_MONTHS }
export const RANKING_COLUMNS = ['代码', '简称', '收盘', '转股溢价率%', '双低值']

/** 空记录（只有元数据） */
export function emptyRecord(generatedAt = null) {
  return {
    ledger: LEDGER, record: '前推', since: SINCE, generatedAt, spec: 'docs/research/cbond-forward-2026-11-30/SPEC.md', rule: RULE, params: PARAMS,
    rankingColumns: RANKING_COLUMNS, rankings: [], missedRankings: [], bonds: {}, prices: [], index: [], ended: [], recoveries: [],
  }
}

/** 在市转债只数（清单里上市日 ≤ date、未摘牌、不是 404） */
export function listedCount(list, date) {
  let n = 0
  for (const r of list.values()) {
    const code = String(r.SECURITY_CODE ?? '')
    const l = day10(r.LISTING_DATE), dl = day10(r.DELIST_DATE)
    if (!code.startsWith('404') && l && l <= date && (!dl || dl > date)) n += 1
  }
  return n
}
/** 数据中心某日的行是否完整：清单内有收盘的行 ≥ 在市只数 × 97% */
export function complete(rows, list, date) {
  const have = rows.filter((r) => list.has(r.code) && !r.code.startsWith('404') && num(r.close) > 0).length
  return have >= listedCount(list, date) * MIN_COVERAGE
}

/**
 * 还没处理的月末排序日：{ rankDate（这次要排序的，或 null）, missed（已过成交日 15:00、要记漏记的） }。
 * nowMs 为当前时间（毫秒）；只看 SINCE 及以后、≤ closedDay 的月末。
 */
export function pendingRankDates(record, calendar, closedDay, nowMs) {
  const done = new Set([...(record.rankings ?? []).map((r) => r.rankDate), ...(record.missedRankings ?? [])])
  const missed = []
  let rankDate = null
  for (const T of monthEnds(calendar, closedDay)) {
    if (T < SINCE || done.has(T)) continue
    const e = calendar[calendar.indexOf(T) + 1]
    if (e && nowMs >= execDeadline(e)) missed.push(T)
    else rankDate = T
  }
  return { rankDate, missed }
}

/** 第 d 日需要记收盘的转债：排序日早于 d 的最近两份名单（当期持有 + 上期持有，成交日当天两者都要） */
export function neededCodes(rankings, d) {
  const before = [...rankings].filter((r) => r.rankDate < d).sort((a, b) => a.rankDate.localeCompare(b.rankDate)).slice(-2)
  return [...new Set(before.flatMap((r) => r.picks.map((p) => p[0])))].sort()
}

/** 还没记收盘的交易日（从第一个名单的成交日起，按日期顺序，到 closedDay 为止） */
export function priceDaysToFetch(record, calendar, closedDay) {
  const first = [...(record.rankings ?? [])].sort((a, b) => a.rankDate.localeCompare(b.rankDate))[0]
  if (!first) return []
  const have = new Set((record.prices ?? []).map((r) => r[0]))
  return calendar.filter((d) => d > first.rankDate && d <= closedDay && !have.has(d))
}

/** 指数收盘：中证官网为主；官网缺、且已过两个交易日的用东财补 */
export function indexRowsToAppend(record, calendar, closedDay, cs, em) {
  const first = [...(record.rankings ?? [])].sort((a, b) => a.rankDate.localeCompare(b.rankDate))[0]
  if (!first) return []
  const have = new Set((record.index ?? []).map((r) => r[0]))
  const ci = calendar.indexOf(closedDay)
  const out = []
  for (let i = 0; i < calendar.length; i++) {
    const d = calendar[i]
    if (d < first.rankDate || d > closedDay || have.has(d)) continue
    if (cs.has(d)) out.push([d, cs.get(d)])
    else if (em.has(d) && ci - i >= 2) out.push([d, em.get(d)])
  }
  return out
}

/** 需要检查是否已摘牌的转债：最近两份名单里、还没记退出的 */
export function codesToWatch(record) {
  const recent = [...(record.rankings ?? [])].sort((a, b) => a.rankDate.localeCompare(b.rankDate)).slice(-2)
  const ended = new Set((record.ended ?? []).map((e) => e[0]))
  return [...new Set(recent.flatMap((r) => r.picks.map((p) => p[0])))].filter((c) => !ended.has(c)).sort()
}

/** 已记退出、类型为 credit、还没有终值的转债 */
export const pendingRecoveries = (record) => {
  const done = new Set((record.recoveries ?? []).map((r) => r[0]))
  return (record.ended ?? []).filter((e) => e[2] === 'credit' && !done.has(e[0]))
}

// 交易日历与东财 000832 日线：主域名在 GitHub 运行器上偶发 fetch failed（2026-12-08 L-139 连续两次），依次换同源备用域名
export const EM_KLINE_HOSTS = ['https://push2his.eastmoney.com', 'https://33.push2his.eastmoney.com', 'https://91.push2his.eastmoney.com', 'https://7.push2his.eastmoney.com']
export const calendarUrl = (host = EM_KLINE_HOSTS[0]) => `${host}/api/qt/stock/kline/get?secid=1.000832&fields1=f1,f2,f3&fields2=f51,f53&klt=101&fqt=0&end=20500101&lmt=400`
