// 统一汇率表 public/data/fx.json 的纯函数部分（无 node 依赖，前端经 fx-core.d.mts 复用同一套换算）。
//
// 表的口径：rates[币种].cny = 1 单位该币种折合多少人民币（「人民币每单位外币」）。任意两种货币的汇率都经人民币交叉：
//   rate(from → to) = cny(from) / cny(to)
// 来源优先级（每个币种记自己的 source，页面与脚本据此说明口径）：
//   1. cfets-ccpr：中国外汇交易中心公布的人民币汇率中间价（官方，交易日 9:15 公布，25 个币种）；
//   2. ecb：欧洲央行参考汇率（经 api.frankfurter.dev 取，以美元为基准的交叉），只补中间价没有的币种（BRL、INR、IDR…），
//      人民币口径 = 中间价 USD/CNY ÷ 欧洲央行 X/USD；中间价整份取不到时，USD、HKD 等也退到欧洲央行（人民币 = 欧洲央行 CNY/USD 交叉）；
//   3. yahoo：Yahoo Finance 外汇报价（非官方），只补前两者都没有的币种（TWD、ARS、COP…），同样经美元交叉。
// history 只存中间价（官方、按交易日公布），供「按某天的汇率」查询；其余币种只有最新值。

import { yahooBarDate } from './yahoo-bar-date.mjs'

export const FX_SOURCES = {
  'cfets-ccpr': { label: '中国外汇交易中心 · 人民币汇率中间价', url: 'https://www.chinamoney.com.cn/chinese/bkccpr/' },
  ecb: { label: '欧洲央行参考汇率（frankfurter.dev）', url: 'https://api.frankfurter.dev/v1/latest?base=USD' },
  yahoo: { label: 'Yahoo Finance 外汇报价', url: 'https://query1.finance.yahoo.com/v8/finance/chart/' },
}

