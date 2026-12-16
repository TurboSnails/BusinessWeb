// L-110 前推记录的纯计算部分：红利低波底仓 + 沪深 300 影子择时。
// 口径见 docs/research/lv-timing-forward-2026-11-30/SPEC.md（冻结），实现与 L-109 附录 3 的 lv_fuse.py / erp_channel.py / _base.py 逐日一致：
//   影子择时 T：000300 ÷ 000922 日收盘比值 > 其 20 日算术平均为「牛」；H00300 日收盘 MACD(12, 26, 9)（EMA 初值首个收盘、DEA 初值 0），
//     前日 DIF ≤ DEA 且当日 DIF > DEA 为金叉，前日 DIF ≥ DEA 且当日 DIF < DEA 为死叉；前 120 根只算指标不发信号。
//     空仓时「牛 + 金叉」→ 下一交易日收盘买入（执行时不复查牛熊）；持仓遇死叉当日收盘卖出，买入当天就死叉则下一交易日收盘卖出。
//   以上为冻结 L-110。L-154 execution 独立重放，买卖都等次日收盘，按漂移后仓位差收费。
//   股债息差 z：equity-bond-spread.json 的 ERP 按行算，最近 750 行均值与总体标准差（至少 375 行），与页面 buildChannel 同口径；
//     t 日用日期 ≤ t 的最新一行。
//   仓位（t 日收盘目标）：红利低波腿 wLV = b_t，沪深 300 腿 wHS = (1 − b_t) × T_t，其余现金；
//     C1 LV-F2：b_t 由 t − 1 日写下的 z 决定（≥ +1 → 0.7，≤ −1 → 0.3，其余 0.5）；C2 LV-MIX50：b 恒为 0.5。
//   净值：两腿按 H20269 / H00300 收盘计收益，各扣年费 0.20%/252，现金 1.5%/252；每条腿按仓位变化量单边 0.1%。
// 记录（days、missing）只追加、不改写；nav、summary、state 每次由 days + missing 重新推出（确定性）。

export const STUDY = 'L-110'
export const SPEC = 'docs/research/lv-timing-forward-2026-11-30/SPEC.md'
export const SINCE = '2026-12-01'
export const BASE = '2026-11-30'
/** 每次运行都从这一天起回放影子状态（固定起点，回放结果每次相同；见 INTEGRATION.md 与 check-formula.json） */
export const REPLAY_FROM = '2023-12-01'
export const MIN_REPLAY_BARS = 480
export const COST = 0.001
export const FEE_ANNUAL = 0.002
export const CASH_ANNUAL = 0.015
export const FEE = FEE_ANNUAL / 252
export const CASH = CASH_ANNUAL / 252
export const WARMUP = 120
export const BULL_WINDOW = 20
export const Z_WINDOW = 750
export const Z_MIN = 375
export const STALE_DAYS = 5
export const MIX_BASE = 0.5
export const MIN_ANNUAL_DAYS = 20
export const BIG_DROP = -0.2
export const CODES = { hs: 'H00300', lv: 'H20269', px: '000300', div: '000922' }
export const COLUMNS = ['date', 'h00300', 'h20269', 'erpDate', 'erp', 'z', 'bull', 'gold', 'dead', 'shadow', 'bF2', 'wLvF2', 'wHsF2', 'wLvMix', 'wHsMix', 'flags']
export const STRATEGIES = ['LVF2', 'LVMIX50', 'HOLD300', 'HOLDLV', 'LV50CASH']
export const RULE = '红利低波全收益（H20269）做底仓：C1 LV-F2 按前一日股债息差 z 定 30% / 50% / 70%（z ≥ +1 → 70%，z ≤ −1 → 30%），C2 LV-MIX50 恒为 50%；其余仓位跟沪深 300 影子择时（比值牛市 + MACD 金叉次日收盘买入、死叉收盘卖出）持有沪深 300 全收益或现金；两腿按仓位变化量单边 0.1%、年费各 0.20%，现金年化 1.5%。'

const C = Object.fromEntries(COLUMNS.map((c, i) => [c, i]))
export const col = (row, name) => row[C[name]]

