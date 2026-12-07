// RunPod GraphQL：community / secure 两条按需序列，已是 $/GPU-hour。
import { fetchWithTimeout, isoNow, makeSeries, parseGpuName, uaHeaders } from '../common.mjs'

export const SOURCE = {
  id: 'runpod',
  label: 'RunPod',
  kind: 'neocloud',
  url: 'https://api.runpod.io/graphql',
  cadenceHours: 6,
}

const QUERY = `{ gpuTypes { id displayName memoryInGb communityPrice securePrice } }`

const WANTED = new Set(['H100', 'H200', 'B200', 'B300', 'GB200', 'GB300', 'A100', 'MI300X'])

function mapType(gpu) {
  // 先吃 id（更完整：NVIDIA H100 80GB HBM3），再 displayName
  return parseGpuName(gpu?.id) ?? parseGpuName(gpu?.displayName)
}

/** 纯解析 GraphQL data / { gpuTypes } */
export function parse(raw, { now = new Date() } = {}) {
  const types = raw?.data?.gpuTypes ?? raw?.gpuTypes ?? (Array.isArray(raw) ? raw : [])
  const observedAt = isoNow(now)
  const series = []

  for (const gpu of types) {
    const mapped = mapType(gpu)
    if (!mapped || !WANTED.has(mapped.model)) continue
    // displayName「B300 PC」等：若 id 已给出型号，用名字补 variant
    if (!mapped.variant) {
      const fromName = parseGpuName(`${gpu?.displayName ?? ''} ${gpu?.id ?? ''}`)
      if (fromName?.variant) mapped.variant = fromName.variant
    }

    const community = Number(gpu?.communityPrice)
    const secure = Number(gpu?.securePrice)
    const labelBase = `RunPod ${mapped.model}${mapped.variant ? ` ${mapped.variant}` : ''}`

    // RunPod 对没有社区货源的卡挂 $0.50 占位价（2026-12 实测 H200 NVL、MI300X、MI350 都是 0.5，RTX 2000 甚至高于 Secure）；
    // 正常社区价约为 Secure 的 55%–80%，比例落在 40%–100% 之外视为占位，不出这条序列。
    const plausibleCommunity = !(Number.isFinite(secure) && secure > 0) || (community / secure >= 0.4 && community / secure <= 1)
    if (Number.isFinite(community) && community > 0 && plausibleCommunity) {
      series.push(makeSeries({
        source: SOURCE.id,
        model: mapped.model,
        variant: mapped.variant,
        kind: SOURCE.kind,
        pricingModel: 'community',
        region: null,
        unit: 'gpu_hour',
        acceleratorCount: 1,
        sourcePrice: community,
        sourceUnit: 'gpu_hour',
        value: community,
        p10: null,
        p90: null,
        n: null,
        label: `${labelBase} Community`,
        sourceUrl: SOURCE.url,
        observedAt,
      }))
    }
    if (Number.isFinite(secure) && secure > 0) {
      series.push(makeSeries({
        source: SOURCE.id,
        model: mapped.model,
        variant: mapped.variant,
        kind: SOURCE.kind,
        pricingModel: 'secure',
        region: null,
        unit: 'gpu_hour',
        acceleratorCount: 1,
        sourcePrice: secure,
        sourceUnit: 'gpu_hour',
        value: secure,
        p10: null,
        p90: null,
        n: null,
        label: `${labelBase} Secure`,
        sourceUrl: SOURCE.url,
        observedAt,
      }))
    }
  }

  // 同 model+variant+pricingModel 多条时留价低的（如 B300 AC / PC）
  const best = new Map()
  for (const s of series) {
    const prev = best.get(s.id)
    if (!prev || s.value < prev.value) best.set(s.id, s)
  }
  return [...best.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const fetchedAt = isoNow(now)
  try {
    const res = await fetchWithTimeout(SOURCE.url, {
      fetch: fetchImpl,
      timeoutMs: 30_000,
      method: 'POST',
      headers: { ...uaHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: QUERY }),
    })
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${SOURCE.url}`), { status: res.status })
    const raw = await res.json()
    if (raw?.errors?.length) throw new Error(raw.errors.map((e) => e.message).join('; '))
    const series = parse(raw, { now })
    if (!series.length) {
      return { status: 'error', fetchedAt, sourceAsOf: null, note: '无匹配 GPU 类型', series: [] }
    }
    return { status: 'ok', fetchedAt, sourceAsOf: fetchedAt.slice(0, 10), note: null, series }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error?.message ?? String(error), series: [] }
  }
}

export { QUERY, mapType }
