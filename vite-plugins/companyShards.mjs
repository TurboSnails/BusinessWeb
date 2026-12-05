/**
 * 按公司切分详情数据：从全市场 JSON 生成 data/company/{market}/{code}.json。
 * build 写入 dist；dev 中间件按需现切。源 public/data 不改动、不提交分片。
 *
 * resolved：与前端同一套 companyCore 合并后的最终公司（src/data/companyShardBuild.ts，esbuild 打包后在 Node 里执行），
 * 详情页拿到就直接用，不再下载 companyCore / A 股研究分册 / 港股与 ADR 详情包；合并不出公司时为 null。
 * company 仍是补全 JSON 原行：旧前端（部署切换期间仍开着的页面）不认 resolved，照旧拿 company 自己合并。
 * 合并不是幂等的（行情刷新会追加备注），所以不能把合并结果塞进 company 让旧前端再合并一次。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { datasetPayload } from '../scripts/lib/dataset-envelope.mjs'
import { loadTsModule } from './loadTsModule.mjs'

export const SHARD_MARKETS = Object.freeze(['us', 'cn', 'hk', 'adr', 'ndx'])
export const HAS_GENERATED = Object.freeze({ us: true, cn: true, hk: true, adr: true, ndx: false })

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const defaultPublicDataDir = path.resolve(__dirname, '../public/data')
const RESOLVED_ENTRY = path.resolve(__dirname, '../src/data/companyShardBuild.ts')

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** 从源 JSON 建索引（公司 / 估值文档 / 林奇） */
export function indexCompanySources(dataDir = defaultPublicDataDir) {
  const companies = new Map()
  const valuationDocs = new Map()
  const valuationByCode = new Map()
  // 统一外壳：映射 / 数组在 data 里；旧格式整份即载荷
  const lynch = datasetPayload(JSON.parse(fs.readFileSync(path.join(dataDir, 'lynch.json'), 'utf8')))
  if (!isRecord(lynch)) throw new Error('lynch.json 不是对象')

  for (const market of SHARD_MARKETS) {
    if (HAS_GENERATED[market]) {
      const list = datasetPayload(JSON.parse(fs.readFileSync(path.join(dataDir, `${market}.json`), 'utf8')))
      if (!Array.isArray(list)) throw new Error(`${market}.json 不是数组`)
      for (const row of list) {
        if (!isRecord(row) || typeof row.code !== 'string') continue
        companies.set(`${market}:${row.code}`, row)
      }
    }
    const valPath = path.join(dataDir, 'company-valuations', `${market}.json`)
    if (!fs.existsSync(valPath)) continue
    const doc = JSON.parse(fs.readFileSync(valPath, 'utf8'))
    if (!isRecord(doc) || !Array.isArray(doc.records)) continue
    valuationDocs.set(market, { schemaVersion: doc.schemaVersion, asOf: doc.asOf })
    for (const rec of doc.records) {
      if (!isRecord(rec) || typeof rec.code !== 'string') continue
      valuationByCode.set(`${market}:${rec.code}`, rec)
    }
  }
  return { companies, valuationDocs, valuationByCode, lynch }
}

/** 收集某市场应生成分片的代码集合；resolvedCodes：合并后才有的公司（只有手工研究页、不在补全 JSON 里） */
export function codesForMarket(index, market, resolvedCodes = []) {
  const codes = new Set(resolvedCodes)
  for (const key of index.companies.keys()) {
    if (key.startsWith(`${market}:`)) codes.add(key.slice(market.length + 1))
  }
  for (const key of index.valuationByCode.keys()) {
    if (key.startsWith(`${market}:`)) codes.add(key.slice(market.length + 1))
  }
  for (const key of Object.keys(index.lynch)) {
    if (key.startsWith(`${market}:`)) codes.add(key.slice(market.length + 1))
  }
  return [...codes].sort()
}

/** 单家分片：company / valuationDoc / lynch 与源 JSON 对应记录逐字段一致；resolved 为合并后的公司（没给为 null） */
export function buildCompanyShard(index, market, code, resolved = null) {
  const key = `${market}:${code}`
  const company = index.companies.get(key) ?? null
  const record = index.valuationByCode.get(key) ?? null
  const meta = index.valuationDocs.get(market)
  const valuationDoc = record && meta
    ? { schemaVersion: meta.schemaVersion, asOf: meta.asOf, records: [record] }
    : null
  const lynch = Object.prototype.hasOwnProperty.call(index.lynch, key) ? index.lynch[key] : null
  return { market, code, company, valuationDoc, lynch, resolved }
}

