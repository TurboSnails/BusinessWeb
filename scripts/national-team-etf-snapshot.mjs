// 国家队 ETF 持仓快照：新浪 ETF/LOF 清单（东方财富、交易所清单兜底）+ 新浪十大持有人 → public/data/national-team/etf.json
// 用法：
//   node scripts/national-team-etf-snapshot.mjs            增量：已确认有国家队的 ETF 补齐全部报告期，其余只查最近 2 期
//   node scripts/national-team-etf-snapshot.mjs --prices   只更新报价：持有人用已提交的缓存，不扫描新浪持有人页
//   node scripts/national-team-etf-snapshot.mjs --deep     所有 ETF 都查全部报告期（慢，约 2 万次请求）
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildEtfDataset, fetchEtfUniverse, fetchLastClose, fetchNationalTeamHolders, fetchReportDates,
} from './lib/national-team-etf.mjs'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { writeDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE_FILE = join(ROOT, 'data-raw/national-team/etf-holders.json')
const OUT_FILE = join(ROOT, 'public/data/national-team/etf.json')
const deep = process.argv.includes('--deep')
const pricesOnly = process.argv.includes('--prices')
const RECENT = 2
const CONCURRENCY = 8

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const writeJson = (file, data) => writeJsonIfChanged(file, data)
const sleep = ms => new Promise(r => setTimeout(r, ms))

let universe, source
try {
  ;({ list: universe, source } = await fetchEtfUniverse())
} catch (error) {
  // 不用半份清单重算：etf.json / etf-holders.json 保持上次已发布版本（其 generatedAt 与报告期不变，巡检按真实报告期判断）
  console.error(`✗ ETF 清单取不到，保留上次已发布数据，本次不写盘：${error.message}`)
  process.exit(1)
}
log(`ETF 清单 ${universe.length} 只（来源：${source}）`)
const cache = readJson(CACHE_FILE, {})

let failed = 0
let fetched = 0
let done = 0
let next = 0
async function worker() {
  while (next < universe.length) {
    const etf = universe[next]
    next += 1
    try {
      const dates = await fetchReportDates(etf.code)
      const have = cache[etf.code] ?? {}
      const isNt = Object.values(have).some(rows => rows.length)
      const want = (deep || isNt ? dates : dates.slice(0, RECENT)).filter(d => !(d in have))
      for (const d of want) {
        const rows = await fetchNationalTeamHolders(etf.code, d)
        ;(cache[etf.code] ??= {})[d] = rows
        fetched += 1
        await sleep(60)
      }
      if (!dates.length) cache[etf.code] ??= {}
    } catch (error) {
      failed += 1
      if (failed <= 5) log(`✗ ${etf.code} ${etf.name}：${error.message}`)
    }
    done += 1
    if (done % 200 === 0) log(`  进度 ${done}/${universe.length}，新抓持有人 ${fetched} 次，失败 ${failed}`)
  }
}
if (!pricesOnly) {
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  writeJson(CACHE_FILE, cache)
}
log(`扫描完成：新抓 ${fetched} 次，失败 ${failed} 只`)

if (failed > universe.length * 0.2) {
  console.error(`失败比例过高（${failed}/${universe.length}），不覆盖已发布数据`)
  process.exit(1)
}
// 清单里的价格不带日期。出现过国家队的 ETF 改用日 K 的收盘价与日期，页面和巡检（nationalTeam.etfPrice）才知道报价是哪天的；
// 日 K 取不到时保留清单价格、不写日期。
const withNt = new Set(Object.entries(cache).filter(([, d]) => Object.values(d).some(rows => rows.length)).map(([c]) => c))
const needPrice = universe.filter(u => withNt.has(u.code))
log(`取最近收盘价 ${needPrice.length} 只`)
for (const u of needPrice) {
  const last = await fetchLastClose(u.code, u.market)
  if (last) Object.assign(u, { price: last.close, priceDate: last.date })
  await sleep(80)
}
const data = buildEtfDataset(universe, cache, { generatedAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace('Z', '+08:00') })
// 口径说明由行情刷新（normalize-market-refresh.py）写入，重建时沿用
const note = readJson(OUT_FILE, null)?.meta?.holderFreshnessNote
if (note) data.meta.holderFreshnessNote = note
if (!data.etfs.length) {
  console.error('没有识别到任何国家队 ETF，不覆盖已发布数据')
  process.exit(1)
}
// 统一外壳（inline，scripts/lib/dataset-specs/cycle-reference.mjs）：数据日 = 最新实名持有人报告期 meta.latestDate；
// 本轮有 ETF 持有人抓取失败（沿用缓存）时记 partial。比较时忽略外壳与 meta 里的 generatedAt，内容没变就不动文件。
const envelope = envelopeFor(OUT_FILE, data, failed ? { status: 'partial' } : {})
const dropTimes = (key, value) => (key === 'generatedAt' ? undefined : value)
const previous = readJson(OUT_FILE, null)
if (!previous || JSON.stringify(previous, dropTimes) !== JSON.stringify(envelope, dropTimes)) {
  writeDataset(OUT_FILE, envelope, { serialize: env => serializeDataset(OUT_FILE, env), force: true })
}
log(`写盘完成：国家队 ETF ${data.meta.numHolding} 只在持、${data.meta.numExited} 只已退出，估算持有市值 ${(data.meta.totalMv / 1e8).toFixed(0)} 亿，最新报告期 ${data.meta.latestDate}`)
