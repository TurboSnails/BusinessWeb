/**
 * 从指数全景 data-bundle 抽出收益归因用的基准日线，写成独立静态 JSON：
 *   data/return-benchmark-<id>.json
 *
 * build 写入 dist；dev 中间件按白名单路径现算。不改 public/，不接受任意文件名。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUNDLE, PUBLIC_DIR, validateBundle } from '../scripts/index-panorama-sync.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(__dirname, '..')
export const defaultBundlePath = path.join(PUBLIC_DIR, BUNDLE)

/** 严格按代码 + 名称抽取；id 即文件名白名单。 */
export const RETURN_BENCHMARK_SPECS = Object.freeze([
  Object.freeze({ id: 'csi300', code: '000300.SH', name: '沪深300', currency: 'CNY' }),
  Object.freeze({ id: 'csi500', code: '000905.SH', name: '中证500', currency: 'CNY' }),
  Object.freeze({ id: 'chinext', code: '399006.SZ', name: '创业板指', currency: 'CNY' }),
  Object.freeze({ id: 'spx', code: 'SPX.US', name: '标普500', currency: 'USD' }),
  Object.freeze({ id: 'ndx', code: 'NDX.US', name: '纳斯达克100', currency: 'USD' }), // 2026-12-19 指数全景把纳斯达克综指换成纳斯达克100
])

export const RETURN_BENCHMARK_IDS = Object.freeze(RETURN_BENCHMARK_SPECS.map(s => s.id))

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ID_SET = new Set(RETURN_BENCHMARK_IDS)

export function returnBenchmarkFileName(id) {
  if (!ID_SET.has(id)) throw new Error(`未知收益基准 id：${id}`)
  return `return-benchmark-${id}.json`
}

export function returnBenchmarkRelativePath(id) {
  return path.posix.join('data', returnBenchmarkFileName(id))
}

/** 识别 /data/return-benchmark-<id>.json 与 Pages 前缀 /BusinessWeb/...；非白名单 id 返回 null。 */
export function matchReturnBenchmarkRequest(urlPath) {
  const clean = (urlPath || '').split('?')[0]
  const m = clean.match(/^\/?(?:BusinessWeb\/)?data\/return-benchmark-([a-z0-9]+)\.json$/i)
  if (!m) return null
  const id = m[1].toLowerCase()
  return ID_SET.has(id) ? { id } : null
}

const isDate = (s) => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const isPrice = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0

/**
 * 从指数条目的 d / price 抽出非空收盘点位；排除 null、非有限、≤0，并校验日期轴升序无重复。
 * @returns {{ prices: [string, number][], skipped: number }}
 */
export function extractClosePrices(series, label = series?.code ?? '指数') {
  const dates = series?.d
  const prices = series?.price
  if (!Array.isArray(dates) || !Array.isArray(prices)) throw new Error(`${label} 缺少 d/price`)
  if (dates.length !== prices.length) throw new Error(`${label} d/price 长度不一致（${dates.length} ≠ ${prices.length}）`)
  if (dates.length === 0) throw new Error(`${label} 日期轴为空`)

  const out = []
  let skipped = 0
  let prev = ''
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i]
    if (!isDate(date)) throw new Error(`${label} 日期无效：${String(date)}`)
    if (prev) {
      if (date < prev) throw new Error(`${label} 日期未升序：${date} 早于 ${prev}`)
      if (date === prev) throw new Error(`${label} 日期重复：${date}`)
    }
    prev = date
    const value = prices[i]
    if (value === null || value === undefined) { skipped += 1; continue }
    if (!isPrice(value)) throw new Error(`${label} 价格无效：${String(value)}（${date}）`)
    out.push([date, value])
  }
  if (out.length === 0) throw new Error(`${label} 无有效收盘点位`)
  return { prices: out, skipped }
}

/** 必须同时命中 code 与 name，防止错配。 */
export function pickIndexByCodeAndName(indices, code, name) {
  if (!Array.isArray(indices)) throw new Error('indices 不是数组')
  const hits = indices.filter(s => s && s.code === code && s.name === name)
  if (hits.length === 0) throw new Error(`找不到 ${code}（${name}）`)
  if (hits.length > 1) throw new Error(`${code}（${name}）重复 ${hits.length} 条`)
  return hits[0]
}

