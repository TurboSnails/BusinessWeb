import { REVENUE_LINKED_KEYS, revenueUnverified } from './metrics'
import type { MvpMetricKey } from './types'
import type { ScreenerRow } from './rows'
import { METRIC_LABEL, formatMetric } from './rows'

const FORMULA = /^[=+\-@\t\r]/

export function csvCell(value: string): string {
  const guarded = FORMULA.test(value) ? `'${value}` : value
  return /[",\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

export function buildScreenerCsv(rows: ScreenerRow[], cols: MvpMetricKey[], cutoff: string): string {
  const lines = [
    csvCell(`来源：SEC EDGAR，美国政府公开数据。数据截止 ${cutoff}。不构成投资建议。`),
    ['代码', '名称', '行业', ...cols.map(k => METRIC_LABEL[k]), '营收口径'].map(csvCell).join(','),
  ]
  for (const row of rows) {
    const cells = [
      csvCell(row.tickers[0] ?? row.id),
      csvCell(row.name),
      csvCell(row.sectorName),
      ...cols.map(k => {
        const v = row.v[k]
        if (v == null) return ''
        return String(v)
      }),
      csvCell(revenueUnverified(row.flags) && cols.some(k => REVENUE_LINKED_KEYS.has(k)) ? '口径待核' : ''),
    ]
    lines.push(cells.join(','))
  }
  return `\uFEFF${lines.join('\n')}\n`
}

export function downloadCsv(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export { formatMetric }
