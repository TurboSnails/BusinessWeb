const OFFER_URL = 'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/us-east-1/index.json'
const USER_AGENT = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

export const SOURCE = {
  id: 'aws',
  label: 'Amazon Web Services',
  kind: 'hyperscaler',
  url: OFFER_URL,
  cadenceHours: 24,
}

export const AWS_TARGETS = [
  { instanceType: 'p5.48xlarge', model: 'H100', variant: 'SXM', name: 'p5' },
  { instanceType: 'p5e.48xlarge', model: 'H200', variant: 'SXM', name: 'p5e' },
  { instanceType: 'p5en.48xlarge', model: 'H200', variant: 'SXM', name: 'p5en' },
  { instanceType: 'p6-b200.48xlarge', model: 'B200', variant: null, name: 'p6-b200' },
  { instanceType: 'p6-b300.48xlarge', model: 'B300', variant: null, name: 'p6-b300' },
]

const TARGET_TYPES = new Set(AWS_TARGETS.map(target => target.instanceType))
const round4 = value => Math.round((value + Number.EPSILON) * 10000) / 10000
const isoTime = now => new Date(now ?? Date.now()).toISOString()

function eligibleProduct(product, target) {
  const attributes = product?.attributes ?? {}
  return product.productFamily === 'Compute Instance' &&
    attributes.instanceType === target.instanceType &&
    attributes.location === 'US East (N. Virginia)' &&
    attributes.operatingSystem === 'Linux' &&
    attributes.tenancy === 'Shared' &&
    attributes.capacitystatus === 'Used' &&
    attributes.preInstalledSw === 'NA' &&
    attributes.operation === 'RunInstances'
}

function onDemandPrices(raw, sku, target) {
  const terms = Object.values(raw.terms?.OnDemand?.[sku] ?? {})
  return terms.flatMap(term => Object.values(term.priceDimensions ?? {})).filter(dimension => {
    const description = String(dimension.description ?? '')
    return dimension.unit === 'Hrs' &&
      Number.isFinite(Number(dimension.pricePerUnit?.USD)) &&
      Number(dimension.pricePerUnit.USD) > 0 &&
      /On Demand/i.test(description) &&
      description.includes(target.instanceType)
  })
}

export function parse(raw, { now, requireAll = true } = {}) {
  if (!raw || typeof raw.products !== 'object' || typeof raw.terms?.OnDemand !== 'object') {
    throw new Error('AWS response is missing products or terms.OnDemand')
  }
  const observedAt = isoTime(now)
  const candidates = AWS_TARGETS.map(target => {
    const products = Object.entries(raw.products).filter(([, product]) => eligibleProduct(product, target))
    if (products.length === 0 && (!requireAll || target.model === 'H200')) return null
    if (products.length !== 1) throw new Error(`AWS ${target.instanceType}: expected 1 eligible product, got ${products.length}`)
    const [sku] = products[0]
    const prices = onDemandPrices(raw, sku, target)
    if (prices.length !== 1) throw new Error(`AWS ${target.instanceType}: expected 1 on-demand USD price, got ${prices.length}`)
    const sourcePrice = Number(prices[0].pricePerUnit.USD)
    return {
      id: `aws:${target.model}:${target.variant ?? '-'}:on_demand:us-east-1`,
      source: SOURCE.id,
      model: target.model,
      variant: target.variant,
      kind: SOURCE.kind,
      pricingModel: 'on_demand',
      region: 'us-east-1',
      unit: 'gpu_hour',
      acceleratorCount: 8,
      sourcePrice,
      sourceUnit: 'instance_hour',
      value: round4(sourcePrice / 8),
      p10: null,
      p90: null,
      n: null,
      label: `AWS ${target.name}（8 卡 ${target.model}）按需`,
      sourceUrl: OFFER_URL,
      observedAt,
    }
  })
  const byId = new Map()
  for (const item of candidates.filter(Boolean)) {
    const existing = byId.get(item.id)
    if (existing && existing.sourcePrice !== item.sourcePrice) {
      throw new Error(`AWS ${item.id}: p5e and p5en prices differ and cannot share a series`)
    }
    if (!existing) byId.set(item.id, item)
  }
  if (byId.has('aws:H200:SXM:on_demand:us-east-1')) {
    byId.get('aws:H200:SXM:on_demand:us-east-1').label = 'AWS p5e / p5en（8 卡 H200）按需'
  }
  if (requireAll && byId.size !== 4) throw new Error(`AWS expected 4 model series, got ${byId.size}`)
  return { series: [...byId.values()], sourceAsOf: raw.publicationDate ?? null }
}

