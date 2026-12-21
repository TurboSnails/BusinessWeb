// 板块资金流（/sector-rotation#sector-flow）的纯计算。数据全部来自新浪财经「板块资金流向」公开接口：
//   - 当日列表 MoneyFlow.ssl_bkzj_bk：fenlei=2 证监会行业（覆盖全部 A 股，成交额合计约等于两市成交额），fenlei=1 新浪概念；
//     每个板块给流入资金 inamount、流出资金 outamount、净流入 netamount（= 流入 − 流出）、净流入率 ratioamount（= 净流入 ÷ 板块成交额）。
//   - 单板块历史 MoneyFlow.ssl_bkzj_zjlrqs：按日的净流入、净流入率、等权涨跌幅，最多约 300 个交易日。
// 新浪行业（fenlei=0）只覆盖约三分之一的成交额，不用。成交额由 净流入 ÷ 净流入率 反推（净流入率为 0 时改用主力口径 r0_net ÷ r0_ratio）。
// 只做盘后统计，不构成投资建议。

export const DAYS = 60 // 页面趋势最多看 60 个交易日
export const KINDS = /** @type {const} */ ({ industry: 2, concept: 1 }) // 页面分类 → 新浪 fenlei
export const MIN_BOARDS = { industry: 80, concept: 100 } // 少于这么多板块视为接口异常
export const MIN_TREND_SHARE = 0.9 // 至少 90% 的在用板块取到截至 asOf 的历史，才认为当天完整
export const MIN_ACTIVE = { industry: 60, concept: 100 } // 在用板块少于这么多视为接口异常
export const SPIKE_X = 8 // 单日成交额超过该板块近 DAYS 日中位数 8 倍视为数据异常（新浪对个别小行业偶尔给出几百亿的成交），当天净流入与成交额置空
export const STALE_DAYS = 30 // 历史最后一天早于 asOf 30 天以上的板块是停用分类（如证监会 2001 版行业，停在 2019–2020 年），不计入

const round = (x, n = 2) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)
/** 新浪数值字段是字符串；空串、'-'、非数字都算缺失，不当 0 */
export const num = (x) => (x === null || x === undefined || typeof x === 'boolean' || ['', '-'].includes(String(x).trim()) || !Number.isFinite(Number(x)) ? null : Number(x))
const yi = (x, n = 2) => (x === null ? null : round(x / 1e8, n))
const ISO = /^\d{4}-\d{2}-\d{2}$/

/** 成交额（元）：净流入 ÷ 净流入率；净流入率为 0 或缺失时用主力口径反推；都不行则 null */
export function amountOf(net, ratio, r0Net = null, r0Ratio = null) {
  if (net !== null && ratio !== null && ratio !== 0) { const a = net / ratio; if (a > 0) return a }
  if (r0Net !== null && r0Ratio !== null && r0Ratio !== 0) { const a = r0Net / r0Ratio; if (a > 0) return a }
  return null
}

/** 当日板块列表一行 → 规整行（金额为元） */
export function parseBoardRow(r) {
  const code = typeof r?.category === 'string' ? r.category.trim() : ''
  const name = typeof r?.name === 'string' ? r.name.trim() : ''
  if (!/^[a-zA-Z]+_[A-Za-z0-9]+$/.test(code) || !name) throw new Error('板块字段不完整')
  const inflow = num(r.inamount), outflow = num(r.outamount), net = num(r.netamount), ratio = num(r.ratioamount)
  const leaderName = typeof r.ts_name === 'string' && r.ts_name.trim() ? r.ts_name.trim() : null
  const leaderCode = typeof r.ts_symbol === 'string' && /^(sh|sz|bj)\d{6}$/.test(r.ts_symbol) ? r.ts_symbol.slice(2) : null
  const leaderPct = num(r.ts_changeratio)
  return {
    code, name, inflow, outflow, net, ratio, amount: amountOf(net, ratio),
    pct: num(r.avg_changeratio) === null ? null : num(r.avg_changeratio) * 100,
    leader: leaderName && leaderCode ? { code: leaderCode, name: leaderName, pct: leaderPct === null ? null : round(leaderPct * 100) } : null,
  }
}

/** 整张当日列表：数量合理、代码不重复、净流入基本齐全 */
export function parseBoardList(body, kind) {
  if (!Array.isArray(body)) throw new Error(`${kind} 板块列表不是数组`)
  const rows = body.map(parseBoardRow)
  if (rows.length < MIN_BOARDS[kind]) throw new Error(`${kind} 板块数量异常：${rows.length}`)
  if (new Set(rows.map(r => r.code)).size !== rows.length) throw new Error(`${kind} 板块代码重复`)
  if (rows.filter(r => r.net !== null).length < rows.length * 0.95) throw new Error(`${kind} 板块净流入缺失过多`)
  return rows
}