export function shardRelativePath(market, code) {
  return path.posix.join('data/company', market, `${code}.json`)
}

const SHARD_PATH_RE = /^\/?(?:BusinessWeb\/)?data\/company\/([a-z]+)\/([^/]+)\.json$/i

export function matchShardRequest(urlPath) {
  const clean = (urlPath || '').split('?')[0]
  const m = clean.match(SHARD_PATH_RE)
  if (!m) return null
  const market = m[1].toLowerCase()
  if (!SHARD_MARKETS.includes(market)) return null
  let code
  try {
    code = decodeURIComponent(m[2])
  } catch {
    return null
  }
  return { market, code }
}

function sendJson(res, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(text)
}

function sendNotFound(res) {
  res.statusCode = 404
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify({ error: 'company shard not found' }))
}

const readerFor = (dataDir) => async (relativePath) => {
  try {
    return JSON.parse(await fs.promises.readFile(path.join(dataDir, relativePath), 'utf8'))
  } catch {
    return undefined
  }
}

/** 全部市场的合并后公司：Map<market, Map<code, Company>>（esbuild 打包 companyShardBuild.ts 后执行） */
export async function buildAllResolvedCompanies(dataDir = defaultPublicDataDir) {
  const { buildResolvedCompanies } = await loadTsModule(RESOLVED_ENTRY, 'company-shards-')
  const readJson = readerFor(dataDir)
  const out = new Map()
  for (const market of SHARD_MARKETS) out.set(market, await buildResolvedCompanies(market, readJson))
  return out
}

/** 写入全部市场分片，返回统计 */
export async function writeAllCompanyShards(outDir, dataDir = defaultPublicDataDir) {
  const index = indexCompanySources(dataDir)
  const resolvedByMarket = await buildAllResolvedCompanies(dataDir)
  let files = 0
  let bytes = 0
  let resolvedFiles = 0
  const byMarket = {}
  for (const market of SHARD_MARKETS) {
    const resolved = resolvedByMarket.get(market)
    const codes = codesForMarket(index, market, resolved.keys())
    byMarket[market] = { codes: codes.length, bytes: 0 }
    for (const code of codes) {
      const shard = buildCompanyShard(index, market, code, resolved.get(code) ?? null)
      if (shard.resolved) resolvedFiles += 1
      const rel = shardRelativePath(market, code)
      const dest = path.join(outDir, rel)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      const text = JSON.stringify(shard)
      fs.writeFileSync(dest, text)
      files += 1
      bytes += Buffer.byteLength(text)
      byMarket[market].bytes += Buffer.byteLength(text)
    }
  }
  return { files, bytes, byMarket, resolvedFiles }
}

export function companyShardsPlugin(options = {}) {
  const dataDir = options.dataDir || defaultPublicDataDir
  let cachedIndex = null
  const getIndex = () => {
    if (!cachedIndex) cachedIndex = indexCompanySources(dataDir)
    return cachedIndex
  }

  return {
    name: 'company-shards',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const matched = matchShardRequest(req.url || '')
        if (!matched) return next()
        try {
          const index = getIndex()
          const key = `${matched.market}:${matched.code}`
          // dev 走 Vite 自己的模块图：改动 src/data 后自动用新代码，public/data 每次现读
          const mod = await server.ssrLoadModule('/src/data/companyShardBuild.ts')
          const resolved = (await mod.buildResolvedCompanies(matched.market, readerFor(dataDir), [matched.code])).get(matched.code)
          const known = resolved
            || index.companies.has(key)
            || index.valuationByCode.has(key)
            || Object.prototype.hasOwnProperty.call(index.lynch, key)
          if (!known) return sendNotFound(res)
          return sendJson(res, buildCompanyShard(index, matched.market, matched.code, resolved ?? null))
        } catch (err) {
          server.config.logger.error(`[company-shards] ${err instanceof Error ? err.message : err}`)
          res.statusCode = 500
          res.end('company shard error')
        }
      })
    },
    async writeBundle(outputOptions) {
      const outDir = outputOptions.dir
      if (!outDir) return
      cachedIndex = null
      const stats = await writeAllCompanyShards(outDir, dataDir)
      this.info(`[company-shards] wrote ${stats.files} files (${stats.resolvedFiles} resolved), ${(stats.bytes / 1024 / 1024).toFixed(2)} MB raw`)
    },
  }
}
