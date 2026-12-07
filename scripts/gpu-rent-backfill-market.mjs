#!/usr/bin/env node
/**
 * Wayback 回补：vast.ai 型号页 /pricing 总表 + RunPod /pricing。
 * 产出 data-raw/gpu-rent/backfill/wayback-market.json
 *
 * 用法：node scripts/gpu-rent-backfill-market.mjs [--dry-run]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseGpuName, round4, seriesId, UA } from './lib/gpu-rent/common.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'data-raw/gpu-rent/backfill/wayback-market.json')
const CACHE_ROOT = '/private/tmp/claude-501/gpu-wayback-cache'
const REQUEST_GAP_MS = 1600
const MAX_RETRIES = 2

const VAST_MODEL_PAGES = [
  { slug: 'H100-SXM', label: 'H100 SXM' },
  { slug: 'H100-PCIE', label: 'H100 PCIe' },
  { slug: 'H100-NVL', label: 'H100 NVL' },
  { slug: 'H200', label: 'H200' },
  { slug: 'H200-NVL', label: 'H200 NVL' },
  { slug: 'B200', label: 'B200' },
  { slug: 'B300', label: 'B300' },
  { slug: 'A100-PCIE', label: 'A100 PCIe' },
  { slug: 'A100-SXM4', label: 'A100 SXM' },
  { slug: 'A100-SXM', label: 'A100 SXM' },
  { slug: 'A100-SMX4', label: 'A100 SXM' },
]

const RUNPOD_WANTED = new Set(['H100', 'H200', 'B200', 'B300', 'A100', 'MI300X', 'GB200', 'GB300'])

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let lastRequestAt = 0

async function throttledFetch(url, { timeoutMs = 90_000 } = {}) {
  const wait = Math.max(0, REQUEST_GAP_MS - (Date.now() - lastRequestAt))
  if (wait) await sleep(wait)
  lastRequestAt = Date.now()
  let lastErr
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json,text/html,*/*' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { status: res.status })
      return res
    } catch (error) {
      lastErr = error
      if (attempt < MAX_RETRIES) await sleep(1500 * (attempt + 1))
    }
  }
  throw lastErr
}

function archiveUrl(ts, original) {
  return `https://web.archive.org/web/${ts}id_/${original}`
}

function tsToDate(ts) {
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`
}

function monthKey(date) {
  return date.slice(0, 7)
}

async function ensureDir(path) {
  await mkdir(path, { recursive: true })
}

async function readCache(path) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function fetchCdx(url, { matchType } = {}) {
  const params = new URLSearchParams({
    url,
    output: 'json',
    filter: 'statuscode:200',
    collapse: 'timestamp:6',
    fl: 'timestamp,original',
  })
  if (matchType) params.set('matchType', matchType)
  const endpoint = `https://web.archive.org/cdx/search/cdx?${params}`
  const res = await throttledFetch(endpoint)
  const rows = await res.json()
  if (!Array.isArray(rows) || rows.length < 2) return []
  return rows.slice(1).map(([timestamp, original]) => ({ timestamp, original }))
}

async function fetchHtmlCached(site, key, ts, original) {
  const dir = join(CACHE_ROOT, site)
  await ensureDir(dir)
  const path = join(dir, `${key}-${ts}.html`)
  const cached = await readCache(path)
  if (cached != null && cached.length > 0) return cached
  const res = await throttledFetch(archiveUrl(ts, original))
  const buf = Buffer.from(await res.arrayBuffer())
  let text
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    const { gunzipSync } = await import('node:zlib')
    text = gunzipSync(buf).toString('utf8')
  } else {
    text = buf.toString('utf8')
  }
  await writeFile(path, text)
  return text
}

function extractNextData(html) {
  const m = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (!m) return null
  try {
    return JSON.parse(m[1])
  } catch {
    return null
  }
}

function mapVastLabel(label) {
  const mapped = parseGpuName(label)
  if (!mapped) return null
  return mapped
}

/** 从 gpuPricing / 总表条目抽出可用价；结构不认识 → null */
export function extractVastPricingStats(stats) {
  if (!stats || typeof stats !== 'object') return null
  const min = Number(stats.min)
  const max = Number(stats.max)
  const median = Number(stats.median)
  const average = Number(stats.average)
  // 早期型号页只有单一 listed price
  const listed = Number(stats.price)
  const out = {}
  if (Number.isFinite(min) && min > 0) out.min = round4(min)
  if (Number.isFinite(max) && max > 0) out.max = round4(max)
  if (Number.isFinite(median) && median > 0) out.median = round4(median)
  if (Number.isFinite(average) && average > 0) out.average = round4(average)
  if (Number.isFinite(listed) && listed > 0) out.listed = round4(listed)
  if (!out.min && !out.max && !out.median && !out.average && !out.listed) return null
  return out
}