/** null / 空串 / '-' / 非数字一律视为缺失 */
export const num = (x) => (x === null || x === undefined || typeof x === 'boolean' || ['', '-'].includes(String(x).trim()) || !Number.isFinite(Number(x)) ? null : Number(x))
export const round = (x, n) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)

// ---------------------------------------------------------------- 指标

/** MACD(12, 26, 9) 金叉 / 死叉，与 _base.macd_cross 逐步相同（运算顺序一致） */
export function macdCross(values) {
  const n = values.length
  const gold = new Array(n).fill(false)
  const dead = new Array(n).fill(false)
  if (!n) return { gold, dead }
  let fast = values[0], slow = values[0], dea = 0
  let prev = null
  for (let i = 0; i < n; i++) {
    const price = values[i]
    if (i) {
      fast += 2 / 13 * (price - fast)
      slow += 2 / 27 * (price - slow)
    }
    const dif = fast - slow
    dea += 0.2 * (dif - dea)
    if (prev) {
      gold[i] = prev[0] <= prev[1] && dif > dea
      dead[i] = prev[0] >= prev[1] && dif < dea
    }
    prev = [dif, dea]
  }
  return { gold, dead }
}

/** 000300 ÷ 000922 比值高于其 20 日算术平均（含当日）为牛；不足 20 根为 false（与 pandas 比较 NaN 的结果相同） */
export function bullFlags(px, div) {
  const ratio = px.map((p, i) => p / div[i])
  return ratio.map((r, i) => {
    if (i < BULL_WINDOW - 1) return false
    let s = 0
    for (let j = i - BULL_WINDOW + 1; j <= i; j++) s += ratio[j]
    return r > s / BULL_WINDOW
  })
}

/**
 * 默认次日成交。仅冻结 L-110 使用原始同日卖出规则。
 * 返回逐日收盘后的持仓 position（0/1）与挂起指令 pending（'buy' | 'sell' | null，下一交易日收盘执行）。
 */
export function runShadow(gold, dead, bull, warmup = WARMUP, { frozen = false } = {}) {
  const n = gold.length
  const position = new Array(n).fill(0)
  const pending = new Array(n).fill(null)
  let held = false, pend = null, buyIdx = -1
  for (let i = 0; i < n; i++) {
    if (pend === 'buy') { held = true; buyIdx = i } else if (pend === 'sell') held = false
    pend = null
    if (i >= warmup) {
      if (!held && gold[i] && bull[i]) pend = 'buy'
      else if (held && dead[i]) {
        if (!frozen || buyIdx === i) pend = 'sell'
        else held = false
      }
    }
    position[i] = held ? 1 : 0
    pending[i] = pend
  }
  return { position, pending }
}

/** 一行记录收盘后的挂起指令（前推区间都在预热期之后）：空仓且牛 + 金叉 → 买；持仓且死叉→ 卖 */
export function pendingOf(row) {
  if (!col(row, 'shadow') && col(row, 'gold') && col(row, 'bull')) return 'buy'
  if (col(row, 'shadow') && col(row, 'dead')) return 'sell'
  return null
}

/** 按行滚动 z：(ERP − 最近 window 行均值) ÷ 最近 window 行总体标准差，至少 minPeriods 行（两遍法，逐窗口精确求和） */
export function zSeries(values, window = Z_WINDOW, minPeriods = Z_MIN) {
  return values.map((v, i) => {
    const n = Math.min(i + 1, window)
    if (n < minPeriods) return null
    let s = 0
    for (let j = i - n + 1; j <= i; j++) s += values[j]
    const mean = s / n
    let q = 0
    for (let j = i - n + 1; j <= i; j++) q += (values[j] - mean) ** 2
    const sd = Math.sqrt(q / n)
    return sd > 0 ? (v - mean) / sd : null
  })
}

