// SEC SIC descriptions: https://www.sec.gov/search-filings/standard-industrial-classification-sic-code-list
// SIC describes the registrant's business. These ranges group that activity into the
// site's eleven sectors; narrower industries precede their broader SIC divisions.
const FUND_CODES = new Set([6221, 6722, 6726, 6732, 6733, 6770])
const FUND_SECURITY = /^(?:ETF|ETP|.*\bFund)$/i

const SECTOR_RANGES = [
  ['房地产', [[6500, 6599], [6798, 6798]]], // Real estate and equity REITs
  ['通信服务', [[2710, 2749], [4800, 4899], [7810, 7849], [7920, 7929]]],
  ['医疗保健', [[2830, 2839], [3840, 3859], [5047, 5047], [5120, 5122], [8000, 8099], [8731, 8731]]],
  ['信息技术', [[3570, 3579], [3660, 3679], [5045, 5045], [5065, 5065], [5734, 5734], [7370, 7379]]],
  ['能源', [[1300, 1399], [2900, 2999], [4600, 4699], [4922, 4922], [5170, 5172]]],
  ['公用事业', [[4900, 4949], [4990, 4999]]],
  ['金融', [[6000, 6499], [6700, 6719], [6799, 6799]]],
  ['日常消费', [[100, 799], [900, 999], [2000, 2199], [2840, 2849], [5140, 5149], [5400, 5499], [5910, 5929]]],
  ['可选消费', [[1520, 1539], [2200, 2399], [2500, 2599], [3010, 3019], [3630, 3639], [3650, 3659], [3710, 3716],
    [3750, 3759], [3792, 3792], [3940, 3949], [5010, 5019], [5100, 5139], [5200, 5999], [7000, 7099],
    [7200, 7299], [7500, 7599], [7900, 7999]]],
  ['材料', [[800, 899], [1000, 1499], [2400, 2499], [2600, 2679], [2800, 2899], [3000, 3399]]],
  ['工业', [[1500, 1799], [3400, 3999], [4000, 4799], [4950, 4989], [5000, 5199], [7300, 7399],
    [7600, 7699], [8700, 8799]]],
]

export function sectorFromSic(sic) {
  const code = Number(sic)
  if (!Number.isInteger(code) || FUND_CODES.has(code)) return null
  return SECTOR_RANGES.find(([, ranges]) => ranges.some(([start, end]) => start <= code && code <= end))?.[0] ?? null
}

const COMPANY_TICKERS = 'https://www.sec.gov/files/company_tickers.json'
const SUBMISSIONS = 'https://data.sec.gov/submissions/'
const tickerKey = value => value.trim().toUpperCase().replaceAll('.', '-')

function collectStockRows(masters, cusipMap) {
  return masters.filter(master => master.status === 'ok').flatMap(master => master.holdings
    .filter(row => row.shares > 0 && !FUND_SECURITY.test(cusipMap[row.cusip]?.securityType ?? ''))
    .map(row => ({ row, codes: [...new Set([row.ticker, ...(row.tickers ?? [])].filter(Boolean).map(tickerKey))] })))
}

async function fillSicCache(codes, cache, fetchJson, warn) {
  if (!codes.length) return
  let index
  try {
    const list = await fetchJson(COMPANY_TICKERS)
    index = new Map(Object.values(list).filter(entry => entry?.ticker && Number.isSafeInteger(entry.cik_str) && entry.cik_str > 0)
      .map(({ ticker, cik_str }) => [tickerKey(ticker), String(cik_str)]))
  } catch (error) {
    warn(`SEC 代码名录暂不可用：${error.message}`)
    return
  }

  const byCik = new Map(Object.values(cache).map(entry => [entry.cik, entry]))
  const needed = new Map()
  for (const code of codes) {
    const cik = index.get(code)
    if (!cik) continue
    if (!needed.has(cik)) needed.set(cik, [])
    needed.get(cik).push(code)
  }
  // Bound outstanding company responses. Every request still passes the caller's
  // shared SEC throttle, including retries and other EDGAR endpoints.
  const work = needed.entries()
  await Promise.all(Array.from({ length: Math.min(12, needed.size) }, async () => {
    for (const [cik, tickers] of work) {
      try {
        let entry = byCik.get(cik)
        if (!entry) {
          const company = await fetchJson(`${SUBMISSIONS}CIK${cik.padStart(10, '0')}.json`)
          const sic = String(company.sic ?? '').trim()
          entry = {
            cik,
            sic: /^\d{1,4}$/.test(sic) && Number(sic) > 0 ? sic.padStart(4, '0') : null,
            sicDescription: typeof company.sicDescription === 'string' && company.sicDescription.trim() ? company.sicDescription.trim() : null,
          }
        }
        for (const ticker of tickers) cache[ticker] = entry
      } catch (error) {
        warn(`SEC 行业暂未更新（${tickers.join('、')}）：${error.message}`)
      }
    }
  }))
}

export async function enrichHoldingSectors(masters, cusipMap, sicMap, fetchJson, warn) {
  const cache = { ...sicMap }
  const candidates = collectStockRows(masters, cusipMap)
  const missing = [...new Set(candidates.flatMap(({ codes }) => codes))].filter(code => !Object.hasOwn(cache, code))
  await fillSicCache(missing, cache, fetchJson, warn)
  for (const { row, codes } of candidates) {
    const sector = codes.map(code => sectorFromSic(cache[code]?.sic)).find(Boolean)
    if (sector) row.sector = sector
  }
  return cache
}
