// 全市场选股器 · 美股 SEC 财报（openspec/changes/add-global-screener，SCR-2）。
// 生成 public/data/screener/us-fundamentals.json、us-securities.json 与持久状态 data-raw/screener-us/edgar-state.json。
//
// 用法（SEC_USER_AGENT 必须由运行者在环境变量里设置，代码不写联系方式）：
//   node scripts/screener-us.mjs                          增量（状态缺失时冷启动：先批量文件，失败退回分批）
//   node scripts/screener-us.mjs --cold-start=batched     冷启动只走分批逐家请求（本机：不下载 1.4 GB 批量包）
//     --staging-dir <目录>   分批暂存目录（Actions 上由缓存恢复；本机用 mktemp -d）
//     --max-batches <n>      本次最多跑几批；--deadline-min <分钟> 到点不再开新批
//     --out-dir <目录>       输出写到别处（样本试跑），不碰正式文件
//     --sample-ciks <a,b>    只跑这些 CIK（样本试跑，必须同时给 --out-dir）
//     --min-coverage <x>     有财报行占比门槛，默认 0.9；不达标不写任何文件、退出码 1
//     --timeout-sec <秒>     单次 SEC 请求（含读完响应体）超时，默认 45
//     --refetch-ciks <a,b|@文件>  增量时另外重取这些发行人（只重算点名的行；不改 accession 状态）。口径版本变化时作业会自动整库重算
//   node scripts/screener-us.mjs --check-behind           只判断水位是否落后最近已落地营业日（兜底运行用），打印 behind=true|false
//
// 失败（限流停止、403、校验失败、状态超上限）不写财报、证券与状态文件，退出码 1；分批冷启动每完成一批写一次状态文件。
// 三份文件作为一代提交（commit.mjs）：状态文件最后改名、记着两份数据的摘要；启动时先处理上次中断的提交，
// 再核对两份数据与状态同代，混代就停止。
// 时钟：SCREENER_NOW（ISO 时间）可固定当前时间（测试与复现用）。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sameDatasetContent } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'
import { SEC_TICKERS_EXCHANGE_URL, createSecFetcher, secUserAgent } from './lib/sec-facts.mjs'
import { commitGeneration, generationProblems, publishedDigest, recoverGeneration } from './lib/screener/commit.mjs'
import { checkStateSize, parseState, serializeState } from './lib/screener/edgar-state.mjs'
import { entriesFromFiles, validatePayloads } from './lib/screener/output.mjs'
import { runScreenerUs } from './lib/screener/pipeline.mjs'
import { latestLandableDay } from './lib/screener/sec-calendar.mjs'
import { buildUniverse, exchangeDistribution } from './lib/screener/universe.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const FILES = {
  fundamentals: 'public/data/screener/us-fundamentals.json',
  securities: 'public/data/screener/us-securities.json',
  state: 'data-raw/screener-us/edgar-state.json',
}
const BULK_URLS = {
  'companyfacts.zip': 'https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip',
  'submissions.zip': 'https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip',
}

export function parseArgs(argv) {
  const out = { coldStart: 'auto', maxBatches: Infinity, deadlineMin: 55, minCoverage: 0.9, concurrency: 6, timeoutSec: 45 }
  for (let i = 0; i < argv.length; i++) {
    const [k, inline] = argv[i].split('=')
    const val = () => inline ?? argv[++i]
    if (k === '--cold-start') out.coldStart = val()
    else if (k === '--staging-dir') out.stagingDir = val()
    else if (k === '--max-batches') out.maxBatches = Number(val())
    else if (k === '--deadline-min') out.deadlineMin = Number(val())
    else if (k === '--out-dir') out.outDir = val()
    else if (k === '--sample-ciks') out.sampleCiks = val().split(',').map(s => s.trim().padStart(10, '0')).filter(Boolean)
    else if (k === '--min-coverage') out.minCoverage = Number(val())
    else if (k === '--concurrency') out.concurrency = Number(val())
    else if (k === '--check-behind') out.checkBehind = true
    else if (k === '--timeout-sec') out.timeoutSec = Number(val())
    else if (k === '--refetch-ciks') { const v = val(); out.refetchCiks = (v.startsWith('@') ? readFileSync(v.slice(1), 'utf8') : v).split(/[\s,]+/).filter(Boolean).map(s => s.padStart(10, '0')) }
    else throw new Error(`不认识的参数 ${argv[i]}`)
  }
  if (!['auto', 'bulk', 'batched'].includes(out.coldStart)) throw new Error('--cold-start 只能是 auto、bulk、batched')
  if (out.sampleCiks && !out.outDir) throw new Error('--sample-ciks 必须同时给 --out-dir（样本不写正式文件）')
  return out
}

