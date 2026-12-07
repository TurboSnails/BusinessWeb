#!/usr/bin/env node
/**
 * 新兴云标价 Wayback 回补（一次性手动脚本）。
 * 用法：
 *   node scripts/gpu-rent-backfill-neocloud.mjs            # 拉存档 + 写 backfill
 *   node scripts/gpu-rent-backfill-neocloud.mjs --parse-only  # 只读缓存解析
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseGpuName, round4, seriesId, UA } from './lib/gpu-rent/common.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'data-raw/gpu-rent/backfill/wayback-neocloud.json')
const CACHE_ROOT = '/private/tmp/claude-501/gpu-wayback-cache'
const REQUEST_GAP_MS = 1600
const WANTED = new Set(['H100', 'H200', 'B200', 'B300', 'GB200', 'A100', 'MI300X'])

const SOURCES = [
  {
    site: 'lambda',
    pages: [
      { url: 'https://lambdalabs.com/service/gpu-cloud', from: '20190101', until: '20250331' },
      { url: 'https://lambda.ai/service/gpu-cloud', from: '20250301', until: '20261130' },
    ],
  },
  { site: 'coreweave', pages: [{ url: 'https://coreweave.com/pricing', from: '20201201', until: '20261231' }] },
  { site: 'nebius', pages: [{ url: 'https://nebius.com/prices', from: '20241101', until: '20261231' }] },
  { site: 'together', pages: [{ url: 'https://together.ai/pricing', from: '20230701', until: '20261231' }] },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function dayFromTs(ts) {
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`
}

function monthKey(tsOrDay) {
  const s = String(tsOrDay)
  if (/^\d{14}$/.test(s)) return s.slice(0, 6)
  return s.slice(0, 7).replace('-', '')
}

function archiveUrl(ts, original) {
  return `https://web.archive.org/web/${ts}/${original}`
}

function rawSnippet(text, max = 160) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function money(s) {
  const m = String(s || '').match(/\$?\s*([0-9]+(?:\.[0-9]+)?)/)
  if (!m) return null
  const n = Number(m[1])
  return n > 0 ? round4(n) : null
}

function gpuCountFromName(name) {
  const m = String(name || '').match(/(\d+)\s*[x×]/i)
  return m ? Number(m[1]) : null
}

function makeMeta({ source, model, variant, pricingModel, region, label, sourceUrl }) {
  return {
    source,
    model,
    variant: variant ?? null,
    kind: 'neocloud',
    pricingModel,
    region: region ?? null,
    unit: 'gpu_hour',
    label,
    sourceUrl,
  }
}

function pickPreferred(candidates) {
  // 同 model+variant：优先 8x，再 1x，再其它；同 count 取首次
  const rank = (c) => {
    if (c.count === 8) return 0
    if (c.count === 1) return 1
    if (c.count == null) return 2
    return 3 + c.count
  }
  const byKey = new Map()
  for (const c of candidates) {
    const key = `${c.model}|${c.variant ?? '-'}`
    const prev = byKey.get(key)
    if (!prev || rank(c) < rank(prev)) byKey.set(key, c)
  }
  return [...byKey.values()]
}

/** Lambda：表里 On-demand Nx GPU + $/GPU/hr 或整机 $/hr */
export function parseLambdaHtml(html) {
  if (!html || html.length < 200) return []
  if (!/H100|H200|B200|A100|MI300/i.test(html)) return []

  const candidates = []
  // 按 </tr> 切行，名称格可内嵌 New 标签
  const rows = html.split(/<\/tr>/i)
  for (const row of rows) {
    if (!/(?:H100|H200|B200|A100|MI300X)/i.test(row)) continue
    if (/GH200/i.test(row) && !/(?:H100|H200|B200|A100|MI300X)/i.test(row.replace(/GH200/gi, ''))) continue
    const nameMatch = row.match(/<(?:td|th)[^>]*>\s*(?:<(?:strong|b|span)[^>]*>)?\s*((?:On-demand\s+|Reserved\s+)?(?:\d+x\s+)?(?:NVIDIA\s+)?(?:H100|H200|B200|A100|MI300X)[\s\S]*?)<\/(?:td|th)>/i)
    if (!nameMatch) continue
    const name = nameMatch[1]
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim()
    if (/Reserved|CONTACT\s+SALES/i.test(name)) continue
    if (/GH200/i.test(name)) continue
    const mapped = parseGpuName(name)
    if (!mapped || !WANTED.has(mapped.model)) continue
    const body = row.slice(nameMatch.index + nameMatch[0].length)
    if (/CONTACT\s+SALES/i.test(body) && !/\$\s*[1-9]/i.test(body)) continue

    const perGpu = body.match(/\$\s*([0-9]+(?:\.[0-9]+)?)\s*\/\s*GPU\s*\/\s*hr/i)
    const perHr = body.match(/\$\s*([0-9]+(?:\.[0-9]+)?)\s*\/\s*hr/i)
    const bare = body.match(/\$\s*([0-9]+(?:\.[0-9]+)?)/)
    const count = gpuCountFromName(name) || 1
    let value = null
    let raw = null
    if (perGpu) {
      value = Number(perGpu[1])
      raw = `${name} $${perGpu[1]} / GPU / hr`
    } else if (perHr) {
      value = Number(perHr[1]) / count
      raw = `${name} $${perHr[1]} / hr → ${round4(value)}/GPU (÷${count})`
    } else if (bare && /On-demand/i.test(name)) {
      value = Number(bare[1])
      raw = `${name} $${bare[1]}`
    }
    if (!(value > 0) || value > 100) continue
    candidates.push({
      model: mapped.model,
      variant: mapped.variant,
      count,
      value: round4(value),
      raw: rawSnippet(raw),
    })
  }

  // lambda.ai/pricing 常是 reserved 合同价，不是 on_demand → 若本页只有合同档则跳过
  if (!candidates.length) return []
  return pickPreferred(candidates).map((c) => ({
    id: seriesId({ source: 'lambda', model: c.model, variant: c.variant, pricingModel: 'on_demand', region: null }),
    meta: makeMeta({
      source: 'lambda',
      model: c.model,
      variant: c.variant,
      pricingModel: 'on_demand',
      region: null,
      label: `Lambda ${c.model}${c.variant ? ` ${c.variant}` : ''} 按需`,
      sourceUrl: 'https://lambda.ai/service/gpu-cloud',
    }),
    value: c.value,
    raw: c.raw,
  }))
}

