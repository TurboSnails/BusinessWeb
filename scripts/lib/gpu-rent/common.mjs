// GPU 租价采集共用工具（CONTRACT §2）。型号映射必须精确：先匹配 GB200 再 B200，先 H100 NVL 再裸 H100。

export const UA = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'

export const MODELS = new Set([
  'H100', 'H200', 'B200', 'B300', 'GB200', 'GB300', 'A100', 'MI300X',
  'TPU_v5e', 'TPU_v5p', 'TPU_v6e', 'TPU_v7',
])

export const VARIANTS = new Set(['SXM', 'PCIe', 'NVL', null])

/** 保留 4 位小数；非有限数返回 null */
export function round4(n) {
  if (!Number.isFinite(n)) return null
  return Math.round(n * 10000) / 10000
}

/** 线性插值分位数；空数组 → 全 null */
export function quantiles(values) {
  const xs = values.filter(Number.isFinite).slice().sort((a, b) => a - b)
  const n = xs.length
  if (!n) return { p10: null, p50: null, p90: null, n: 0 }
  const at = (p) => {
    const i = (n - 1) * p
    const lo = Math.floor(i)
    const hi = Math.ceil(i)
    if (lo === hi) return xs[lo]
    return xs[lo] + (xs[hi] - xs[lo]) * (i - lo)
  }
  return { p10: round4(at(0.1)), p50: round4(at(0.5)), p90: round4(at(0.9)), n }
}

/** 丢掉低于 1% / 高于 99% 分位的极端值（按排序下标切片；样本 < 10 原样返回） */
export function trimExtremes(values, low = 0.01, high = 0.99) {
  const xs = values.filter(Number.isFinite).slice().sort((a, b) => a - b)
  const n = xs.length
  if (n < 10) return xs
  const loIdx = Math.floor(n * low)
  const hiIdx = Math.floor(n * high)
  return xs.slice(loIdx, Math.max(loIdx + 1, hiIdx))
}

export function median(values) {
  const xs = values.filter(Number.isFinite).slice().sort((a, b) => a - b)
  if (!xs.length) return null
  const mid = Math.floor(xs.length / 2)
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2
}

/** `${source}:${model}:${variant ?? '-'}:${pricingModel}:${region ?? '-'}` */
export function seriesId({ source, model, variant = null, pricingModel, region = null }) {
  return `${source}:${model}:${variant ?? '-'}:${pricingModel}:${region ?? '-'}`
}

export function uaHeaders(extra = {}) {
  return { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', ...extra }
}

/**
 * 带超时的 fetch。opts.fetch 可注入；默认 globalThis.fetch。
 * 超时抛 Error（kind: 'timeout'）。
 */
export async function fetchWithTimeout(url, { timeoutMs = 30_000, fetch: fetchImpl = globalThis.fetch, ...init } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal })
    return res
  } catch (error) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error(`请求超时（${timeoutMs}ms） ${url}`), { kind: 'timeout', url, cause: error })
    }
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { kind: 'network', url })
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchJson(url, opts = {}) {
  const res = await fetchWithTimeout(url, { ...opts, headers: { ...uaHeaders(), ...opts.headers } })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { kind: 'http', status: res.status, url })
  return res.json()
}

export async function fetchText(url, opts = {}) {
  const res = await fetchWithTimeout(url, { ...opts, headers: { ...uaHeaders(), ...opts.headers } })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { kind: 'http', status: res.status, url })
  return res.text()
}

export function utcDay(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10)
}

export function isoNow(now = new Date()) {
  return new Date(now).toISOString()
}

/**
 * 从展示名 / 料号精确解析 { model, variant }。
 * 顺序：GB* → B* → H200/H100 变体 → A100 → MI300X → TPU。
 */
