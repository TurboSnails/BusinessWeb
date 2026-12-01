// L-118 取数脚本：用生产代码组装市场雷达 9 项计分指标的回测序列（观测日、可得日、数值），
// 以及生产版月度信号（雷达档位、热度、宏观攻守档位）与月度收益，写入 inputs/radar-inputs.json。
// 只读生产模块，不改生产代码；不计算任何候选。FRED 联网取数（公开免费），其余读仓库内快照。
// 用法：node docs/research/stale-scoring-2026-12-01/dump_inputs.mjs [today=2026-12-01]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const imp = p => import(resolve(ROOT, p))
const { collectCore } = await imp('scripts/macro-posture.mjs')
const { readJson } = await imp('scripts/lib/json-io.mjs')
const { makePanel, monthEnd } = await imp('scripts/lib/macro-posture/panel.mjs')
const { DEFINITIONS } = await imp('scripts/lib/market-radar/indicators.mjs')
const { buildMonthlySignals, monthEndReturns } = await imp('scripts/lib/market-radar/backtest.mjs')
const { monthlyReturns } = await imp('scripts/lib/macro-posture/backtest.mjs')
const { buildRadarSeries, parseShillerEps, parseShillerPrice, refreshRadarSources } = await imp('scripts/lib/market-radar/sources.mjs')

const today = process.argv[2] ?? '2026-12-01'
const lastComplete = monthEnd(today, -1)
const DATA = resolve(ROOT, 'public/data')
const readData = name => readJson(resolve(DATA, name + '.json'), null)
const local = readData('us-market-data').series
const macroUs = readData('macro-us').series
const universes = readData('us-market-breadth').breadth
const indexes = readData('index-history').indexes
const dailyRows = readData('macro-posture-daily').rows
const masters = readData('macro-posture')
const shillerCsv = readFileSync(resolve(ROOT, 'data-raw/sp500-backtest/shiller.csv'), 'utf8')
const shillerEps = parseShillerEps(shillerCsv)
const shillerPrice = parseShillerPrice(shillerCsv)
const vintages = Object.fromEntries(['PAYEMS', 'INDPRO', 'PCEPILFE', 'IC4WSA', 'AWHMAN']
  .map(id => [id, readJson(resolve(ROOT, 'data-raw/macro-posture-vintages', id + '.json'), {})]))
const marketCache = {
  breadth: readJson(resolve(ROOT, 'data-raw/macro-posture-market/industry-breadth.json'), []),
  volume: readJson(resolve(ROOT, 'data-raw/macro-posture-market/spx-monthly-volume.json'), []),
}
// 雷达附加来源一律读本地缓存（不联网），保证可复现
// Node 内置 fetch 走 HTTP/2 访问 FRED 会被重置，改用 curl（HTTP/1.1）取数，内容相同
const run = promisify(execFile)
let queue = Promise.resolve()
const curlFetch = url => { const job = queue.then(() => curlOnce(url)); queue = job.catch(() => {}); return job }
// 每次请求最多 25 秒，失败重试 5 次；成功的响应缓存到 FETCH_CACHE（默认系统临时目录），重跑不重复下载
const FETCH_CACHE = process.env.FETCH_CACHE ?? resolve(tmpdir(), 'l118-fetch-cache')
mkdirSync(FETCH_CACHE, { recursive: true })
const curlOnce = async url => {
  const file = resolve(FETCH_CACHE, createHash('sha1').update(url).digest('hex') + '.txt')
  if (existsSync(file)) return { ok: true, status: 200, text: async () => readFileSync(file, 'utf8') }
  let last
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const { stdout } = await run('curl', ['-sS', '--http1.1', '--max-time', '25', '-w', '\\n%{http_code}', url], { maxBuffer: 64 << 20 })
      const cut = stdout.lastIndexOf('\n')
      const status = Number(stdout.slice(cut + 1))
      const body = stdout.slice(0, cut)
      if (status >= 200 && status < 300) {
        writeFileSync(file, body)
        return { ok: true, status, text: async () => body }
      }
      last = { ok: false, status, text: async () => body }
    } catch (error) {
      last = error
    }
  }
  if (last instanceof Error) throw last
  return last
}
const offline = async () => { throw new Error('offline (research L-118)') }
const [core, fetched] = await Promise.all([
  collectCore(today, curlFetch),
  refreshRadarSources({ cache: resolve(ROOT, 'data-raw/market-radar'), fetcher: offline, today, localVix: local.vixDaily?.history ?? [], shillerEps, warn: () => {} }),
])
const panel = makePanel(core)
const currentPanel = makePanel(core, { mode: 'current' })
const { historical } = buildRadarSeries({
  local, macroUs, breadth: universes.spx, universes, indexes, marketCache, fetched, shillerEps, shillerPrice,
  panel, currentPanel, today, lastComplete, spxDaily: dailyRows.map(([d, c]) => [d, c]),
  mastersFred: readData('macro-masters-fred')?.series ?? {},
})
const STALE_BY_FREQ = { daily: 10, weekly: 21, monthly: 75, quarterly: 200, irregular: 60 }
const SCORED = Object.entries(DEFINITIONS).filter(([, def]) => def.score).map(([id]) => id)
const indicators = Object.fromEntries(SCORED.map(id => {
  const def = DEFINITIONS[id]
  return [id, {
    dimension: def.dimension,
    frequency: def.frequency,
    staleDays: def.staleDays ?? STALE_BY_FREQ[def.frequency] ?? 45,
    ranked: ['erp', 'pe', 'equityShare', 'cashShare'].includes(id),
    rows: (historical[id] ?? []).map(p => [p.observedOn, p.availableOn, p.value, p.below ?? null]),
  }]
}))
const signals = buildMonthlySignals({
  historical, panel, vintages, dailyRows, today, mastersTimeline: masters.backtest?.timeline ?? [],
})
const toObj = map => Object.fromEntries([...map].map(([d, r]) => [d, [r.spx, r.cash]]))
const out = {
  today, lastComplete,
  note: 'L-118 输入快照：生产 buildRadarSeries 的 historical（9 项计分指标）与 buildMonthlySignals 的生产信号；收益为月均价口径（monthlyReturns）与月末收盘口径（monthEndReturns），[标普含息, 现金]。',
  indicators,
  signals: signals.map(s => ({ d: s.d, radar: s.radar, masters: s.masters, below: s.below, heat: s.heat, heatScore: s.heatScore, score: s.score, dims: s.dims })),
  returns: toObj(monthlyReturns(panel, lastComplete)),
  closeReturns: toObj(monthEndReturns(panel, dailyRows, lastComplete)),
}
writeFileSync(new URL('./inputs/radar-inputs.json', import.meta.url), JSON.stringify(out))
console.log(signals.length, 'signals', signals[0].d, '→', signals.at(-1).d)
for (const id of SCORED) {
  const r = indicators[id].rows
  console.log(id, indicators[id].frequency, indicators[id].staleDays, r.length, r[0]?.slice(0, 2), r.at(-1)?.slice(0, 3))
}
