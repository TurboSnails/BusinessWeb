// Nebius docs pricing.md：官方按需 $/GPU-hour。只取 USD 非 Preemptible 行；NVLink → SXM。
import { fetchText, isoNow, makeSeries, parseGpuName, uaHeaders } from '../common.mjs'

export const SOURCE = {
  id: 'nebius',
  label: 'Nebius',
  kind: 'neocloud',
  url: 'https://docs.nebius.com/compute/resources/pricing.md',
  cadenceHours: 24,
}

const WANTED = new Set(['H100', 'H200', 'B200', 'B300', 'GB200', 'GB300', 'A100', 'MI300X'])

/** 从一段 heading 抽区域（`eu-north1` / `us-central1`） */
function regionFromBlock(block) {
  const m = block.match(/`([a-z]+-[a-z0-9]+(?:\d)?)`/)
  return m ? m[1] : null
}

/**
 * 解析 markdown。同一型号多平台（gpu-b200-sxm / gpu-b200-sxm-a）价相同则去重留一条；
 * 不同区域写在 region。
 */
export function parse(raw, { now = new Date() } = {}) {
  const text = typeof raw === 'string' ? raw : String(raw?.text ?? '')
  const observedAt = isoNow(now)
  const series = []

  // 按 #### 标题切块
  const parts = text.split(/^#{2,4}\s+/m)
  for (const part of parts) {
    const headerLine = part.split('\n')[0] ?? ''
    if (!/NVIDIA|GPU|B300|B200|H200|H100|MI300|GB200/i.test(headerLine) && !/NVIDIA/i.test(part.slice(0, 400))) {
      // 仍可能是 VM GPU 总节；靠表格行识别
    }
    const region = regionFromBlock(part) ?? regionFromBlock(headerLine)
    const mappedHeader = parseGpuName(headerLine)

    for (const line of part.split('\n')) {
      // | NVIDIA® H100 NVLink | \$4.50 | 1 GPU hour |
      // 跳过 Preemptible / ILS(₪)
      if (/Preemptible/i.test(line)) continue
      if (/₪/.test(line)) continue
      if (!/\$/.test(line) && !/\\\$/.test(line)) continue
      if (!/GPU\s*hour/i.test(line)) continue

      const nameMatch = line.match(/\|\s*([^|]+?)\s*\|/)
      const priceMatch = line.match(/\\?\$([0-9]+(?:\.[0-9]+)?)/)
      if (!nameMatch || !priceMatch) continue
      const name = nameMatch[1].replace(/\*\*/g, '').replace(/®|™/g, '').trim()
      if (/Preemptible/i.test(name)) continue
      if (/Non-GPU|CPU|RAM|Intel\.|AMD\./i.test(name) && !/NVIDIA|MI300|H100|H200|B200|B300/i.test(name)) continue

      const mapped = parseGpuName(name) ?? mappedHeader
      if (!mapped || !WANTED.has(mapped.model)) continue
      // Nebius NVLink 平台按 SXM 口径
      if (!mapped.variant && /NVLink/i.test(name + headerLine)) mapped.variant = 'SXM'

      const price = Number(priceMatch[1])
      if (!(price > 0)) continue

      series.push(makeSeries({
        source: SOURCE.id,
        model: mapped.model,
        variant: mapped.variant,
        kind: SOURCE.kind,
        pricingModel: 'on_demand',
        region,
        unit: 'gpu_hour',
        acceleratorCount: 1,
        sourcePrice: price,
        sourceUnit: 'gpu_hour',
        value: price,
        p10: null,
        p90: null,
        n: null,
        label: `Nebius ${mapped.model}${mapped.variant ? ` ${mapped.variant}` : ''} 按需`,
        sourceUrl: SOURCE.url,
        observedAt,
      }))
    }
  }

  // 同 id 去重留首次（文档里同价多平台重复）
  const seen = new Map()
  for (const s of series) {
    if (!seen.has(s.id)) seen.set(s.id, s)
  }
  return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export async function collect({ fetch: fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const fetchedAt = isoNow(now)
  try {
    const text = await fetchText(SOURCE.url, {
      fetch: fetchImpl,
      headers: uaHeaders({ Accept: 'text/markdown, text/plain, */*' }),
      timeoutMs: 30_000,
    })
    const series = parse(text, { now })
    if (!series.length) {
      return { status: 'error', fetchedAt, sourceAsOf: null, note: '未解析到 USD 按需价', series: [] }
    }
    return { status: 'ok', fetchedAt, sourceAsOf: fetchedAt.slice(0, 10), note: null, series }
  } catch (error) {
    return { status: 'error', fetchedAt, sourceAsOf: null, note: error?.message ?? String(error), series: [] }
  }
}
