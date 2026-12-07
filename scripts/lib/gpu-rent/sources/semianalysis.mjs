// SemiAnalysis GPU Rental Index 公开接口：H100 / B200 / A100 每日「现货—合约综合」指数（2023 年起），
// 以及 H100 一年合约 25%–75% 区间（按期）。collect 一次拿全量：最新值进 latest，全部日线经 historyRows 并入 history。
import { fetchWithTimeout, isoNow, makeSeries, round4, uaHeaders } from '../common.mjs'

export const SOURCE = {
  id: 'semianalysis',
  label: 'SemiAnalysis GPU 指数',
  kind: 'index',
  url: 'https://gpu-index.semianalysis.com/api/public-data',
  cadenceHours: 12,
}

const PAGE = 'https://gpu-index.semianalysis.com/'
const MODELS = [['h100', 'H100'], ['b200', 'B200'], ['a100', 'A100']]

/** 'Mon, 07 Dec 2026 00:00:00 GMT' → '2026-12-07'；解析不了返回 null */
export function apiDay(value) {
  const t = Date.parse(String(value ?? ''))
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null
}

const meta = (model, pricingModel, label) => ({
  source: SOURCE.id, model, variant: null, kind: 'index', pricingModel, region: null,
  unit: 'gpu_hour', acceleratorCount: 1, sourceUnit: 'gpu_hour', label, sourceUrl: PAGE,
})

/**
 * 纯解析：返回 { series（每条线最新一点）, historyRows（[date, id, value, null]） }。
 * 结构不认识（没有 index 数组、目标字段一个都没有）→ 抛错，由 collect 记 error。
 */
export function parse(raw) {
  const index = Array.isArray(raw?.index) ? raw.index : null
  if (!index?.length) throw new Error('SemiAnalysis 接口没有 index 数组')
  const series = []
  const historyRows = []
  for (const [field, model] of MODELS) {
    const m = meta(model, 'composite', `SemiAnalysis ${model} 现货与合约综合指数`)
    const id = makeSeries({ ...m, sourcePrice: 0, value: 0, observedAt: null }).id
    let last = null
    for (const row of index) {
      const day = apiDay(row?.date)
      const v = Number(row?.[field])
      if (!day || row?.[field] == null || !Number.isFinite(v) || v <= 0) continue
      historyRows.push([day, id, round4(v), null])
      if (!last || day > last.day) last = { day, v }
    }
    if (last) series.push(makeSeries({ ...m, sourcePrice: last.v, value: last.v, observedAt: `${last.day}T00:00:00.000Z` }))
  }
  if (!series.length) throw new Error('SemiAnalysis 接口里 h100/b200/a100 都没有读数')

  // 一年合约：p25–p75 区间取中点，区间放 p10/p90 字段（前端只当区间用）；按期起始日落点
  for (const sku of Array.isArray(raw?.contract) ? raw.contract : []) {
    const model = String(sku?.sku ?? '').toUpperCase()
    if (!['H100', 'H200', 'B200', 'A100'].includes(model) || !Array.isArray(sku?.data)) continue
    const m = meta(model, 'contract_1y', `SemiAnalysis ${model} 一年合约价（25%–75% 区间中点）`)
    let last = null
    for (const period of sku.data) {
      const range = period?.['1y']
      const day = apiDay(period?.period_start)
      if (!day || !Array.isArray(range) || range.length !== 2) continue
      const [lo, hi] = range.map(Number)
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo <= 0 || hi < lo) continue
      const mid = (lo + hi) / 2
      const s = makeSeries({ ...m, sourcePrice: mid, value: mid, p10: lo, p90: hi, observedAt: `${day}T00:00:00.000Z` })
      historyRows.push([day, s.id, s.value, null])
      if (!last || day > last.observedAt) last = s
    }
    if (last) series.push(last)
  }
  return { series: series.sort((a, b) => a.id.localeCompare(b.id)), historyRows }
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const fetchedAt = isoNow(now)
  try {
    const res = await fetchWithTimeout(SOURCE.url, { fetch: fetchImpl, timeoutMs: 30_000, headers: { ...uaHeaders(), Accept: 'application/json' } })
    if (!res.ok) throw new Error(`HTTP ${res.status} ${SOURCE.url}`)
    const { series, historyRows } = parse(await res.json())
    const asOf = series.filter((s) => s.pricingModel === 'composite').map((s) => s.observedAt.slice(0, 10)).sort().at(-1) ?? null
    return { status: 'ok', fetchedAt, sourceAsOf: asOf, note: null, series, historyRows }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error?.message ?? String(error), series: [] }
  }
}
