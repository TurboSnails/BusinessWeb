// L-087 前推记录的纯计算部分：A 股「跌停潮半仓」（L-047 C1）逐日读数、仓位与逐次窗口记账。
// 口径见 docs/research/limitdown-forward-2026-11-30/SPEC.md：
//   跌停占比 LD_t = 当日跌停股数 ÷ 样本股数；样本 = 非 ST、当日有成交（收盘价 > 0、成交额 > 0、行情时间为 t 日收盘后）、
//   上市满 60 个交易日（上市当天算第 1 天，> 60 才计入）的沪深京 A 股。
//   跌停 = 收盘 ≤ round2(round2(昨收) × (1 − 比例)) + 0.0049；比例按代码板块：主板 10%、创业板 / 科创板 20%、北交所 30%；
//   |收盘 ÷ 昨收 − 1| > 比例 + 0.6% 的视为当日无涨跌幅、不判（与 factorlab cn compute_limits 相同）。
//   LD_t ≥ 5% → t+1 日收盘减到 50%，仓位作用于 t+2 … t+21 日收益（重叠触发从最后一次触发起顺延）。
//   日收益 r_s = e_s·R_s + (1 − e_s)·c − κ·|e_s − e_{s−1}|，R 为沪深 300 全收益（H00300）日收益，c = 1.5%/252，κ = 0.1%。
// 已写入的日读数、漏记日、指数收盘只追加、不改写；仓位、逐日账、窗口与汇总每次由这三者重新推出（确定性）。

export const LEDGER = 'L-087'
export const SINCE = '2026-12-01'
export const THRESHOLD = 0.05
export const HOLD = 20
export const CUT = 0.5
export const COST = 0.001
export const CASH = 0.015 / 252
export const AGE_MIN = 60
export const FRESH_SHARE = 0.9
export const A_SHARES = 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048' // 沪深主板、创业板、科创板、北交所
export const RULE = '全市场跌停占比（非 ST、有成交、上市满 60 个交易日的沪深京 A 股中收盘跌停的比例）≥ 5% 时，次一交易日收盘把 A 股仓位降到 50%，从最后一次触发起持续 20 个交易日，之后恢复满仓；标的沪深 300 全收益，现金年化 1.5%，仓位每变动 1 个单位扣 0.1%。'

/** null / 空串 / '-' / 非数字一律视为缺失 */
export const num = (x) => (x === null || x === undefined || typeof x === 'boolean' || ['', '-'].includes(String(x).trim()) || !Number.isFinite(Number(x)) ? null : Number(x))
export const round = (x, n) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)

/** 四舍五入到 0.01 元（交易所口径，与 factorlab cn round_price 相同） */
export const roundPrice = (x) => Math.floor(x * 100 + 0.5 + 1e-7) / 100

/** 代码 → 涨跌幅比例（2020-08-24 创业板改革之后的规则；ST 不进样本，不需要 ST 比例） */
export function limitRatio(code) {
  const c = String(code)
  if (/^(4|8|92)/.test(c)) return 0.3 // 北交所
  if (/^(68|30)/.test(c)) return 0.2 // 科创板、创业板
  return 0.1 // 沪深主板
}

/** 简称含 ST（含 *ST，全角字母归一）即视为 ST（与 factorlab cn 深市点时 ST 的判断相同） */
export const isSt = (name) => typeof name === 'string' && name.toUpperCase().replace(/Ｓ/g, 'S').replace(/Ｔ/g, 'T').includes('ST')

/** 东财时间戳（秒）→ 北京时间 { date, minutes } */
export function bjTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return null
  const d = new Date(sec * 1000 + 8 * 3600_000)
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() }
}
/** 行情时间是 date 当天 15:00 以后（收盘数据） */
export const isClose = (sec, date) => { const t = bjTime(num(sec)); return !!t && t.date === date && t.minutes >= 15 * 60 }

/**
 * 上市日期 f26（YYYYMMDD）到 date 的交易日数（上市当天算 1），calendar 为升序交易日。
 * 上市日早于日历起点时返回 Infinity（日历须至少覆盖 date 之前 AGE_MIN 个交易日）；未知上市日也按老股处理。
 */
export function listedDays(f26, date, calendar) {
  const s = String(f26 ?? '')
  if (!/^\d{8}$/.test(s)) return Infinity
  const from = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
  if (from > date) return 0
  if (from < calendar[0]) return Infinity
  let n = 0
  for (const d of calendar) if (d >= from && d <= date) n += 1
  return n
}

