const API_URL = 'https://prices.azure.com/api/retail/prices'
const USER_AGENT = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

export const SOURCE = {
  id: 'azure',
  label: 'Microsoft Azure',
  kind: 'hyperscaler',
  url: API_URL,
  cadenceHours: 24,
}

const TARGETS = [
  { armSkuName: 'Standard_ND96isr_H100_v5', model: 'H100', variant: 'SXM', count: 8, region: 'eastus', name: 'ND H100 v5' },
  { armSkuName: 'Standard_ND96isr_H200_v5', model: 'H200', variant: 'SXM', count: 8, region: 'eastus2', name: 'ND H200 v5' },
  { armSkuName: 'Standard_ND128isr_NDR_GB200_v6', model: 'GB200', variant: null, count: 4, region: 'eastus', name: 'ND GB200 v6' },
]

const round4 = value => Math.round((value + Number.EPSILON) * 10000) / 10000
const isoTime = now => new Date(now ?? Date.now()).toISOString()

function targetUrl(target) {
  const filter = `serviceName eq 'Virtual Machines' and armSkuName eq '${target.armSkuName}' and armRegionName eq '${target.region}'`
  return `${API_URL}?$filter=${encodeURIComponent(filter)}`
}

function makeSeries(target, item, pricingModel, observedAt) {
  const sourcePrice = Number(item.retailPrice)
  return {
    id: `azure:${target.model}:${target.variant ?? '-'}:${pricingModel}:${target.region}`,
    source: SOURCE.id,
    model: target.model,
    variant: target.variant,
    kind: SOURCE.kind,
    pricingModel,
    region: target.region,
    unit: 'gpu_hour',
    acceleratorCount: target.count,
    sourcePrice,
    sourceUnit: 'instance_hour',
    value: round4(sourcePrice / target.count),
    p10: null,
    p90: null,
    n: null,
    label: `Azure ${target.name}（${target.count} 卡 ${target.model}）${pricingModel === 'spot' ? 'Spot' : '按需'}`,
    sourceUrl: targetUrl(target),
    observedAt,
  }
}

export function parse(raw, { now } = {}) {
  if (!raw || !Array.isArray(raw.Items)) throw new Error('Azure response is missing Items')
  const observedAt = isoTime(now)
  const series = []
  for (const target of TARGETS) {
    for (const pricingModel of ['on_demand', 'spot']) {
      const matches = raw.Items.filter(item => {
        if (item.armSkuName !== target.armSkuName || item.armRegionName !== target.region) return false
        if (item.type !== 'Consumption' || item.unitOfMeasure !== '1 Hour') return false
        if (item.currencyCode && item.currencyCode !== 'USD') return false
        const product = String(item.productName ?? '')
        const meter = String(item.meterName ?? '')
        if (/windows/i.test(product) || /low priority/i.test(`${meter} ${item.skuName ?? ''}`)) return false
        const isSpot = /spot/i.test(meter)
        if ((pricingModel === 'spot') !== isSpot) return false
        return Number.isFinite(Number(item.retailPrice)) && Number(item.retailPrice) > 0
      })
      if (matches.length !== 1) {
        throw new Error(`Azure ${target.armSkuName} ${target.region} ${pricingModel}: expected 1 meter, got ${matches.length}`)
      }
      series.push(makeSeries(target, matches[0], pricingModel, observedAt))
    }
  }
  // Azure 对部分机型（2026-12 实测 ND H200 v5、ND GB200 v6）挂的 Spot 计价与按需完全相同，等于没有 Spot 折扣；
  // 画成一条和按需重合的「Spot」线会误导读者，同价时不出 Spot 序列。
  const kept = series.filter(s => s.pricingModel !== 'spot'
    || series.find(o => o.pricingModel === 'on_demand' && o.model === s.model && o.region === s.region)?.sourcePrice !== s.sourcePrice)
  const effectiveDates = raw.Items.map(item => item.effectiveStartDate).filter(Boolean).sort()
  return { series: kept, sourceAsOf: effectiveDates.at(-1) ?? null }
}

async function fetchTarget(fetchImpl, target) {
  const items = []
  let url = targetUrl(target)
  for (let page = 0; page < 20 && url; page += 1) {
    const response = await fetchImpl(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok) throw new Error(`Azure HTTP ${response.status} for ${target.armSkuName}`)
    const raw = await response.json()
    if (!Array.isArray(raw.Items)) throw new Error('Azure response is missing Items')
    items.push(...raw.Items)
    url = raw.NextPageLink
  }
  if (url) throw new Error(`Azure pagination exceeded 20 pages for ${target.armSkuName}`)
  return items
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now } = {}) {
  const fetchedAt = isoTime(now)
  try {
    const groups = await Promise.all(TARGETS.map(target => fetchTarget(fetchImpl, target)))
    const result = parse({ Items: groups.flat() }, { now: fetchedAt })
    return { status: 'ok', fetchedAt, ...result }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error.message, series: [] }
  }
}