/** equity-bond-spread.json 的 rows（[日期, ERP, 沪深300]）→ 按日期升序去重（同日取最后一行）的索引，附 z */
export function erpIndex(rows) {
  const map = new Map()
  for (const r of rows ?? []) {
    const d = String(r?.[0] ?? ''), v = num(r?.[1])
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v !== null) map.set(d, v)
  }
  const dates = [...map.keys()].sort()
  const values = dates.map((d) => map.get(d))
  return { dates, values, z: zSeries(values) }
}

/** 日期 ≤ date 的最新一行 → { erpDate, erp, z }；没有时 null */
export function erpAt(idx, date) {
  let lo = 0, hi = idx.dates.length - 1, j = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (idx.dates[mid] <= date) { j = mid; lo = mid + 1 } else hi = mid - 1
  }
  return j < 0 ? null : { erpDate: idx.dates[j], erp: idx.values[j], z: idx.z[j] }
}

/** C1 底仓：z ≥ +1 → 0.7；z ≤ −1 → 0.3；其余 0.5（z 缺失按 0.5，前推区间不会出现） */
export const bF2Of = (z) => (z === null || z === undefined ? 0.5 : z >= 1 ? 0.7 : z > -1 ? 0.5 : 0.3)

/** 交易日历 cal 中 from 之后（不含）到 to（含）的交易日数；from 早于日历起点时 Infinity */
export function tradingGap(cal, from, to) {
  if (from < cal[0]) return Infinity
  let n = 0
  for (const d of cal) if (d > from && d <= to) n += 1
  return n
}

// ---------------------------------------------------------------- 逐日行

/**
 * 回放上下文：calendar 为升序交易日（000300 日期），h00300 / px300 / px922 为 Map(date → close)；
 * overrides：已记录日的 H00300 收盘（冻结值优先于官网重取值）。日历上任何一天缺数据就抛错。
 */
export function prepare({ calendar, h00300, px300, px922, erpRows, overrides = new Map(), warmup = WARMUP, frozen = false }) {
  const cal = [...calendar]
  const closes = [], px = [], div = []
  for (const d of cal) {
    const c = overrides.get(d) ?? h00300.get(d), p = px300.get(d), q = px922.get(d)
    if (!(c > 0) || !(p > 0) || !(q > 0)) throw new Error(`${d} 缺收盘（H00300 ${c ?? '无'}，000300 ${p ?? '无'}，000922 ${q ?? '无'}）`)
    closes.push(c); px.push(p); div.push(q)
  }
  const { gold, dead } = macdCross(closes)
  const bull = bullFlags(px, div)
  const { position, pending } = runShadow(gold, dead, bull, warmup, { frozen })
  return { cal, pos: new Map(cal.map((d, i) => [d, i])), closes, gold, dead, bull, position, pending, erp: erpIndex(erpRows) }
}

/**
 * date 当天的一行（按 COLUMNS 顺序）。
 * base：基点行，b 由前一交易日的 z 决定；否则 prevRow 为上一条已写入的行（中间可能隔着漏记日）：
 *   b = 上一行记了「息差过期」→ 沿用上一行的 b；否则由上一行写下的 z 决定。
 */
export function makeRow(ctx, date, { h20269, prevRow = null, base = false }) {
  const i = ctx.pos.get(date)
  if (i === undefined) throw new Error(`${date} 不在交易日历里`)
  if (!(h20269 > 0)) throw new Error(`${date} 缺 H20269 收盘`)
  const e = erpAt(ctx.erp, date)
  if (!e) throw new Error(`${date} 之前没有股债息差数据`)
  let b
  if (base) {
    if (i < 1) throw new Error('基点之前没有交易日')
    b = bF2Of(erpAt(ctx.erp, ctx.cal[i - 1])?.z ?? null)
  } else {
    if (!prevRow) throw new Error('缺上一行')
    b = col(prevRow, 'flags').includes('erpStale') ? col(prevRow, 'bF2') : bF2Of(col(prevRow, 'z'))
  }
  const shadow = ctx.position[i]
  const flags = []
  if (base) flags.push('base')
  if (tradingGap(ctx.cal, e.erpDate, date) > STALE_DAYS) flags.push('erpStale')
  return [
    date, ctx.closes[i], h20269, e.erpDate, e.erp, round(e.z, 8),
    ctx.bull[i] ? 1 : 0, ctx.gold[i] ? 1 : 0, ctx.dead[i] ? 1 : 0, shadow,
    b, b, round((1 - b) * shadow, 10), MIX_BASE, round((1 - MIX_BASE) * shadow, 10), flags,
  ]
}