/** 东财 clist 全市场快照的日期：有收盘价的行里 ≥ 90% 的行情时间是同一天 15:00 之后，否则 null（盘中 / 集合竞价 / 数据不全） */
export function snapshotDate(rows) {
  const priced = rows.filter((r) => num(r?.f2) > 0)
  if (priced.length < 1000) return null
  const counts = new Map()
  for (const r of priced) {
    const t = bjTime(num(r.f124))
    if (t && t.minutes >= 15 * 60) counts.set(t.date, (counts.get(t.date) ?? 0) + 1)
  }
  const [date, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0]
  return n >= priced.length * FRESH_SHARE ? date : null
}

/**
 * 一天的跌停占比。rows 为东财 clist 行（f12 代码、f14 简称、f2 收盘、f18 昨收、f6 成交额、f26 上市日、f124 行情时间）。
 * 返回 { ld, down, eligible, priced, total, downCodes }。
 */
export function computeDay(rows, date, calendar) {
  const idx = calendar.indexOf(date)
  if (idx < AGE_MIN) throw new Error(`交易日历没有覆盖 ${date} 之前 ${AGE_MIN} 个交易日`)
  let eligible = 0, priced = 0
  const downCodes = []
  const eligibleCodes = []
  for (const r of rows) {
    const code = String(r?.f12 ?? '')
    const close = num(r?.f2), prev = num(r?.f18), amount = num(r?.f6)
    if (!/^\d{6}$/.test(code)) continue
    if (close > 0) priced += 1
    if (!(close > 0) || !(prev > 0) || !(amount > 0) || !isClose(r.f124, date)) continue
    if (isSt(r.f14)) continue
    if (!(listedDays(r.f26, date, calendar) > AGE_MIN)) continue
    eligible += 1
    eligibleCodes.push(code)
    const ratio = limitRatio(code)
    const ref = roundPrice(prev)
    if (Math.abs(close / ref - 1) > ratio + 0.006) continue // 当日无涨跌幅（复牌首日等），不判
    if (close <= roundPrice(ref * (1 - ratio)) + 0.0049) downCodes.push(code)
  }
  return { ld: eligible ? downCodes.length / eligible : null, down: downCodes.length, eligible, priced, total: rows.length, downCodes, eligibleCodes }
}

/** 第二读数的告警阈值：新浪覆盖样本不足 95%，或跌停家数差超过 max(3 只, 东财家数的 10%) */
export const SECOND_MIN_COVERAGE = 0.95
export const SECOND_MAX_DIFF = (emDown) => Math.max(3, Math.ceil(emDown * 0.1))

/**
 * 第二读数（只核对、不记账；CLARIFY-3）：在东财算出的同一批样本股里，用新浪全市场行情（trade 现价、settlement 昨收）
 * 按同一条跌停规则再数一遍。返回两边家数、新浪覆盖了多少样本、只在一边算跌停的代码，以及是否需要告警。
 */
export function secondReading(day, sinaRows) {
  const sina = new Map()
  for (const r of sinaRows ?? []) {
    const code = String(r?.code ?? '')
    if (/^\d{6}$/.test(code)) sina.set(code, { close: num(r.trade), prev: num(r.settlement) })
  }
  const emDown = new Set(day.downCodes)
  let covered = 0
  const sinaDown = []
  for (const code of day.eligibleCodes) {
    const q = sina.get(code)
    if (!q || !(q.close > 0) || !(q.prev > 0)) continue
    covered += 1
    const ratio = limitRatio(code)
    const ref = roundPrice(q.prev)
    if (Math.abs(q.close / ref - 1) > ratio + 0.006) continue
    if (q.close <= roundPrice(ref * (1 - ratio)) + 0.0049) sinaDown.push(code)
  }
  const sinaSet = new Set(sinaDown)
  const coverage = day.eligible ? covered / day.eligible : 0
  const diff = sinaDown.length - day.down
  const alert = coverage < SECOND_MIN_COVERAGE || Math.abs(diff) > SECOND_MAX_DIFF(day.down)
  return {
    em: { down: day.down, eligible: day.eligible },
    sina: { down: sinaDown.length, covered },
    coverage: round(coverage, 4),
    diff,
    onlyEm: day.downCodes.filter((c) => !sinaSet.has(c)),
    onlySina: sinaDown.filter((c) => !emDown.has(c)),
    alert,
  }
}

/**
 * 生成新的记录（只追加）。
 * previous：已有文件（可为 null）；calendar：东财交易日历（升序，含最近的交易日）；
 * snapshot：{ date, rows } 或 null（这次没有可用的收盘快照）；dtPool：东财跌停池代码数组或 null（只作旁证）；
 * closes：Map(date → H00300 收盘)；closedDay：最近一个已收盘的交易日（只收 ≤ 它的指数收盘）。
 */