/** 中间价接口表头：「USD/CNY」= 1 美元合多少人民币；「100JPY/CNY」= 100 日元合多少人民币；「CNY/RUB」= 1 人民币合多少卢布 */
export function cfetsHeadToCny(head, value) {
  const v = Number(value)
  if (!Number.isFinite(v) || v <= 0) return null
  let m = /^(\d+)?([A-Z]{3})\/CNY$/.exec(head)
  if (m) return { currency: m[2], cny: v / Number(m[1] ?? 1) }
  m = /^CNY\/([A-Z]{3})$/.exec(head)
  if (m) return { currency: m[1], cny: 1 / v }
  return null
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
/** 8 位有效数字：中间价最多 5 位小数，倒数后保留足够精度又不至于写出 17 位尾数 */
export const roundRate = n => Number(Number(n).toPrecision(8))

/**
 * 解析中间价历史接口（CcprHisNew）的一页：返回 [{ date, rates: { USD: 6.708, JPY: 0.041934, RUB: 0.0810… } }]，日期升序。
 * head 与 values 按位置对应；只给部分币种时 head 是全量表头、values 按 searchlist 顺序，用 searchlist 对位。
 */
export function parseCfetsHistory(body) {
  const data = body?.data
  const records = body?.records
  if (!data || !Array.isArray(records)) throw new Error('中间价接口返回格式不对（缺 data / records）')
  const heads = Array.isArray(data.searchlist) && data.searchlist.length ? data.searchlist : data.head
  if (!Array.isArray(heads) || !heads.length) throw new Error('中间价接口缺表头')
  const out = []
  for (const rec of records) {
    if (!ISO.test(rec?.date ?? '') || !Array.isArray(rec.values)) continue
    const rates = {}
    heads.forEach((head, i) => {
      const parsed = cfetsHeadToCny(head, rec.values[i])
      if (parsed) rates[parsed.currency] = roundRate(parsed.cny)
    })
    if (Object.keys(rates).length) out.push({ date: rec.date, rates })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** frankfurter.dev（欧洲央行参考汇率）latest?base=USD：{ date, rates: { 币种: 每美元多少该币种 } } */
export function parseEcb(body) {
  if (body?.base !== 'USD' || !ISO.test(body?.date ?? '') || typeof body.rates !== 'object') throw new Error('欧洲央行汇率返回格式不对')
  const perUsd = {}
  for (const [ccy, v] of Object.entries(body.rates)) if (/^[A-Z]{3}$/.test(ccy) && Number(v) > 0) perUsd[ccy] = Number(v)
  return { date: body.date, perUsd }
}

/** Yahoo chart「XXX=X」= 每美元多少 XXX：取最后一根有收盘价的日线 */
export function parseYahooFx(body, currency) {
  const r = body?.chart?.result?.[0]
  if (!r) throw new Error(`Yahoo ${currency}=X 无数据`)
  const ts = r.timestamp ?? []
  const close = r.indicators?.quote?.[0]?.close ?? []
  for (let i = ts.length - 1; i >= 0; i--) {
    if (Number(close[i]) > 0) return { date: yahooBarDate(ts[i], r.meta), perUsd: Number(close[i]) }
  }
  const p = Number(r.meta?.regularMarketPrice)
  if (p > 0 && r.meta?.regularMarketTime) return { date: yahooBarDate(r.meta.regularMarketTime, r.meta), perUsd: p }
  throw new Error(`Yahoo ${currency}=X 没有收盘价`)
}

/**
 * 组装汇率表载荷（不含外壳）。
 * cfets：parseCfetsHistory 的结果（可为空数组 = 中间价取不到）；ecb / yahoo：可为 null；previousHistory：上一份 fx.json 的 history（合并滚动保留）。
 * 返回 { payload, problems }：problems 是需要标 partial 的问题（中间价缺失、交叉核对偏差过大等）。
 */
export function buildFxPayload({ cfets = [], ecb = null, yahoo = {}, previousHistory = null, keepDays = 400, crossCheckLimit = 0.02, carryDays = 14 }) {
  const problems = []
  const rates = {}
  const latestCfets = cfets.at(-1) ?? null
  if (latestCfets) {
    for (const [ccy, cny] of Object.entries(latestCfets.rates)) rates[ccy] = { cny, date: latestCfets.date, source: 'cfets-ccpr' }
  } else problems.push('人民币汇率中间价取不到，人民币汇率改用欧洲央行交叉')

  // 美元的人民币价：优先中间价，其次欧洲央行，再次 Yahoo（CNY=X）
  let usd = rates.USD ?? null
  if (!usd && ecb?.perUsd?.CNY) usd = rates.USD = { cny: roundRate(ecb.perUsd.CNY), date: ecb.date, source: 'ecb' }
  if (!usd && yahoo.CNY) usd = rates.USD = { cny: roundRate(yahoo.CNY.perUsd), date: yahoo.CNY.date, source: 'yahoo' }
  if (!usd) {
    problems.push('美元兑人民币三个来源都取不到')
    return { payload: null, problems }
  }
  // 交叉核对：中间价与欧洲央行的 USD/CNY 差太多说明有一边取错了（正常差 1% 以内：中间价与欧洲央行定盘时点不同）
  const checks = []
  if (rates.USD.source === 'cfets-ccpr' && ecb?.perUsd?.CNY) {
    const diff = ecb.perUsd.CNY / rates.USD.cny - 1
    checks.push({ pair: 'USD/CNY', primary: rates.USD.cny, primaryDate: rates.USD.date, secondary: roundRate(ecb.perUsd.CNY), secondaryDate: ecb.date, secondarySource: 'ecb', diff: roundRate(diff) })
    if (Math.abs(diff) > crossCheckLimit) problems.push(`USD/CNY 中间价 ${rates.USD.cny} 与欧洲央行 ${ecb.perUsd.CNY} 相差 ${(diff * 100).toFixed(2)}%，超过 ${crossCheckLimit * 100}%`)
  }
  if (rates.HKD?.source === 'cfets-ccpr' && ecb?.perUsd?.HKD && ecb?.perUsd?.CNY) {
    const ecbHkd = ecb.perUsd.CNY / ecb.perUsd.HKD
    const diff = ecbHkd / rates.HKD.cny - 1
    checks.push({ pair: 'HKD/CNY', primary: rates.HKD.cny, primaryDate: rates.HKD.date, secondary: roundRate(ecbHkd), secondaryDate: ecb.date, secondarySource: 'ecb', diff: roundRate(diff) })
    if (Math.abs(diff) > crossCheckLimit) problems.push(`HKD/CNY 中间价与欧洲央行交叉相差 ${(diff * 100).toFixed(2)}%`)
  }

  // 其余币种：欧洲央行 → Yahoo，都经美元交叉
  const viaUsd = (perUsd, date, source) => ({ cny: roundRate(usd.cny / perUsd), date, source, via: 'USD' })
  if (ecb) for (const [ccy, perUsd] of Object.entries(ecb.perUsd)) {
    if (ccy === 'CNY' || rates[ccy]) continue
    rates[ccy] = viaUsd(perUsd, ecb.date, 'ecb')
  }
  for (const [ccy, q] of Object.entries(yahoo)) {
    if (ccy === 'CNY' || rates[ccy] || !q) continue
    rates[ccy] = viaUsd(q.perUsd, q.date, 'yahoo')
  }
  // 只有中间价发布的币种（如 RUB、AED）在中间价取不到时会整个消失：沿用中间价历史里最近一个值，保留它原来的日期，
  // 读者按日期能看出是旧值；比本表最新日期早 carryDays 天以上就不沿用，照常报缺
  const history = mergeHistory(previousHistory, cfets, keepDays)
  const tableDate = maxDate(Object.values(rates).map(r => r.date))
  const carryFrom = tableDate ? new Date(Date.parse(`${tableDate}T00:00:00Z`) - carryDays * 864e5).toISOString().slice(0, 10) : null
  const carried = []
  for (const [ccy, series] of Object.entries(history.series)) {
    if (rates[ccy] || !carryFrom) continue
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i] == null) continue
      if (history.dates[i] >= carryFrom) {
        rates[ccy] = { cny: series[i], date: history.dates[i], source: 'cfets-ccpr' }
        carried.push(`${ccy} ${history.dates[i]}`)
      }
      break
    }
  }
  if (carried.length) problems.push(`这次没取到、沿用中间价历史最近值：${carried.sort().join('、')}`)
  for (const need of REQUIRED_CURRENCIES) if (!rates[need]) problems.push(`缺 ${need} 汇率`)

  const sorted = Object.fromEntries(Object.entries(rates).sort(([a], [b]) => (a === 'USD' ? -1 : b === 'USD' ? 1 : a === 'HKD' ? -1 : b === 'HKD' ? 1 : a.localeCompare(b))))
  const table = { rates: sorted }
  const pairs = {}
  for (const [from, to] of MAIN_PAIRS) {
    const r = fxRate(table, from, to)
    if (r) pairs[`${from}/${to}`] = { rate: roundRate(r.rate), date: r.date, source: r.sources.join('+') }
  }
  return {
    payload: {
      base: 'CNY',
      quote: 'rates[币种].cny = 1 单位该币种折合人民币；任意两币种 rate = cny(from) ÷ cny(to)',
      date: maxDate(Object.values(sorted).map(r => r.date)),
      rates: sorted,
      pairs,
      checks,
      history,
    },
    problems,
  }
}

