// Shadeform instance types：多云官方按需。hourly_price 是美分/整机·时 → ÷100÷num_gpus。
// 按型号取跨云中位数（主序列）+ 最低（p10）+ 各云明细（region=cloud）。
import {
  fetchJson, isoNow, makeSeries, median, parseGpuName, quantiles, round4, uaHeaders, variantFromInterconnect,
} from '../common.mjs'

export const SOURCE = {
  id: 'shadeform',
  label: 'Shadeform 多云',
  kind: 'neocloud',
  url: 'https://api.shadeform.ai/v1/instances/types',
  cadenceHours: 6,
}

const WANTED = new Set(['H100', 'H200', 'B200', 'B300', 'GB200', 'GB300', 'A100', 'MI300X'])

function mapInstance(row) {
  const gpuType = row?.gpu_type ?? row?.configuration?.gpu_type
  const mapped = parseGpuName(gpuType)
  if (!mapped || !WANTED.has(mapped.model)) return null
  const interconnect = row?.interconnect ?? row?.configuration?.interconnect
  const variant = mapped.variant ?? variantFromInterconnect(interconnect, null)
  // H100_nvl 名字已在 parseGpuName 处理；若仍空且名字含 nvl
  const finalVariant = variant ?? (String(gpuType).toLowerCase().includes('nvl') ? 'NVL' : null)
  const num = Number(row?.num_gpus ?? row?.configuration?.num_gpus)
  const cents = Number(row?.hourly_price)
  if (!(num > 0) || !Number.isFinite(cents) || cents <= 0) return null
  const perGpu = cents / 100 / num
  return {
    model: mapped.model,
    variant: finalVariant,
    cloud: String(row?.cloud || 'unknown'),
    acceleratorCount: num,
    sourcePrice: cents,
    value: perGpu,
  }
}

/** 纯解析 { instance_types: [...] } */
export function parse(raw, { now = new Date() } = {}) {
  const rows = Array.isArray(raw?.instance_types) ? raw.instance_types : Array.isArray(raw) ? raw : []
  const observedAt = isoNow(now)

  // model|variant → cloud → 该云最低 $/GPU-h（及对应整机样本）
  const byKey = new Map()
  for (const row of rows) {
    const item = mapInstance(row)
    if (!item) continue
    const key = `${item.model}|${item.variant ?? '-'}`
    if (!byKey.has(key)) byKey.set(key, { model: item.model, variant: item.variant, clouds: new Map() })
    const group = byKey.get(key)
    const prev = group.clouds.get(item.cloud)
    if (!prev || item.value < prev.value) {
      group.clouds.set(item.cloud, item)
    }
  }

  const series = []
  for (const group of byKey.values()) {
    const cloudItems = [...group.clouds.values()]
    const values = cloudItems.map((c) => c.value)
    const med = round4(median(values))
    const q = quantiles(values)
    if (med == null) continue

    const rep = cloudItems.slice().sort((a, b) => Math.abs(a.value - med) - Math.abs(b.value - med))[0]
    const labelBase = `Shadeform ${group.model}${group.variant ? ` ${group.variant}` : ''}`

    series.push(makeSeries({
      source: SOURCE.id,
      model: group.model,
      variant: group.variant,
      kind: SOURCE.kind,
      pricingModel: 'on_demand',
      region: null,
      unit: 'gpu_hour',
      acceleratorCount: rep.acceleratorCount,
      sourcePrice: rep.sourcePrice,
      sourceUnit: 'cents_instance_hour',
      value: med,
      p10: q.p10,
      p90: q.p90,
      n: values.length,
      label: `${labelBase} 跨云中位`,
      sourceUrl: SOURCE.url,
      observedAt,
    }))

    // 各云明细
    for (const c of cloudItems.sort((a, b) => a.cloud.localeCompare(b.cloud))) {
      series.push(makeSeries({
        source: SOURCE.id,
        model: group.model,
        variant: group.variant,
        kind: SOURCE.kind,
        pricingModel: 'on_demand',
        region: c.cloud,
        unit: 'gpu_hour',
        acceleratorCount: c.acceleratorCount,
        sourcePrice: c.sourcePrice,
        sourceUnit: 'cents_instance_hour',
        value: c.value,
        p10: null,
        p90: null,
        n: 1,
        label: `${labelBase} · ${c.cloud}`,
        sourceUrl: SOURCE.url,
        observedAt,
      }))
    }
  }

  return series.sort((a, b) => a.id.localeCompare(b.id))
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const fetchedAt = isoNow(now)
  try {
    const raw = await fetchJson(SOURCE.url, { fetch: fetchImpl, headers: uaHeaders(), timeoutMs: 45_000 })
    const series = parse(raw, { now })
    if (!series.length) {
      return { status: 'error', fetchedAt, sourceAsOf: null, note: '无匹配实例类型', series: [] }
    }
    return { status: 'ok', fetchedAt, sourceAsOf: fetchedAt.slice(0, 10), note: null, series }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error?.message ?? String(error), series: [] }
  }
}

export { mapInstance }