/** 用户易读来源；历史缓存原上游未核时保留「未标注/未验证」字样。 */
export function readablePriceSource(series) {
  const src = series?.sources?.price
  const code = series?.code ?? ''
  const name = series?.name ?? ''
  const head = `指数全景 ${code} ${name}`
  if (!src || typeof src !== 'object') return `${head}：日线收盘（来源标注缺失）`
  const label = typeof src.label === 'string' && src.label ? src.label : '日线收盘'
  const method = typeof src.method === 'string' ? src.method.trim() : ''
  return method ? `${head}：${label}；${method}` : `${head}：${label}`
}

/**
 * @param {object} data validateBundle 成功后的 data
 * @param {{ id: string, code: string, name: string, currency: string }} spec
 */
export function buildReturnBenchmarkPayload(data, spec) {
  const series = pickIndexByCodeAndName(data.indices, spec.code, spec.name)
  const { prices, skipped } = extractClosePrices(series, `${spec.code} ${spec.name}`)
  return {
    id: spec.id,
    code: spec.code,
    name: spec.name,
    currency: spec.currency,
    asOf: data.asOf,
    generatedAt: data.generatedAt ?? null,
    prices,
    skipped,
    source: readablePriceSource(series),
  }
}

/** 解析并校验 bundle 文本，抽出全部白名单基准。失败抛错（含 validate 错误）。 */
export function buildAllReturnBenchmarks(bundleText) {
  const { data, errors } = validateBundle(bundleText)
  if (errors.length) throw new Error(`data-bundle 校验失败：${errors[0]}`)
  if (!data) throw new Error('data-bundle 无数据')
  const out = {}
  for (const spec of RETURN_BENCHMARK_SPECS) {
    out[spec.id] = buildReturnBenchmarkPayload(data, spec)
  }
  return out
}

export function readBundleText(bundlePath = defaultBundlePath) {
  return fs.readFileSync(bundlePath, 'utf8')
}

/** 写出到 outDir/data/return-benchmark-*.json，返回统计。 */
export function writeAllReturnBenchmarks(outDir, bundlePath = defaultBundlePath) {
  const payloads = buildAllReturnBenchmarks(readBundleText(bundlePath))
  let bytes = 0
  const files = []
  for (const id of RETURN_BENCHMARK_IDS) {
    const rel = returnBenchmarkRelativePath(id)
    const dest = path.join(outDir, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    const text = JSON.stringify(payloads[id])
    fs.writeFileSync(dest, text)
    bytes += Buffer.byteLength(text)
    files.push(rel)
  }
  return { files, bytes, asOf: payloads.csi300.asOf, counts: Object.fromEntries(RETURN_BENCHMARK_IDS.map(id => [id, payloads[id].prices.length])) }
}

function sendJson(res, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(text)
}

function sendNotFound(res, message) {
  res.statusCode = 404
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify({ error: message }))
}

/**
 * Vite 插件：dev 中间件按白名单现算；build 写入 dist。
 * @param {{ bundlePath?: string }} [options]
 */
export function returnBenchmarksPlugin(options = {}) {
  const bundlePath = options.bundlePath || defaultBundlePath
  let cache = null
  const getPayloads = () => {
    if (!cache) cache = buildAllReturnBenchmarks(readBundleText(bundlePath))
    return cache
  }

  return {
    name: 'businessweb-return-benchmarks',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const matched = matchReturnBenchmarkRequest(req.url || '')
        if (!matched) return next()
        try {
          cache = null
          const payloads = getPayloads()
          const payload = payloads[matched.id]
          if (!payload) return sendNotFound(res, `return benchmark not found: ${matched.id}`)
          return sendJson(res, payload)
        } catch (err) {
          server.config.logger.error(`[return-benchmarks] ${err instanceof Error ? err.message : err}`)
          res.statusCode = 500
          res.end('return benchmark error')
        }
      })
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir
      if (!outDir) return
      try {
        cache = null
        const stats = writeAllReturnBenchmarks(outDir, bundlePath)
        this.info(`[return-benchmarks] wrote ${stats.files.length} files, ${(stats.bytes / 1024).toFixed(0)} KB, asOf ${stats.asOf}`)
      } catch (err) {
        this.error(`[return-benchmarks] ${err instanceof Error ? err.message : err}`)
      }
    },
  }
}