/** 站内必须有的币种：缺了要标 partial（三地报价币种 + 美股财报常见币种） */
export const REQUIRED_CURRENCIES = ['USD', 'HKD', 'EUR', 'JPY', 'GBP', 'RUB', 'TWD']
/** 写进 pairs 的常用汇率对（只为人读与不方便引库的脚本；程序一律用 fxRate） */
export const MAIN_PAIRS = [['USD', 'CNY'], ['HKD', 'CNY'], ['USD', 'HKD'], ['CNY', 'HKD'], ['CNY', 'USD'], ['EUR', 'CNY'], ['JPY', 'CNY'], ['RUB', 'USD'], ['TWD', 'USD']]

function maxDate(dates) {
  return dates.filter(d => ISO.test(d ?? '')).sort().at(-1) ?? null
}

/** 中间价历史：{ dates: [升序], series: { 币种: [同位置的人民币价, 缺为 null] } }，新数据覆盖同日旧值，保留最近 keepDays 个自然日 */
export function mergeHistory(previous, cfets, keepDays = 400) {
  const byDate = new Map()
  if (previous?.dates && previous?.series) {
    previous.dates.forEach((d, i) => {
      const row = {}
      for (const [ccy, arr] of Object.entries(previous.series)) if (arr[i] != null) row[ccy] = arr[i]
      byDate.set(d, row)
    })
  }
  for (const { date, rates } of cfets) byDate.set(date, { ...(byDate.get(date) ?? {}), ...rates })
  const dates = [...byDate.keys()].sort()
  const last = dates.at(-1)
  if (!last) return { dates: [], series: {} }
  const cutoff = new Date(Date.parse(`${last}T00:00:00Z`) - keepDays * 864e5).toISOString().slice(0, 10)
  const kept = dates.filter(d => d >= cutoff)
  const currencies = [...new Set(kept.flatMap(d => Object.keys(byDate.get(d))))].sort((a, b) => (a === 'USD' ? -1 : b === 'USD' ? 1 : a.localeCompare(b)))
  const series = Object.fromEntries(currencies.map(c => [c, kept.map(d => byDate.get(d)[c] ?? null)]))
  return { dates: kept, series }
}

/**
 * 1 单位 currency 折合人民币。
 * - 不传 date：用表里最新值。
 * - 传 date：只接受历史里「不晚于 date」的观测；命中当日 → exact:true / match:'exact'；
 *   命中更早的交易日（常见：估值日是周末/假日，取上一交易日中间价）→ exact:false / match:'prior-session'；
 *   请求日早于历史首日、或该币种没有覆盖到该日的历史 → 返回 null（不可用，绝不拿今天的最新价冒充历史日）。
 * 返回 { cny, date, source, exact, match } 或 null。
 */
