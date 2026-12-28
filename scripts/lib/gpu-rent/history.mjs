// 汇总：合并最新快照、失败沿用旧 series、history 按日去重追加、并入 index 手工点与 AWS 回补。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeSeries, seriesId, utcDay } from './common.mjs'

const INDUSTRY = fileURLToPath(new URL('../../../src/features/ai-token-economics/industry.json', import.meta.url))
const AWS_HISTORY = fileURLToPath(new URL('../../../data-raw/gpu-rent/aws-history.json', import.meta.url))
const BACKFILL_DIR = fileURLToPath(new URL('../../../data-raw/gpu-rent/backfill', import.meta.url))

/** index 手工点：metric → { model, variant, pricingModel, label } */
export const INDEX_METRICS = {
  // SemiAnalysis H100 综合指数改由实时源 sources/semianalysis.mjs 拿每日全量（id semianalysis:H100:-:composite:-）；
  // industry.json 里的旧手工点和接口现值对不上（如 2023-10 手工 6.62、接口 8.75），不再并入 GPU 租价。
  'Silicon Data H100 neocloud SDH100RT': {
    model: 'H100', variant: null, pricingModel: 'silicon_neocloud',
    label: 'Silicon Data H100 新兴云指数',
  },
  'Silicon Data B200 SDB200RT': {
    model: 'B200', variant: null, pricingModel: 'silicon',
    label: 'Silicon Data B200 指数',
  },
  'Ornn H100 SXM 现货': {
    model: 'H100', variant: null, pricingModel: 'ornn',
    label: 'Ornn H100',
  },
  'Ornn B200 / 第三方': {
    model: 'B200', variant: null, pricingModel: 'ornn',
    label: 'Ornn B200',
  },
  'SemiAnalysis B200 按需': {
    model: 'B200', variant: null, pricingModel: 'semianalysis_ondemand',
    label: 'SemiAnalysis B200 按需',
  },
}

export function readJsonSafe(path, fallback) {
  try {
    if (!existsSync(path)) return fallback
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return fallback
  }
}

/** 从 industry.json 抽出 GPU 租价手工点 → Series[]（每点一条，observedAt=date） */
export function loadIndexSeries(industryPath = INDUSTRY, { now = new Date() } = {}) {
  const doc = readJsonSafe(industryPath, { points: [] })
  const points = Array.isArray(doc?.points) ? doc.points : []
  const out = []
  for (const p of points) {
    if (p?.entity !== 'GPU 租价') continue
    const meta = INDEX_METRICS[p.metric]
    if (!meta || !Number.isFinite(p.value)) continue
    const date = String(p.date || '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    out.push(makeSeries({
      source: 'index',
      model: meta.model,
      variant: meta.variant,
      kind: 'index',
      pricingModel: meta.pricingModel,
      region: null,
      unit: 'gpu_hour',
      acceleratorCount: 1,
      sourcePrice: p.value,
      sourceUnit: 'gpu_hour',
      value: p.value,
      p10: null,
      p90: null,
      n: null,
      label: meta.label,
      sourceUrl: p.url ?? null,
      observedAt: `${date}T00:00:00.000Z`,
    }))
  }
  // 同 id 多日期：latest 只留最新一点
  const latest = new Map()
  for (const s of out) {
    const prev = latest.get(s.id)
    if (!prev || s.observedAt > prev.observedAt) latest.set(s.id, s)
  }
  return { allPoints: out, latest: [...latest.values()], asOfHint: utcDay(now) }
}

