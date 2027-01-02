const DAY = 86_400_000

export function validSignalDates(row) {
  const at = Date.parse(row.date)
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === row.date
    && (row.marketDate === undefined || row.marketDate === new Date(at - DAY).toISOString().slice(0, 10))
    && (row.effectiveDate === undefined || row.effectiveDate === new Date(at + DAY).toISOString().slice(0, 10))
}

/**
 * 前推只采用按时取得的当日均线信号。旧读数可不含嵌套 K 线，明确缺失的 K 线不计。
 * @param {object} row
 * @returns {'btc' | 'cash' | null}
 */
export function timelyK1Signal(row) {
  if (row.k1OnTime !== true || !validSignalDates(row) || !Number.isFinite(row.close) || row.close <= 0
    || !Number.isFinite(row.ma200) || row.ma200 <= 0) return null
  // 历史精简行可能没有来源详情。有详情时必须能证明时间早于生效日零点。
  if (row.sources !== undefined) {
    const source = row.sources?.bitstamp
    const time = source?.readAt
    if (source?.error || typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(time)
      || !Number.isFinite(Date.parse(time)) || new Date(time).toISOString().slice(0, 10) !== row.date) return null
  }
  const candle = row.bitstampCandle
  if (candle !== undefined && (!candle || typeof row.marketDate !== 'string'
    || candle.date !== row.marketDate || candle.close !== row.close)) return null
  const expected = row.close >= row.ma200 ? 'btc' : 'cash'
  return row.k1Signal === expected ? expected : null
}
export const CRYPTO_START = '2026-12-01'
export const CRYPTO_END = '2029-12-01'

/** 留档日是前推区间内已到达的 UTC 日期。读入顺序必须严格递增。 */
export function isCryptoArchiveDay(value, today, previous = '') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || value < CRYPTO_START || value > CRYPTO_END || value > today || value <= previous) return false
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value
}
