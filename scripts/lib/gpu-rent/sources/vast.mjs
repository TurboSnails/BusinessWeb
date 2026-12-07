// vast.ai bundles：市场现货。整机 dph_total ÷ num_gpus；verified+rentable；丢 1%/99%；主指标 p50。
import {
  fetchJson, isoNow, makeSeries, parseGpuName, quantiles, round4, trimExtremes, uaHeaders,
} from '../common.mjs'

export const SOURCE = {
  id: 'vast',
  label: 'vast.ai 现货',
  kind: 'market',
  url: 'https://console.vast.ai/api/v0/bundles/',
  cadenceHours: 6,
}

const GPU_NAMES = [
  'H100 SXM', 'H100 NVL', 'H100 PCIE', 'H200', 'H200 NVL',
  'B200', 'B300', 'GB200', 'A100 SXM4', 'A100 PCIE', 'MI300X',
]

/** limit/order 必须塞进 q；外层 query 再带 limit/order 会 400 */
function buildUrl(gpuName = null) {
  const q = {
    verified: { eq: true },
    rentable: { eq: true },
    limit: 256,
    order: [['dph_total', 'asc']],
  }
  if (gpuName) q.gpu_name = { eq: gpuName }
  return `${SOURCE.url}?q=${encodeURIComponent(JSON.stringify(q))}`
}

function isVerified(offer) {
  if (offer?.verification === 'verified' || offer?.vericode === 1) return true
  if (offer?.verified === true) return true
  return false
}

function perGpu(offer) {
  const n = Number(offer?.num_gpus)
  const price = Number(offer?.dph_total)
  if (!(n > 0) || !Number.isFinite(price) || price <= 0) return null
  return price / n
}

/** 纯解析：真实 bundles 响应用于单测 */
export function parse(raw, { now = new Date() } = {}) {
  const offers = Array.isArray(raw?.offers) ? raw.offers : Array.isArray(raw) ? raw : []
  const observedAt = isoNow(now)
  const buckets = new Map()

  for (const offer of offers) {
    if (!isVerified(offer) || offer?.rentable !== true) continue
    const mapped = parseGpuName(offer?.gpu_name)
    if (!mapped) continue
    const unit = perGpu(offer)
    if (unit == null) continue
    const key = `${mapped.model}|${mapped.variant ?? '-'}`
    if (!buckets.has(key)) buckets.set(key, { ...mapped, prices: [], samples: [] })
    const b = buckets.get(key)
    b.prices.push(unit)
    b.samples.push({ sourcePrice: Number(offer.dph_total), acceleratorCount: Number(offer.num_gpus), unit })
  }

  const series = []
  for (const b of buckets.values()) {
    const trimmed = trimExtremes(b.prices)
    const q = quantiles(trimmed)
    if (!q.n || q.p50 == null) continue
    // 代表性样本：最接近 p50 的那条，用于 sourcePrice / acceleratorCount 追溯
    const rep = b.samples.slice().sort((a, c) => Math.abs(a.unit - q.p50) - Math.abs(c.unit - q.p50))[0]
    series.push(makeSeries({
      source: SOURCE.id,
      model: b.model,
      variant: b.variant,
      kind: SOURCE.kind,
      pricingModel: 'spot',
      region: null,
      unit: 'gpu_hour',
      acceleratorCount: rep.acceleratorCount,
      sourcePrice: rep.sourcePrice,
      sourceUnit: 'instance_hour',
      value: q.p50,
      p10: q.p10,
      p90: q.p90,
      n: q.n,
      label: `vast.ai ${b.model}${b.variant ? ` ${b.variant}` : ''} 现货中位`,
      sourceUrl: SOURCE.url,
      observedAt,
    }))
  }
  series.sort((a, b) => a.id.localeCompare(b.id))
  return series
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const fetchedAt = isoNow(now)
  try {
    // 按型号逐个拉，避免宽查询被非目标卡挤满默认页
    const offers = []
    const errors = []
    for (const name of GPU_NAMES) {
      try {
        const raw = await fetchJson(buildUrl(name), { fetch: fetchImpl, headers: uaHeaders(), timeoutMs: 30_000 })
        if (Array.isArray(raw?.offers)) offers.push(...raw.offers)
      } catch (error) {
        errors.push(`${name}: ${error?.message ?? error}`)
      }
    }
    // 若逐个全挂，退回一次宽查询
    if (!offers.length) {
      const raw = await fetchJson(buildUrl(null), { fetch: fetchImpl, headers: uaHeaders(), timeoutMs: 45_000 })
      if (Array.isArray(raw?.offers)) offers.push(...raw.offers)
    }
    const series = parse({ offers }, { now })
    if (!series.length) {
      return {
        status: 'error',
        fetchedAt,
        sourceAsOf: null,
        note: errors.length ? `无合格现货样本；${errors.slice(0, 3).join('; ')}` : '无合格现货样本',
        series: [],
      }
    }
    return {
      status: 'ok',
      fetchedAt,
      sourceAsOf: fetchedAt.slice(0, 10),
      note: errors.length ? `部分型号失败：${errors.length}` : null,
      series,
    }
  } catch (error) {
    return {
      status: 'error',
      fetchedAt,
      sourceAsOf: null,
      note: error?.message ?? String(error),
      series: [],
    }
  }
}

export { buildUrl, isVerified, perGpu, round4 }
