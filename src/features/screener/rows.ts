import { SCREENER_FLAG, type FundamentalsFile, type MvpMetricKey } from './types'
import { revenueUnverified } from './metrics'
import { matchesFilter, type ScreenerQuery } from './query'

export interface ScreenerRow {
  index: number
  id: string
  issuer: string
  tickers: string[]
  name: string
  exchange: string | null
  sector: number
  sectorName: string
  reportCcy: string
  fyEnd: string | null
  lastForm: string | null
  filed: string | null
  periodEnd: string | null
  ttmEnd: string | null
  sharesAsOf: string | null
  flags: number
  v: Partial<Record<MvpMetricKey, number | null>>
}

export const METRIC_LABEL: Record<MvpMetricKey, string> = {
  revenue: '营收 TTM', grossProfit: '毛利 TTM', operatingIncome: '营业利润 TTM', netIncome: '归母净利润 TTM',
  ocf: '经营现金流 TTM', capex: '资本开支 TTM', dividendsPaid: '分红 TTM', buybacks: '回购 TTM',
  totalAssets: '总资产', totalLiabilities: '总负债', equity: '归母权益', cashAndSti: '现金及短投', totalDebt: '有息负债',
  preferred: '优先股', minority: '少数股东权益', equityPrior: '上年归母权益', totalAssetsPrior: '上年总资产',
  sharesOut: '在外股数', publicFloat: '公众流通市值', epsDilutedFy: '稀释 EPS',
  grossMargin: '毛利率', opMargin: '营业利润率', netMargin: '净利率', roe: 'ROE', roa: 'ROA', debtRatio: '资产负债率', fcf: '自由现金流',
  revenueYoY: '营收同比', netIncomeYoY: '净利润同比', epsYoY: 'EPS 同比', revenueCagr3y: '营收三年复合', epsCagr3y: 'EPS 三年复合',
  revenueFy0: '营收 FY0', revenueFy1: '营收 FY1', revenueFy2: '营收 FY2', revenueFy3: '营收 FY3',
  netIncomeFy0: '净利润 FY0', netIncomeFy1: '净利润 FY1', netIncomeFy2: '净利润 FY2', netIncomeFy3: '净利润 FY3',
}

const RATIO = new Set<MvpMetricKey>(['grossMargin', 'opMargin', 'netMargin', 'roe', 'roa', 'debtRatio', 'revenueYoY', 'netIncomeYoY', 'epsYoY', 'revenueCagr3y', 'epsCagr3y'])
const MONEY = new Set<MvpMetricKey>(['revenue', 'grossProfit', 'operatingIncome', 'netIncome', 'ocf', 'capex', 'dividendsPaid', 'buybacks', 'totalAssets', 'totalLiabilities', 'equity', 'cashAndSti', 'totalDebt', 'preferred', 'minority', 'equityPrior', 'totalAssetsPrior', 'publicFloat', 'fcf', 'revenueFy0', 'revenueFy1', 'revenueFy2', 'revenueFy3', 'netIncomeFy0', 'netIncomeFy1', 'netIncomeFy2', 'netIncomeFy3'])
/** 报告币种金额和每股收益：排序、筛选前折成美元。公众流通市值本身已是美元。 */
const REPORT_AMOUNT = new Set<MvpMetricKey>([...MONEY].filter(k => k !== 'publicFloat').concat('epsDilutedFy'))

export type ToUsd = (ccy: string) => number | null

/** 排序和筛选使用的可比值。展示仍用报告币种原值。缺汇率时非美元金额视为不可比。 */
export function compareMetric(row: ScreenerRow, key: MvpMetricKey, toUsd?: ToUsd | null): number | null {
  const value = row.v[key] ?? null
  if (value == null || !REPORT_AMOUNT.has(key) || row.reportCcy === 'USD') return value
  const rate = toUsd?.(row.reportCcy) ?? null
  return rate != null && rate > 0 ? value * rate : null
}