export function parseGpuName(raw) {
  const s = String(raw || '').trim()
  if (!s) return null

  const rules = [
    { re: /GB300/i, model: 'GB300', variant: null },
    { re: /GB200/i, model: 'GB200', variant: null },
    { re: /(?<!G)B300\b/i, model: 'B300', variant: null },
    { re: /(?<!G)B200\b/i, model: 'B200', variant: null },
    // NVLink / SXM / HBM3 先于裸 NVL，避免 NVLink 被切成 NVL
    { re: /H200[_\s\w-]*NVLink/i, model: 'H200', variant: 'SXM' },
    { re: /H200[_\s\w-]*SXM/i, model: 'H200', variant: 'SXM' },
    { re: /H200[_\s-]*NVL(?!ink)/i, model: 'H200', variant: 'NVL' },
    { re: /H200\b/i, model: 'H200', variant: null },
    { re: /H100[_\s\w-]*NVLink/i, model: 'H100', variant: 'SXM' },
    { re: /H100[_\s\w-]*HBM3/i, model: 'H100', variant: 'SXM' },
    { re: /H100[_\s\w-]*SXM/i, model: 'H100', variant: 'SXM' },
    { re: /H100[_\s-]*NVL(?!ink)/i, model: 'H100', variant: 'NVL' },
    { re: /H100[_\s-]*(PCIe|PCIE|PCI-E)/i, model: 'H100', variant: 'PCIe' },
    { re: /H100(?:_|\b)/i, model: 'H100', variant: null },
    { re: /A100[_\s-]*(PCIe|PCIE|PCI-E)/i, model: 'A100', variant: 'PCIe' },
    { re: /A100[_\s\w-]*SXM/i, model: 'A100', variant: 'SXM' },
    { re: /A100(?:_|\b)/i, model: 'A100', variant: null },
    { re: /MI300X/i, model: 'MI300X', variant: null },
    { re: /TPU[_\s-]?v7|Ironwood/i, model: 'TPU_v7', variant: null },
    { re: /TPU[_\s-]?v6e|Trillium/i, model: 'TPU_v6e', variant: null },
    { re: /TPU[_\s-]?v5p/i, model: 'TPU_v5p', variant: null },
    { re: /TPU[_\s-]?v5e/i, model: 'TPU_v5e', variant: null },
  ]
  for (const rule of rules) {
    if (rule.re.test(s)) {
      let variant = rule.variant
      if (!variant) {
        if (/_nvl\b|NVL(?!ink)/i.test(s) && ['H100', 'H200', 'B200', 'B300'].includes(rule.model)) {
          variant = 'NVL'
        } else if (/PCIe|PCIE|PCI-E/i.test(s)) {
          variant = 'PCIe'
        } else if (/SXM|NVLink|HBM3/i.test(s)) {
          variant = 'SXM'
        }
      }
      return { model: rule.model, variant }
    }
  }
  return null
}

/** shadeform interconnect → variant 补全 */
export function variantFromInterconnect(interconnect, fallback = null) {
  const s = String(interconnect || '').toLowerCase()
  if (!s) return fallback
  if (s.includes('nvl') && !s.includes('nvlink')) return 'NVL'
  if (s.includes('sxm') || s.includes('nvlink')) return 'SXM'
  if (s.includes('pcie') || s === 'pci') return 'PCIe'
  return fallback
}

export function makeSeries(partial) {
  const variant = partial.variant ?? null
  const region = partial.region ?? null
  const id = partial.id ?? seriesId({ ...partial, variant, region })
  return {
    id,
    source: partial.source,
    model: partial.model,
    variant,
    kind: partial.kind,
    pricingModel: partial.pricingModel,
    region,
    unit: partial.unit ?? 'gpu_hour',
    acceleratorCount: partial.acceleratorCount ?? 1,
    sourcePrice: round4(partial.sourcePrice),
    sourceUnit: partial.sourceUnit,
    value: round4(partial.value),
    p10: partial.p10 == null ? null : round4(partial.p10),
    p90: partial.p90 == null ? null : round4(partial.p90),
    n: partial.n == null ? null : partial.n,
    label: partial.label,
    sourceUrl: partial.sourceUrl,
    observedAt: partial.observedAt,
  }
}
