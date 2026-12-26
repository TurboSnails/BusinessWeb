// 拆分按股东实名匹配。东财旧表有时只列一部分，sourceShares 保存那一行的原股数。
import { addDays, hasHolidayCalendar, previousTradingDay } from './trading-calendar.mjs'
import { yahooBarDate } from './yahoo-bar-date.mjs'

const chart = 'https://query1.finance.yahoo.com/v8/finance/chart/'
const fxSymbol = 'HKDCNY=X'
const valid = v => Number.isFinite(v) && v > 0
const councilAliases = new Set(['社保基金理事会', '社会保障基金理事会', '全国社会保障基金理事会(社保基金会)'])
const holderName = name => councilAliases.has(name) ? '全国社会保障基金理事会' : name
export const entryFor = (prices, row) => prices?.holdings.find(h => h.code === row.code && holderName(h.holder) === holderName(row.holder))

// 历史回填只重算含 H 股的记录。保留原有发布门槛，新期遇到其他未知股类也须核实。
export function needsClassPricing(row, end) {
  return row.shareType?.includes('H股') || (end >= '2026-06-30' && row.shareType && row.shareType !== 'A股')
}

async function barsThrough(symbol, day) {
  const end = Date.parse(day) / 1000
  // 包含外汇在伦敦夏令时开始的日线。按交易所当地日期筛选。
  const url = chart + encodeURIComponent(symbol) + `?period1=${end - 8 * 86400}&period2=${end + 86400}&interval=1d`
  await new Promise(resolve => setTimeout(resolve, 1000))
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const result = (await res.json()).chart?.result?.[0]
  if (result?.meta?.symbol !== symbol) throw new Error('行情代码不符')
  return (result.timestamp ?? []).map((t, i) => ({
    day: yahooBarDate(t, result.meta), value: result.indicators?.quote?.[0]?.close?.[i],
  })).filter(bar => bar.day <= day && valid(bar.value))
}

export async function fetchClose(symbol, day) {
  return (await barsThrough(symbol, day)).find(bar => bar.day === day)?.value
}

async function sessionDate(market, end, supplied, online) {
  if (hasHolidayCalendar(market, end)) return previousTradingDay(market, addDays(end, 1))
  if (supplied || !online) return supplied
  const symbol = market === 'hk' ? '^HSI' : '000001.SS'
  try {
    return (await barsThrough(symbol, end)).at(-1)?.day
  } catch (err) {
    throw new Error(`${end} 请补${market === 'hk' ? '港股' : 'A 股'}期末最后交易日（${err.message}）`)
  }
}

export function checkSplit(split, row, end) {
  const { aShares, hShares, sourceShares } = split
  const total = aShares + hShares
  if ((row.shareType === 'H股' && aShares !== 0) || (row.shareType === 'A股' && hShares !== 0)) {
    throw new Error(`${end} ${row.code} 股类与报告不符`)
  }
  if (![aShares, hShares].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !total || (sourceShares ?? total) !== row.num ||
      (sourceShares != null && (!Number.isSafeInteger(split.totalShares) || split.totalShares < total))) {
    throw new Error(`${end} ${row.code} ${row.holder} 股数与报告不符，请补本期报告、A 股和 H 股股数`)
  }
}