/** AWS 回补 [[date, seriesId, value]] → history rows */
export function loadAwsHistoryRows(path = AWS_HISTORY) {
  const raw = readJsonSafe(path, [])
  if (!Array.isArray(raw)) return []
  return raw
    .filter((r) => Array.isArray(r) && r.length >= 3)
    .map(([date, id, value]) => [String(date).slice(0, 10), String(id), Number(value), null])
    .filter(([, , value]) => Number.isFinite(value))
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const BACKFILL_KINDS = new Set(['market', 'neocloud', 'hyperscaler', 'tpu', 'index'])

/**
 * 历史回补：读 data-raw/gpu-rent/backfill/*.json，每个文件
 * { schemaVersion: 1, method, series: { [id]: meta }, rows: [[date, id, value, n|null]], snapshots?: [...] }。
 * 只收 series 里声明过的 id；meta 缺字段、日期或价格不合法的行丢弃。live 同日同 id 优先（appendHistory 后写）。
 */
export function loadBackfill(dir = BACKFILL_DIR) {
  const series = {}
  const rows = []
  const files = []
  let names = []
  try { names = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')).sort() : [] } catch { names = [] }
  for (const name of names) {
    const doc = readJsonSafe(join(dir, name), null)
    if (!doc || typeof doc !== 'object' || !doc.series || !Array.isArray(doc.rows)) continue
    const declared = new Set()
    for (const [id, meta] of Object.entries(doc.series)) {
      if (!meta?.source || !meta.model || !meta.pricingModel || !BACKFILL_KINDS.has(meta.kind) || !meta.label) continue
      if (!['gpu_hour', 'chip_hour'].includes(meta.unit)) continue
      series[id] = seriesMeta(meta)
      declared.add(id)
    }
    let kept = 0
    for (const r of doc.rows) {
      if (!Array.isArray(r) || r.length < 3) continue
      const [date, id, value, n] = r
      const day = String(date).slice(0, 10)
      const v = Number(value)
      if (!DAY_RE.test(day) || !declared.has(String(id)) || !Number.isFinite(v) || v <= 0) continue
      rows.push([day, String(id), v, Number.isFinite(n) ? n : null])
      kept++
    }
    files.push({ name, series: declared.size, rows: kept })
  }
  return { series, rows, files }
}

/**
 * 合并本轮采集与上一份 latest：
 * - 成功源：用新 series 替换该 source 旧点
 * - 失败源：status→stale，series 沿用旧的该 source 点
 * - index 始终用手工 latest
 */
export function mergeLatest({ previous, results, indexLatest, now = new Date() }) {
  const prevSeries = Array.isArray(previous?.series) ? previous.series : []
  const prevSources = previous?.sources && typeof previous.sources === 'object' ? previous.sources : {}

  const bySource = new Map()
  for (const s of prevSeries) {
    if (!s?.source || s.source === 'index') continue
    if (!bySource.has(s.source)) bySource.set(s.source, [])
    bySource.get(s.source).push(s)
  }

  const sources = {}
  const series = []

  for (const { source, result, skipped } of results) {
    const meta = {
      label: source.label,
      kind: source.kind,
      url: source.url,
      fetchedAt: result?.fetchedAt ?? prevSources[source.id]?.fetchedAt ?? null,
      sourceAsOf: result?.sourceAsOf ?? prevSources[source.id]?.sourceAsOf ?? null,
      note: result?.note ?? null,
    }

    if (skipped) {
      sources[source.id] = {
        ...meta,
        status: prevSources[source.id]?.status ?? 'ok',
        note: result?.note ?? `距上次未满 ${source.cadenceHours}h，跳过`,
        fetchedAt: prevSources[source.id]?.fetchedAt ?? meta.fetchedAt,
        sourceAsOf: prevSources[source.id]?.sourceAsOf ?? meta.sourceAsOf,
      }
      series.push(...(bySource.get(source.id) ?? []))
      continue
    }

    if (result?.status === 'ok' && result.series?.length) {
      sources[source.id] = { ...meta, status: 'ok', note: result.note }
      series.push(...result.series)
    } else {
      const old = bySource.get(source.id) ?? []
      sources[source.id] = {
        ...meta,
        status: old.length ? 'stale' : 'error',
        note: result?.note ?? '采集失败',
        fetchedAt: old.length ? (prevSources[source.id]?.fetchedAt ?? meta.fetchedAt) : meta.fetchedAt,
        sourceAsOf: old.length ? (prevSources[source.id]?.sourceAsOf ?? meta.sourceAsOf) : meta.sourceAsOf,
      }
      series.push(...old)
    }
  }

  // 未在本轮 results 里出现、但旧文件有的源：保留
  for (const [id, rows] of bySource) {
    if (sources[id]) continue
    sources[id] = prevSources[id] ?? { label: id, kind: null, url: null, status: 'stale', fetchedAt: null, sourceAsOf: null, note: '本轮未调度' }
    series.push(...rows)
  }

  for (const s of indexLatest ?? []) series.push(s)
  sources.index = {
    label: '站内手工指数',
    kind: 'index',
    url: 'src/features/ai-token-economics/industry.json',
    status: 'ok',
    fetchedAt: new Date(now).toISOString(),
    sourceAsOf: null,
    note: 'SemiAnalysis / Silicon Data / Ornn 手工点',
  }

  const asOf = utcDay(now)
  return {
    schemaVersion: 1,
    asOf,
    generatedAt: new Date(now).toISOString(),
    sources,
    series: series.sort((a, b) => a.id.localeCompare(b.id)),
  }
}

/** series 元数据（不含价格） */
export function seriesMeta(s) {
  return {
    source: s.source,
    model: s.model,
    variant: s.variant ?? null,
    kind: s.kind,
    pricingModel: s.pricingModel,
    region: s.region ?? null,
    unit: s.unit,
    label: s.label,
    sourceUrl: s.sourceUrl ?? null,
  }
}

/**
 * 本轮真正采到的 live 点：仅非 skip 且 status=ok 的 series。
 * 失败/cadence 沿用旧点只进 latest，不得进 history。
 */
export function liveSeriesForHistory(results = []) {
  const out = []
  for (const { result, skipped } of results) {
    if (skipped || result?.status !== 'ok' || !Array.isArray(result.series)) continue
    for (const s of result.series) out.push(s)
  }
  return out
}

/**
 * 追加 history：同日同 id 只留最后一次；不删旧行。
 * liveSeries：本轮新观测（失败/cadence 沿用点勿传入；含 index 全量历史点应另行喂 rows）
 * indexAllPoints：每个手工观测都写成一行（date 用原日期）
 */
export function appendHistory(previous, { liveSeries = [], indexAllPoints = [], awsRows = [], backfill = null, now = new Date() } = {}) {
  const prev = previous && typeof previous === 'object' ? previous : { schemaVersion: 1, series: {}, rows: [] }
  const meta = { ...(prev.series && typeof prev.series === 'object' ? prev.series : {}) }
  const rowMap = new Map() // `${date}|${id}` → row

  const push = (date, id, value, n) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !id || !Number.isFinite(value)) return
    rowMap.set(`${date}|${id}`, [date, id, value, n == null ? null : n])
  }

  for (const r of Array.isArray(prev.rows) ? prev.rows : []) {
    if (!Array.isArray(r) || r.length < 3) continue
    push(String(r[0]).slice(0, 10), String(r[1]), Number(r[2]), r[3] ?? null)
  }
  for (const r of awsRows) push(r[0], r[1], r[2], r[3])
  if (backfill) {
    for (const [id, m] of Object.entries(backfill.series ?? {})) meta[id] = m
    for (const r of backfill.rows ?? []) push(r[0], r[1], r[2], r[3])
  }

  const day = utcDay(now)
  for (const s of liveSeries) {
    if (!s?.id || !Number.isFinite(s.value)) continue
    meta[s.id] = seriesMeta(s)
    // index 点不在这里按「今天」写入；走 indexAllPoints
    if (s.source === 'index') continue
    const observedDay = /^\d{4}-\d{2}-\d{2}/.test(String(s.observedAt ?? ''))
      ? String(s.observedAt).slice(0, 10)
      : null
    // 指数类实时源（SemiAnalysis）的最新值有自己的发布日，按发布日落点，不冒充今天
    if (s.kind === 'index') {
      if (observedDay) push(observedDay, s.id, s.value, s.n ?? null)
      continue
    }
    // 旧观测（失败/cadence 沿用）不得写成今天；无 observedAt 的视为本轮新点
    if (observedDay && observedDay !== day) continue
    push(day, s.id, s.value, s.n ?? null)
  }
  for (const s of indexAllPoints) {
    if (!s?.id || !Number.isFinite(s.value)) continue
    meta[s.id] = seriesMeta(s)
    const date = String(s.observedAt || '').slice(0, 10)
    push(date, s.id, s.value, null)
  }

  // 回补覆盖的日期范围写进 meta.archive，前端据此把月度存档点连成线、和每日抓取分开说明
  if (backfill) {
    const range = new Map()
    for (const [date, id] of backfill.rows ?? []) {
      const r = range.get(id) ?? { from: date, until: date, points: 0 }
      if (date < r.from) r.from = date
      if (date > r.until) r.until = date
      r.points++
      range.set(id, r)
    }
    for (const [id, r] of range) if (meta[id]) meta[id] = { ...meta[id], archive: r }
  }

  const rows = [...rowMap.values()].sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
  return { schemaVersion: 1, series: meta, rows }
}

/** 是否因 cadence 跳过：上次 fetchedAt 距今不足 cadenceHours */
export function shouldSkip(source, prevSourceMeta, { now = new Date(), force = false } = {}) {
  if (force) return false
  const fetchedAt = prevSourceMeta?.fetchedAt
  if (!fetchedAt) return false
  const t = Date.parse(fetchedAt)
  if (!Number.isFinite(t)) return false
  const hours = (Number(source.cadenceHours) || 24)
  return (now.getTime() - t) < hours * 3600 * 1000
}

export { seriesId, INDUSTRY, AWS_HISTORY, BACKFILL_DIR }
