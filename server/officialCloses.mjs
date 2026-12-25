// FRED 有值的日期由 FRED 决定。其他来源只接在末尾，同一天只留一条。
export function mergeClosingTail(primary, supplement, through) {
  const last = primary.at(-1)?.[0] ?? ''
  const tail = new Map(supplement.filter(([date, value]) => date > last && date <= through && Number.isFinite(value)))
  return [...primary, ...[...tail].sort(([a], [b]) => a.localeCompare(b))]
}

const curves = {
  DGS10: ['daily_treasury_yield_curve', 'BC_10YEAR'],
  DFII10: ['daily_treasury_real_yield_curve', 'TC_10YEAR'],
}
export const TREASURY = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml'
export const VIX_CSV = 'https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv'

export function treasuryRows(xml, id) {
  const field = new RegExp('<d:' + curves[id][1] + '>(-?\\d+(?:\\.\\d+)?)</d:')
  return [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g)].flatMap(([, entry]) => {
    const day = entry.match(/<d:NEW_DATE>(\d{4}-\d\d-\d\d)/)?.[1]
    const value = entry.match(field)?.[1]
    return day && value != null ? [[day, Number(value)]] : []
  })
}

export async function supplementCloses(primary, id, today, { fetcher = fetch, warn = console.warn, read = async url => {
  const response = await fetcher(url, { signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.text()
} } = {}) {
  const url = id === 'VIXCLS' ? VIX_CSV : TREASURY + '?data=' + curves[id][0] + '&field_tdr_date_value=' + today.slice(0, 4)
  try {
    const body = await read(url)
    const rows = id === 'VIXCLS' ? body.trim().split(/\r?\n/).flatMap(line => {
      const [day, , , , close] = line.split(',')
      const parts = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(day)
      return parts && Number(close) > 0 ? [[parts[3] + '-' + parts[1] + '-' + parts[2], Number(close)]] : []
    }) : treasuryRows(body, id)
    if (!rows.length) throw new Error('没有收盘数据')
    return mergeClosingTail(primary, rows, today)
  } catch (error) {
    warn(id + ' 补收盘数据失败：' + error.message)
    return primary
  }
}
