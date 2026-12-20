// 运行：node scripts/silver-physical.mjs。各市场均取已收盘的日线。
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isCalendarDate } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { EM_HEADERS } from './lib/eastmoney.mjs'
import { EM_KLINE_HOSTS } from './lib/cbond-forward.mjs'
import { fetchJson } from './lib/http.mjs'
import { addDays, localParts } from './lib/trading-calendar.mjs'
import { yahooBarDate } from './lib/yahoo-bar-date.mjs'
import { combineSections, contractCalendar, contractPair, leaseRows, premiumRows } from './lib/silver-physical.mjs'

const file = fileURLToPath(new URL('../public/data/silver-physical.json', import.meta.url))
const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
const { date: today, time } = localParts(new Date(), 'America/New_York')
let end = time >= '17:00' ? today : addDays(today, -1)
while ([0, 6].includes(new Date(end).getUTCDay())) end = addDays(end, -1)
const fetchOptions = { timeoutMs: 12_000, retries: 1 }

function startFor(key, earliest) {
  const rows = previous?.[key]?.rows ?? []
  const overlap = (rows.at(-10) ?? rows[0])?.[0]
  return overlap && overlap > earliest ? overlap : earliest
}

function observations(entries, start, until) {
  const series = new Map(entries.filter(([day, value]) =>
    isCalendarDate(day) && day >= start && day <= until && Number.isFinite(value)))
  if (!series.size) throw new Error('日期范围内无有效观测')
  return series
}

async function yahoo(symbol, start) {
  const seconds = day => Date.parse(day + 'T00:00:00Z') / 1000
  const params = new URLSearchParams({
    interval: '1d', period1: seconds(start), period2: seconds(addDays(end, 1)),
  })
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?' + params
  const body = await fetchJson(url, { ...fetchOptions, userAgent: 'Mozilla/5.0' })
  const chart = body.chart?.result?.[0]
  if (!chart?.timestamp?.length) throw new Error(symbol + ' 缺少日线')
  const closes = chart.indicators.quote[0].close
  const entries = chart.timestamp.map((t, i) => [yahooBarDate(t, chart.meta), closes[i]])
  // Yahoo 偶尔在末尾附实时点。纽约 18:00 后已经是下一个 Globex 场次，不能覆盖同日收盘。
  const tail = localParts(new Date(chart.timestamp.at(-1) * 1000), 'America/New_York')
  if (tail.time >= '18:00') entries.pop()
  return observations(entries, start, end)
}

async function shanghai(start) {
  const params = new URLSearchParams({
    secid: '118.AGTD', fields1: 'f1', fields2: 'f51,f53', klt: '101', fqt: '0',
    beg: start.replaceAll('-', ''), end: end.replaceAll('-', ''),
  })
  let lastError
  for (const host of EM_KLINE_HOSTS) {
    try {
      const body = await fetchJson(host + '/api/qt/stock/kline/get?' + params, { headers: EM_HEADERS, retries: 0, timeoutMs: 7000 })
      const entries = (body.data?.klines ?? []).map(line => {
        const [date, close] = line.split(',')
        return [date, Number(close)]
      })
      return observations(entries, start, end)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

async function fetchPremium(ny, start) {
  const sge = await shanghai(start)
  const fx = await fetchJson('https://api.frankfurter.dev/v1/' + start + '..' + end + '?base=USD&symbols=CNY', fetchOptions)
  const rates = observations(Object.entries(fx.rates).map(([d, r]) => [d, r.CNY]), start, end)
  return premiumRows(sge, ny, rates)
}

async function fetchLease(ny, start) {
  const year = Number(today.slice(0, 4))
  const calendar = contractCalendar(year - 2, year + 1)
  const front = new Map()
  const symbols = new Set()
  for (const [day, close] of ny) {
    if (day < start) continue
    const [near, far] = contractPair(day, calendar)
    // 先按当日规则选合约，再判断今天还能否取价。不能拿仍挂牌的远月冒充当时的近月。
    if (!near || !far || near.lastTrade < today) continue
    front.set(day, close)
    symbols.add(near.symbol)
    symbols.add(far.symbol)
  }
  if (!front.size) throw new Error('挂牌合约与纽约收盘日期无交集')
  const dates = [...front.keys()].sort()
  const prices = new Map()
  for (const symbol of symbols) prices.set(symbol, await yahoo(symbol + '.CMX', dates[0]))
  const rateStart = addDays(dates[0], -14)
  const body = await fetchJson('https://markets.newyorkfed.org/api/rates/secured/sofr/search.json?startDate=' + rateStart + '&endDate=' + end, fetchOptions)
  const rates = observations(body.refRates.filter(r => r.type === 'SOFR').map(r => [r.effectiveDate, r.percentRate]), rateStart, end)
  const rows = leaseRows(front, rates, calendar, prices)
  if (rows.at(-1)?.[0] !== dates.at(-1)) throw new Error('最新纽约收盘缺少配对合约报价或 SOFR')
  return rows
}

const premiumStart = startFor('premium', '2012-06-05')
const leaseStart = startFor('lease', addDays(end, -366))
const updates = {}
try {
  const ny = await yahoo('SI=F', premiumStart < leaseStart ? premiumStart : leaseStart)
  for (const [key, run] of [['premium', () => fetchPremium(ny, premiumStart)], ['lease', () => fetchLease(ny, leaseStart)]]) {
    try {
      updates[key] = await run()
    } catch (error) {
      console.warn(key + '：' + error.message)
    }
  }
} catch (error) {
  console.warn('SI=F：' + error.message)
}

const { payload, status } = combineSections(previous, updates)
if (!payload.premium.rows.length && !payload.lease.rows.length) throw new Error('两个指标均无可发布的观测')
const changed = writeDatasetFile(file, payload, { status })
for (const [key, { rows }] of Object.entries(payload)) {
  console.log(key, rows.length, rows[0]?.[0], JSON.stringify(rows.at(-1)))
}
console.log(status, changed ? '已写入' : '数据未变')
if (status === 'partial') process.exitCode = 1