// 先准备整批数据，全部通过后由调用方写盘。取不到指定交易日的价格就抛错。
export async function preparePricing(periods, input, loadClose) {
  const pricing = structuredClone(input)
  const bars = new Map()
  let previous
  for (const p of periods) {
    let prices = pricing[p.end]
    const previousPrices = pricing[previous?.end]
    const matched = new Set()
    for (const row of p.nt) {
      let split = entryFor(prices, row)
      const prior = entryFor(previousPrices, row)
      if (!split && !needsClassPricing(row, p.end)) {
        if (prior && !prices?.reviewedExits?.some(h => h.code === row.code && h.holder === row.holder && h.report)) {
          throw new Error(`${p.end} ${row.code} 股类变化，请补本期报告，核对两类股数`)
        }
        continue
      }
      if (!prices) prices = pricing[p.end] = { holdings: [] }
      const label = `${p.end} ${row.code} ${row.holder}`
      if (!split || (split.aShares == null && split.hShares == null)) {
        if (!prior || prior.aShares + prior.hShares !== row.num ||
            Date.parse(p.end) - Date.parse(previous.end) > 92 * 86400000) {
          throw new Error(`${label} 请补本期报告、A 股和 H 股股数，上一期拆分无法沿用`)
        }
        if (!split) {
          split = { code: row.code, holder: row.holder }
          prices.holdings.push(split)
        }
        Object.assign(split, { aShares: prior.aShares, hShares: prior.hShares, report: prior.report,
          basis: `推定。总股数与 ${previous.end} 一致，沿用上期拆分。` })
      }
      if (prior?.hQuote) split.hQuote ??= prior.hQuote
      matched.add(split)
      checkSplit(split, row, p.end)
      if (!split.report) throw new Error(`${label} 请补拆分依据的报告链接`)
      if (!prices.quoteDate && (prices.hkdCny != null || split.hClose != null)) {
        throw new Error(`${label} 请补 H 股收盘价和汇率的交易日 quoteDate`)
      }
      const expectedDate = await sessionDate('hk', p.end, prices.quoteDate, loadClose)
      prices.quoteDate ??= expectedDate
      if (!prices.quoteDate || prices.quoteDate > p.end || prices.quoteDate < addDays(p.end, -7) ||
          (expectedDate && expectedDate !== prices.quoteDate)) throw new Error(`${label} 请核对港股期末最后交易日`)
      async function close(symbol, field, digits, day = prices.quoteDate) {
        try {
          if (!loadClose || !symbol) throw new Error('无可用行情')
          const key = `${symbol}|${day}`
          if (!bars.has(key)) bars.set(key, await loadClose(symbol, day))
          const value = bars.get(key)
          if (!valid(value)) throw new Error('无当日收盘价')
          return Number(value.toFixed(digits))
        } catch (err) {
          throw new Error(`${label} 请补 ${day} 的 ${field}（${err.message}）`)
        }
      }
      if (split.aClose == null) {
        split.aClose = Number((row.mv / row.num).toFixed(2))
        prices.aQuoteDate ??= await sessionDate('cn', p.end, prices.aQuoteDate, loadClose)
        if (!valid(split.aClose)) {
          const symbol = row.code + (row.code.startsWith('6') ? '.SS' : '.SZ')
          if (!prices.aQuoteDate) throw new Error(`${label} 请补 A 股期末交易日`)
          split.aClose = await close(symbol, 'A 股未复权收盘价', 2, prices.aQuoteDate)
          split.aQuote = chart + symbol
        }
      }
      if (split.hClose == null) {
        const symbol = split.hQuote?.split('/').at(-1)
        split.hClose = await close(symbol, 'H 股未复权收盘价', 3)
      }
      if (prices.hkdCny == null) {
        prices.hkdCny = await close(fxSymbol, '港元兑人民币汇率', 6)
        prices.fxSource = chart + encodeURIComponent(fxSymbol)
      }
    }
    for (const h of prices?.holdings ?? []) {
      if (!matched.has(h)) throw new Error(`${p.end} ${h.code} ${h.holder} 找不到对应原表行，请核对股东名和报告`)
    }
    for (const h of previousPrices?.holdings ?? []) {
      if (!entryFor(prices, h) && !prices?.reviewedExits?.some(e => e.code === h.code && e.holder === h.holder && e.report)) {
        throw new Error(`${p.end} ${h.code} ${h.holder} 缺上期股东，请核对本期股东名或补退出依据`)
      }
    }
    previous = p
  }
  return pricing
}