/** CoreWeave：Webflow 表「Instance Price」÷ GPU Count；旧表读不出则空 */
export function parseCoreweaveHtml(html) {
  if (!html || html.length < 200) return []
  const start = html.search(/On-demand GPU instances/i)
  if (start < 0) return []
  const endCandidates = [
    html.indexOf('>CPU Instances<', start + 50),
    html.indexOf('CPU Compute pricing', start + 50),
    html.indexOf('Storage pricing', start + 50),
    html.indexOf('id="cpu-instances"', start + 50),
  ].filter((i) => i > start)
  const end = endCandidates.length ? Math.min(...endCandidates) : Math.min(html.length, start + 250000)
  const section = html.slice(start, end)

  // 每个 listitem 含桌面 grid：GPU Count 在第一数值格，$instance 在含 $ 的格
  const chunks = section.split(/role="listitem"/i).slice(1)
  const candidates = []
  for (const chunk of chunks) {
    if (!/table-model-name/i.test(chunk)) continue
    const nameMatch = chunk.match(/<h3[^>]*class="table-model-name(?![^"]*w-condition-invisible)[^"]*"[^>]*>([^<]+)<\/h3>/i)
      || chunk.match(/<h3[^>]*class="table-model-name[^"]*"[^>]*>([^<]+)<\/h3>/i)
    if (!nameMatch) continue
    const name = nameMatch[1].replace(/\s+/g, ' ').trim()
    if (/AMD |Intel |CPU|Genoa|Turin|Emerald|Slurm|GH200/i.test(name)) continue
    const mapped = parseGpuName(name)
    if (!mapped || !WANTED.has(mapped.model)) continue
    if (!mapped.variant && /HGX|NVLINK|NVLink|SXM/i.test(name)) mapped.variant = 'SXM'
    if (!mapped.variant && /PCIe|PCIE/i.test(name)) mapped.variant = 'PCIe'
    if (!mapped.variant && mapped.model === 'B200') mapped.variant = 'SXM'

    // 只取第一个 table-grid（桌面行），避免 mobile 副本串值
    const gridMatch = chunk.match(/class="table-grid"[\s\S]*?(?=<div[^>]*class="table-cell-column|$)/i)
    const grid = gridMatch?.[0] || chunk
    const cellValues = [...grid.matchAll(/<div[^>]*class="table-v2-cell[^"]*"[^>]*>\s*<div>(\$?[0-9,.]+)<\/div>/gi)]
      .map((x) => x[1].replace(/,/g, ''))
    if (cellValues.length < 2) continue
    const count = Number(cellValues[0])
    const priceTok = cellValues.find((v) => v.startsWith('$'))
    const instancePrice = money(priceTok)
    if (!(instancePrice > 0) || !(count >= 1 && count <= 72)) continue
    // GB200 NVL72：若表里 GPU Count 不是 72（有的页写 1 个 rack），仍按显示卡数除
    const perGpu = round4(instancePrice / count)
    if (!(perGpu > 0) || perGpu > 80) continue
    candidates.push({
      model: mapped.model,
      variant: mapped.variant,
      count,
      value: perGpu,
      raw: rawSnippet(`${name} ${count}× GPU instance $${instancePrice}/hr → $${perGpu}/GPU`),
    })
  }

  return pickPreferred(candidates).map((c) => ({
    id: seriesId({ source: 'coreweave', model: c.model, variant: c.variant, pricingModel: 'on_demand', region: null }),
    meta: makeMeta({
      source: 'coreweave',
      model: c.model,
      variant: c.variant,
      pricingModel: 'on_demand',
      region: null,
      label: `CoreWeave ${c.model}${c.variant ? ` ${c.variant}` : ''} 按需`,
      sourceUrl: 'https://www.coreweave.com/pricing',
    }),
    value: c.value,
    raw: c.raw,
  }))
}

function walkJson(node, visit, depth = 0) {
  if (node == null || depth > 40) return
  visit(node)
  if (Array.isArray(node)) {
    for (const x of node) walkJson(x, visit, depth + 1)
    return
  }
  if (typeof node === 'object') {
    for (const v of Object.values(node)) walkJson(v, visit, depth + 1)
  }
}

/** Nebius marketing /prices：__NEXT_DATA__ 表；优先 1× on-demand；复用 eu-north1 id */
export function parseNebiusHtml(html) {
  if (!html || html.length < 200) return []
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (!m) return []
  let data
  try { data = JSON.parse(m[1]) } catch { return [] }

  const tableRows = []
  walkJson(data, (node) => {
    if (!Array.isArray(node) || node.length < 4) return
    if (typeof node[0] !== 'string') return
    if (!/(H100|H200|B200|B300|GB200|A100|MI300)/i.test(node[0])) return
    if (!node.some((c) => /\$/.test(String(c)))) return
    tableRows.push(node)
  })

  // 后期表被二次 stringify 进字符串：从原文捞
  if (!tableRows.length) {
    const raw = m[1]
    const re = /\[\\?"(NVIDIA[^"\\]*?(?:H100|H200|B200|B300|GB200|A100|MI300X)[^"\\]*)\\?",\\?"([^"\\]*)\\?",\\?"([^"\\]*)\\?",\\?"([^"\\]*)\\?",\\?"([^"\\]*)\\?"\]/g
    let mm
    while ((mm = re.exec(raw))) {
      tableRows.push(mm.slice(1).map((s) => s.replace(/\\"/g, '"')))
    }
  }

  const candidates = []
  for (const row of tableRows) {
    const name = String(row[0]).replace(/&reg;|®|™/g, '').replace(/\s+/g, ' ').trim()
    if (/Contact us|L40/i.test(name) && !/H100|H200|B200|B300|GB200|A100|MI300/i.test(name)) continue
    const mapped = parseGpuName(name)
    if (!mapped || !WANTED.has(mapped.model)) continue
    // Nebius 营销页 H100/H200/B200/B300 都是 HGX/SXM 口径；无 variant 时补 SXM
    if (!mapped.variant && /NVLink|SXM|HGX|Tensor Core/i.test(name)) mapped.variant = 'SXM'
    if (!mapped.variant && ['H100', 'H200', 'B200', 'B300'].includes(mapped.model)) mapped.variant = 'SXM'

    // 早期：["1 × H100 SXM", …, "$2.95", "$2.00"] → on_demand, reserve（取首个绝对价）
    // 中期：["NVIDIA HGX H100", …, "$2.15", "$3.85"] → 折扣档, on_demand（取末个绝对价）
    // 后期：["NVIDIA HGX H100", …, "from $0.79", "$4.50"] → from=预留起价, 末列 on_demand
    const cells = row.map((c) => String(c))
    const absPrices = cells
      .filter((c) => /\$\s*[0-9]/.test(c) && !/from\s+\$/i.test(c))
      .map((c) => money(c))
      .filter((n) => n != null)
    const hasFrom = cells.some((c) => /from\s+\$/i.test(c))
    let value = null
    if (hasFrom && absPrices.length) {
      value = absPrices[absPrices.length - 1]
    } else if (absPrices.length >= 2) {
      // 两列绝对价：看是否早期「on_demand > reserve」还是中期「折扣 < on_demand」
      const first = absPrices[0]
      const last = absPrices[absPrices.length - 1]
      // 早期 1× 行 on_demand 通常略高于 reserve；中期 on_demand 是更高的那档
      value = last >= first ? last : first
      // 但早期表 on_demand 在前且更大（2.95 > 2.00）→ last < first → 上面取 first，错了
      // 用名称启发式：带「1 ×」「8 ×」旧表取首列；HGX 新表取末列
      if (/^\d+\s*[×x]/i.test(name)) value = first
      else value = last
    } else if (absPrices.length === 1) {
      value = absPrices[0]
    }
    if (!(value > 0) || value > 50) continue
    const count = gpuCountFromName(name) || (/NVL72/i.test(name) ? 72 : 1)
    if (count >= 8 && value > 15) {
      value = round4(value / count)
    }
    candidates.push({
      model: mapped.model,
      variant: mapped.variant,
      count,
      value: round4(value),
      raw: rawSnippet(`${name} on_demand $${round4(value)} | row=${row.join(' , ')}`),
    })
  }

  // 只要 1× / 单卡口径；NVL72 整机已除
  const preferred = pickPreferred(candidates.filter((c) => c.count === 1 || c.count === 72 || c.model === 'GB200' || !candidates.some((o) => o.model === c.model && o.variant === c.variant && o.count === 1)))
  return preferred.map((c) => {
    const region = 'eu-north1'
    return {
      id: seriesId({ source: 'nebius', model: c.model, variant: c.variant, pricingModel: 'on_demand', region }),
      meta: makeMeta({
        source: 'nebius',
        model: c.model,
        variant: c.variant,
        pricingModel: 'on_demand',
        region,
        label: `Nebius ${c.model}${c.variant ? ` ${c.variant}` : ''} 按需`,
        sourceUrl: 'https://nebius.com/prices',
      }),
      value: c.value,
      raw: c.raw,
    }
  })
}

/** Together：GPU Clusters 区「Starting at $X/hr」；纯 token 价页 → [] */
export function parseTogetherHtml(html) {
  if (!html || html.length < 200) return []
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')

  // 导航里也有「GPU Clusters」字样；锚定到定价段标题或 Starting at + GPU 名
  let clusterIdx = text.search(/GPU Clusters Pricing|Together Compute provides|Request your cluster/i)
  if (clusterIdx < 0) {
    clusterIdx = text.search(/Starting at\s*\$[0-9.]+\s*\/\s*hr\s*(?:NVIDIA\s+)?(?:H100|H200|B200|A100)/i)
  }
  if (clusterIdx < 0) return []
  const slice = text.slice(Math.max(0, clusterIdx - 80), clusterIdx + 2500)
  const candidates = []
  const nameTok = '((?:NVIDIA\\s+)?(?:H100|H200|B200|A100|MI300X|GB200)(?:\\s+(?:PCIe|SXM\\d*|SXM|\\d+GB)){0,2})'
  const priceRe = /Starting at\s*\$([0-9]+(?:\.[0-9]+)?)\s*\/\s*hr/gi
  let m
  while ((m = priceRe.exec(slice))) {
    const value = Number(m[1])
    if (!(value > 0) || value > 30) continue
    const after = slice.slice(m.index + m[0].length, m.index + m[0].length + 72)
    const before = slice.slice(Math.max(0, m.index - 180), m.index)
    let name = null
    // 优先「型号 … Starting at $」（旧版）；中间不能再有 Starting at
    const prev = [...before.matchAll(new RegExp(nameTok, 'gi'))]
    const beforeHit = prev.at(-1)
    if (beforeHit) {
      const at = before.lastIndexOf(beforeHit[1])
      if (at >= 0 && !/Starting at/i.test(before.slice(at + beforeHit[1].length))) name = beforeHit[1]
    }
    // 新版「Starting at $X/hr NVIDIA H100」
    if (!name) name = after.match(new RegExp(`^\\s*${nameTok}`, 'i'))?.[1]
    if (!name) continue
    const mapped = parseGpuName(name)
    if (!mapped || !WANTED.has(mapped.model)) continue
    candidates.push({
      model: mapped.model,
      variant: mapped.variant,
      count: 1,
      value: round4(value),
      raw: rawSnippet(`${name.trim()} Starting at $${value}/hr`),
    })
  }
  if (!candidates.length) return []

  return pickPreferred(candidates).map((c) => ({
    id: seriesId({ source: 'together', model: c.model, variant: c.variant, pricingModel: 'on_demand', region: null }),
    meta: makeMeta({
      source: 'together',
      model: c.model,
      variant: c.variant,
      pricingModel: 'on_demand',
      region: null,
      label: `Together ${c.model}${c.variant ? ` ${c.variant}` : ''} Clusters 起价`,
      sourceUrl: 'https://www.together.ai/pricing',
    }),
    value: c.value,
    raw: c.raw,
  }))
}

export const PARSERS = {
  lambda: parseLambdaHtml,
  coreweave: parseCoreweaveHtml,
  nebius: parseNebiusHtml,
  together: parseTogetherHtml,
}

async function fetchCdx(pageUrl) {
  const api = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(pageUrl)}&output=json&filter=statuscode:200&collapse=timestamp:6&fl=timestamp,original`
  const res = await fetch(api, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`CDX HTTP ${res.status} ${pageUrl}`)
  const json = await res.json()
  return (json.slice(1) || []).map(([timestamp, original]) => ({ timestamp, original }))
}

async function loadHtml(site, timestamp, original) {
  const dir = join(CACHE_ROOT, site)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `${timestamp}.html`)
  if (existsSync(path) && readFileSync(path).length > 100) {
    return { html: readFileSync(path, 'utf8'), path, cached: true }
  }
  const url = `https://web.archive.org/web/${timestamp}id_/${original}`
  let lastErr
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await sleep(REQUEST_GAP_MS)
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip' },
        signal: AbortSignal.timeout(120_000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      let html
      if (buf[0] === 0x1f && buf[1] === 0x8b) {
        const { gunzipSync } = await import('node:zlib')
        html = gunzipSync(buf).toString('utf8')
      } else {
        html = buf.toString('utf8')
      }
      if (html.length < 50) throw new Error('empty body')
      writeFileSync(path, html)
      return { html, path, cached: false }
    } catch (error) {
      lastErr = error
      await sleep(1500 * attempt)
    }
  }
  throw lastErr
}

export function buildBackfillDoc(results) {
  const series = {}
  const rows = []
  const snapshots = []
  // results: [{ site, timestamp, original, items:[{id,meta,value,raw}] }]
  const seenMonthId = new Set()
  const sorted = results.slice().sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  for (const r of sorted) {
    const date = dayFromTs(r.timestamp)
    const month = monthKey(r.timestamp)
    for (const item of r.items || []) {
      const key = `${month}|${item.id}`
      if (seenMonthId.has(key)) continue
      seenMonthId.add(key)
      series[item.id] = item.meta
      rows.push([date, item.id, item.value, null])
      snapshots.push({
        date,
        id: item.id,
        archiveUrl: archiveUrl(r.timestamp, r.original),
        raw: item.raw,
      })
    }
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    method: 'Internet Archive CDX 月度快照；Lambda/CoreWeave/Nebius/Together 标价页解析为单卡 $/GPU-hour（CoreWeave 整机价÷卡数；Nebius 复用 eu-north1 实时 id）',
    series,
    rows,
    snapshots,
  }
}

async function collectAll({ parseOnly = false } = {}) {
  const results = []
  for (const src of SOURCES) {
    const parser = PARSERS[src.site]
    // 每月只保留一张：跨 page 配置合并 CDX 后按月去重，优先较新 URL 规则由 from/until 控制
    const monthBest = new Map()
    for (const page of src.pages) {
      console.error(`[cdx] ${src.site} ${page.url}`)
      let captures = []
      try {
        captures = await fetchCdx(page.url.replace(/^https?:\/\//, ''))
        // 也试 www
        if (!captures.length && !page.url.includes('www.')) {
          const www = page.url.replace('://', '://www.')
          captures = await fetchCdx(www.replace(/^https?:\/\//, ''))
        }
      } catch (error) {
        console.error(`[cdx] fail ${page.url}: ${error.message}`)
        continue
      }
      await sleep(REQUEST_GAP_MS)
      for (const cap of captures) {
        const day = dayFromTs(cap.timestamp)
        if (page.from && day.replace(/-/g, '') < page.from) continue
        if (page.until && day.replace(/-/g, '') > page.until) continue
        const mk = monthKey(cap.timestamp)
        const prev = monthBest.get(mk)
        // 同月：lambda 新域名优先；否则较早快照（当月第一张）
        if (!prev) {
          monthBest.set(mk, { ...cap, site: src.site })
        } else if (src.site === 'lambda' && /lambda\.ai/.test(cap.original) && /lambdalabs\.com/.test(prev.original)) {
          monthBest.set(mk, { ...cap, site: src.site })
        }
      }
    }

    const list = [...monthBest.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    console.error(`[fetch] ${src.site}: ${list.length} monthly snapshots`)
    for (const cap of list) {
      try {
        let html
        if (parseOnly) {
          const path = join(CACHE_ROOT, src.site, `${cap.timestamp}.html`)
          if (!existsSync(path)) {
            console.error(`  skip missing cache ${src.site} ${cap.timestamp}`)
            continue
          }
          html = readFileSync(path, 'utf8')
        } else {
          const got = await loadHtml(src.site, cap.timestamp, cap.original)
          html = got.html
          console.error(`  ${cap.timestamp} ${got.cached ? 'cache' : 'fetch'} ${html.length}B`)
        }
        const items = parser(html)
        if (!items.length) {
          console.error(`  ${cap.timestamp}: no prices`)
          continue
        }
        console.error(`  ${cap.timestamp}: ${items.map((i) => `${i.id}=${i.value}`).join(', ')}`)
        results.push({ site: src.site, timestamp: cap.timestamp, original: cap.original, items })
      } catch (error) {
        console.error(`  ${cap.timestamp}: FAIL ${error.message}`)
      }
    }
  }
  return results
}

async function main(argv = process.argv.slice(2)) {
  const parseOnly = argv.includes('--parse-only')
  const results = await collectAll({ parseOnly })
  const doc = buildBackfillDoc(results)
  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`)
  console.error(`wrote ${OUT}: series=${Object.keys(doc.series).length} rows=${doc.rows.length} snapshots=${doc.snapshots.length}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