function parseString(input, start) {
  if (input[start] !== '"') throw new Error(`AWS JSON expected string at ${start}`)
  let escaped = false
  for (let index = start + 1; index < input.length; index += 1) {
    const char = input[index]
    if (escaped) escaped = false
    else if (char === '\\') escaped = true
    else if (char === '"') return { value: JSON.parse(input.slice(start, index + 1)), end: index + 1 }
  }
  return null
}

function extractObject(input, start) {
  if (input[start] !== '{') throw new Error(`AWS JSON expected object at ${start}`)
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < input.length; index += 1) {
    const char = input[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return { value: input.slice(start, index + 1), end: index + 1 }
    }
  }
  return null
}

async function streamTargetOffer(body) {
  const products = {}
  const onDemand = {}
  let publicationDate = null
  let pending = ''
  let mode = 'seekProducts'
  let done = false
  const decoder = new TextDecoder()

  function seek(pattern, nextMode) {
    const match = pattern.exec(pending)
    if (!match) {
      pending = pending.slice(-128)
      return
    }
    pending = pending.slice(match.index + match[0].length)
    mode = nextMode
  }

  function process() {
    if (mode === 'seekProducts') {
      const match = pending.match(/"publicationDate"\s*:\s*"([^"]+)"/)
      if (match) publicationDate = match[1]
    }
    while (!done) {
      if (mode === 'seekProducts') {
        seek(/"products"\s*:\s*\{/, 'products')
        if (mode === 'seekProducts') return
      } else if (mode === 'seekTerms') {
        seek(/"terms"\s*:\s*\{/, 'seekOnDemand')
        if (mode === 'seekTerms') return
      } else if (mode === 'seekOnDemand') {
        seek(/"OnDemand"\s*:\s*\{/, 'onDemand')
        if (mode === 'seekOnDemand') return
      }

      if (mode !== 'products' && mode !== 'onDemand') continue
      pending = pending.replace(/^[\s,]*/, '')
      if (!pending) return
      if (pending[0] === '}') {
        pending = pending.slice(1)
        if (mode === 'products') mode = 'seekTerms'
        else done = true
        continue
      }
      const key = parseString(pending, 0)
      if (!key) return
      let cursor = key.end
      while (/\s/.test(pending[cursor] ?? '')) cursor += 1
      if (cursor >= pending.length) return
      if (pending[cursor] !== ':') throw new Error('AWS JSON expected colon after object key')
      cursor += 1
      while (/\s/.test(pending[cursor] ?? '')) cursor += 1
      if (cursor >= pending.length) return
      const object = extractObject(pending, cursor)
      if (!object) return
      const value = JSON.parse(object.value)
      if (mode === 'products') {
        if (TARGET_TYPES.has(value.attributes?.instanceType)) products[key.value] = value
      } else if (products[key.value]) {
        onDemand[key.value] = value
      }
      pending = pending.slice(object.end)
    }
  }

  for await (const chunk of body) {
    pending += decoder.decode(chunk, { stream: true })
    process()
    if (done) break
  }
  if (!done) {
    pending += decoder.decode()
    process()
  }
  if (!done) throw new Error(`AWS offer ended while in ${mode}`)
  return { publicationDate, products, terms: { OnDemand: onDemand } }
}

export async function parseAwsStream(body, { now, requireAll = true } = {}) {
  const raw = await streamTargetOffer(body)
  return parse(raw, { now, requireAll })
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now } = {}) {
  const fetchedAt = isoTime(now)
  try {
    const response = await fetchImpl(OFFER_URL, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(600000),
    })
    if (!response.ok) throw new Error(`AWS HTTP ${response.status}`)
    if (!response.body) throw new Error('AWS response has no stream')
    const result = await parseAwsStream(response.body, { now: fetchedAt })
    return { status: 'ok', fetchedAt, ...result }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error.message, series: [] }
  }
}
