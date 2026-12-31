import { MVP_METRIC_KEYS, VALUATION_METRIC_KEYS, type MvpMetricKey } from './types'
import { VALUATION_OPEN } from './metrics'

export const PAGE_SIZE = 50
export const DEFAULT_COLS: MvpMetricKey[] = ['revenue', 'netIncome', 'netMargin', 'roe', 'revenueYoY', 'publicFloat', 'fcf']
export const DEFAULT_SORT = '-revenue'

export type FilterOp = 'gt' | 'gte' | 'lt' | 'lte' | 'between'

export interface MetricFilter {
  key: MvpMetricKey
  op: FilterOp
  a: number
  b?: number
}

export interface ScreenerQuery {
  market: 'us'
  filters: MetricFilter[]
  ignored: string[]
  sector: number[]
  sort: string
  cols: MvpMetricKey[]
  q: string
  cmp: string[]
  view: 'table' | 'compare'
  page: number
  stale: boolean
  unverified: 'all' | 'only' | 'hide'
  shells: boolean
}

const MVP = new Set<string>(MVP_METRIC_KEYS)
const VAL = new Set<string>(VALUATION_METRIC_KEYS)

const num = (raw: string): number | null => {
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

export function parseScreenerQuery(params: URLSearchParams): ScreenerQuery {
  const ignored: string[] = []
  const filters: MetricFilter[] = []
  for (const part of (params.get('f') ?? '').split('~').filter(Boolean)) {
    const matched = part.match(/^([A-Za-z][A-Za-z0-9]*)\.(gt|gte|lt|lte|between)\.(.+)$/)
    if (!matched) continue
    const [, key, op, value] = matched
    if (VAL.has(key) && !VALUATION_OPEN) { ignored.push(key); continue }
    if (!MVP.has(key)) continue
    if (op === 'between') {
      const [aRaw, bRaw] = value.split('_')
      const a = num(aRaw), b = num(bRaw)
      if (a == null || b == null) continue
      filters.push({ key: key as MvpMetricKey, op: 'between', a: Math.min(a, b), b: Math.max(a, b) })
    } else {
      const a = num(value)
      if (a == null) continue
      filters.push({ key: key as MvpMetricKey, op: op as FilterOp, a })
    }
  }
  const sortRaw = params.get('sort') || DEFAULT_SORT
  const sortKey = sortRaw.replace(/^-/, '')
  const sortOk = sortKey === 'name' || sortKey === 'ticker' || (MVP.has(sortKey) || (VALUATION_OPEN && VAL.has(sortKey)))
  if (!sortOk && VAL.has(sortKey)) ignored.push(sortKey)
  const cols = (params.get('cols') ?? '').split(',').filter((k): k is MvpMetricKey => MVP.has(k))
  const page = Math.max(1, Math.floor(Number(params.get('page') || '1')) || 1)
  const unverified = params.get('u')
  return {
    market: 'us',
    filters,
    ignored: [...new Set(ignored)],
    sector: (params.get('sector') ?? '').split(',').filter(Boolean).map(s => Number(s)).filter(n => Number.isInteger(n) && n >= 0),
    sort: sortOk ? sortRaw : DEFAULT_SORT,
    cols: cols.length ? cols : DEFAULT_COLS,
    q: (params.get('q') ?? '').trim(),
    cmp: (params.get('cmp') ?? '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 5),
    view: params.get('view') === 'compare' ? 'compare' : 'table',
    page,
    stale: params.get('stale') === '1',
    unverified: unverified === 'only' || unverified === 'hide' ? unverified : 'all',
    shells: params.get('shell') === '1',
  }
}

export function writeScreenerQuery(query: ScreenerQuery): URLSearchParams {
  const params = new URLSearchParams()
  if (query.market !== 'us') params.set('m', query.market)
  if (query.filters.length) {
    params.set('f', query.filters.map(f => f.op === 'between' ? `${f.key}.between.${f.a}_${f.b}` : `${f.key}.${f.op}.${f.a}`).join('~'))
  }
  if (query.sector.length) params.set('sector', query.sector.join(','))
  if (query.sort !== DEFAULT_SORT) params.set('sort', query.sort)
  if (query.cols.join(',') !== DEFAULT_COLS.join(',')) params.set('cols', query.cols.join(','))
  if (query.q) params.set('q', query.q)
  if (query.cmp.length) params.set('cmp', query.cmp.join(','))
  if (query.view !== 'table') params.set('view', query.view)
  if (query.page > 1) params.set('page', String(query.page))
  if (query.stale) params.set('stale', '1')
  if (query.unverified !== 'all') params.set('u', query.unverified)
  if (query.shells) params.set('shell', '1')
  return params
}

export function matchesFilter(value: number | null, filter: MetricFilter): boolean {
  if (value == null) return false
  if (filter.op === 'gt') return value > filter.a
  if (filter.op === 'gte') return value >= filter.a
  if (filter.op === 'lt') return value < filter.a
  if (filter.op === 'lte') return value <= filter.a
  return value >= filter.a && value <= (filter.b ?? filter.a)
}