/**
 * 解析 vast 型号页。优先 __NEXT_DATA__.gpuPricing；否则读「ranging from $a/hr to $b/hr」。
 * 结构变了（无价格）→ []，不猜。
 */
export function parseVastModelPage(html, { modelLabel, sourceUrl } = {}) {
  const mapped = mapVastLabel(modelLabel || '')
  if (!mapped) return []
  const next = extractNextData(html)
  let stats = extractVastPricingStats(next?.props?.pageProps?.gpuPricing)
  let rawSnippet = null

  if (!stats) {
    const text = String(html || '').replace(/<!--\s*-->/g, '')
    const m = text.match(/ranging from[\s\S]{0,40}?\$([0-9]+(?:\.[0-9]+)?)\/hr[\s\S]{0,40}?\$([0-9]+(?:\.[0-9]+)?)\/hr/i)
    if (m) {
      stats = extractVastPricingStats({ min: Number(m[1]), max: Number(m[2]) })
      rawSnippet = m[0].replace(/\s+/g, ' ').slice(0, 180)
    }
  } else {
    const text = String(html || '').replace(/<!--\s*-->/g, '')
    const m = text.match(/You can rent[\s\S]{0,120}?ranging from[\s\S]{0,80}?\$[0-9.]+\/hr[\s\S]{0,60}?\$[0-9.]+\/hr/i)
    rawSnippet = (m?.[0] || `gpuPricing ${JSON.stringify(stats)}`).replace(/\s+/g, ' ').slice(0, 220)
  }
  if (!stats) return []

  return vastStatsToQuotes(stats, {
    mapped,
    sourceUrl: sourceUrl || null,
    raw: rawSnippet || JSON.stringify(stats),
  })
}

/**
 * 解析 vast.ai/pricing 总表页 vastPricingData.gpus。
 */
export function parseVastPricingOverview(html) {
  const next = extractNextData(html)
  const gpus = next?.props?.pageProps?.vastPricingData?.gpus
  if (!gpus || typeof gpus !== 'object') return []
  const out = []
  for (const [key, statsRaw] of Object.entries(gpus)) {
    const mapped = mapVastLabel(String(key).replace(/-/g, ' '))
    if (!mapped || !['H100', 'H200', 'B200', 'B300', 'A100'].includes(mapped.model)) continue
    const stats = extractVastPricingStats(statsRaw)
    if (!stats) continue
    out.push(...vastStatsToQuotes(stats, {
      mapped,
      sourceUrl: 'https://vast.ai/pricing',
      raw: `${key} ${JSON.stringify(stats)}`.slice(0, 220),
      fromOverview: true,
    }))
  }
  return out
}

function vastStatsToQuotes(stats, { mapped, sourceUrl, raw, fromOverview = false }) {
  const quotes = []
  const base = {
    source: 'vast-archive',
    model: mapped.model,
    variant: mapped.variant,
    kind: 'market',
    region: null,
    unit: 'gpu_hour',
    sourceUrl,
    raw,
  }
  const where = fromOverview ? 'Vast 总表页' : 'Vast 型号页'

  const name = `${mapped.model}${mapped.variant ? ` ${mapped.variant}` : ''}`
  // 中位 > 平均 > 早期单一 listed price；区间低/高有则另存
  if (stats.median != null) {
    quotes.push({
      ...base,
      pricingModel: 'page_median',
      value: stats.median,
      label: `${where} ${name} 标价中位`,
    })
  } else if (stats.average != null) {
    quotes.push({
      ...base,
      pricingModel: 'page_average',
      value: stats.average,
      label: `${where} ${name} 标价平均`,
    })
  } else if (stats.listed != null) {
    quotes.push({
      ...base,
      pricingModel: 'page_price',
      value: stats.listed,
      label: `${where} ${name} 标价`,
    })
  }
  if (stats.min != null) {
    quotes.push({
      ...base,
      pricingModel: 'range_low',
      value: stats.min,
      label: `${where}标的价格区间下限 ${name}`,
    })
  }
  if (stats.max != null) {
    quotes.push({
      ...base,
      pricingModel: 'range_high',
      value: stats.max,
      label: `${where}标的价格区间上限 ${name}`,
    })
  }
  return quotes.map((q) => ({ ...q, id: seriesId(q) }))
}

