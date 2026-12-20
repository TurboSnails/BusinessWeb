#!/usr/bin/env node
// 美银临界压力信号（CSS）复刻读数（L-119 口径，只作提示）：每个美股交易日收盘后抓全历史重算，写 public/data/stress-signal.json。
// 不进任何评分、档位或综合策略；宏观温度 · 美股市场的「压力信号」卡片只读这份文件。
// 来源：Yahoo chart v8（MSCI ACWI 主轴与股指、期货、基金）、FRED fredgraph.csv、CBOE 指数历史 CSV、OFR 金融压力指数。
// 某个来源失败：相关分项记缺失，share 用其余分项，外壳标 partial；ACWI 缺失或当天可用分项不足 8 个则不写文件、退出码 1。
// 前推记录（forward）只追加：已冻结内容被改写 → 退出码 2。
// 扩充版 v2（L-124，参考读数）：同一次运行另抓隐含波动（CBOE / Yahoo / STOXX）、德国央行、ECB、ICI，写进 v2 字段；
// v2 的任何来源失败只让对应分项缺失（隐含波动失败退回已实现），v2 整体出错也只把 v2 记为 null，v1 照常写。
// evidence 只补充基金份额、信用和美元融资观察，保留分项日期，不计入两版触发比例与前推。
// V3 用同次抓取的独立原件按两日滞后重算，冻结首次观察，仅供并行前推。
// --evidence-only 只更新已有文件的补充观察，保留主信号抓取时间。用 --out 指向一份已存在的快照可隔离复核。
// 用法：node scripts/stress-signal.mjs [--raw 原始文件夹] [--out 输出文件] [--save-raw 文件夹]
//   --raw：不联网，读研究下载的原始文件（data-raw/bofa-css/raw/，格式与线上响应相同），用于本机生成初始文件或核对。
//   --save-raw：联网抓取时顺便把原始响应存到该文件夹（文件名与 --raw 读取的一致），供本机研究复算。
import './lib/fred-user-agent.mjs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import {
  CBOE, FRED, MIN_COMPONENTS, V2_BBK_DE10Y, V2_CBOE, V2_ECB, V2_YAHOO, YAHOO, YAHOO_ADJ, buildPayload, buildV2Payload, computeStressSignal,
  computeStressSignalV2, forwardViolations, loadRawInputs, loadRawInputsV2, parseBundesbankCsv, parseCboeCsv, parseEcbCsv, parseFredCsv,
  parseIciRetail, parseOfrCsv, parseStoxxTxt, parseYahooChart, v2RawFileName, yahooFileName,
} from './lib/stress-signal.mjs'
import { META_KEYS, unwrapDataset } from './lib/dataset-envelope.mjs'
import { buildEvidence, collectEvidence } from './lib/stress-evidence.mjs'
import { updateV3, validateV3 } from './lib/stress-forward-v3.mjs'
import { readXls } from './lib/xls-lite.mjs'

const args = process.argv.slice(2)
const argOf = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const OUT = resolve(argOf('--out') ?? fileURLToPath(new URL('../public/data/stress-signal.json', import.meta.url)))
const RAW = argOf('--raw')
const SAVE_RAW = argOf('--save-raw') ? resolve(argOf('--save-raw')) : null
const UA = 'Mozilla/5.0 (compatible; BusinessWeb-data/1.0)'

const URLS = {
  yahoo: symbol => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${Math.floor(Date.now() / 1000)}&interval=1d`,
  fred: id => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`,
  cboe: file => `https://cdn.cboe.com/api/global/us_indices/daily_prices/${file}_History.csv`,
  ofr: 'https://www.financialresearch.gov/financial-stress-index/data/fsi.csv',
  stoxx: 'https://www.stoxx.com/document/Indices/Current/HistoricalData/h_v2tx.txt',
  bbk: key => `https://api.statistiken.bundesbank.de/rest/download/${key}?format=csv&lang=en`,
  ecb: key => `https://data-api.ecb.europa.eu/service/data/${key}?format=csvdata`,
  ici: year => `https://www.ici.org/mm_summary_data_${year}.xls`,
}

/** --save-raw：把原始响应存盘（研究复算用） */
function saveRaw(name, body) {
  if (!SAVE_RAW) return
  mkdirSync(SAVE_RAW, { recursive: true })
  writeFileSync(join(SAVE_RAW, name), body)
}

