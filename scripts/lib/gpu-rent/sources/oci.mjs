const API_URL = 'https://apexapps.oracle.com/pls/apex/cetools/api/v1/products?currencyCode=USD'
const USER_AGENT = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

export const SOURCE = {
  id: 'oci',
  label: 'Oracle Cloud Infrastructure',
  kind: 'hyperscaler',
  url: API_URL,
  cadenceHours: 24,
}

const TARGETS = [
  { partNumber: 'B98415', model: 'H100', displayName: 'Oracle Cloud Infrastructure - Compute - GPU - H100' },
  { partNumber: 'B110519', model: 'H200', displayName: 'OCI - Compute - GPU - H200' },
  { partNumber: 'B110978', model: 'B200', displayName: 'OCI - Compute - GPU - B200' },
  { partNumber: 'B112237', model: 'B300', displayName: 'Oracle Cloud Infrastructure - Compute - GPU - B300' },
  { partNumber: 'B110979', model: 'GB200', displayName: 'OCI - Compute - GPU - GB200' },
  { partNumber: 'B112140', model: 'GB300', displayName: 'OCI - Compute - GPU - GB300' },
]

const round4 = value => Math.round((value + Number.EPSILON) * 10000) / 10000
const isoTime = now => new Date(now ?? Date.now()).toISOString()

export function parse(raw, { now } = {}) {
  if (!raw || !Array.isArray(raw.items)) throw new Error('OCI response is missing items')
  const observedAt = isoTime(now)
  const series = TARGETS.map(target => {
    const matches = raw.items.filter(item => {
      if (item.partNumber !== target.partNumber || item.displayName !== target.displayName) return false
      if (item.metricName !== 'GPU Per Hour') return false
      if (/NVIDIA AI Enterprise|Cloud@Customer|VMware/i.test(`${item.displayName} ${item.serviceCategory ?? ''}`)) return false
      return item.currencyCodeLocalizations?.some(localization =>
        localization.currencyCode === 'USD' && localization.prices?.some(price => price.model === 'PAY_AS_YOU_GO'))
    })
    if (matches.length !== 1) throw new Error(`OCI ${target.partNumber}: expected 1 product, got ${matches.length}`)
    const prices = matches[0].currencyCodeLocalizations
      .filter(localization => localization.currencyCode === 'USD')
      .flatMap(localization => localization.prices)
      .filter(price => price.model === 'PAY_AS_YOU_GO')
    if (prices.length !== 1 || !Number.isFinite(Number(prices[0].value)) || Number(prices[0].value) <= 0) {
      throw new Error(`OCI ${target.partNumber}: expected one positive USD PAY_AS_YOU_GO price`)
    }
    const sourcePrice = Number(prices[0].value)
    return {
      id: `oci:${target.model}:-:on_demand:-`,
      source: SOURCE.id,
      model: target.model,
      variant: null,
      kind: SOURCE.kind,
      pricingModel: 'on_demand',
      region: null,
      unit: 'gpu_hour',
      acceleratorCount: 1,
      sourcePrice,
      sourceUnit: 'gpu_hour',
      value: round4(sourcePrice),
      p10: null,
      p90: null,
      n: null,
      label: `OCI ${target.model} 按需`,
      sourceUrl: API_URL,
      observedAt,
    }
  })
  return { series, sourceAsOf: raw.lastUpdated ?? null }
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now } = {}) {
  const fetchedAt = isoTime(now)
  try {
    const response = await fetchImpl(API_URL, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok) throw new Error(`OCI HTTP ${response.status}`)
    const raw = await response.json()
    const result = parse(raw, { now: fetchedAt })
    return { status: 'ok', fetchedAt, ...result }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error.message, series: [] }
  }
}