export function buildRecord({ previous, calendar, snapshot, dtPool = null, closes, closedDay, generatedAt, since = SINCE }) {
  const readings = (previous?.readings ?? []).map((r) => [...r])
  const missing = [...(previous?.missing ?? [])]
  const closeRows = (previous?.closes ?? []).map((r) => [...r])
  const known = new Set([...readings.map((r) => r[0]), ...missing])
  const last = [...known].sort().at(-1) ?? null
  const newlyMissing = []

  if (snapshot && snapshot.date >= since && (!last || snapshot.date > last)) {
    if (!calendar.includes(snapshot.date)) throw new Error(`快照日期 ${snapshot.date} 不在交易日历里`)
    // 起点到快照日之间没记上的交易日：快照已经过期，记为漏记（按未触发处理，不补录）
    for (const d of calendar) {
      if (d >= since && d < snapshot.date && (!last || d > last)) { missing.push(d); newlyMissing.push(d) }
    }
    const day = computeDay(snapshot.rows, snapshot.date, calendar)
    if (day.ld === null || day.eligible < 3000) throw new Error(`${snapshot.date} 样本股只有 ${day.eligible} 只，快照不完整`)
    let dt = null
    if (Array.isArray(dtPool)) {
      const eligibleCodes = new Set()
      for (const r of snapshot.rows) {
        const code = String(r?.f12 ?? '')
        if (num(r?.f2) > 0 && num(r?.f18) > 0 && num(r?.f6) > 0 && isClose(r.f124, snapshot.date) && !isSt(r.f14) && listedDays(r.f26, snapshot.date, calendar) > AGE_MIN) eligibleCodes.add(code)
      }
      dt = dtPool.filter((c) => eligibleCodes.has(c)).length
    }
    readings.push([snapshot.date, round(day.ld, 6), day.down, day.eligible, day.ld >= THRESHOLD ? 1 : 0, dt])
  }

  const haveClose = new Set(closeRows.map((r) => r[0]))
  for (const d of calendar) {
    if (d < since || d > closedDay || haveClose.has(d) || !closes.has(d)) continue
    closeRows.push([d, closes.get(d)])
  }
  closeRows.sort((a, b) => a[0].localeCompare(b[0]))
  readings.sort((a, b) => a[0].localeCompare(b[0]))
  missing.sort()

  const record = {
    ledger: LEDGER,
    since,
    generatedAt,
    spec: 'docs/research/limitdown-forward-2026-11-30/SPEC.md',
    rule: RULE,
    params: { threshold: THRESHOLD, hold: HOLD, cut: CUT, cost: COST, cashAnnual: 0.015, ageMin: AGE_MIN, index: 'H00300' },
    readingColumns: ['日期', '跌停占比', '跌停家数', '样本家数', '是否触发', '东财跌停池旁证家数'],
    readings,
    missing,
    closes: closeRows,
  }
  return { record: { ...record, ...derive(record) }, newlyMissing }
}

export const DECISION_EVENTS = 10
export const FINAL = '2036-11-30'
export const BIG_DROP = -0.2

/** 逐日账前 upto 行（含）的全期统计；同平均仓位恒定持有不计成本 */
export function periodStats(daily, upto = daily.length) {
  const rows = daily.slice(0, upto)
  const days = rows.length
  if (!days) return null
  let navS = 1, navH = 1, peakS = 1, peakH = 1, mddS = 0, mddH = 0, sumE = 0
  for (const [, e, rs, R] of rows) {
    navS *= 1 + rs; navH *= 1 + R
    peakS = Math.max(peakS, navS); peakH = Math.max(peakH, navH)
    mddS = Math.min(mddS, navS / peakS - 1); mddH = Math.min(mddH, navH / peakH - 1)
    sumE += e
  }
  const avgE = sumE / days
  let navB = 1
  for (const row of rows) navB *= 1 + avgE * row[3] + (1 - avgE) * CASH
  const ann = (nav) => nav ** (252 / days) - 1
  return {
    through: rows.at(-1)[0], days,
    strategyAnnual: ann(navS), holdAnnual: ann(navH), constantAnnual: ann(navB), avgExposure: avgE,
    strategyMaxDrawdown: mddS, holdMaxDrawdown: mddH, strategyTotal: navS - 1, holdTotal: navH - 1,
  }
}