async function fetchText(url, tries = 3, { binary = false } = {}) {
  let last
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return binary ? Buffer.from(await res.arrayBuffer()) : await res.text()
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
  /** 抓文本、按需存盘、再解析 */
  const get = async (url, file, parse) => {
    const text = await fetchText(url)
    saveRaw(file, text)
    return parse(text)
  }
  const jobs = [
    ...Object.entries(YAHOO).map(([key, symbol]) => ({
      kind: 'yahoo', key, id: `yahoo:${symbol}`,
      run: () => get(URLS.yahoo(symbol), yahooFileName(symbol), t => parseYahooChart(JSON.parse(t), { adj: YAHOO_ADJ.has(key), now })),
    })),
    ...FRED.map(id => ({ kind: 'fred', key: id, id: `fred:${id}`, run: () => get(URLS.fred(id), `fred_${id}.csv`, parseFredCsv) })),
    ...Object.entries(CBOE).map(([key, [file, col]]) => ({
      kind: 'cboe', key, id: `cboe:${file}`, run: () => get(URLS.cboe(file), `cboe_${file.toLowerCase()}_history.csv`, t => parseCboeCsv(t, col)),
    })),
    { kind: 'ofr', key: 'ofr', id: 'ofr:fsi', run: () => get(URLS.ofr, 'ofr_fsi.csv', parseOfrCsv) },
    // ---- v2 额外来源（失败只影响 v2 对应分项）
    ...Object.entries(V2_YAHOO).map(([key, symbol]) => ({
      v2: true, kind: 'yahoo', key, id: `yahoo:${symbol}`,
      run: () => get(URLS.yahoo(symbol), v2RawFileName(`yahoo:${symbol}`), t => parseYahooChart(JSON.parse(t), { now })),
    })),
    ...Object.entries(V2_CBOE).map(([key, [file, col]]) => ({
      v2: true, kind: 'cboe', key, id: `cboe:${file}`, run: () => get(URLS.cboe(file), v2RawFileName(`cboe:${file}`), t => parseCboeCsv(t, col)),
    })),
    { v2: true, kind: 'stoxx', key: null, id: 'stoxx:V2TX', run: () => get(URLS.stoxx, v2RawFileName('stoxx:V2TX'), parseStoxxTxt) },
    { v2: true, kind: 'bbk', key: null, id: 'bbk:DE10Y', run: () => get(URLS.bbk(V2_BBK_DE10Y), v2RawFileName('bbk:DE10Y'), parseBundesbankCsv) },
    ...Object.entries(V2_ECB).map(([key, sid]) => ({
      v2: true, kind: 'ecb', key, id: `ecb:${key}`, run: () => get(URLS.ecb(sid), v2RawFileName(`ecb:${key}`), parseEcbCsv),
    })),
    {
      v2: true, kind: 'ici', key: null, id: 'ici:retail',
      // 当年与上一年两份（1 月初当年文件可能还没有）；任一份解析出观测即可
      run: async () => {
        const year = now.getUTCFullYear()
        const sheets = []
        const errors = []
        for (const y of [year - 1, year]) {
          try {
            const buf = await fetchText(URLS.ici(y), 2, { binary: true })
            saveRaw(`ici_mm_summary_data_${y}.xls`, buf)
            sheets.push(...readXls(buf))
          } catch (error) { errors.push(`${y}：${error.message || error}`) }
        }
        const series = parseIciRetail(sheets)
        if (!series.d.length) throw new Error(errors.join('；') || '没有可用观测')
        return series
      },
    },
  ]
  const results = await pool(jobs.map(j => j.run))
  const src = { yahoo: {}, fred: {}, cboe: {}, ofr: null, v2: { yahoo: {}, cboe: {}, ecb: {}, stoxx: null, bbk: null, ici: null } }
  const sources = []
  const v2Sources = []
  jobs.forEach((job, i) => {
    const r = results[i]
    const series = r.ok && r.value.d.length ? r.value : null
    const box = job.v2 ? src.v2 : src
    if (job.key === null || job.kind === 'ofr') box[job.kind === 'ofr' ? 'ofr' : job.kind] = series
    else box[job.kind][job.key] = series
    ;(job.v2 ? v2Sources : sources).push(series
      ? { id: job.id, ok: true, last: series.d.at(-1) }
      : { id: job.id, ok: false, last: null, error: r.ok ? '没有可用观测' : r.error })
  })
  return { src, sources, v2Sources }
}

function rawInputs(dir) {
  const src = loadRawInputs(dir)
  const sources = [
    ...Object.entries(YAHOO).map(([key, symbol]) => [`yahoo:${symbol}`, src.yahoo[key]]),
    ...FRED.map(id => [`fred:${id}`, src.fred[id]]),
    ...Object.entries(CBOE).map(([key, [file]]) => [`cboe:${file}`, src.cboe[key]]),
    ['ofr:fsi', src.ofr],
  ].map(([id, s]) => (s?.d.length ? { id, ok: true, last: s.d.at(-1) } : { id, ok: false, last: null, error: '原始文件缺失' }))
  src.v2 = loadRawInputsV2(dir)
  const v2Sources = [
    ...Object.entries(V2_YAHOO).map(([key, symbol]) => [`yahoo:${symbol}`, src.v2.yahoo[key]]),
    ...Object.entries(V2_CBOE).map(([key, [file]]) => [`cboe:${file}`, src.v2.cboe[key]]),
    ['stoxx:V2TX', src.v2.stoxx], ['bbk:DE10Y', src.v2.bbk],
    ...Object.keys(V2_ECB).map(key => [`ecb:${key}`, src.v2.ecb[key]]),
    ['ici:retail', src.v2.ici],
  ].map(([id, s]) => (s?.d.length ? { id, ok: true, last: s.d.at(-1) } : { id, ok: false, last: null, error: '原始文件缺失' }))
  return { src, sources, v2Sources }
}

