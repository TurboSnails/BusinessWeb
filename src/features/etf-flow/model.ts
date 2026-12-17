/** 页面用的资金点：flow_* 为亿元（asEtfFlow 已按文件口径换算） */
export interface FlowPoint {
  date: string
  flow_all: number | null
  flow_broad: number | null
  index: number | null
}

/** 窗口内有效日合计；缺一日则 cum 为 null（与顶部近 60 记录日 KPI 同口径，避免把缺数当 0） */
export function windowFlowSum(rows: FlowPoint[], key: 'flow_all' | 'flow_broad') {
  const values = rows.map(row => row[key]).filter((v): v is number => v !== null && Number.isFinite(v))
  return {
    cum: values.length === rows.length && rows.length > 0
      ? Number(values.reduce((sum, v) => sum + v, 0).toFixed(2))
      : null,
    covered: values.length,
    days: rows.length,
  }
}

export function kpiOf(series: FlowPoint[], key: 'flow_all' | 'flow_broad') {
  const window = series.slice(-60)
  const { cum, covered } = windowFlowSum(window, key)
  return {
    yesterday: window.at(-1)?.[key] ?? null,
    cum60: covered === 60 ? cum : null,
    covered,
  }
}

export interface EtfFlowData {
  series: FlowPoint[]
  kpi: Record<'all' | 'broad', ReturnType<typeof kpiOf>>
  note: string
  updated: string
  sample?: boolean
}

const finite = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null

/**
 * etf-flow.json → 页面数据（金额统一为亿元，先累计再四舍五入）。文件自外壳 schemaVersion 2（2026-12-01，TODO 3.6）起存元原值，
 * 旧文件存亿元。这里不引入外壳模块（scripts/lib/etf-flow.mjs 复用本文件的 kpiOf，采集工作流不装 zod）。
 */
export function asEtfFlow(body: unknown): EtfFlowData | null {
  if (!body || typeof body !== 'object' || !('series' in body) || !Array.isArray(body.series)) return null
  const yuan = 'schemaVersion' in body && typeof body.schemaVersion === 'number' && body.schemaVersion >= 2
  const yi = (v: unknown): number | null => {
    const n = finite(v)
    return n === null || !yuan ? n : n / 1e8
  }
  const series: FlowPoint[] = []
  for (const row of body.series) {
    if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return null
    if (series.length && series[series.length - 1].date >= row.date) return null
    series.push({ date: row.date, flow_all: yi(row.flow_all), flow_broad: yi(row.flow_broad), index: finite(row.index) })
  }
  return {
    series,
    kpi: { all: kpiOf(series, 'flow_all'), broad: kpiOf(series, 'flow_broad') },
    note: 'note' in body && typeof body.note === 'string' ? body.note : '',
    updated: 'updated' in body && typeof body.updated === 'string' ? body.updated : '',
    sample: 'sample' in body && body.sample === true,
  }
}

export const fmtYi = (v: number | null): string => v == null ? '暂无数据' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`