// ---------------------------------------------------------------- 净值与汇总

export const WEIGHTS = {
  LVF2: (r) => [col(r, 'wLvF2'), col(r, 'wHsF2')],
  LVMIX50: (r) => [col(r, 'wLvMix'), col(r, 'wHsMix')],
  HOLD300: () => [0, 1],
  HOLDLV: () => [1, 0],
  LV50CASH: () => [MIX_BASE, 0],
}

/** 相邻两行之间的交易日数（1 + 中间漏记日数）；spans[0] = 0 */
export function spansOf(days, missing) {
  const miss = [...(missing ?? [])].sort()
  return days.map((r, j) => (j ? 1 + miss.filter((d) => d > days[j - 1][0] && d < r[0]).length : 0))
}

/**
 * 逐行净值，基点 = 1。基点收盘建仓的成本记入第一个收益日；两行之间隔 k 个交易日（有漏记）时，
 * 仓位沿用前一行，收益按两端收盘算，年费与现金按 k 天计。weightsOf(row) → [wLV, wHS]。
 */
export function ledger(days, spans, weightsOf, { cost = COST, frozen = false } = {}) {
  if (!days.length) return []
  const w = days.map(weightsOf)
  let v = 1 - cost * (Math.abs(w[0][0]) + Math.abs(w[0][1]))
  const nav = [1]
  for (let j = 1; j < days.length; j++) {
    const [a, h] = w[j - 1], [a2, h2] = w[j], k = spans[j]
    const rl = col(days[j], 'h20269') / col(days[j - 1], 'h20269') - 1
    const rh = col(days[j], 'h00300') / col(days[j - 1], 'h00300') - 1
    const gross = 1 + a * (rl - k * FEE) + h * (rh - k * FEE) + (1 - a - h) * k * CASH
    const actualLv = frozen ? a : a * (1 + rl - k * FEE) / gross
    const actualHs = frozen ? h : h * (1 + rh - k * FEE) / gross
    v *= gross
    v *= 1 - (Math.abs(a2 - actualLv) + Math.abs(h2 - actualHs)) * cost
    nav.push(v)
  }
  return nav
}

/** 净值曲线（nav[0] 为起点）→ { total, annual, maxDrawdown }；年化按日历日 / 365.25（与 _base.metric_values 相同） */
export function curveStats(nav, dates, tradingDays) {
  const total = nav.at(-1) / nav[0] - 1
  const years = (Date.parse(`${dates.at(-1)}T00:00:00Z`) - Date.parse(`${dates[0]}T00:00:00Z`)) / 864e5 / 365.25
  let peak = -Infinity, mdd = 0
  for (const x of nav) { peak = Math.max(peak, x); mdd = Math.min(mdd, x / peak - 1) }
  const annual = tradingDays >= MIN_ANNUAL_DAYS && years > 0 ? (1 + total) ** (1 / years) - 1 : null
  return { total, annual, maxDrawdown: mdd }
}

/** 区间平均仓位：每行仓位按它作用的交易日数加权（基点到最后一行之前） */
export function averageWeights(days, spans, weightsOf) {
  let sl = 0, sh = 0, n = 0
  for (let j = 1; j < days.length; j++) {
    const [a, h] = weightsOf(days[j - 1])
    sl += a * spans[j]; sh += h * spans[j]; n += spans[j]
  }
  return n ? [sl / n, sh / n] : [0, 0]
}

/** 同平均暴露静态：恒定 wLV、wHS，其余现金，每日再平衡，不计交易成本（年费照扣） */
export function staticNav(days, spans, [a, h]) {
  const nav = [1]
  for (let j = 1; j < days.length; j++) {
    const k = spans[j]
    const rl = col(days[j], 'h20269') / col(days[j - 1], 'h20269') - 1
    const rh = col(days[j], 'h00300') / col(days[j - 1], 'h00300') - 1
    nav.push(nav[j - 1] * (1 + a * (rl - k * FEE) + h * (rh - k * FEE) + (1 - a - h) * k * CASH))
  }
  return nav
}

