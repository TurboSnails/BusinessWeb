/**
 * 公司库列表精简载荷：data/list/{market}.json（只含列表展示 / 筛选 / 计数 / 估值格子要读的字段）。
 * 内容由 src/data/companyListBuild.ts 计算：与前端同一套 companyCore 合并 + 估值校验，再投影成 ListCompany。
 * build 写入 dist（esbuild 打包后在 Node 里执行，做法同 scripts/build-company-index.mjs）；dev 中间件按需现算。
 * 源 public/data 不改动、不提交生成文件。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const LIST_MARKETS = Object.freeze(['us', 'cn', 'hk', 'adr', 'ndx'])

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
export const defaultPublicDataDir = path.join(ROOT, 'public/data')
const BUILD_ENTRY = path.join(ROOT, 'src/data/companyListBuild.ts')

export function listRelativePath(market) {
  return path.posix.join('data/list', `${market}.json`)
}

const LIST_PATH_RE = /^\/?(?:BusinessWeb\/)?data\/list\/([a-z]+)\.json$/i

export function matchListRequest(urlPath) {
  const clean = (urlPath || '').split('?')[0]
  const m = clean.match(LIST_PATH_RE)
  if (!m) return null
  const market = m[1].toLowerCase()
  return LIST_MARKETS.includes(market) ? { market } : null
}

const readerFor = (dataDir) => async (relativePath) => {
  try {
    return JSON.parse(await fs.promises.readFile(path.join(dataDir, relativePath), 'utf8'))
  } catch {
    return undefined
  }
}

/** esbuild 打包 companyListBuild.ts 到临时目录后执行，返回 { buildCompanyListPayload, LIST_MARKETS } */
async function loadBuilder() {
  const { build } = await import('esbuild')
  const res = await build({
    entryPoints: [BUILD_ENTRY],
    bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
  })
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'company-list-'))
  const file = path.join(dir, 'bundle.mjs')
  try {
    await fs.promises.writeFile(file, res.outputFiles[0].text)
    return await import(pathToFileURL(file).href)
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true })
  }
}

/** 生成全部市场的列表载荷文本（键为市场） */
export async function buildAllCompanyLists(dataDir = defaultPublicDataDir) {
  const { buildCompanyListPayload } = await loadBuilder()
  const readJson = readerFor(dataDir)
  const out = {}
  for (const market of LIST_MARKETS) out[market] = JSON.stringify(await buildCompanyListPayload(market, readJson))
  return out
}

export async function writeAllCompanyLists(outDir, dataDir = defaultPublicDataDir) {
  const texts = await buildAllCompanyLists(dataDir)
  const byMarket = {}
  let bytes = 0
  for (const [market, text] of Object.entries(texts)) {
    const dest = path.join(outDir, listRelativePath(market))
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, text)
    byMarket[market] = Buffer.byteLength(text)
    bytes += byMarket[market]
  }
  return { files: Object.keys(texts).length, bytes, byMarket }
}

export function companyListPlugin(options = {}) {
  const dataDir = options.dataDir || defaultPublicDataDir
  return {
    name: 'company-list',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const matched = matchListRequest(req.url || '')
        if (!matched) return next()
        try {
          // dev 走 Vite 自己的模块图：改动 src/data 后自动用新代码，public/data 每次现读
          const mod = await server.ssrLoadModule('/src/data/companyListBuild.ts')
          const payload = await mod.buildCompanyListPayload(matched.market, readerFor(dataDir))
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(JSON.stringify(payload))
        } catch (err) {
          server.config.logger.error(`[company-list] ${err instanceof Error ? err.message : err}`)
          res.statusCode = 500
          res.end('company list error')
        }
      })
    },
    async writeBundle(outputOptions) {
      const outDir = outputOptions.dir
      if (!outDir) return
      const stats = await writeAllCompanyLists(outDir, dataDir)
      this.info(`[company-list] wrote ${stats.files} files, ${(stats.bytes / 1024).toFixed(0)} KB raw`)
    },
  }
}
