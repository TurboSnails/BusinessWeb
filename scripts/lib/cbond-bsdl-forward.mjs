// L-139 前推记录的纯计算部分：A 股可转债「BS 模型偏离排名与双低排名取平均」（L-137 探索格 X4）月度名单、逐日账与判定。
// 口径见 docs/research/cbond-bs-dl-forward-2026-12-06/SPEC.md：
//   排序日 T = 每月最后一个交易日；资格 = L-093 前推资格（scripts/lib/cbond-forward.mjs 的 ineligibleReason）
//   + 条款可用（利率条数 ≥ 3、有起息日）+ 剩余期限 ≥ 0.25 年 + 转股价值 < 有条件赎回触发比例 + 波动率可算；
//   BS 理论价 V = 未付票息与到期赎回价按（Shibor 3M + 2%）连续贴现 + 以到期赎回价为行权价的 BS 看涨（σ = 120 日转股价值日对数变化年化）；
//   偏离 = 收盘 / V − 1；双低 = 收盘 + 转股溢价率（%）；两个排名（平均名次）取平均，最低 20 只，同分按代码。
//   成交、成本、单只记账、退出、现金、对照、判定与 L-093 前推完全相同，直接复用 cbond-forward.mjs 的 ledger / derive / frozenViolations。
// 已写入的名单、漏记月份、债券静态信息、逐日收盘、指数收盘、退出与终值只追加、不改写；净值、分期收益、汇总与判定每次重新推出。

import {
  CASH_ANNUAL, COST, DECISION_MONTHS, FINAL_MONTHS, KNOWN_END_WEEKDAYS, MIN_COVERAGE, N, STALE_DAYS,
  bondInfo, day10, derive as deriveL093, execDeadline, ineligibleReason, monthEnds, num, round, stats,
} from './cbond-forward.mjs'

export { frozenViolations, gates, stats, ledger, monthCutoff } from './cbond-forward.mjs'

export const LEDGER = 'L-139'
export const SINCE = '2026-12-31' // 第一个排序日
export const VOL_WINDOW = 120 // 波动率窗口：含 T 在内 120 个交易日的日对数变化（需要 121 天的转股价值）
export const VOL_MIN = 60 // 窗口内有效日对数变化至少 60 个
export const CP_TOL = 0.001 // 还原出的转股价相对前一日变动超过 0.1% 视为转股价变化日（当天的对数变化不用）
export const SPREAD = 0.02 // 债底贴现率 = Shibor 3M + 2%
export const MIN_YEARS = 0.25 // 剩余期限至少 0.25 年
export const DEFAULT_TRIGGER = 130 // 有条件赎回触发比例解析不到时
export const MIN_STOCK_COVERAGE = 0.9 // 排序日正股收盘至少覆盖 90% 的候选正股，才排序
export const RULE = '每月最后一个交易日收盘后，在可入选、转股价值低于强赎触发线的可转债里，按「BS 模型偏离」（收盘 ÷ 理论价 − 1）与「双低」（收盘 + 转股溢价率）两个排名取平均，取最低的 20 只，下一个交易日收盘等权买入、持有到下次调仓；单边成本 0.15%；对照中证转债指数。'

const DAY = 86_400_000
const ms = (d) => Date.parse(`${d}T00:00:00Z`)
const iso = (t) => new Date(t).toISOString().slice(0, 10)
/** a → b 的自然日数（整数） */
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY)

/** 起息日 + k 年（2 月 29 日起息、目标年没有 29 日的按 28 日；与 L-137 run.add_years 相同） */
export function addYears(vd, k) {
  const [y, m, d] = vd.split('-').map(Number)
  let t = Date.UTC(y + k, m - 1, d)
  if (new Date(t).getUTCMonth() !== m - 1) t = Date.UTC(y + k, m - 1, 28)
  return iso(t)
}

// ---------- 条款解析（与 L-137 cb_terms.py 相同，到期赎回价多读三种写法，见 redeemPrice；Python 的「.」不匹配换行，这里用 [^\n]） ----------

/** 利率说明 → 每年票面利率（%）列表（所有「数字 %」） */
export const couponRates = (txt) => [...String(txt ?? '').matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]))