/** 判定门槛（SPEC「判定」一节）：stats 为 periodStats 结果，events 为截至同一天已结束的窗口 */
export function gates(stats, events) {
  const relative = events.reduce((p, e) => p * (1 + e.strategyReturn) / (1 + e.holdReturn), 1) - 1
  const bigDrop = stats.holdMaxDrawdown <= BIG_DROP
  const g = {
    bigDrop,
    E1: events.length > 0 && relative > 0,
    D1: stats.strategyMaxDrawdown - stats.holdMaxDrawdown >= 0.03,
    D2: stats.strategyAnnual - stats.holdAnnual >= -0.01,
    D3: stats.strategyAnnual >= stats.constantAnnual,
  }
  let verdict
  if (bigDrop && g.E1 && g.D1 && g.D2 && g.D3) verdict = '前推确认'
  else if ((!g.E1 && !g.D3) || (bigDrop && !g.D1 && !g.E1)) verdict = '前推不成立'
  else if (!bigDrop && g.E1 && g.D2 && g.D3) verdict = '未遇大跌，暂未证伪'
  else verdict = '不确定'
  return { ...g, events: events.length, relative, verdict }
}

const roundStats = (s) => (s ? Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? round(v, 6) : v])) : null)

/** 由读数、漏记日、指数收盘推出仓位、逐日账、窗口、汇总与判定 */
export function derive({ readings, missing, closes }) {
  const cal = [...readings.map((r) => r[0]), ...missing].sort()
  const n = cal.length
  const trig = new Map(readings.map((r) => [r[0], r[4] === 1]))
  const span = n + HOLD + 2 // 往后多留的位置是还没到的交易日的计划仓位
  const exposure = new Array(span).fill(1)
  let lastTrig = -1
  for (let t = 0; t < n; t++) {
    if (!trig.get(cal[t])) continue
    lastTrig = t
    for (let s = t + 2; s <= t + HOLD + 1; s++) exposure[s] = CUT
  }

  // 逐日账：起点第一个有收盘的交易日为基期，之后每个交易日都要有收盘（缺一天就停在缺口前）
  const closeMap = new Map(closes)
  const daily = []
  let base = -1
  for (let s = 0; s < n; s++) {
    if (!closeMap.has(cal[s])) break
    if (base < 0) { base = s; continue }
    const R = closeMap.get(cal[s]) / closeMap.get(cal[s - 1]) - 1
    const e = exposure[s]
    const rs = e * R + (1 - e) * CASH - COST * Math.abs(e - exposure[s - 1])
    daily.push([cal[s], e, round(rs, 10), round(R, 10)])
  }
  const lastLedger = base < 0 ? -1 : base + daily.length // 逐日账最后一天在 cal 中的下标
  const rowAt = (s) => daily[s - base - 1]

  // 窗口：连续半仓的交易日（cal 下标），含进入与退出两次调仓成本
  const spans = []
  for (let s = 0; s < span; s++) {
    if (exposure[s] < 1 && (s === 0 || exposure[s - 1] === 1)) spans.push({ start: s, end: s })
    else if (exposure[s] < 1) spans.at(-1).end = s
  }
  const events = spans.map(({ start, end }) => {
    const triggers = []
    for (let t = Math.max(0, start - 2); t <= Math.min(n - 1, end - 2); t++) if (trig.get(cal[t])) triggers.push(cal[t])
    const closed = lastLedger >= end + 1 // 恢复满仓那天已入账
    let st = 1, hd = 1, through = null
    for (let s = Math.max(start, base + 1); s <= Math.min(end + 1, lastLedger); s++) {
      const row = rowAt(s)
      if (s <= end) { st *= 1 + row[2]; hd *= 1 + row[3]; through = cal[s] } else st *= 1 - COST * Math.abs(1 - exposure[end])
    }
    const known = through !== null
    return {
      firstTrigger: triggers[0] ?? null,
      lastTrigger: triggers.at(-1) ?? null,
      triggers: triggers.length,
      start: cal[start] ?? null, // 第一个半仓收益日（还没到时为 null）
      end: closed ? cal[end] : null,
      restored: closed ? cal[end + 1] : null, // 恢复满仓后的第一个收益日（退出成本记在这天）
      days: end - start + 1,
      status: closed ? 'closed' : 'open',
      through: known ? through : null,
      remainingDays: closed ? 0 : Math.max(0, end - Math.max(lastLedger, start - 1)),
      strategyReturn: known ? round(st - 1, 6) : null,
      holdReturn: known ? round(hd - 1, 6) : null,
      diff: known ? round(st - hd, 6) : null,
    }
  })

  const closedEvents = events.filter((e) => e.status === 'closed')
  const now = periodStats(daily)
  const summary = now ? { ...roundStats(now), from: cal[base], closedEvents: closedEvents.length } : null

  // 判定：第 10 个窗口恢复满仓那天按截至当天的数据判一次；未确认也未否定的，2036-11-30 再按全期判最后一次
  let decision = null
  const evalAt = (day, kind) => {
    const upto = daily.findLastIndex((r) => r[0] <= day) + 1
    const st = periodStats(daily, upto)
    if (!st) return null
    const evs = closedEvents.filter((e) => e.restored <= st.through)
    return { kind, date: st.through, stats: roundStats(st), ...gates(st, evs) }
  }
  if (closedEvents.length >= DECISION_EVENTS) decision = evalAt(closedEvents[DECISION_EVENTS - 1].restored, 'first')
  const pastFinal = daily.length && daily.at(-1)[0] >= FINAL
  if (pastFinal && (!decision || !['前推确认', '前推不成立'].includes(decision.verdict))) {
    const fin = evalAt(FINAL, 'final')
    if (fin.events < DECISION_EVENTS) fin.verdict = '窗口不足 10 次，只描述不判定'
    else if (!['前推确认', '前推不成立'].includes(fin.verdict)) fin.verdict = '前推未能判定'
    decision = { first: decision, ...fin }
  }
  const current = now ? { ...gates(now, closedEvents), relative: round(gates(now, closedEvents).relative, 6) } : null
  if (current) delete current.verdict // 未到判定时点只展示各项读数，不给结论

  const firstHalf = lastTrig + 2
  const lastHalf = lastTrig + HOLD + 1
  const state = {
    asOf: n ? cal[n - 1] : null,
    exposureNext: n ? exposure[n] : 1, // 下一个交易日的收益按这个仓位计
    exposureAfter: n ? exposure[n + 1] : 1, // 下一交易日收盘调仓后的仓位
    lastTrigger: lastTrig >= 0 ? cal[lastTrig] : null,
    halfDaysLeft: lastTrig >= 0 ? Math.max(0, lastHalf - Math.max(n, firstHalf) + 1) : 0, // 从下一交易日起还有几天按半仓计
  }
  return { latest: readings.at(-1) ?? null, state, summary, current, decision, events, daily }
}