/** RunPod 短名补 variant，对齐实时 GraphQL id */
export function normalizeRunpodName(name, id = '') {
  const raw = `${id} ${name}`.trim()
  let mapped = parseGpuName(raw) ?? parseGpuName(name)
  if (!mapped) return null
  // 官网短名 H200 / B300 无变体时，实时序列用 SXM
  if (!mapped.variant) {
    if (mapped.model === 'H200' && !/NVL/i.test(raw)) mapped = { ...mapped, variant: 'SXM' }
    if (mapped.model === 'B300') mapped = { ...mapped, variant: 'SXM' }
  }
  if (!RUNPOD_WANTED.has(mapped.model)) return null
  return mapped
}

function plausibleCommunity(community, secure) {
  if (!(Number.isFinite(community) && community > 0)) return false
  if (!(Number.isFinite(secure) && secure > 0)) return true
  const ratio = community / secure
  return ratio >= 0.4 && ratio <= 1
}

/**
 * 解析 RunPod 定价页：旧版 __NEXT_DATA__.data.gpu；Webflow data-*；新版 JSON-LD。
 * 复用实时 id（runpod:...:community|secure:-）。
 */
export function parseRunpodPricingPage(html, { sourceUrl } = {}) {
  const next = extractNextData(html)
  const gpuMap = next?.props?.pageProps?.data?.gpu
  if (gpuMap && typeof gpuMap === 'object') {
    return parseRunpodGpuMap(gpuMap, sourceUrl)
  }
  const fromAttrs = parseRunpodDataAttrs(html, sourceUrl)
  if (fromAttrs.length) return fromAttrs
  return parseRunpodLdJson(html, sourceUrl)
}

/** Webflow CMS：data-community-cloud-price / data-secure[-cloud-price] */
export function parseRunpodDataAttrs(html, sourceUrl) {
  const out = []
  const modelRe = />(H100 SXM|H100 PCIe|H100 NVL|H200 SXM|H200 NVL|H200|B200|B300|A100 SXM|A100 PCIe|MI300X)</g
  let match
  const text = String(html || '')
  while ((match = modelRe.exec(text))) {
    const name = match[1]
    // 跳过 sr-only / 无障碍重复锚点，避免吃到下一行的价
    const before = text.slice(Math.max(0, match.index - 60), match.index)
    if (/sr-only|clickable_link/i.test(before)) continue
    const window = text.slice(match.index, match.index + 900)
    const community = Number(
      window.match(/data-community-cloud-price="([0-9.]+)"/)?.[1]
      ?? window.match(/data-community="([0-9.]+)"/)?.[1],
    )
    const secure = Number(
      window.match(/data-secure-cloud-price="([0-9.]+)"/)?.[1]
      ?? window.match(/data-secure="([0-9.]+)"/)?.[1],
    )
    if (!Number.isFinite(community) && !Number.isFinite(secure)) continue
    const mapped = normalizeRunpodName(name)
    if (!mapped) continue
    const labelBase = `RunPod ${mapped.model}${mapped.variant ? ` ${mapped.variant}` : ''}`
    const raw = `${name} community=${community} secure=${secure}`
    if (plausibleCommunity(community, secure)) {
      const q = {
        source: 'runpod', model: mapped.model, variant: mapped.variant, kind: 'neocloud',
        pricingModel: 'community', region: null, unit: 'gpu_hour',
        value: round4(community), label: `${labelBase} Community`,
        sourceUrl: sourceUrl || 'https://www.runpod.io/pricing', raw,
      }
      out.push({ ...q, id: seriesId(q) })
    }
    if (Number.isFinite(secure) && secure > 0) {
      const q = {
        source: 'runpod', model: mapped.model, variant: mapped.variant, kind: 'neocloud',
        pricingModel: 'secure', region: null, unit: 'gpu_hour',
        value: round4(secure), label: `${labelBase} Secure`,
        sourceUrl: sourceUrl || 'https://www.runpod.io/pricing', raw,
      }
      out.push({ ...q, id: seriesId(q) })
    }
  }
  // 同 id 保留首次出现（页面主列表），不取最低价以免串行
  const best = new Map()
  for (const q of out) {
    if (!best.has(q.id)) best.set(q.id, q)
  }
  return [...best.values()]
}

