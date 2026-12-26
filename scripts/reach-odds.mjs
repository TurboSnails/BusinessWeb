// One observation is one stock at one market month-end. Prices never leave the temporary cache.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { benchmarks } from './reach-odds-prices.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

export const drops = [3, 5, 10, 15, 20, 25, 30, 40]
export const horizons = [126, 252]
const groups = ['all', 'low', 'mid', 'high']
const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length
const round = v => Number(v.toFixed(6))
const valid = v => Number.isFinite(v) && v > 0

// Missing closes invalidate a window. Never move its end past the market's target day.
export function forwardDrop(prices, start, days) {
  if (!valid(prices[start]) || start + days >= prices.length) return null
  let low = Infinity
  for (let i = start + 1; i <= start + days; i++) {
    if (prices[i] === 0) continue // 已知当天没有成交
    if (!valid(prices[i])) return null
    low = Math.min(low, prices[i])
  }
  return low === Infinity ? null : 100 * (1 - low / prices[start])
}

export function volatility(prices, end, days = 252) {
  if (end < days || !valid(prices[end]) || !valid(prices[end - days])) return null
  const changes = []
  for (let i = end - days + 1; i <= end; i++) {
    if (!valid(prices[i - 1]) || !valid(prices[i])) continue
    changes.push(Math.log(prices[i] / prices[i - 1]))
  }
  if (changes.length < Math.ceil(days * 200 / 252)) return null
  const average = mean(changes)
  return Math.sqrt(changes.reduce((s, v) => s + (v - average) ** 2, 0) / (changes.length - 1))
}

export function tiers(vols) {
  const ranked = vols.map((vol, index) => ({ vol, index })).filter(x => x.vol !== null)
    .sort((a, b) => a.vol - b.vol || a.index - b.index)
  if (ranked.length < 3) return new Map()
  return new Map(ranked.map(({ index }, i) => [index, groups[1 + Math.floor(3 * i / ranked.length)]]))
}

export function countHits(observations) {
  return { count: observations.length, hits: drops.map(d => observations.filter(x => x + 1e-10 >= d).length) }
}

const monthRates = rows => drops.map((_, i) => mean(rows.map(r => r.hits[i] / r.count)))
export function summarize(rows, annual = false) {
  const count = rows.reduce((s, r) => s + r.count, 0)
  if (!count) throw Error('No eligible observations')
  const result = {
    count, months: rows.length, first: rows[0].month, last: rows.at(-1).month,
    monthly: monthRates(rows).map(round),
    pooled: drops.map((_, i) => round(rows.reduce((s, r) => s + r.hits[i], 0) / count)),
  }
  if (annual) {
    result.years = Object.fromEntries([...Map.groupBy(rows, r => r.month.slice(0, 4))]
      .filter(([, year]) => year.length === 12)
      .map(([key, year]) => [key, monthRates(year).map(round)]))
  }
  return result
}

// These tickers have prices for a different business before the verified listing / relisting.
const firstCompanyClose = { '6030.HK': '2011-10-06', '000783.SZ': '2007-12-27' }

function history(file, cutoff, marketCalendar) {
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: raw.meta.exchangeTimezoneName, year: 'numeric', month: '2-digit', day: '2-digit' })
  const quotes = raw.indicators.quote[0]
  const prices = new Map()
  raw.timestamp.forEach((stamp, i) => {
    const day = fmt.format(stamp * 1000)
    if (day > cutoff || day < (firstCompanyClose[raw.meta.symbol] ?? '')) return
    const close = quotes.close[i]
    // Yahoo 部分节假日和停牌日延用前收盘，成交量为零。指数的成交量不能这样用。
    const tradedAtNewPrice = valid(marketCalendar?.get(day)) && valid(close) &&
      valid(quotes.close[i - 1]) && close !== quotes.close[i - 1]
    const carried = marketCalendar && quotes.volume?.[i] === 0 && !tradedAtNewPrice
    prices.set(day, carried ? 0 : valid(close) ? close : null)
  })
  return prices
}

export function monthEnds(dates) {
  return dates.flatMap((date, i) => date >= '2006-01-01' && i + 1 < dates.length &&
    date.slice(0, 7) !== dates[i + 1].slice(0, 7) ? [i] : [])
}

function marketStudy(dir, market, selection, cutoff) {
  const benchmark = history(join(dir, benchmarks[market] + '.json'), cutoff)
  const sessions = new Set([...benchmark].filter(([, close]) => valid(close)).map(([day]) => day))
  const histories = selection.symbols.filter(s => existsSync(join(dir, s + '.json'))).map(symbol => {
    const prices = history(join(dir, symbol + '.json'), cutoff, benchmark)
    for (const [date, close] of prices) if (valid(close)) sessions.add(date)
    return { symbol, prices }
  })
  const dates = [...sessions].sort()
  const stocks = histories.map(({ symbol, prices }) => ({ symbol, prices: dates.map(d => prices.get(d)), used: new Set() }))
  const rows = Object.fromEntries(horizons.map(h => [h, Object.fromEntries(groups.map(g => [g, []]))]))
  for (const start of monthEnds(dates)) {
    const bands = tiers(stocks.map(s => volatility(s.prices, start)))
    for (const h of horizons) {
      const values = { all: [], low: [], mid: [], high: [] }
      stocks.forEach(({ prices, used }, i) => {
        const drop = forwardDrop(prices, start, h)
        if (drop === null) return
        values.all.push(drop)
        used.add(h)
        if (bands.has(i)) values[bands.get(i)].push(drop)
      })
      for (const g of groups) {
        if (values[g].length) rows[h][g].push({ month: dates[start].slice(0, 7), ...countHits(values[g]) })
      }
    }
  }
  const periods = Object.fromEntries(horizons.map(h => {
    const companies = stocks.filter(s => s.used.has(h)).length
    if (companies < 80) throw Error(market + ' has only ' + companies + ' stocks for ' + h)
    return [h, { companies, ...Object.fromEntries(groups.map(g => [g, summarize(rows[h][g], g === 'all')])) }]
  }))
  const last = dates.findLast((_, i) => stocks.some(s => valid(s.prices[i])))
  const usedSymbols = stocks.filter(s => s.used.size).map(s => s.symbol)
  return { pool: selection.eligible, drawn: selection.symbols.length, usedSymbols,
    excluded: selection.symbols.filter(s => !usedSymbols.includes(s)), lastClose: last, periods }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]
  if (!dir) throw Error('Pass the temporary directory printed by reach-odds-prices.mjs')
  const { markets: selected, cutoff, seed } = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  const markets = Object.fromEntries(Object.keys(benchmarks).map(m => [m, marketStudy(dir, m, selected[m], cutoff)]))
  writeDatasetFile('public/data/reach-odds.json', { seed, drops, startMonth: '2006-01', markets })
}
