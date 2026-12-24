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
// 来源：主源 Yahoo Finance chart events=div,split（三地）；A 股备用东财 F10 BonusFinancing（非 push2）。
//   Yahoo 报错 / 无数据时用备用；两源都有时以 Yahoo 为准，不一致只记 warning。
//   分红金额按之后拆股调整（与 portfolio-prices / Yahoo 同口径），币种见 ccy。
// 格式（按证券主数据主键）：
//   { ccy, s: [[除权日, 分子, 分母]]（全部拆股 / 送转，1 股变 分子/分母 股）, d: [[除息日, 每股金额]]（最近 5 年）,
//     ttm: 近 365 天每股分红合计, source: 'yahoo' | 'eastmoney-bonus',
//     lastSuccessfulAt: 最近一次成功拉取日, attemptedAt: 最近一次尝试日,
//     checkedAt: 与 lastSuccessfulAt 同义（旧字段，兼容读取）,
//     err?: 最近一次失败原因（保留上次成功的事件；失败不改 lastSuccessfulAt）,
//     warning?: 两源不一致说明 }

const ISO = /^\d{4}-\d{2}-\d{2}$/
export const DIVIDEND_YEARS = 5
export const SOURCE_YAHOO = 'yahoo'
export const SOURCE_EASTMONEY = 'eastmoney-bonus'
const round6 = n => Math.round(n * 1e6) / 1e6
const dayOf = v => {
  const s = String(v ?? '').slice(0, 10)
  return ISO.test(s) ? s : null
}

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

/**
 * 东财方案文案（每 N 股）→ { base, cash, bonus, transfer }。
 * 例：`10派0.4元`、`10送8转12派39.74元`、`10转8派25.2元`。
 */
export function parseBonusPlan(plan) {
  const text = String(plan ?? '').replace(/\s+/g, '')
  if (!text || /不分配/.test(text)) return null
  const base = Number(text.match(/^(\d+(?:\.\d+)?)/)?.[1])
  if (!(base > 0)) return null
  const cash = Number(text.match(/派(\d+(?:\.\d+)?)元/)?.[1] ?? 0)
  const bonus = Number(text.match(/送(\d+(?:\.\d+)?)/)?.[1] ?? 0)
  const transfer = Number(text.match(/转增?(\d+(?:\.\d+)?)/)?.[1] ?? 0)
  if (![cash, bonus, transfer].some(n => n > 0)) return null
  return { base, cash: cash || 0, bonus: bonus || 0, transfer: transfer || 0 }
}

/**
 * 按拆股把每股分红折到「当前股数」口径（除息日当天及之后的送转都除；与 Yahoo 对比亚迪 2025-07-29 同日 3 倍送转后的 1.32466 一致）。
 * 个别 Yahoo 条目同日未折（如宁德时代 2023-04-26），交叉核对会 warning，仍以 Yahoo 为准。
 */
export function adjustDividendsForSplits(dividends, splits) {
  return (dividends ?? []).map(([date, amount]) => {
    let f = 1
    for (const [sd, num, den] of splits ?? []) if (sd >= date) f *= num / den
    return [date, round6(amount / f)]
  })
}

/**
 * 东财 F10 BonusFinancing/PageAjax → { ccy:'CNY', splits, dividends }。
 * 只取「实施方案」且有除权除息日；送/转记入拆股（1 股变 (base+送+转)/base 股）。
 */
export function parseEastmoneyBonus(body) {
  if (!body || !Array.isArray(body.fhyx)) throw new Error('东财分红：无数据')
  const splits = []
  const rawDivs = []
  for (const row of body.fhyx) {
    if (row?.ASSIGN_PROGRESS !== '实施方案') continue
    const ex = dayOf(row.EX_DIVIDEND_DATE)
    const parsed = parseBonusPlan(row.IMPL_PLAN_PROFILE)
    if (!ex || !parsed) continue
    const { base, cash, bonus, transfer } = parsed
    const out = base + bonus + transfer
    if (out > 0 && out !== base) splits.push([ex, out, base])
    if (cash > 0) rawDivs.push([ex, round6(cash / base)])
  }
  splits.sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1])
  const dividends = adjustDividendsForSplits(
    [...rawDivs].sort((a, b) => a[0].localeCompare(b[0])),
    splits,
  ).filter(([, a]) => a > 0)
  // 同日多条现金分红合并（中期 + 特别等极少见；合并后与 Yahoo 单日一条对齐）
  const byDate = new Map()
  for (const [d, a] of dividends) byDate.set(d, round6((byDate.get(d) ?? 0) + a))
  return {
    ccy: 'CNY',
    splits,
    dividends: [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])),
  }
}