/** 目录式暂存（Actions 上该目录由缓存恢复；键即相对路径） */
export function dirStaging(dir) {
  return {
    async write(key, text) { const f = join(dir, key); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text) },
    async read(key) { const f = join(dir, key ?? ''); return key && existsSync(f) ? readFileSync(f, 'utf8') : null },
  }
}

export const BULK_TIMEOUT_MS = 15 * 60_000

/**
 * 下载一个批量包：走 SEC 请求器（共享节流与停止状态：403 立即停止整轮，429 按 Retry-After 重试），
 * 单次计时 15 分钟覆盖到文件写完，可重试错误（429、5xx、网络、超时）再试 2 次，失败删除半成品。
 */
export async function downloadBulk(sec, name, dir, { timeoutMs = BULK_TIMEOUT_MS, maxRetries = 2 } = {}) {
  mkdirSync(dir, { recursive: true })
  const r = await sec.download(BULK_URLS[name], join(dir, name), { timeoutMs, maxRetries, accept: 'application/zip' })
  return { name, path: r.path, lastModified: new Date(r.lastModified ?? Date.now()).toISOString() }
}

/** 批量文件（运行器系统工具 df / unzip，不新增依赖）：下载经 downloadBulk */
export function systemBulk({ dir, sec, log }) {
  return {
    async freeBytes() {
      mkdirSync(dir, { recursive: true })
      const out = execFileSync('df', ['-k', dir], { encoding: 'utf8' }).trim().split('\n').pop().split(/\s+/)
      return Number(out[3]) * 1024
    },
    async download(name) {
      const got = await downloadBulk(sec, name, dir)
      log?.(`[screener-us] 已下载 ${name}`)
      return got
    },
    async list(archive) { return execFileSync('unzip', ['-Z1', archive.path], { encoding: 'utf8', maxBuffer: 256 * 1024 ** 2 }).split('\n').filter(Boolean) },
    async read(archive, name) {
      try { return execFileSync('unzip', ['-p', archive.path, name], { encoding: 'utf8', maxBuffer: 512 * 1024 ** 2 }) } catch { return null }
    },
    async cleanup() { rmSync(dir, { recursive: true, force: true }) },
  }
}

const readText = f => (existsSync(f) ? readFileSync(f, 'utf8') : null)
const readJson = f => { const t = readText(f); return t == null ? null : JSON.parse(t) }

/** 发布文件最终在磁盘上的内容：除生成时间外没变就沿用旧文件（不改写），否则用新内容 */
function finalText(file, text, json) {
  const old = readText(file)
  if (old != null) {
    try { if (sameDatasetContent(JSON.parse(old), json)) return { text: old, changed: false } } catch { /* 旧文件损坏就覆盖 */ }
  }
  return { text, changed: true }
}

/** 状态文件超过上限就失败（不截断）；每次落盘前都检查 */
const checkedState = text => { checkStateSize(text); return text }

