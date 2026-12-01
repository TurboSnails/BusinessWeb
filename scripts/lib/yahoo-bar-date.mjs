// 雅虎 v8 chart 的 K 线时间戳 → 交易所当地日期。
// 雅虎把日 / 周 / 月 K 线的时间戳放在交易所当地时间（月线是当月 1 日 00:00，周线是周一 00:00，外汇是伦敦 00:00）；
// 直接 toISOString() 取 UTC 日期，东八区的港股、A 股 K 线会落到前一天（11 月月线标成 10-31），夏令时的外汇也会早一天。
// 优先用 meta.exchangeTimezoneName（按历史夏令时换算），没有时退回 meta.gmtoffset（秒，当前偏移），两者都没有才按 UTC。

const formatters = new Map()
function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    let f = null
    try { f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }) } catch { /* 未知时区 */ }
    formatters.set(timeZone, f)
  }
  return formatters.get(timeZone)
}

/** 秒级时间戳 t 在交易所当地的日期 YYYY-MM-DD；meta 是 chart.result[0].meta */
export function yahooBarDate(t, meta) {
  const ms = Number(t) * 1000
  const tz = meta?.exchangeTimezoneName
  const f = typeof tz === 'string' && tz ? formatterFor(tz) : null
  if (f) {
    const parts = Object.fromEntries(f.formatToParts(ms).map(p => [p.type, p.value]))
    return `${parts.year}-${parts.month}-${parts.day}`
  }
  const offset = Number(meta?.gmtoffset)
  return new Date(ms + (Number.isFinite(offset) ? offset * 1000 : 0)).toISOString().slice(0, 10)
}