const near = (a, b, eps = 1e-4) => Math.abs(Number(a) - Number(b)) <= eps
const splitRatio = ([, n, m]) => Number(n) / Number(m)

/** 主源与备用在重叠窗口内是否一致（拆股比值、除息日与金额）；不一致返回中文说明，一致返回 null */
export function diffCorporateActions(primary, backup, { since } = {}) {
  if (!primary || !backup) return null
  const keep = (rows, pred = () => true) => (rows ?? []).filter(([d]) => (!since || d >= since) && pred([d]))
  const pS = keep(primary.splits)
  const bS = keep(backup.splits)
  const pD = keep(primary.dividends)
  const bD = keep(backup.dividends)
  const matchSplit = (a, pool) => pool.some(b => a[0] === b[0] && near(splitRatio(a), splitRatio(b), 1e-6))
  const matchDiv = (a, pool) => pool.some(b => a[0] === b[0] && near(a[1], b[1]))
  const onlyP = [
    ...pS.filter(s => !matchSplit(s, bS)).map(([d, n, m]) => `拆股 ${d} ${n}/${m}`),
    ...pD.filter(x => !matchDiv(x, bD)).map(([d, a]) => `分红 ${d} ${a}`),
  ]
  const onlyB = [
    ...bS.filter(s => !matchSplit(s, pS)).map(([d, n, m]) => `拆股 ${d} ${n}/${m}`),
    ...bD.filter(x => !matchDiv(x, pD)).map(([d, a]) => `分红 ${d} ${a}`),
  ]
  if (!onlyP.length && !onlyB.length) return null
  const clip = xs => xs.slice(0, 6).join('；') + (xs.length > 6 ? `…共${xs.length}条` : '')
  const parts = []
  if (onlyP.length) parts.push(`仅主源：${clip(onlyP)}`)
  if (onlyB.length) parts.push(`仅备用：${clip(onlyB)}`)
  return parts.join('。')
}

const minusDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10)

/** 一只证券的条目：拆股全留，分红留最近 5 年，ttm = 近 365 天（不含今天之后的预告除息） */
export function buildEntry(parsed, today, { source = SOURCE_YAHOO, warning = null } = {}) {
  const since = minusDays(today, DIVIDEND_YEARS * 365)
  const yearAgo = minusDays(today, 365)
  const d = parsed.dividends.filter(([date]) => date >= since)
  const ttm = round6(parsed.dividends.filter(([date]) => date > yearAgo && date <= today).reduce((s, [, a]) => s + a, 0))
  const entry = {
    ccy: parsed.ccy,
    s: parsed.splits,
    d,
    ttm,
    source,
    lastSuccessfulAt: today,
    attemptedAt: today,
    checkedAt: today,
  }
  if (warning) entry.warning = warning
  return entry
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

/** 公司库最早一批研究写在 2026-09 下旬，更早的拆股研究时已经算进去了 */
export const RECENT_SPLITS_SINCE = '2026-09-01'

/**
 * 近期真正的拆股 / 送转（公司库用来折算旧情景价）：{ 'us:SNDK': [['2026-11-20', 8]] }。
 * 分拆出新公司时 Yahoo 也记成「拆股」（如 6665:1000），价格变低是因为业务分走了，不能按股数折算，剔除：
 * 美股港股只认整数、整数分之一和 3:2 这类半整数；A 股送转比例本来就是小数，全部保留。
 */
export function recentSplits(securities, since = RECENT_SPLITS_SINCE) {
  const whole = n => Math.abs(n - Math.round(n)) < 1e-6
  const out = {}
  for (const id of Object.keys(securities).sort()) {
    const [venue, ...rest] = id.split('.')
    const rows = (securities[id].s ?? []).filter(([day, n, m]) => day >= since && n > 0 && m > 0 && n !== m
      && (venue === 'CN' || whole((2 * n) / m) || whole((2 * m) / n)))
    if (rows.length) out[`${venue.toLowerCase()}:${rest.at(-1)}`] = rows.map(([day, n, m]) => [day, n / m])
  }
  return out
}
