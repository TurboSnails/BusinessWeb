const PAGE_URL = 'https://cloud.google.com/tpu/pricing?hl=en'
const USER_AGENT = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

export const SOURCE = {
  id: 'gcp-tpu',
  label: 'Google Cloud TPU',
  kind: 'tpu',
  url: PAGE_URL,
  cadenceHours: 24,
}

const TARGETS = [
  { sourceName: 'TPU v5e', model: 'TPU_v5e', region: 'us-central1', name: 'TPU v5e' },
  { sourceName: 'TPU v5p', model: 'TPU_v5p', region: 'us-east5', name: 'TPU v5p' },
  { sourceName: 'Trillium', model: 'TPU_v6e', region: 'us-east5', name: 'TPU v6e Trillium' },
  { sourceName: 'Ironwood', model: 'TPU_v7', region: 'us-central1', name: 'TPU v7 Ironwood' },
]
// Official page renamed the first column from "Cloud TPU Version" to "TPU Version"
// (observed 2026-12); keep both exact labels so old fixtures and live HTML parse.
const VERSION_HEADERS = new Set([
  'Cloud TPU Version (per chip-hour)',
  'TPU Version (per chip-hour)',
])
const EXPECTED_HEADER_TAIL = [
  'Region',
  'Location',
  'On Demand (USD) (per hour or per month)',
  'DWS Flex-start price (USD)',
  'DWS Calendar Mode price (USD)',
  '1-year Commitment (USD) (per hour or per month)',
  '3-year Commitment (USD) (per hour or per month)',
]
const EXPECTED_COLUMN_COUNT = 1 + EXPECTED_HEADER_TAIL.length

function isTargetHeader(row) {
  return row?.length === EXPECTED_COLUMN_COUNT
    && VERSION_HEADERS.has(row[0])
    && EXPECTED_HEADER_TAIL.every((cell, index) => row[index + 1] === cell)
}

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
      [...row[1].matchAll(/<t[hd]\b([^>]*)>([\s\S]*?)<\/t[hd]>/gi)].map(cell => ({
        text: normalize(decode(cell[2])),
        rowspan: Number(cell[1].match(/rowspan=["']?(\d+)/i)?.[1] ?? 1),
      }))))
}

function expandRowspans(rows) {
  let active = new Map()
  return rows.map(cells => {
    const output = []
    const occupied = new Map()
    for (const [column, cell] of active) {
      output[column] = cell.text
      occupied.set(column, true)
    }
    const next = new Map()
    for (const [column, cell] of active) {
      if (cell.remaining > 1) next.set(column, { text: cell.text, remaining: cell.remaining - 1 })
    }
    let column = 0
    for (const cell of cells) {
      while (occupied.has(column)) column += 1
      output[column] = cell.text
      occupied.set(column, true)
      if (cell.rowspan > 1) next.set(column, { text: cell.text, remaining: cell.rowspan - 1 })
      column += 1
    }
    active = next
    return output.map(cell => cell ?? '')
  })
}

function price(value) {
  const match = value.match(/^\$(\d+(?:\.\d+)?)(?:\s*\/\s*1 hour)?$/)
  if (!match || Number(match[1]) <= 0) throw new Error(`Unexpected GCP TPU price or unit: ${value}`)
  return Number(match[1])
}

export function parse(raw, { now } = {}) {
  if (typeof raw !== 'string') throw new Error('GCP TPU response must be HTML')
  const candidates = tables(raw).map(expandRowspans).filter(rows => isTargetHeader(rows[0]))
  if (candidates.length !== 1) throw new Error(`GCP TPU target table: expected 1, got ${candidates.length}`)
  const rows = candidates[0]
  const observedAt = isoTime(now)
  const series = TARGETS.map(target => {
    const matches = rows.slice(1).filter(row => row[0] === target.sourceName && row[1] === target.region)
    if (matches.length !== 1) throw new Error(`GCP ${target.sourceName} ${target.region}: expected 1 row, got ${matches.length}`)
    const row = matches[0]
    if (row.length !== EXPECTED_COLUMN_COUNT) throw new Error(`GCP ${target.sourceName}: column count changed`)
    const sourcePrice = price(row[3])
    return {
      id: `gcp-tpu:${target.model}:-:on_demand:${target.region}`,
      source: SOURCE.id,
      model: target.model,
      variant: null,
      kind: SOURCE.kind,
      pricingModel: 'on_demand',
      region: target.region,
      unit: 'chip_hour',
      acceleratorCount: 1,
      sourcePrice,
      sourceUnit: 'chip_hour',
      value: round4(sourcePrice),
      p10: null,
      p90: null,
      n: null,
      label: `GCP ${target.name} 按需`,
      sourceUrl: PAGE_URL,
      observedAt,
    }
  })
  return { series, sourceAsOf: null }
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now } = {}) {
  const fetchedAt = isoTime(now)
  try {
    const response = await fetchImpl(PAGE_URL, {
      headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
      signal: AbortSignal.timeout(120000),
    })
    if (!response.ok) throw new Error(`GCP TPU HTTP ${response.status}`)
    const raw = await response.text()
    const result = parse(raw, { now: fetchedAt })
    return { status: 'ok', fetchedAt, ...result }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error.message, series: [] }
  }
}