/** v2 读数：任何异常都只让 v2 记为 null，不影响 v1 */
function v2PayloadOrNull(src, res, v2Sources) {
  try {
    return buildV2Payload(computeStressSignalV2(src, res), v2Sources)
  } catch (error) {
    console.error(`扩充版 v2 计算失败（v1 不受影响）：${error.stack || error.message || error}`)
    return null
  }
}

// 旁证与主采集并行。每个来源独立限时，工作流不需要新的密钥或依赖。
function evidenceInputs() {
  return collectEvidence(async (id,url) => {
    const file = 'evidence-' + id + (url.includes('blackrock.com/') ? '.xls' : '.csv')
    if (RAW) return readFileSync(join(RAW,file), 'utf8')
    const response = await fetch(url, {headers:{'user-agent':UA},signal:AbortSignal.timeout(18_000)})
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const text = await response.text()
    saveRaw(file,text)
    return text
  })
}

async function main() {
  const now = new Date()
  const previous = readJson(OUT, null)
  try {
    if (existsSync(OUT) && !previous?.latest?.date) throw Error('原快照无法读取，拒绝重建前推记录')
    if (previous?.units?.['v3.rows[].close'] && !previous.v3) throw Error('V3 已有账本缺失')
    validateV3(previous?.v3)
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
  // --evidence-only 为已有快照补充观察，不重跑历史、不改变原始信号观测日、采集时间及前推记录。
  if (args.includes('--evidence-only')) {
    const {meta} = unwrapDataset(previous)
    if (!meta || meta.asOf !== previous.latest?.date) throw new Error('缺少日期一致的主版快照')
    const evidence = buildEvidence(await evidenceInputs(),meta.asOf,previous.evidence)
    if (!evidence.rows.some(row => row.value !== null && !row.carried)) throw new Error('未取得新观察，不改文件')
    const payload = Object.fromEntries(Object.entries(previous).filter(([key]) => !META_KEYS.includes(key)))
    writeDatasetFile(OUT,{...payload,evidence},{source:meta.source,generatedAt:meta.generatedAt,status:meta.status})
    console.log('补充观察',evidence.rows.map(r=>[r.id,r.date,r.value,r.carried]))
    return
  }
  const [{ src, sources, v2Sources }, supplemental] = await Promise.all([
    RAW ? rawInputs(resolve(RAW)) : fetchInputs(now), evidenceInputs(),
  ])
  const failed = sources.filter(s => !s.ok)
  const res = computeStressSignal(src)
  const payload = buildPayload({ res, previous, sources, generatedAt: now.toISOString() })
  payload.v2 = v2PayloadOrNull(src, res, v2Sources)
  payload.evidence = buildEvidence(supplemental,payload.latest.date,previous?.evidence)
  payload.v3 = updateV3(previous?.v3, {
    axis:res.axis, acwi:res.acwi, primary:payload.latest, latest:payload.v2?.latest, sources:supplemental,
    live:!RAW, now:new Date(),
  })
  const lastV3 = payload.v3.rows.at(-1)
  if (!RAW && payload.latest.date >= payload.v3.since && (lastV3?.date !== payload.latest.date || !lastV3?.tally || lastV3.gap)) {
    console.warn('::warning::V3 快照未及时取得、覆盖不足或存在断档，请核对独立前推记录')
  }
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
      { id: 'stoxx-vstoxx', url: URLS.stoxx, fetchedAt },
      { id: 'bundesbank-bbsis', url: 'https://api.statistiken.bundesbank.de/rest/download/', fetchedAt },
      { id: 'ecb-data-portal', url: 'https://data-api.ecb.europa.eu/service/data/', fetchedAt },
      { id: 'ici-mmf-weekly', url: 'https://www.ici.org/weekly-money-market-mutual-fund-assets', fetchedAt },
    ],
  }
  const written = writeDatasetFile(OUT, payload, overrides)
  const l = payload.latest
  console.log(`压力信号（复刻）${l.date}：${(l.share * 100).toFixed(1)}%（${l.n} 项里 ${l.hits} 项）· ${l.on ? '触发中' : '未触发'}`
    + (payload.ofr ? `；OFR ${payload.ofr.ratio} 倍标准差` : '；OFR 缺失')
    + `；历史信号 ${payload.episodes.length} 次，前推 ${payload.forward.length} 次`
    + (payload.v2 ? `；扩充版 ${(payload.v2.latest.share * 100).toFixed(1)}%（${payload.v2.latest.n} 项里 ${payload.v2.latest.hits} 项）· ${payload.v2.latest.on ? '触发中' : '未触发'}`
      + (v2Sources.some(s => !s.ok) ? `（v2 失败来源：${v2Sources.filter(s => !s.ok).map(s => `${s.id}（${s.error}）`).join('、')}）` : '') : '；扩充版计算失败')
    + (failed.length ? `；失败来源：${failed.map(s => `${s.id}（${s.error}）`).join('、')}` : '')
    + (written ? '' : '（内容未变，未写文件）'))
}

await main().catch(error => {
  console.error(error.stack || error.message || error)
  process.exit(1)
})
