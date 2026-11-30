// 分红与拆股（公司行动）public/data/corporate-actions.json 的纯函数（TODO 3.7）。生产脚本 scripts/corporate-actions.mjs。
//
// 为什么另建：原来只有 public/data/portfolio-prices/ 的 39 只美股（组合回测，Yahoo 复权日线 + 分红 + 拆股，每只一个
// 几十到上百 KB 的文件）带公司行动。站内用到拆股 / 分红的地方覆盖的是整个研究池：
//   - 信号台账与评级复盘按周快照价格算收益，期间拆股会被算成 −90%（10:1）；
//   - 林奇输入有 34 条美股疑似拆股未折算（NFLX 10:1、ORLY 15:1…，docs/data-maintenance.md 2026-11-29）；
//   - 「我的计划」记了份额与成本，拆股后份额要跟着变。
// 把 portfolio-prices 的日线扩到 1600 多只不划算（体积 100 MB 级，而且这些用处只要事件不要日线），所以这里只存事件。
//
// 范围：证券主数据（public/data/security-master.json）里全部在用的股票（研究池 1555 只 + A/H 对应的 H 股 106 只）。
// 来源：Yahoo Finance chart 接口的 events=div,split（三地都有；A 股送转股记为拆股，如茅台 11:10）。非官方接口；
//   分红金额是 Yahoo 按之后的拆股调整过的每股金额（与 portfolio-prices 同口径），币种是 Yahoo 的报价币种。
// 格式（按证券主数据主键）：
//   { ccy, s: [[除权日, 分子, 分母]]（全部拆股 / 送转，1 股变 分子/分母 股）, d: [[除息日, 每股金额]]（最近 5 年）,
//     ttm: 近 365 天每股分红合计,
//     lastSuccessfulAt: 最近一次成功拉取日, attemptedAt: 最近一次尝试日,
//     checkedAt: 与 lastSuccessfulAt 同义（旧字段，兼容读取）,
//     err?: 最近一次失败原因（保留上次成功的事件；失败不改 lastSuccessfulAt） }

const ISO = /^\d{4}-\d{2}-\d{2}$/
export const DIVIDEND_YEARS = 5
const round6 = n => Math.round(n * 1e6) / 1e6

/** Yahoo 事件时间戳 → 交易所当地日期（meta.gmtoffset 秒） */
export function localDate(ts, gmtoffset = 0) {
  return new Date((Number(ts) + Number(gmtoffset || 0)) * 1000).toISOString().slice(0, 10)
}

/** Yahoo chart 返回 → { ccy, splits: [[date, num, den]], dividends: [[date, amount]] }，日期升序 */
export function parseYahooEvents(body) {
  const r = body?.chart?.result?.[0]
  if (!r) {
    const desc = body?.chart?.error?.description ?? body?.chart?.error?.code
    throw new Error(desc ? `Yahoo：${desc}` : 'Yahoo 无数据')
  }
  const off = r.meta?.gmtoffset ?? 0
  const ev = r.events ?? {}
  const splits = Object.values(ev.splits ?? {})
    .map(s => [localDate(s.date, off), Number(s.numerator), Number(s.denominator)])
    .filter(([d, n, m]) => ISO.test(d) && n > 0 && m > 0 && n !== m)
    .sort((a, b) => a[0].localeCompare(b[0]))
  const dividends = Object.values(ev.dividends ?? {})
    .map(x => [localDate(x.date, off), round6(Number(x.amount))])
    .filter(([d, a]) => ISO.test(d) && a > 0)
    .sort((a, b) => a[0].localeCompare(b[0]))
  return { ccy: r.meta?.currency ?? null, splits, dividends }
}

const minusDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10)

/** 一只证券的条目：拆股全留，分红留最近 5 年，ttm = 近 365 天（不含今天之后的预告除息） */
export function buildEntry(parsed, today) {
  const since = minusDays(today, DIVIDEND_YEARS * 365)
  const yearAgo = minusDays(today, 365)
  const d = parsed.dividends.filter(([date]) => date >= since)
  const ttm = round6(parsed.dividends.filter(([date]) => date > yearAgo && date <= today).reduce((s, [, a]) => s + a, 0))
  return {
    ccy: parsed.ccy,
    s: parsed.splits,
    d,
    ttm,
    lastSuccessfulAt: today,
    attemptedAt: today,
    checkedAt: today,
  }
}

/** 成功核对日：优先 lastSuccessfulAt，兼容旧文件只有 checkedAt */
export function successfulAt(entry) {
  return entry?.lastSuccessfulAt ?? entry?.checkedAt ?? ''
}

/**
 * 本次要刷新的证券：没条目的优先，其次按成功核对日从旧到新，超过 ttlDays 才刷新；最多 budget 只。
 * 失败只改 attemptedAt，不推进成功日，所以不会靠失败把「最旧」刷掉。
 */
export function pickDue(ids, previous, today, { ttlDays = 5, budget = Infinity } = {}) {
  const cutoff = minusDays(today, ttlDays)
  const age = id => successfulAt(previous?.[id])
  return ids
    .filter(id => !previous?.[id] || age(id) <= cutoff)
    .sort((a, b) => age(a).localeCompare(age(b)) || a.localeCompare(b))
    .slice(0, budget)
}

/**
 * 拆股调整系数：from 之后（不含）到 to（含）之间所有拆股 分子/分母 之积。
 * 例：份额记于 2024-06-01，之后 10:1 拆股 → 系数 10，现在的份额 = 记录份额 × 10，每股成本 ÷ 10。
 */
export function splitFactor(entry, from, to = '9999-12-31') {
  let f = 1
  for (const [date, num, den] of entry?.s ?? []) if (date > from && date <= to) f *= num / den
  return f
}

/** 覆盖统计：总数、已核对、有拆股、有分红、失败；oldestCheck 只看成功日 */
export function coverage(data, ids) {
  const rows = ids.map(id => data[id]).filter(Boolean)
  return {
    universe: ids.length,
    // 至少成功核对过一次（失败过但留着上次结果的也算）
    covered: rows.filter(r => r.ccy).length,
    withSplits: rows.filter(r => r.s.length).length,
    withDividends: rows.filter(r => r.d.length).length,
    errors: rows.filter(r => r.err).length,
    oldestCheck: rows.map(r => successfulAt(r)).filter(Boolean).sort()[0] ?? null,
  }
}
