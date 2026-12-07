const START_DATE = '2018-01-02'
const round = value => Number(value.toFixed(2))

export function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// 分位含当天和所有与当天数值相同的交易日，单位为百分比。
export function percentile(values, value) {
  return values.length ? round(100 * values.filter(v => v <= value).length / values.length) : null
}

export function decodeDeltas(deltas, scale = 1) {
  let total = 0
  return deltas.map(delta => {
    if (delta === null) return null
    total += delta
    return total / scale
  })
}

export function marketDay(date, rows) {
  const valid = new Map()
  for (const row of rows) {
    if (row.code && !row.code.startsWith('404') && Number.isFinite(row.close) && Number.isFinite(row.premium)) {
      valid.set(row.code, row)
    }
  }
  if (!valid.size) return null
  const sample = [...valid.values()]
  return [
    date,
    round(median(sample.map(row => row.close))),
    round(median(sample.map(row => row.premium))),
    round(median(sample.map(row => row.close + row.premium))),
    sample.length,
  ]
}

const day10 = value => (value ? String(value).slice(0, 10) : null)

/**
 * 只留当天在市的公开转债：在转债清单里、上市日 ≤ date、未摘牌。
 * 数据中心日行情还混着约 70 只定向可转债（如「保利定转」，不在清单里、不公开交易）和刚摘牌的券，
 * 不剔除会把价格和双低值中位数拉低 3–6，和 2018 年以来的研究快照口径对不上。
 */
export function listedRows(rows, list, date) {
  return rows.filter(row => {
    const info = list.get(String(row.code))
    if (!info) return false
    const listing = day10(info.LISTING_DATE), delist = day10(info.DELIST_DATE)
    return Boolean(listing) && listing <= date && (!delist || delist > date)
  })
}

export function historyFromSnapshot({ dates, cb_daily_cols: columns }) {
  const byDate = new Map()
  for (const [code, columnsForBond] of Object.entries(columns)) {
    if (code.startsWith('404')) continue
    const closes = decodeDeltas(columnsForBond.c, 1000)
    const premiums = decodeDeltas(columnsForBond.r, 100)
    for (const [i, index] of decodeDeltas(columnsForBond.d).entries()) {
      const date = dates[index]
      if (date < START_DATE || closes[i] == null || premiums[i] == null) continue
      if (!byDate.has(date)) byDate.set(date, [])
      byDate.get(date).push({ code, close: closes[i], premium: premiums[i] })
    }
  }
  return [...byDate.keys()].sort().map(date => marketDay(date, byDate.get(date)))
}

export function buildMarketUpdate(seed, previous, observation, generatedAt) {
  if (!observation) return null
  const byDate = new Map([...seed, ...previous, observation].map(row => [row[0], row]))
  const history = [...byDate.keys()].sort().map(date => byDate.get(date))
  const [date, medPrice, medPremium, medDoubleLow, n] = history.at(-1)
  return {
    schemaVersion: 1,
    asOf: date,
    generatedAt,
    source: [
      { id: 'cbond-double-low-snapshot', url: 'docs/research/cbond-double-low-2026-11-30/inputs.json.gz', fetchedAt: null },
      { id: 'eastmoney-datacenter', url: 'https://data.eastmoney.com/kzz/', fetchedAt: generatedAt },
    ],
    history,
    latest: {
      date, medPrice, medPremium, medDoubleLow, n,
      pctPrice: percentile(history.map(row => row[1]), medPrice),
      pctPremium: percentile(history.map(row => row[2]), medPremium),
      pctDoubleLow: percentile(history.map(row => row[3]), medDoubleLow),
    },
  }
}