/** 到期赎回价（每 100 元面值，含最后一期利息）；解析不到返回 100 + 最后一年票息 */
export function redeemPrice(clause, rates) {
  const last = rates.length ? rates.at(-1) : 0
  const t = String(clause ?? '').replaceAll('，', ',').replaceAll('（', '(').replaceAll('）', ')')
  let m = t.match(/到期赎回[^\n]{0,120}?(?:面值|票面面值|票面值)(?:的)?\s*(\d{3}(?:\.\d+)?)\s*%\s*(\(不含|（不含)?/)
  if (m) {
    let p = Number(m[1])
    if (m[2]) p += last
    if (p >= 100 && p <= 135) return { price: p, parsed: true }
  }
  m = t.match(/到期赎回[^\n]{0,120}?(\d{3}(?:\.\d+)?)\s*元/)
  if (m) {
    let p = Number(m[1])
    if (p >= 100 && p <= 135) {
      const end = m.index + m[0].length
      if (t.slice(end, end + 12).includes('不含')) p += last
      return { price: p, parsed: true }
    }
  }
  // 2026-12-22 改错（CLARIFY.md）：上面两种句式之外的写法。只在「有条件赎回 / 转股期」之前找，避免把强赎触发的 130% 当成到期赎回价。
  const head = t.replace(/\s+/g, '').split(/有条件赎回|转股期/)[0]
  const plus = /不含(?:最后一(?:期|年)|当期)|[%％]加当期利息/.test(head) ? last : 0
  const full = head.match(/(?<!转股价格?的?)(?<!\d)(\d{3}(?:\.\d+)?)[%％]/) // 「上浮115%」指 115 元，不是 215 元
  const p = full ? Number(full[1]) + plus : 0
  if (p >= 100 && p <= 135) return { price: p, parsed: true }
  const up = head.match(/上浮至?(\d{1,2}(?:\.\d+)?)[%％]/) // 「上浮8%」= 108 元
  if (up) return { price: 100 + Number(up[1]) + plus, parsed: true }
  return { price: 100 + last, parsed: false }
}

/** 有条件赎回触发比例（转股价的百分比）；解析不到返回 130 */
export function callTrigger(clause) {
  const m = String(clause ?? '').match(/有条件赎回[^\n]{0,300}?(?:不低于|达到|超过|高于)(?:当期)?转股价(?:格)?的\s*(\d{3}(?:\.\d+)?)\s*%/)
  if (m) {
    const v = Number(m[1])
    if (v >= 100 && v <= 200) return { trigger: v, parsed: true }
  }
  return { trigger: DEFAULT_TRIGGER, parsed: false }
}

/**
 * 东财转债清单行 → BS 用到的条款：起息日、利率表、原始期限 Y = 利率条数、到期日 = 起息日 + Y 年（Y ≥ 3 才有）、到期赎回价、触发比例。
 * 到期日不用清单里的 EXPIRE_DATE（L-137 SPEC 2.1）。
 */
export function bsTerms(row) {
  const rates = couponRates(row?.INTEREST_RATE_EXPLAIN)
  const valueDate = day10(row?.VALUE_DATE)
  const years = rates.length
  const { price: redeem } = redeemPrice(row?.REDEEM_CLAUSE, rates)
  const { trigger } = callTrigger(row?.REDEEM_CLAUSE)
  return { valueDate, rates, years, maturity: valueDate && years >= 3 ? addYears(valueDate, years) : null, redeem, trigger }
}

// ---------- 正态分布与 BS ----------

/** 标准正态分布函数（Hart 1968 / West 2005 双精度算法） */
export function ndtr(x) {
  const z = Math.abs(x)
  let c = 0
  if (z <= 37) {
    const e = Math.exp(-z * z / 2)
    if (z < 7.07106781186547) {
      let n = 3.52624965998911e-2 * z + 0.700383064443688
      n = n * z + 6.37396220353165; n = n * z + 33.912866078383; n = n * z + 112.079291497871; n = n * z + 221.213596169931; n = n * z + 220.206867912376
      let d = 8.83883476483184e-2 * z + 1.75566716318264
      d = d * z + 16.064177579207; d = d * z + 86.7807322029461; d = d * z + 296.564248779674; d = d * z + 637.333633378831; d = d * z + 793.826512519948; d = d * z + 440.413735824752
      c = e * n / d
    } else {
      let b = z + 0.65
      b = z + 4 / b; b = z + 3 / b; b = z + 2 / b; b = z + 1 / b
      c = e / b / 2.506628274631
    }
  }
  return x > 0 ? 1 - c : c
}

/**
 * 第 date 日的 BS 理论价（每 100 元面值）；条款、剩余期限、波动率或转股价值不可用时返回 null。
 * terms：bsTerms 的结果；cv：转股价值；sigma：年化波动率；r：Shibor 3M（小数）。
 */
export function bsValue({ date, cv, sigma, r, terms }) {
  if (!terms?.maturity || !terms.valueDate) return null
  const T = daysBetween(date, terms.maturity) / 365.25
  const R = terms.redeem
  if (!(T >= MIN_YEARS) || !(Number.isFinite(sigma) && sigma > 0) || !(Number.isFinite(cv) && cv > 0) || !Number.isFinite(R) || !Number.isFinite(r)) return null
  const y = r + SPREAD
  let pv = 0
  terms.rates.slice(0, terms.years - 1).forEach((c, q) => {
    const t = daysBetween(date, addYears(terms.valueDate, q + 1)) / 365.25
    if (t > 0) pv += c * Math.exp(-y * t)
  })
  pv += R * Math.exp(-y * T)
  const sT = sigma * Math.sqrt(T)
  const d1 = (Math.log(cv / R) + (r + 0.5 * sigma * sigma) * T) / sT
  const call = cv * ndtr(d1) - R * Math.exp(-r * T) * ndtr(d1 - sT)
  return pv + call
}

// ---------- 波动率 ----------

/** 转股价值 = 收盘 / (1 + 转股溢价率 / 100)（与 L-093 / L-137 快照还原方式相同） */
export const convValue = (close, premium) => (num(close) > 0 && num(premium) !== null && 1 + num(premium) / 100 > 0 ? num(close) / (1 + num(premium) / 100) : null)

/** 还原转股价：正股收盘 × 100 / 转股价值；缺正股或转股价值的日子沿用前一个还原值（窗口内向前填充） */
export function impliedCp(cvs, stocks) {
  const out = []
  let last = null
  for (let i = 0; i < cvs.length; i++) {
    const cv = cvs[i], s = stocks[i]
    if (cv > 0 && s > 0) last = 100 * s / cv
    out.push(last)
  }
  return out
}

/**
 * 年化波动率：cvs / cps 为同一组交易日（最后一天是 T，最多 VOL_WINDOW + 1 天）的转股价值与转股价（缺失为 null）。
 * 第 t 天的对数变化 ln(cv_t / cv_{t−1}) 只在两天转股价都有、且没有变化时使用；
 * tol = 0 时「没有变化」是完全相等（L-137 原实现：东财 SWAPPRICE 向前填充），tol > 0 时是相对变动不超过 tol（前推：还原转股价）。
 * 有效变化 ≥ VOL_MIN 个时返回样本标准差 × √252，否则 null。
 */
export function sigmaOf(cvs, cps, tol = CP_TOL) {
  const n = cvs.length
  const xs = []
  for (let t = Math.max(1, n - VOL_WINDOW); t < n; t++) {
    const a = cvs[t - 1], b = cvs[t], pa = cps[t - 1], pb = cps[t]
    if (!(a > 0 && b > 0) || pa === null || pb === null || pa === undefined || pb === undefined) continue
    if (tol === 0 ? pa !== pb : Math.abs(pb / pa - 1) > tol) continue
    xs.push(Math.log(b / a))
  }
  if (xs.length < VOL_MIN) return null
  const mu = xs.reduce((s, x) => s + x, 0) / xs.length
  return Math.sqrt(xs.reduce((s, x) => s + (x - mu) ** 2, 0) / (xs.length - 1)) * Math.sqrt(252)
}

// ---------- 排序 ----------

/** 平均名次（1 起，同值取平均，与 pandas rank 默认相同） */
export function averageRanks(values) {
  const idx = values.map((v, i) => i).sort((a, b) => values[a] - values[b])
  const out = new Array(values.length)
  for (let i = 0; i < idx.length;) {
    let j = i
    while (j + 1 < idx.length && values[idx[j + 1]] === values[idx[i]]) j += 1
    for (let k = i; k <= j; k++) out[idx[k]] = (i + j) / 2 + 1
    i = j + 1
  }
  return out
}

/** X4 排序：pool [{code, close, premium, dev}] → 两个排名平均最低的 n 只（同分按代码），附 dl、rDev、rDl、score */
export function mixRank(pool, n = N) {
  const dl = pool.map((c) => num(c.close) + num(c.premium))
  const r1 = averageRanks(pool.map((c) => c.dev))
  const r2 = averageRanks(dl)
  return pool
    .map((c, i) => ({ ...c, dl: dl[i], rDev: r1[i], rDl: r2[i], score: (r1[i] + r2[i]) / 2 }))
    .sort((a, b) => a.score - b.score || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .slice(0, n)
}

/**
 * 不需要波动率就能判断的资格（L-093 前推资格 + 条款 + 剩余期限 + 触发线）。返回 { why, terms, cv }。
 * row：{code, name, close, premium}；info：东财转债清单行；closes6：T−5 … T 收盘。
 */
export function preEligible(T, row, info, closes6) {
  const why = ineligibleReason(T, row, info, closes6)
  if (why) return { why }
  const terms = bsTerms(info)
  if (!terms.maturity) return { why: '条款不可用' }
  if (!(daysBetween(T, terms.maturity) / 365.25 >= MIN_YEARS)) return { why: '剩余期限不足 3 个月' }
  const cv = convValue(row.close, row.premium)
  if (cv === null) return { why: '缺收盘或溢价率' }
  if (!(cv < terms.trigger)) return { why: '转股价值不低于强赎触发线' }
  return { why: null, terms, cv }
}

/**
 * 一个排序日的名单。rows：T 日数据中心行；list：Map(code → 清单行)；history：Map(code → T−5 … T 收盘)；
 * sigmaOfCode(code) → 年化波动率或 null；rate：T 日 Shibor 3M（小数）。
 * 返回 { listed, rows, eligible（L-093 前推资格）, pool（BS 资格池）, picks, reasons }。
 */
export function buildRanking(T, rows, list, history, sigmaOfCode, rate) {
  const listed = [...list.values()].filter((r) => {
    const code = String(r.SECURITY_CODE ?? '')
    const l = day10(r.LISTING_DATE), dl = day10(r.DELIST_DATE)
    return !code.startsWith('404') && l && l <= T && (!dl || dl > T)
  }).length
  const matched = rows.filter((r) => list.has(r.code) && !String(r.code).startsWith('404') && num(r.close) > 0)
  if (matched.length < listed * MIN_COVERAGE) throw new Error(`${T} 数据中心只有 ${matched.length} 行，在市转债 ${listed} 只，数据不完整`)
  if (!Number.isFinite(rate)) throw new Error(`${T} 没有 Shibor 3M`)
  const reasons = {}
  const add = (why) => { reasons[why] = (reasons[why] ?? 0) + 1 }
  let eligible = 0
  const pool = []
  for (const r of rows) {
    const pre = preEligible(T, r, list.get(r.code), history.get(r.code))
    if (pre.why) { add(pre.why); continue }
    eligible += 1
    const sigma = sigmaOfCode(r.code)
    const V = bsValue({ date: T, cv: pre.cv, sigma, r: rate, terms: pre.terms })
    if (V === null) { add('波动率不可算'); continue }
    pool.push({ code: r.code, name: r.name, close: num(r.close), premium: num(r.premium), sigma, V, dev: num(r.close) / V - 1 })
  }
  const picks = mixRank(pool).map((c) => [c.code, c.name, c.close, c.premium, round(c.dl, 4), round(c.V, 4), round(c.dev * 100, 4), c.score, round(c.sigma, 6)])
  return { listed, rows: matched.length, eligible, pool: pool.length, picks, reasons }
}

// ---------- 记录维护 ----------

export const PARAMS = {
  n: N, cost: COST, cashAnnual: CASH_ANNUAL, knownEndWeekdays: KNOWN_END_WEEKDAYS, staleDays: STALE_DAYS + 1, minCoverage: MIN_COVERAGE, index: '000832',
  volWindow: VOL_WINDOW, volMin: VOL_MIN, cpTolerance: CP_TOL, spread: SPREAD, minYears: MIN_YEARS, defaultTrigger: DEFAULT_TRIGGER, minStockCoverage: MIN_STOCK_COVERAGE,
  decisionMonths: DECISION_MONTHS, finalMonths: FINAL_MONTHS,
}
export const RANKING_COLUMNS = ['代码', '简称', '收盘', '转股溢价率%', '双低值', 'BS 理论价', '偏离%', '两排名平均', '年化波动率']

/** 空记录（只有元数据） */
export function emptyRecord(generatedAt = null) {
  return {
    ledger: LEDGER, record: '前推', since: SINCE, generatedAt, spec: 'docs/research/cbond-bs-dl-forward-2026-12-06/SPEC.md', rule: RULE, params: PARAMS,
    rankingColumns: RANKING_COLUMNS, rankings: [], missedRankings: [], bonds: {}, prices: [], index: [], ended: [], recoveries: [],
  }
}

/** 还没处理的月末排序日（与 L-093 前推相同，起点换成 SINCE） */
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

/** 排序要用的交易日：T 及之前 VOL_WINDOW 个交易日（共 VOL_WINDOW + 1 天） */
export function windowDays(calendar, T) {
  const ti = calendar.indexOf(T)
  if (ti < 0) throw new Error(`${T} 不在交易日历里`)
  return calendar.slice(Math.max(0, ti - VOL_WINDOW), ti + 1)
}

/** 由记录推出净值、分期、汇总、判定（与 L-093 前推相同的推导） */
export const derive = (record) => deriveL093(record)
export { bondInfo }

/**
 * 另报：同一段日子里 L-093 双低前推的表现（只报告，不参与判定）。
 * mine / l093：derive 的 daily 行 [日期, 策略净值, 中证转债净值]；在 L-139 的记账日上对齐，L-093 净值以 L-139 首日为 1。
 */
export function versusL093(mine, l093) {
  if (!mine?.length || !l093?.length) return null
  const m = new Map(l093.map((r) => [r[0], r[1]]))
  const rows = mine.filter((r) => m.has(r[0]) && Number.isFinite(r[1]) && Number.isFinite(m.get(r[0])))
  if (rows.length < 2 || rows[0][0] !== mine[0][0]) return null
  const dates = rows.map((r) => r[0])
  const a = stats(dates, rows.map((r) => r[1]))
  const b = stats(dates, rows.map((r) => m.get(r[0])))
  if (!a || !b) return null
  const r6 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? round(v, 6) : v]))
  return {
    from: dates[0], through: dates.at(-1), strategy: r6(a), l093: r6(b),
    excess: round(a.annual - b.annual, 6), ddDiff: round(a.maxDrawdown - b.maxDrawdown, 6), sharpeDiff: a.sharpe !== null && b.sharpe !== null ? round(a.sharpe - b.sharpe, 6) : null,
  }
}