export async function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv)
  const started = Date.now()
  const nowMs = env.SCREENER_NOW ? Date.parse(env.SCREENER_NOW) : Date.now()
  const base = args.outDir ? resolve(args.outDir) : ROOT
  const path = key => join(base, FILES[key])
  const prevStateFile = join(ROOT, FILES.state)
  // 上次提交中途被杀：先回到完整的一代（或确认新一代已提交）
  const recovered = recoverGeneration(['fundamentals', 'securities', 'state'].map(path))
  if (recovered !== 'clean') console.error(`[screener-us] 上次提交中断：${recovered === 'completed' ? '新一代已提交，清理残留' : '回滚到上一代'}`)
  const stateInBase = !args.outDir || existsSync(path('state'))
  const stateText = readText(stateInBase ? path('state') : prevStateFile)
  const state = parseState(stateText)
  if (args.checkBehind) {
    const latest = latestLandableDay(nowMs)
    const behind = !state?.watermark || state.coldStart != null || state.watermark < latest
    console.log(`behind=${behind} watermark=${state?.watermark ?? 'null'} latestLandable=${latest}`)
    return { behind }
  }
  // 两份数据与状态必须同代（状态与数据在同一目录时核对；样本试跑借用正式状态时不读上一版数据）
  if (stateInBase) {
    const problems = generationProblems(state, readText(path('fundamentals')), readText(path('securities')))
    if (problems.length) throw new Error(`发布文件与状态不同代，停止：${problems.join('；')}`)
  }
  const userAgent = secUserAgent(env)
  // 单次请求（含读完响应体）超时：长时间运行后偶有连接卡住不再回数据，45 秒放弃重连比默认 120 秒省时
  const sec = createSecFetcher({ userAgent, timeoutMs: args.timeoutSec * 1000 })
  const log = msg => console.error(msg)
  const tickers = await sec.json(SEC_TICKERS_EXCHANGE_URL)
  const master = readJson(join(ROOT, 'public/data/security-master.json'))
  const masterCodes = new Set((master?.records ?? []).filter(r => r.market === 'US').map(r => r.code))
  let universe = buildUniverse(tickers, masterCodes)
  if (args.sampleCiks) { const want = new Set(args.sampleCiks); universe = universe.filter(i => want.has(i.cik)) }
  const curated = JSON.parse(readFileSync(join(ROOT, 'scripts/lib/screener/share-classes.json'), 'utf8')).issuers
  const prevEntries = state?.watermark && !state.coldStart ? entriesFromFiles(readJson(path('fundamentals')), readJson(path('securities'))) : new Map()
  const stagingDir = args.stagingDir ? resolve(args.stagingDir) : join(ROOT, '.cache/screener-us-staging')
  const ctx = {
    sec, nowMs, universe, curatedClasses: curated, log, concurrency: args.concurrency,
    staging: dirStaging(stagingDir), coldStartMode: args.coldStart,
    bulk: args.coldStart === 'batched' ? null : systemBulk({ dir: join(stagingDir, 'bulk'), sec, log }),
    maxBatches: args.maxBatches, deadlineMs: started + args.deadlineMin * 60_000, clock: () => Date.now(),
    previous: state ? { state, entries: prevEntries } : null, refetch: new Set(args.refetchCiks ?? []),
    onProgress: s => commitGeneration([{ file: path('state'), text: checkedState(serializeState(s)) }]),
  }
  const result = await runScreenerUs(ctx)
  const written = []
  let sizes = null
  if (result.payloads) {
    const problems = validatePayloads(result.payloads)
    if (problems.length) throw new Error(`校验失败：${problems.slice(0, 5).join('；')}`)
    const u = result.payloads.fundamentals.universe
    const coverage = u.total ? u.withFinancials / u.total : 0
    if (coverage < args.minCoverage) throw new Error(`有财报行占比 ${(coverage * 100).toFixed(1)}% < ${(args.minCoverage * 100).toFixed(0)}%，不写文件`)
    const generatedAt = new Date(nowMs).toISOString()
    const envF = envelopeFor('screener/us-fundamentals.json', result.payloads.fundamentals, { generatedAt })
    const envS = envelopeFor('screener/us-securities.json', result.payloads.securities, { generatedAt })
    const textF = serializeDataset('screener/us-fundamentals.json', envF)
    const textS = serializeDataset('screener/us-securities.json', envS)
    const f = finalText(path('fundamentals'), textF, envF), s = finalText(path('securities'), textS, envS)
    result.state.published = publishedDigest(f.text, s.text)
    const stateOut = checkedState(serializeState(result.state))
    sizes = { fundamentals: Buffer.byteLength(f.text), securities: Buffer.byteLength(s.text), state: Buffer.byteLength(stateOut) }
    written.push(...commitGeneration([
      ...(f.changed ? [{ file: path('fundamentals'), text: f.text }] : []),
      ...(s.changed ? [{ file: path('securities'), text: s.text }] : []),
      ...(f.changed || s.changed || readText(path('state')) !== stateOut ? [{ file: path('state'), text: stateOut }] : []),
    ]))
  } else {
    const stateOut = checkedState(serializeState(result.state))
    if (readText(path('state')) !== stateOut) written.push(...commitGeneration([{ file: path('state'), text: stateOut }]))
  }
  const summary = {
    phase: result.phase, watermark: result.state.watermark, universe: universe.length, exchanges: exchangeDistribution(tickers),
    requests: sec.stats, elapsedSec: Math.round((Date.now() - started) / 1000), sizes, written: written.map(f => f.replace(`${base}/`, '')),
    ...(result.payloads ? { coverage: result.payloads.fundamentals.universe, metricCoverage: result.payloads.fundamentals.coverage } : {}),
    ...result.summary,
  }
  console.log(JSON.stringify(summary, null, 2))
  return summary
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(err => {
    console.error(`[screener-us] 失败：${err.message}`)
    process.exit(1)
  })
}