/** from（YYYY-MM-DD，区间第一天）到 through（含）的满月数 */
export function fullMonths(from, through) {
  const end = new Date(Date.parse(`${through}T00:00:00Z`) + 864e5)
  const [y1, m1, d1] = from.split('-').map(Number)
  const m = (end.getUTCFullYear() - y1) * 12 + (end.getUTCMonth() + 1 - m1) - (end.getUTCDate() < d1 ? 1 : 0)
  return Math.max(0, m)
}

const r8 = (x) => round(x, 8)

/** 由 days + missing 推出 nav、summary、state */
export function derive({ days, missing, since = SINCE, frozen = false }) {
  const rows = [...days].sort((a, b) => a[0].localeCompare(b[0]))
  if (!rows.length) return { nav: { dates: [], ...Object.fromEntries(STRATEGIES.map((k) => [k, []])) }, summary: null, state: null }
  const spans = spansOf(rows, missing)
  const dates = rows.map((r) => r[0])
  const navs = Object.fromEntries(STRATEGIES.map((k) => [k, ledger(rows, spans, WEIGHTS[k], { frozen })]))
  const nav = { dates, ...Object.fromEntries(STRATEGIES.map((k) => [k, navs[k].map(r8)])) }

  let summary = null
  if (rows.length >= 2) {
    const tradingDays = spans.reduce((a, b) => a + b, 0)
    const strategies = {}
    const stat = (curve, w) => {
      const s = curveStats(curve, dates, tradingDays)
      return { total: r8(s.total), annual: r8(s.annual), maxDrawdown: r8(s.maxDrawdown), avgLv: r8(w[0]), avgHs: r8(w[1]) }
    }
    for (const k of STRATEGIES) strategies[k] = stat(navs[k], averageWeights(rows, spans, WEIGHTS[k]))
    for (const k of ['LVF2', 'LVMIX50']) {
      const w = averageWeights(rows, spans, WEIGHTS[k])
      strategies[`STATIC_${k}`] = stat(staticNav(rows, spans, w), w)
    }
    const through = dates.at(-1)
    summary = {
      from: since, through, tradingDays, months: fullMonths(since, through), strategies,
      hs300Drawdown20: curveStats(navs.HOLD300, dates, tradingDays).maxDrawdown <= BIG_DROP,
    }
  }

  const last = rows.at(-1)
  const pending = pendingOf(last)
  const shadowNext = pending === 'buy' ? 1 : pending === 'sell' ? 0 : col(last, 'shadow')
  const bF2Next = col(last, 'flags').includes('erpStale') ? col(last, 'bF2') : bF2Of(col(last, 'z'))
  const state = {
    asOf: last[0],
    shadow: col(last, 'shadow'),
    pending,
    z: col(last, 'z'),
    erpDate: col(last, 'erpDate'),
    bF2Next,
    // 下一交易日收盘的目标仓位（不含下一交易日新出现的死叉：持仓中那天死叉会当日卖出，沪深 300 腿归零）
    weightsNext: {
      LVF2: { lv: bF2Next, hs: round((1 - bF2Next) * shadowNext, 10) },
      LVMIX50: { lv: MIX_BASE, hs: round((1 - MIX_BASE) * shadowNext, 10) },
    },
  }
  return { nav, summary, state }
}

// ---------------------------------------------------------------- 记录维护

export function emptyRecord(generatedAt = null) {
  return {
    study: STUDY, spec: SPEC, since: SINCE, basePoint: BASE, generatedAt, rule: RULE,
    params: {
      cost: COST, feeAnnual: FEE_ANNUAL, cashAnnual: CASH_ANNUAL, zWindow: Z_WINDOW, zMinPeriods: Z_MIN, staleDays: STALE_DAYS,
      bullWindow: BULL_WINDOW, warmup: WARMUP, replayFrom: REPLAY_FROM, f2: { high: 0.7, mid: 0.5, low: 0.3 }, mix: MIX_BASE, codes: CODES,
    },
    columns: COLUMNS, days: [], missing: [], ...derive({ days: [], missing: [] }),
  }
}