export function expandRows(file: FundamentalsFile): ScreenerRow[] {
  const n = file.rows.id.length
  const out: ScreenerRow[] = []
  for (let i = 0; i < n; i++) {
    const v: ScreenerRow['v'] = {}
    for (const key of Object.keys(file.rows.v) as MvpMetricKey[]) v[key] = file.rows.v[key]?.[i] ?? null
    const sector = file.rows.sector[i] ?? file.sectors.length - 1
    out.push({
      index: i,
      id: file.rows.id[i],
      issuer: file.rows.issuer[i],
      tickers: file.rows.tickers[i] ?? [],
      name: file.rows.name[i],
      exchange: file.rows.exchange[i],
      sector,
      sectorName: file.sectors[sector] ?? '其他与未分类',
      reportCcy: file.rows.reportCcy[i],
      fyEnd: file.rows.fyEnd[i],
      lastForm: file.rows.lastForm[i],
      filed: file.rows.filed[i],
      periodEnd: file.rows.periodEnd[i],
      ttmEnd: file.rows.ttmEnd[i],
      sharesAsOf: file.rows.sharesAsOf[i],
      flags: file.rows.flags[i],
      v,
    })
  }
  return out
}

export function filterRows(rows: ScreenerRow[], query: ScreenerQuery, toUsd?: ToUsd | null): ScreenerRow[] {
  const q = query.q.toLowerCase()
  return rows.filter(row => {
    if (!query.shells && (row.flags & SCREENER_FLAG.SHELL)) return false
    if (query.sector.length && !query.sector.includes(row.sector)) return false
    if (query.unverified === 'only' && !revenueUnverified(row.flags)) return false
    if (query.unverified === 'hide' && revenueUnverified(row.flags)) return false
    if (q && !row.name.toLowerCase().includes(q) && !row.tickers.some(t => t.toLowerCase().includes(q)) && !row.id.toLowerCase().includes(q)) return false
    return query.filters.every(f => matchesFilter(compareMetric(row, f.key, toUsd), f))
  })
}

export function sortRows(rows: ScreenerRow[], sort: string, toUsd?: ToUsd | null): ScreenerRow[] {
  const desc = sort.startsWith('-')
  const key = sort.replace(/^-/, '')
  const copy = [...rows]
  copy.sort((a, b) => {
    const av = key === 'name' ? a.name : key === 'ticker' ? (a.tickers[0] ?? a.id) : compareMetric(a, key as MvpMetricKey, toUsd)
    const bv = key === 'name' ? b.name : key === 'ticker' ? (b.tickers[0] ?? b.id) : compareMetric(b, key as MvpMetricKey, toUsd)
    if (av == null && bv == null) return a.id < b.id ? -1 : 1
    if (av == null) return 1
    if (bv == null) return -1
    if (av === bv) return a.id < b.id ? -1 : 1
    const cmp = av < bv ? -1 : 1
    return desc ? -cmp : cmp
  })
  return copy
}

export function formatMetric(key: MvpMetricKey, value: number | null | undefined, ccy: string): string {
  if (value == null) return '—'
  if (RATIO.has(key)) return `${(value * 100).toFixed(1)}%`
  if (key === 'epsDilutedFy') return `${value.toFixed(2)} ${ccy}`
  if (key === 'sharesOut') return value >= 1e8 ? `${(value / 1e8).toFixed(2)} 亿股` : value.toLocaleString('zh-CN')
  if (MONEY.has(key)) {
    const unit = key === 'publicFloat' ? 'USD' : ccy
    const abs = Math.abs(value)
    if (abs >= 1e8) return `${(value / 1e8).toFixed(2)} 亿 ${unit}`
    if (abs >= 1e4) return `${(value / 1e4).toFixed(1)} 万 ${unit}`
    return `${value.toLocaleString('zh-CN')} ${unit}`
  }
  return String(value)
}

export function missingReason(row: ScreenerRow, key: MvpMetricKey): string {
  if ((row.flags & SCREENER_FLAG.FINANCIAL) && (key === 'ocf' || key === 'capex' || key === 'fcf')) return '金融企业不适用'
  if ((row.flags & SCREENER_FLAG.FY_CHANGE) && (key === 'revenue' || key.endsWith('YoY') || key.includes('Cagr'))) return '财年变更，累计口径暂不可比'
  if (row.v[key] == null && revenueUnverified(row.flags) && key.startsWith('revenue')) return '营收口径待核，该项为空'
  return '未披露或该项算不出'
}
