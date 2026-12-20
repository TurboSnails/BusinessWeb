// 上海白银 T+D 溢价与 COMEX 期货隐含租赁利率。输入报价均为按交易日索引的 Map。
import { isNyseTradingDay } from './cboe-putcall.mjs'
import { addDays, daysBetween } from './trading-calendar.mjs'

const MONTH_CODES = new Map([[3, 'H'], [5, 'K'], [7, 'N'], [9, 'U'], [12, 'Z']])
const round = (value, digits = 2) => Number(value.toFixed(digits))
const positive = value => Number.isFinite(value) && value > 0
const byDate = (a, b) => a[0].localeCompare(b[0])

export const sections = {
  premium: {
    fields: ['date', 'sge', 'ny', 'fx', 'premium', 'premiumExVat'],
    units: { sge: 'USD/oz', ny: 'USD/oz', fx: 'CNY per USD', premium: '%', premiumExVat: '%' },
    sources: { sge: '上海黄金交易所 Ag(T+D) 收盘价，东方财富 118.AGTD，元/千克', ny: 'Yahoo Finance SI=F，COMEX 白银连续近月日收盘', fx: 'Frankfurter v1，ECB 当日 USD/CNY 参考汇率，全历史统一使用' },
    notes: [
      '上海收盘按当日人民币汇率和每千克 32.1507 金衡盎司折成美元。仅列上海、纽约和汇率均有同日观测的日期。',
      '上海与纽约收盘时点不同，纽约基准为连续近月期货，价差无法直接视为可执行的套利收益。',
      '含税溢价包含国内白银增值税。扣税列统一按上海价除以 1.13 后比较，便于观察税对价差的影响；历史也按同一假设计算。',
    ],
  },
  lease: {
    fields: ['date', 'front', 'lease', 'sofr', 'forward', 'near', 'far', 'days'],
    units: { front: 'USD/oz', lease: '%', sofr: '%', forward: '%' },
    sources: { front: 'Yahoo Finance SI=F 连续近月日收盘', sofr: '纽约联储 SOFR，取当日或此前最近的有效日期', contracts: 'Yahoo Finance COMEX 白银具体合约 SI*.CMX 日收盘，按 CME 白银合约日历换月' },
    notes: [
      'COMEX 期货隐含、自算近似。伦敦现货租赁利率采用不同市场与报价，结果与 MacroMicro 或彭博口径会有差别。',
      '只用 3、5、7、9、12 月合约；首个通知日切换到下一对。年化远期升水为（远月价 / 近月价 − 1）× 360 / 两个最后交易日间的自然日数，隐含租赁利率为 SOFR 减去年化远期升水。',
      'front 单列连续近月价。计算远期升水使用两个具体合约；已到期合约的报价可能无法回补，旧观测会保留。',
    ],
  },
}

// 这五个交割月的月末及前月末，按美国交易所营业日扣周末和假日（含 Good Friday、Memorial Day）。
// CME 月历核对：https://www.cmegroup.com/markets/metals/precious/silver/calendar
function businessDayFromMonthEnd(year, month, n) {
  let day = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
  while (n > 0) {
    day = addDays(day, -1)
    if (isNyseTradingDay(day)) n--
  }
  return day
}

export function contractCalendar(firstYear, lastYear) {
  const contracts = []
  for (let year = firstYear; year <= lastYear; year++) {
    for (const [month, code] of MONTH_CODES) {
      contracts.push({
        symbol: 'SI' + code + String(year).slice(-2),
        firstNotice: businessDayFromMonthEnd(year, month - 1, 1),
        lastTrade: businessDayFromMonthEnd(year, month, 3),
      })
    }
  }
  return contracts
}

export function contractPair(day, calendar) {
  const index = calendar.findIndex(contract => contract.firstNotice > day)
  return index >= 0 ? calendar.slice(index, index + 2) : []
}

export function premiumRows(sge, ny, fx) {
  const rows = []
  for (const [day, yuanPerKg] of sge) {
    const front = ny.get(day)
    const rate = fx.get(day)
    if (![yuanPerKg, front, rate].every(positive)) continue
    const usdPerOz = yuanPerKg / rate / 32.1507
    const relative = usdPerOz / front
    rows.push([day, round(usdPerOz), round(front), round(rate, 4), round((relative - 1) * 100), round((relative / 1.13 - 1) * 100)])
  }
  return rows.sort(byDate)
}

export function leaseRows(ny, sofr, calendar, prices) {
  const rates = [...sofr].filter(([, rate]) => Number.isFinite(rate)).sort(byDate)
  let i = -1
  const rows = []
  for (const [day, front] of [...ny].sort(byDate)) {
    while (i + 1 < rates.length && rates[i + 1][0] <= day) i++
    if (i < 0 || !positive(front)) continue
    const [near, far] = contractPair(day, calendar)
    if (!near || !far) continue
    const nearPrice = prices.get(near.symbol)?.get(day)
    const farPrice = prices.get(far.symbol)?.get(day)
    if (![nearPrice, farPrice].every(positive)) continue
    const days = daysBetween(near.lastTrade, far.lastTrade)
    const forward = (farPrice / nearPrice - 1) * 360 / days * 100
    const rate = rates[i][1]
    rows.push([day, round(front), round(rate - forward), round(rate), round(forward), near.symbol, far.symbol, days])
  }
  return rows
}

// 新日期全部追加。只允许更正合并后最近十个观测日；本次没有报价的旧行也保留。
export function mergeRecent(previous, fresh) {
  if (!previous.length) return fresh
  const rows = new Map(previous.map(row => [row[0], row]))
  const dates = [...new Set([...rows.keys(), ...fresh.map(row => row[0])])].sort()
  const cutoff = dates.at(-10) ?? dates[0]
  const last = previous.at(-1)[0]
  for (const row of fresh) {
    if (row[0] >= cutoff || row[0] > last) rows.set(row[0], row)
  }
  return [...rows.values()].sort(byDate)
}

export function combineSections(previous, updates) {
  const payload = {}
  let status = 'complete'
  for (const key of Object.keys(sections)) {
    const old = previous?.[key] ?? { ...sections[key], rows: [] }
    const fresh = updates[key]
    if (!fresh?.length || (old.rows.length && fresh.at(-1)[0] < old.rows.at(-1)[0])) {
      payload[key] = old
      status = 'partial'
    } else {
      payload[key] = { ...sections[key], rows: mergeRecent(old.rows, fresh) }
    }
  }
  return { payload, status }
}