/**
 * 生成新的记录（只追加）。
 * calendar：000300 交易日（升序，REPLAY_FROM 之后）；h00300 / h20269 / px300 / px922：Map(date → close)；
 * erpRows：equity-bond-spread.json 的 rows；closedDay：最近一个已收盘且官网已发布 000300 的交易日；
 * today：北京时间今天（closedDay 当晚息差还没更新时等下一次运行）。
 * 返回 { record, added, newlyMissing, conflicts, deferred }。
 */
export function buildRecord({ previous, calendar, h00300, h20269, px300, px922, erpRows, closedDay, today, generatedAt }) {
  const prev = previous ?? emptyRecord()
  const days = (prev.days ?? []).map((r) => structuredClone(r))
  const missing = [...(prev.missing ?? [])]
  const conflicts = []
  const overrides = new Map(days.map((r) => [r[0], col(r, 'h00300')]))

  // 官网重取的收盘与已记值核对（冻结值不改，只报告）
  for (const r of days) {
    for (const [name, map] of [['h00300', h00300], ['h20269', h20269]]) {
      const v = map.get(r[0])
      if (r[0] < calendar[0]) continue
      if (v === undefined) conflicts.push(`${r[0]} ${name} 官网重取缺这一天（已记 ${col(r, name)}）`)
      else if (Math.abs(v - col(r, name)) > 1e-6) conflicts.push(`${r[0]} ${name} 官网 ${v} ≠ 已记 ${col(r, name)}`)
    }
  }

  const cal = calendar.filter((d) => d <= closedDay)
  // 回放到最后一个三条序列（H00300 / 000300 / 000922）齐全的交易日
  let n = 0
  while (n < cal.length && (overrides.has(cal[n]) || h00300.has(cal[n])) && px300.has(cal[n]) && px922.has(cal[n])) n += 1
  const replay = cal.slice(0, n)
  if (replay.length < MIN_REPLAY_BARS) throw new Error(`回放只有 ${replay.length} 个交易日（至少 ${MIN_REPLAY_BARS}）`)
  const ctx = prepare({ calendar: replay, h00300, px300, px922, erpRows, overrides, frozen: true })

  // 已记录行复算核对（牛熊、金叉、死叉、T 由收盘确定，可复算）
  for (const r of days) {
    const i = ctx.pos.get(r[0])
    if (i === undefined || r[0] < BASE) continue
    for (const [name, v] of [['bull', ctx.bull[i] ? 1 : 0], ['gold', ctx.gold[i] ? 1 : 0], ['dead', ctx.dead[i] ? 1 : 0], ['shadow', ctx.position[i]]]) {
      if (col(r, name) !== v) conflicts.push(`${r[0]} ${name} 复算 ${v} ≠ 已记 ${col(r, name)}`)
    }
  }

  const added = [], newlyMissing = []
  let deferred = null
  const ready = (d) => ctx.pos.has(d) && h20269.get(d) > 0

  if (!days.some((r) => r[0] === BASE)) {
    if (days.length) throw new Error('记录里有行却没有基点行')
    if (ready(BASE)) { days.push(makeRow(ctx, BASE, { h20269: h20269.get(BASE), base: true })); added.push(BASE) } else if (closedDay >= BASE) deferred = `基点 ${BASE} 收盘未齐`
  }

  if (days.length) {
    const lastKnown = [...days.map((r) => r[0]), ...missing].sort().at(-1)
    for (const d of cal) {
      if (d < SINCE || d <= lastKnown) continue
      if (d < closedDay) { missing.push(d); newlyMissing.push(d); continue }
      // d === closedDay
      if (!ready(d)) { deferred = `${d} 收盘未齐（H00300 ${h00300.get(d) ?? '无'}，H20269 ${h20269.get(d) ?? '无'}）`; continue }
      const e = erpAt(ctx.erp, d)
      if (e && e.erpDate < d && today === d) { deferred = `${d} 股债息差还没更新（最新 ${e.erpDate}），等下一次运行`; continue }
      days.push(makeRow(ctx, d, { h20269: h20269.get(d), prevRow: days.at(-1) }))
      added.push(d)
    }
  }
  days.sort((a, b) => a[0].localeCompare(b[0]))
  missing.sort()

  // 冻结行与判定仍按 L-110。并行模拟只更新派生数据，不补造漏记日。
  const record = { ...emptyRecord(generatedAt), days, missing, ...derive({ days, missing, frozen: true }) }
  if (!conflicts.length && days.length && days.every(row => ctx.pos.has(row[0]))) {
    const { position } = runShadow(ctx.gold, ctx.dead, ctx.bull)
    const adjusted = days.map(row => {
      const copy = row.slice()
      const shadow = position[ctx.pos.get(row[0])]
      copy[COLUMNS.indexOf('shadow')] = shadow
      copy[COLUMNS.indexOf('wHsF2')] = round((1 - col(row, 'wLvF2')) * shadow, 10)
      copy[COLUMNS.indexOf('wHsMix')] = round((1 - col(row, 'wLvMix')) * shadow, 10)
      return copy
    })
    record.execution = { study: 'L-154', ...derive({ days: adjusted, missing }) }
  }
  return { record, added, newlyMissing, conflicts, deferred }
}