function parseRunpodGpuMap(gpuMap, sourceUrl) {
  const out = []
  for (const gpu of Object.values(gpuMap)) {
    const mapped = normalizeRunpodName(gpu?.displayName || '', gpu?.id || '')
    if (!mapped) continue
    const community = Number(gpu?.communityPrice)
    const secure = Number(gpu?.securePrice)
    const labelBase = `RunPod ${mapped.model}${mapped.variant ? ` ${mapped.variant}` : ''}`
    const rawBase = `${gpu?.id || gpu?.displayName}: community=${community} secure=${secure}`

    if (plausibleCommunity(community, secure)) {
      const q = {
        source: 'runpod', model: mapped.model, variant: mapped.variant, kind: 'neocloud',
        pricingModel: 'community', region: null, unit: 'gpu_hour',
        value: round4(community), label: `${labelBase} Community`,
        sourceUrl: sourceUrl || 'https://www.runpod.io/pricing',
        raw: rawBase,
      }
      out.push({ ...q, id: seriesId(q) })
    }
    if (Number.isFinite(secure) && secure > 0) {
      const q = {
        source: 'runpod', model: mapped.model, variant: mapped.variant, kind: 'neocloud',
        pricingModel: 'secure', region: null, unit: 'gpu_hour',
        value: round4(secure), label: `${labelBase} Secure`,
        sourceUrl: sourceUrl || 'https://www.runpod.io/pricing',
        raw: rawBase,
      }
      out.push({ ...q, id: seriesId(q) })
    }
  }
  // 同 id 留低价
  const best = new Map()
  for (const q of out) {
    const prev = best.get(q.id)
    if (!prev || q.value < prev.value) best.set(q.id, q)
  }
  return [...best.values()]
}

