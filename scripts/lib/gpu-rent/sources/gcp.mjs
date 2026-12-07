const PAGE_URL = 'https://cloud.google.com/products/compute/pricing/accelerator-optimized?hl=en'
const USER_AGENT = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

export const SOURCE = {
  id: 'gcp',
  label: 'Google Cloud GPU',
  kind: 'hyperscaler',
  url: PAGE_URL,
  cadenceHours: 24,
}

const TARGETS = [
  { machine: 'a3-highgpu-8g', model: 'H100', variant: 'SXM', gpu: 'Nvidia H100', name: 'A3 High' },
  { machine: 'a3-ultragpu-8g', model: 'H200', variant: 'SXM', gpu: 'Nvidia H200', name: 'A3 Ultra' },
  { machine: 'a4-highgpu-8g', model: 'B200', variant: null, gpu: 'Nvidia B200', name: 'A4 High' },
]
const PRICE_COLUMNS = [
  { key: 'on_demand', pattern: /^Price \(USD\)/, label: '按需' },
  { key: 'spot', pattern: /^Current Spot pricing \(USD\)/, label: 'Spot' },
  { key: 'dws_flex_start', pattern: /^DWS Flex-start price \(USD\)/, label: 'DWS Flex-start' },
  { key: 'dws_calendar', pattern: /^DWS Calendar Mode price \(USD\)/, label: 'DWS Calendar' },
]

const round4 = value => Math.round((value + Number.EPSILON) * 10000) / 10000
const isoTime = now => new Date(now ?? Date.now()).toISOString()
const normalize = value => value.replace(/\s+/g, ' ').trim()
const decode = value => value
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))

function tables(html) {
  return [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(table =>
    [...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row =>
      [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(cell => normalize(decode(cell[1])))))
}

function price(value) {
  if (value === 'N/A') return null
  const match = value.match(/^\$(\d+(?:\.\d+)?)\s*\/\s*1 hour$/)
  if (!match || Number(match[1]) <= 0) throw new Error(`Unexpected GCP price or unit: ${value}`)
  return Number(match[1])
}

export function parse(raw, { now } = {}) {
  if (typeof raw !== 'string') throw new Error('GCP GPU response must be HTML')
  const candidates = tables(raw).filter(rows => {
    const header = rows[0] ?? []
    return header[0] === 'Machine type' && header[1] === 'GPU' && header[2] === 'Components' &&
      PRICE_COLUMNS.every(column => header.some(cell => column.pattern.test(cell))) &&
      TARGETS.some(target => rows.slice(1).some(row => row[0] === target.machine))
  })
  if (candidates.length !== 1) throw new Error(`GCP GPU target table: expected 1, got ${candidates.length}`)
  const rows = candidates[0]
  const header = rows[0]
  const columns = Object.fromEntries(PRICE_COLUMNS.map(column => {
    const index = header.findIndex(cell => column.pattern.test(cell))
    return [column.key, index]
  }))
  if (header.length !== 9 || new Set(Object.values(columns)).size !== PRICE_COLUMNS.length) {
    throw new Error('GCP GPU pricing columns changed')
  }
  const observedAt = isoTime(now)
  const series = []
  for (const target of TARGETS) {
    const matches = rows.slice(1).filter(row => row[0] === target.machine)
    if (matches.length !== 1) throw new Error(`GCP ${target.machine}: expected 1 row, got ${matches.length}`)
    const row = matches[0]
    if (row.length !== header.length || row[1] !== target.gpu || !/^GPUs:\s*8\b/.test(row[2])) {
      throw new Error(`GCP ${target.machine}: GPU or accelerator count changed`)
    }
    for (const column of PRICE_COLUMNS) {
      const sourcePrice = price(row[columns[column.key]])
      if (sourcePrice === null) continue
      series.push({
        id: `gcp:${target.model}:${target.variant ?? '-'}:${column.key}:us-central1`,
        source: SOURCE.id,
        model: target.model,
        variant: target.variant,
        kind: SOURCE.kind,
        pricingModel: column.key,
        region: 'us-central1',
        unit: 'gpu_hour',
        acceleratorCount: 8,
        sourcePrice,
        sourceUnit: 'instance_hour',
        value: round4(sourcePrice / 8),
        p10: null,
        p90: null,
        n: null,
        label: `GCP ${target.name}（8 卡 ${target.model}）${column.label}`,
        sourceUrl: PAGE_URL,
        observedAt,
      })
    }
  }
  if (series.length !== 11) throw new Error(`GCP GPU expected 11 priced series, got ${series.length}`)
  return { series, sourceAsOf: null }
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now } = {}) {
  const fetchedAt = isoTime(now)
  try {
    const response = await fetchImpl(PAGE_URL, {
      headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
      signal: AbortSignal.timeout(120000),
    })
    if (!response.ok) throw new Error(`GCP GPU HTTP ${response.status}`)
    const raw = await response.text()
    const result = parse(raw, { now: fetchedAt })
    return { status: 'ok', fetchedAt, ...result }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error.message, series: [] }
  }
}