/** 已写入的行与漏记日不得改动或删除，也不得在已记区间内补录；表头不得改动 */
export function frozenViolations(previous, next) {
  if (!previous) return []
  const errors = []
  for (const k of ['study', 'since', 'basePoint']) if (previous[k] !== next[k]) errors.push(`表头 ${k}`)
  if (JSON.stringify(previous.columns) !== JSON.stringify(next.columns)) errors.push('表头 columns')
  const after = new Map((next.days ?? []).map((r) => [r[0], JSON.stringify(r)]))
  for (const r of previous.days ?? []) if (after.get(r[0]) !== JSON.stringify(r)) errors.push(`行 ${r[0]}`)
  const nextMissing = new Set(next.missing ?? [])
  for (const d of previous.missing ?? []) if (!nextMissing.has(d)) errors.push(`漏记日 ${d}`)
  const lastKnown = [...(previous.days ?? []).map((r) => r[0]), ...(previous.missing ?? [])].sort().at(-1)
  if (lastKnown) {
    const rowsBefore = new Set((previous.days ?? []).map((r) => r[0]))
    const missingBefore = new Set(previous.missing ?? [])
    for (const r of next.days ?? []) if (r[0] <= lastKnown && !rowsBefore.has(r[0])) errors.push(`补录 ${r[0]}`)
    for (const d of next.missing ?? []) if (d <= lastKnown && !missingBefore.has(d) && !rowsBefore.has(d)) errors.push(`补记漏记 ${d}`)
  }
  return errors
}

// ---------------------------------------------------------------- 解析

/**
 * 中证指数官网 index-perf → Map(date → close)。接口会在 tradeDate = startDate 处补一行（非交易日时是假行，收盘取下一交易日），
 * 所以一律丢掉 startDate 这一行；周末行、收盘缺失的行也丢掉。
 */
export function parseCsindex(body, code, startDate) {
  if (String(body?.code) !== '200' || !Array.isArray(body?.data)) throw new Error(`中证指数 ${code} 返回异常`)
  const start = String(startDate ?? '').replaceAll('-', '')
  const out = new Map()
  for (const r of body.data) {
    if (r?.indexCode !== code) throw new Error(`中证指数返回的指数不符：${r?.indexCode}（要 ${code}）`)
    const d = String(r.tradeDate ?? '')
    const close = num(r.close)
    if (!/^\d{8}$/.test(d) || d === start || !(close > 0)) continue
    const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    if ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) continue
    out.set(day, close)
  }
  return new Map([...out].sort((a, b) => a[0].localeCompare(b[0])))
}