/** 已写入的日读数、漏记日、指数收盘不得改动或删除 */
export function frozenViolations(previous, next) {
  if (!previous) return []
  const errors = []
  const check = (label, before, after, key) => {
    const map = new Map((after ?? []).map((r) => [key(r), JSON.stringify(r)]))
    for (const row of before ?? []) if (map.get(key(row)) !== JSON.stringify(row)) errors.push(`${label} ${key(row)}`)
  }
  check('读数', previous.readings, next.readings, (r) => r[0])
  check('指数收盘', previous.closes, next.closes, (r) => r[0])
  check('漏记日', previous.missing, next.missing, (d) => d)
  return errors
}

/** 东财 K 线（只要日期）→ 升序交易日 */
export function parseKlineDates(body) {
  const kl = body?.data?.klines
  if (body?.rc !== 0 || !Array.isArray(kl) || kl.length < AGE_MIN + 2) throw new Error('交易日历（沪深 300 日线）返回异常')
  const dates = kl.map((s) => String(s).slice(0, 10))
  if (dates.some((d, i) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || (i && d <= dates[i - 1]))) throw new Error('交易日历日期异常')
  return dates
}

/** 中证指数官网 index-perf → Map(date → close)；只收工作日、收盘为正的行（起始日补行由交易日历过滤） */
export function parseCsindex(body, code = 'H00300') {
  if (String(body?.code) !== '200' || !Array.isArray(body?.data)) throw new Error('中证指数返回异常')
  const out = new Map()
  for (const r of body.data) {
    if (r?.indexCode !== code) throw new Error(`中证指数返回的指数不符：${r?.indexCode}`)
    const d = String(r.tradeDate ?? '')
    const close = num(r.close)
    if (!/^\d{8}$/.test(d) || !(close > 0)) continue
    const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    if ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) continue
    out.set(day, close)
  }
  return out
}

/** 东财跌停池（getTopicDTPool）→ 代码数组；日期或完整性不符时抛错 */
export function parseDtPool(body, date) {
  const d = body?.data
  if (body?.rc !== 0 || !d || String(d.qdate ?? '') !== date.replaceAll('-', '') || !Array.isArray(d.pool) || d.tc !== d.pool.length) throw new Error('跌停池日期或完整性校验失败')
  return d.pool.map((r) => String(r?.c ?? '')).filter((c) => /^\d{6}$/.test(c))
}
