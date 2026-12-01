#!/usr/bin/env node
// 美银临界压力信号（CSS）复刻读数（L-119 口径，只作提示）：每个美股交易日收盘后抓全历史重算，写 public/data/stress-signal.json。
// 不进任何评分、档位或综合策略；宏观温度 · 美股市场的「压力信号」卡片只读这份文件。
// 来源：Yahoo chart v8（MSCI ACWI 主轴与股指、期货、基金）、FRED fredgraph.csv、CBOE 指数历史 CSV、OFR 金融压力指数。
// 某个来源失败：相关分项记缺失，share 用其余分项，外壳标 partial；ACWI 缺失或当天可用分项不足 8 个则不写文件、退出码 1。
// 前推记录（forward）只追加：已冻结内容被改写 → 退出码 2。
// 用法：node scripts/stress-signal.mjs [--raw 原始文件夹] [--out 输出文件]
//   --raw：不联网，读研究下载的原始文件（data-raw/bofa-css/raw/，格式与线上响应相同），用于本机生成初始文件或核对。
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import {
  CBOE, FRED, MIN_COMPONENTS, YAHOO, YAHOO_ADJ, buildPayload, computeStressSignal, forwardViolations, loadRawInputs,
  parseCboeCsv, parseFredCsv, parseOfrCsv, parseYahooChart,
} from './lib/stress-signal.mjs'

const args = process.argv.slice(2)
const argOf = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const OUT = resolve(argOf('--out') ?? fileURLToPath(new URL('../public/data/stress-signal.json', import.meta.url)))
const RAW = argOf('--raw')
const UA = 'Mozilla/5.0 (compatible; BusinessWeb-data/1.0)'

const URLS = {
  yahoo: symbol => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${Math.floor(Date.now() / 1000)}&interval=1d`,
  fred: id => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`,
  cboe: file => `https://cdn.cboe.com/api/global/us_indices/daily_prices/${file}_History.csv`,
  ofr: 'https://www.financialresearch.gov/financial-stress-index/data/fsi.csv',
}

async function fetchText(url, tries = 3) {
  let last
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.text()
    } catch (error) {
      last = error
      if (attempt + 1 < tries) await new Promise(r => setTimeout(r, 1500 * (attempt + 1)))
    }
  }
  throw new Error(last?.cause?.code ?? last?.message ?? String(last))
}

/** 同时最多 limit 个请求 */
async function pool(tasks, limit = 4) {
  const out = new Array(tasks.length)
  let next = 0
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < tasks.length) {
      const i = next
      next += 1
      out[i] = await tasks[i]().then(value => ({ ok: true, value }), error => ({ ok: false, error: error.message || String(error) }))
    }
  }))
  return out
}

/** 线上抓取：返回 computeStressSignal 的输入与每个来源的状态 */
async function fetchInputs(now) {
  const jobs = [
    ...Object.entries(YAHOO).map(([key, symbol]) => ({
      kind: 'yahoo', key, id: `yahoo:${symbol}`,
      run: async () => parseYahooChart(JSON.parse(await fetchText(URLS.yahoo(symbol))), { adj: YAHOO_ADJ.has(key), now }),
    })),
    ...FRED.map(id => ({ kind: 'fred', key: id, id: `fred:${id}`, run: async () => parseFredCsv(await fetchText(URLS.fred(id))) })),
    ...Object.entries(CBOE).map(([key, [file, col]]) => ({
      kind: 'cboe', key, id: `cboe:${file}`, run: async () => parseCboeCsv(await fetchText(URLS.cboe(file)), col),
    })),
    { kind: 'ofr', key: 'ofr', id: 'ofr:fsi', run: async () => parseOfrCsv(await fetchText(URLS.ofr)) },
  ]
  const results = await pool(jobs.map(j => j.run))
  const src = { yahoo: {}, fred: {}, cboe: {}, ofr: null }
  const sources = []
  jobs.forEach((job, i) => {
    const r = results[i]
    const series = r.ok && r.value.d.length ? r.value : null
    if (job.kind === 'ofr') src.ofr = series
    else src[job.kind][job.key] = series
    sources.push(series
      ? { id: job.id, ok: true, last: series.d.at(-1) }
      : { id: job.id, ok: false, last: null, error: r.ok ? '没有可用观测' : r.error })
  })
  return { src, sources }
}

function rawInputs(dir) {
  const src = loadRawInputs(dir)
  const sources = [
    ...Object.entries(YAHOO).map(([key, symbol]) => [`yahoo:${symbol}`, src.yahoo[key]]),
    ...FRED.map(id => [`fred:${id}`, src.fred[id]]),
    ...Object.entries(CBOE).map(([key, [file]]) => [`cboe:${file}`, src.cboe[key]]),
    ['ofr:fsi', src.ofr],
  ].map(([id, s]) => (s?.d.length ? { id, ok: true, last: s.d.at(-1) } : { id, ok: false, last: null, error: '原始文件缺失' }))
  return { src, sources }
}

async function main() {
  const now = new Date()
  const { src, sources } = RAW ? rawInputs(resolve(RAW)) : await fetchInputs(now)
  const failed = sources.filter(s => !s.ok)
  const res = computeStressSignal(src)
  const previous = readJson(OUT, null)
  const payload = buildPayload({ res, previous, sources, generatedAt: now.toISOString() })
  if (payload.latest.n < MIN_COMPONENTS) {
    throw new Error(`${payload.latest.date} 只有 ${payload.latest.n} 个分项有读数（至少 ${MIN_COMPONENTS} 个），不写文件；失败来源：${failed.map(s => `${s.id}（${s.error}）`).join('、') || '无'}`)
  }
  const broken = forwardViolations(previous?.forward, payload.forward)
  if (broken.length) {
    console.error(`压力信号前推记录已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  const fetchedAt = RAW ? null : now.toISOString()
  const overrides = {
    source: [
      { id: 'yahoo-chart', url: 'https://query1.finance.yahoo.com/v8/finance/chart/', fetchedAt },
      { id: 'fred', url: 'https://fred.stlouisfed.org/graph/fredgraph.csv', fetchedAt },
      { id: 'cboe-index-history', url: 'https://cdn.cboe.com/api/global/us_indices/daily_prices/', fetchedAt },
      { id: 'ofr-fsi', url: URLS.ofr, fetchedAt },
    ],
  }
  const written = writeDatasetFile(OUT, payload, overrides)
  const l = payload.latest
  console.log(`压力信号（复刻）${l.date}：${(l.share * 100).toFixed(1)}%（${l.n} 项里 ${l.hits} 项）· ${l.on ? '触发中' : '未触发'}`
    + (payload.ofr ? `；OFR ${payload.ofr.ratio} 倍标准差` : '；OFR 缺失')
    + `；历史信号 ${payload.episodes.length} 次，前推 ${payload.forward.length} 次`
    + (failed.length ? `；失败来源：${failed.map(s => `${s.id}（${s.error}）`).join('、')}` : '')
    + (written ? '' : '（内容未变，未写文件）'))
}

await main().catch(error => {
  console.error(error.stack || error.message || error)
  process.exit(1)
})