function parseRunpodLdJson(html, sourceUrl) {
  const blocks = [...String(html || '').matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
  const out = []
  for (const block of blocks) {
    let json
    try { json = JSON.parse(block[1]) } catch { continue }
    const nodes = json?.['@graph'] ? json['@graph'] : (Array.isArray(json) ? json : [json])
    for (const node of nodes) {
      const name = String(node?.name || '').replace(/\s+GPU on Runpod$/i, '').trim()
      const desc = String(node?.description || '')
      if (!name || !/Community Cloud|Secure Cloud/i.test(desc)) continue
      const mapped = normalizeRunpodName(name)
      if (!mapped) continue
      const cm = desc.match(/Community Cloud\s*\$([0-9]+(?:\.[0-9]+)?)\/hr/i)
      const sm = desc.match(/Secure Cloud\s*\$([0-9]+(?:\.[0-9]+)?)\/hr/i)
      const community = cm ? Number(cm[1]) : NaN
      const secure = sm ? Number(sm[1]) : NaN
      const labelBase = `RunPod ${mapped.model}${mapped.variant ? ` ${mapped.variant}` : ''}`
      const raw = desc.slice(0, 220)
      if (plausibleCommunity(community, secure)) {
        const q = {
          source: 'runpod', model: mapped.model, variant: mapped.variant, kind: 'neocloud',
          pricingModel: 'community', region: null, unit: 'gpu_hour',
          value: round4(community), label: `${labelBase} Community`,
          sourceUrl: sourceUrl || 'https://www.runpod.io/pricing', raw,
        }
        out.push({ ...q, id: seriesId(q) })
      }
      if (Number.isFinite(secure) && secure > 0) {
        const q = {
          source: 'runpod', model: mapped.model, variant: mapped.variant, kind: 'neocloud',
          pricingModel: 'secure', region: null, unit: 'gpu_hour',
          value: round4(secure), label: `${labelBase} Secure`,
          sourceUrl: sourceUrl || 'https://www.runpod.io/pricing', raw,
        }
        out.push({ ...q, id: seriesId(q) })
      }
    }
  }
  const best = new Map()
  for (const q of out) {
    const prev = best.get(q.id)
    if (!prev || q.value < prev.value) best.set(q.id, q)
  }
  return [...best.values()]
}

function isOverviewUrl(url) {
  return /vast\.ai\/pricing\/?$/.test(String(url || ''))
}

function upsertMonth(bucket, date, id, value, meta, snapshot) {
  const mk = monthKey(date)
  const key = `${mk}|${id}`
  const prev = bucket.get(key)
  const curOverview = isOverviewUrl(meta?.sourceUrl)
  if (prev) {
    const prevOverview = isOverviewUrl(prev.meta?.sourceUrl)
    // 型号页优先于总表；同来源保留更早日期
    if (!prevOverview && curOverview) return
    if (prevOverview && !curOverview) {
      bucket.set(key, { date, id, value, meta, snapshot, month: mk })
      return
    }
    if (prev.date <= date) return
  }
  bucket.set(key, { date, id, value, meta, snapshot, month: mk })
}

function preferModelPageOverOverview(bucket) {
  return bucket
}

async function collectVast(bucket, log) {
  // 型号页：用已缓存的 prefix CDX 或现拉
  let prefixRows
  const prefixCache = join(CACHE_ROOT, 'cdx/vast-gpu-prefix.json')
  if (existsSync(prefixCache)) {
    const raw = JSON.parse(await readFile(prefixCache, 'utf8'))
    prefixRows = raw.slice(1).map(([timestamp, original]) => ({ timestamp, original }))
  } else {
    await ensureDir(join(CACHE_ROOT, 'cdx'))
    prefixRows = await fetchCdx('vast.ai/pricing/gpu/', { matchType: 'prefix' })
    await writeFile(prefixCache, JSON.stringify([['timestamp', 'original'], ...prefixRows.map((r) => [r.timestamp, r.original])], null, 0))
  }

  const bySlug = new Map(VAST_MODEL_PAGES.map((p) => [p.slug, p]))
  const wanted = [...bySlug.keys()]

  for (const slug of wanted) {
    const meta = bySlug.get(slug)
    const snaps = prefixRows
      .filter((r) => {
        try {
          const u = new URL(r.original)
          const path = u.pathname.replace(/\/$/, '')
          return path.endsWith(`/pricing/gpu/${slug}`) && ![...u.searchParams.keys()].length
        } catch {
          return false
        }
      })
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp))

    log(`vast model ${slug}: ${snaps.length} monthly snaps`)
    for (const snap of snaps) {
      try {
        const html = await fetchHtmlCached('vast', slug, snap.timestamp, snap.original)
        const quotes = parseVastModelPage(html, {
          modelLabel: meta.label,
          sourceUrl: `https://vast.ai/pricing/gpu/${slug}`,
        })
        if (!quotes.length) {
          log(`  ${snap.timestamp}: skip (unparseable)`)
          continue
        }
        const date = tsToDate(snap.timestamp)
        for (const q of quotes) {
          upsertMonth(bucket, date, q.id, q.value, q, {
            date,
            id: q.id,
            archiveUrl: `https://web.archive.org/web/${snap.timestamp}/${snap.original}`,
            raw: q.raw,
          })
        }
        log(`  ${snap.timestamp}: ${quotes.map((q) => `${q.pricingModel}=${q.value}`).join(', ')}`)
      } catch (error) {
        log(`  ${snap.timestamp}: FAIL ${error.message}`)
      }
    }
  }

  // 总表页补洞
  let overviewRows
  const ovCache = join(CACHE_ROOT, 'cdx/vast-pricing.json')
  if (existsSync(ovCache)) {
    const raw = JSON.parse(await readFile(ovCache, 'utf8'))
    overviewRows = raw.slice(1).map(([timestamp, original]) => ({ timestamp, original }))
  } else {
    overviewRows = await fetchCdx('vast.ai/pricing')
    await writeFile(ovCache, JSON.stringify([['timestamp', 'original'], ...overviewRows.map((r) => [r.timestamp, r.original])], null, 0))
  }
  // 只要精确 /pricing
  overviewRows = overviewRows.filter((r) => {
    try {
      const u = new URL(r.original)
      return u.pathname.replace(/\/$/, '') === '/pricing'
    } catch { return false }
  })
  log(`vast overview: ${overviewRows.length} snaps`)
  for (const snap of overviewRows) {
    try {
      const html = await fetchHtmlCached('vast', 'pricing', snap.timestamp, snap.original)
      const quotes = parseVastPricingOverview(html)
      if (!quotes.length) {
        log(`  overview ${snap.timestamp}: skip`)
        continue
      }
      const date = tsToDate(snap.timestamp)
      for (const q of quotes) {
        upsertMonth(bucket, date, q.id, q.value, q, {
          date,
          id: q.id,
          archiveUrl: `https://web.archive.org/web/${snap.timestamp}/${snap.original}`,
          raw: q.raw,
        })
      }
      log(`  overview ${snap.timestamp}: ${quotes.length} quotes`)
    } catch (error) {
      log(`  overview ${snap.timestamp}: FAIL ${error.message}`)
    }
  }
}