/** 东财数据中心 RPT_VALUEANALYSIS_DET 行 → Map(code → Map(date → 收盘)) */
export function parseStockCloses(body, into = new Map()) {
  if (!body?.result) {
    if (body?.code === 9201) return into
    throw new Error(`个股估值表返回异常：${body?.message ?? ''}`)
  }
  for (const r of body.result.data ?? []) {
    const code = String(r.SECURITY_CODE ?? ''), d = day10(r.TRADE_DATE), c = num(r.CLOSE_PRICE)
    if (!code || !d || !(c > 0)) continue
    if (!into.has(code)) into.set(code, new Map())
    into.get(code).set(d, c)
  }
  return into
}

/** 东财数据中心利率表（Shibor 3M）→ 不晚于 T 的最近一个值 { date, rate（小数） }；超过 7 天没有更新返回 null */
export function shiborOn(body, T) {
  const rows = (body?.result?.data ?? []).map((r) => ({ date: day10(r.REPORT_DATE), v: num(r.IR_RATE), id: String(r.INDICATOR_ID ?? '') }))
  if (!rows.length) throw new Error('Shibor 3M 返回异常')
  if (rows.some((r) => r.id !== '203')) throw new Error('Shibor 返回的期限不是 3M')
  const ok = rows.filter((r) => r.date && r.date <= T && r.v !== null).sort((a, b) => b.date.localeCompare(a.date))[0]
  if (!ok || daysBetween(ok.date, T) > 7) return null
  return { date: ok.date, rate: ok.v / 100 }
}