/** 单板块历史 → 按日期升序 [{ date, net, amount, pct }]（金额为元，pct 为 %）；去掉 beforeDate 当天及以后的行（盘中未收盘） */
export function parseTrend(body, { before = null } = {}) {
  if (!Array.isArray(body)) throw new Error('板块历史不是数组')
  const out = new Map()
  for (const r of body) {
    const date = typeof r?.opendate === 'string' ? r.opendate.slice(0, 10) : ''
    if (!ISO.test(date) || (before && date >= before)) continue
    const net = num(r.netamount), ratio = num(r.ratioamount)
    const pct = num(r.avg_changeratio)
    out.set(date, { date, net, amount: amountOf(net, ratio, num(r.r0_net), num(r.r0_ratio)), pct: pct === null ? null : pct * 100 })
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** getHQNodes 节点树里 [名称, '', 代码] 三元组 → 代码 → 完整名称（证监会行业在资金列表里名称被截到 8 个字） */
export function nodeNames(tree) {
  const names = new Map()
  const walk = (node) => {
    if (!Array.isArray(node)) return
    if (node.length >= 3 && typeof node[0] === 'string' && typeof node[2] === 'string' && /^[a-z]+_[A-Za-z0-9]+$/.test(node[2])) {
      if (node[0].trim() && !names.has(node[2])) names.set(node[2], node[0].trim())
    }
    node.forEach(walk)
  }
  walk(tree)
  return names
}

/** 数据日 = 取到历史的板块里最常见的最后日期 */
export function latestDate(trends) {
  const count = new Map()
  for (const days of trends.values()) {
    const last = days.at(-1)?.date
    if (last) count.set(last, (count.get(last) ?? 0) + 1)
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? null
}

/** 在用板块：历史最后一天距 asOf 不超过 STALE_DAYS 天；返回 { active, upToDate } 两个计数 */
export function coverage(trends, asOf) {
  const cutoff = new Date(Date.parse(`${asOf}T00:00:00Z`) - STALE_DAYS * 864e5).toISOString().slice(0, 10)
  let active = 0, upToDate = 0
  for (const days of trends.values()) {
    const last = days.at(-1)?.date
    if (!last || last < cutoff) continue
    active++
    if (last === asOf) upToDate++
  }
  return { active, upToDate }
}

/**
 * 当日列表与历史最后一天是否同一天的数据：当日列表不带日期，盘后到次日开盘前看到的是最近交易日；
 * 用「当日净流入与历史中 asOf 那天的净流入一致」核对，一致的板块不到 90% 就不采用当日列表的流入 / 流出 / 领涨股。
 */
export function snapshotMatches(rows, trends, asOf) {
  let checked = 0, same = 0
  for (const r of rows) {
    const day = trends.get(r.code)?.find(d => d.date === asOf)
    if (!day || day.net === null || r.net === null) continue
    checked++
    if (Math.abs(day.net - r.net) <= Math.max(1e6, Math.abs(r.net) * 0.01)) same++
  }
  return checked > 0 && same >= checked * 0.9
}

/**
 * 组装一类板块：dates 为全部板块历史里截至 asOf 的最近 DAYS 个日期（升序）；每个板块的 net / amt / pct 与 dates 对齐，缺的日期为 null。
 * 金额单位亿元（净流入 2 位小数，成交额 2 位小数），涨跌幅 %（2 位小数）。按当日净流入从高到低排序。
 */
export function buildKind(rows, trends, names, dates, asOf, useSnapshot) {
  const out = []
  for (const r of rows) {
    const days = trends.get(r.code)
    if (!days) continue
    const byDate = new Map(days.map(d => [d.date, d]))
    if (!byDate.has(asOf)) continue
    const series = dropSpikes(dates.map(d => byDate.get(d) ?? null))
    if (!series.some(d => d?.amount)) continue // 没有成交（如「社会工作」全为 0）
    const snapshotOk = useSnapshot && series.at(-1)?.net !== null
    out.push({
      code: r.code, name: names.get(r.code) ?? r.name,
      in: snapshotOk ? yi(r.inflow) : null, out: snapshotOk ? yi(r.outflow) : null,
      leader: snapshotOk ? r.leader : null,
      net: series.map(d => yi(d?.net ?? null)),
      amt: series.map(d => yi(d?.amount ?? null)),
      pct: series.map(d => round(d?.pct ?? null)),
    })
  }
  return out.sort((a, b) => (b.net.at(-1) ?? -Infinity) - (a.net.at(-1) ?? -Infinity))
}

/** 成交额异常放大（> SPIKE_X 倍中位数）的日子：净流入与成交额置空，涨跌幅保留 */
export function dropSpikes(series) {
  const amounts = series.map(d => d?.amount).filter(a => a > 0).sort((a, b) => a - b)
  if (amounts.length < 5) return series
  const median = amounts[Math.floor(amounts.length / 2)]
  return series.map(d => (d && d.amount > median * SPIKE_X ? { ...d, net: null, amount: null } : d))
}

/** 截至 asOf 的最近 n 个交易日（升序）：只取至少一半板块都有的日期，个别板块的零星日期不进时间轴 */
export function recentDates(trendMaps, asOf, n = DAYS) {
  const count = new Map()
  let boards = 0
  for (const trends of trendMaps) {
    for (const days of trends.values()) {
      boards++
      for (const d of days) if (d.date <= asOf) count.set(d.date, (count.get(d.date) ?? 0) + 1)
    }
  }
  return [...count.entries()].filter(([, c]) => c >= boards / 2).map(([d]) => d).sort().slice(-n)
}