export function cnyPer(table, currency, date = null) {
  if (currency === 'CNY') {
    return { cny: 1, date: date ?? table?.date ?? null, source: 'identity', exact: true, match: 'exact' }
  }
  const latest = table?.rates?.[currency]
  if (date) {
    const series = table?.history?.series?.[currency]
    const dates = table?.history?.dates
    if (Array.isArray(dates) && Array.isArray(series)) {
      for (let i = dates.length - 1; i >= 0; i--) {
        if (dates[i] <= date && series[i] != null) {
          const exact = dates[i] === date
          return {
            cny: series[i],
            date: dates[i],
            source: 'cfets-ccpr',
            exact,
            match: exact ? 'exact' : 'prior-session',
          }
        }
      }
    }
    // 没有「不晚于请求日」的历史点：不可用（含请求日早于首日、或该币种根本没历史）
    return null
  }
  if (!latest) return null
  return { cny: latest.cny, date: latest.date, source: latest.source, exact: true, match: 'exact' }
}

/**
 * from → to 的汇率（1 单位 from 合多少 to），经人民币交叉。
 * 返回 { rate, date（两边较早的日期）, sources, exact } 或 null。
 */
export function fxRate(table, from, to, { date = null } = {}) {
  if (from === to) {
    return { rate: 1, date: date ?? table?.date ?? null, sources: ['identity'], exact: true, match: 'exact' }
  }
  const a = cnyPer(table, from, date)
  const b = cnyPer(table, to, date)
  if (!a || !b) return null
  const dates = [a.date, b.date].filter(Boolean).sort()
  const sources = [...new Set([a.source, b.source].filter(s => s !== 'identity'))]
  const exact = a.exact && b.exact
  const match = a.match === 'exact' && b.match === 'exact' ? 'exact' : 'prior-session'
  return { rate: a.cny / b.cny, date: dates[0] ?? null, sources, exact, match }
}

/**
 * 「行情日 / 估值日 date 该用哪个汇率」（调用点迁移用：dcf-prefill、ths-hk）。每个币种分别取：
 * - 有中间价历史的币种：按 cnyPer(date) 取不晚于 date 的观测（exact / prior-session）；历史覆盖不到 date → 不可用（null）；
 * - 没有历史的币种（欧洲央行 / Yahoo 补缺，只有最新值）：最新值的日期不晚于 date 才用（basis 'latest'），否则不可用。
 * 绝不拿晚于 date 的汇率冒充。返回 { rate, date（各腿较早的日期）, sources, exact, match, basis } 或 null；
 * match：各腿观测日都等于 date 为 'exact'，否则 'prior-session'；basis：'history' | 'latest' | 'mixed'。
 */
export function fxRateOn(table, from, to, date) {
  if (!ISO.test(date ?? '')) throw new Error(`fxRateOn 需要 YYYY-MM-DD 日期，收到 ${date}`)
  const leg = currency => {
    if (currency === 'CNY') return { cny: 1, date, source: 'identity', basis: null }
    const series = table?.history?.series?.[currency]
    if (Array.isArray(series) && series.some(v => v != null)) {
      const q = cnyPer(table, currency, date)
      return q ? { ...q, basis: 'history' } : null
    }
    const latest = table?.rates?.[currency]
    if (!latest || !ISO.test(latest.date ?? '') || latest.date > date) return null
    return { cny: latest.cny, date: latest.date, source: latest.source, basis: 'latest' }
  }
  if (from === to) return { rate: 1, date, sources: ['identity'], exact: true, match: 'exact', basis: 'history' }
  const a = leg(from), b = leg(to)
  if (!a || !b) return null
  const legs = [a, b].filter(l => l.source !== 'identity')
  const dates = legs.map(l => l.date).sort()
  const exact = legs.every(l => l.date === date)
  const bases = [...new Set(legs.map(l => l.basis))]
  return {
    rate: a.cny / b.cny,
    date: dates[0] ?? date,
    sources: [...new Set(legs.map(l => l.source))],
    exact,
    match: exact ? 'exact' : 'prior-session',
    basis: bases.length === 1 ? bases[0] : 'mixed',
  }
}

/** 金额换算：amount（from 币种）→ to 币种；表里缺币种时返回 null */
export function convertAmount(table, amount, from, to, options) {
  const r = fxRate(table, from, to, options)
  return r && Number.isFinite(amount) ? amount * r.rate : null
}