async function collectRunpod(bucket, log) {
  const urls = [
    'www.runpod.io/pricing',
    'runpod.io/pricing',
    'www.runpod.io/gpu-instance/pricing',
    'runpod.io/gpu-instance/pricing',
  ]
  const seenTs = new Set()
  const snaps = []
  for (const url of urls) {
    let rows
    const cachePath = join(CACHE_ROOT, 'cdx', `runpod-${url.replace(/\W+/g, '_')}.json`)
    if (existsSync(cachePath)) {
      const raw = JSON.parse(await readFile(cachePath, 'utf8'))
      rows = raw.slice(1).map(([timestamp, original]) => ({ timestamp, original }))
    } else {
      await ensureDir(join(CACHE_ROOT, 'cdx'))
      rows = await fetchCdx(url)
      await writeFile(cachePath, JSON.stringify([['timestamp', 'original'], ...rows.map((r) => [r.timestamp, r.original])], null, 0))
    }
    for (const r of rows) {
      const k = `${r.timestamp}|${r.original}`
      if (seenTs.has(k)) continue
      seenTs.add(k)
      snaps.push(r)
    }
  }
  snaps.sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  // 每月只留第一张（跨 URL 去重按月）
  const firstPerMonth = new Map()
  for (const s of snaps) {
    const mk = s.timestamp.slice(0, 6)
    if (!firstPerMonth.has(mk)) firstPerMonth.set(mk, s)
  }
  const monthly = [...firstPerMonth.values()]
  log(`runpod: ${monthly.length} monthly snaps (from ${snaps.length} raw)`)

  for (const snap of monthly) {
    try {
      const html = await fetchHtmlCached('runpod', 'pricing', snap.timestamp, snap.original)
      const quotes = parseRunpodPricingPage(html, { sourceUrl: 'https://www.runpod.io/pricing' })
      if (!quotes.length) {
        log(`  ${snap.timestamp}: skip`)
        continue
      }
      const date = tsToDate(snap.timestamp)
      for (const q of quotes) {
        upsertMonth(bucket, date, q.id, q.value, q, {
          date,
          id: q.id,
          archiveUrl: `https://web.archive.org/web/${snap.timestamp}/${snap.original}`,
          raw: q.raw,
        })
      }
      const h100 = quotes.filter((q) => q.model === 'H100' && q.variant === 'SXM')
      log(`  ${snap.timestamp}: ${quotes.length} quotes; H100 SXM ${h100.map((q) => `${q.pricingModel}=${q.value}`).join(' ')}`)
    } catch (error) {
      log(`  ${snap.timestamp}: FAIL ${error.message}`)
    }
  }
}

function buildDocument(bucket) {
  const preferred = preferModelPageOverOverview(bucket)
  const series = {}
  const rows = []
  const snapshots = []
  for (const item of [...preferred.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    const m = item.meta
    series[item.id] = {
      source: m.source,
      model: m.model,
      variant: m.variant ?? null,
      kind: m.kind,
      pricingModel: m.pricingModel,
      region: m.region ?? null,
      unit: m.unit,
      label: m.label,
      sourceUrl: m.sourceUrl ?? null,
    }
    rows.push([item.date, item.id, item.value, null])
    snapshots.push(item.snapshot)
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    method: 'Internet Archive CDX 月度快照：RunPod pricing NEXT_DATA/ld+json community&secure，复用实时 id（Vast 型号页存档口径不稳，默认不收，--with-vast 可复看）',
    series,
    rows,
    snapshots,
  }
}

async function main(argv = process.argv.slice(2)) {
  const dry = argv.includes('--dry-run')
  const log = (...args) => console.error(...args)
  await ensureDir(CACHE_ROOT)
  await ensureDir(join(ROOT, 'data-raw/gpu-rent/backfill'))

  const bucket = new Map()
  // Vast 型号页存档默认不进图：区间下限常是单笔极端挂牌（如 $0.20），均价/中位随页面改版切换口径、每段只有几个点。
  // 需要复看时加 --with-vast（manager 2026-12-07 决定）。
  if (argv.includes('--with-vast')) await collectVast(bucket, log)
  await collectRunpod(bucket, log)

  const doc = buildDocument(bucket)
  log(`series=${Object.keys(doc.series).length} rows=${doc.rows.length} snapshots=${doc.snapshots.length}`)
  if (dry) {
    console.log(JSON.stringify({ series: Object.keys(doc.series).length, rows: doc.rows.length }, null, 2))
    return doc
  }
  await writeFile(OUT, `${JSON.stringify(doc, null, 2)}\n`)
  log(`wrote ${OUT}`)
  return doc
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
