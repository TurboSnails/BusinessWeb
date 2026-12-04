#!/usr/bin/env node
// Cboe 每日看跌 / 看涨比长历史：public/data/cboe-putcall-daily.json（美股数据中心「全市场看跌 / 看涨比」页读它）。
//
// 用法：
//   node scripts/cboe-putcall-daily.mjs              日常追加：补上最后一行之后的交易日，并重试近 20 天登记为缺失的日子
//   node scripts/cboe-putcall-daily.mjs --backfill   全量重建：Cboe 旧下载表（1995-09 至 2019-10-04）+ 2019-10-07 起逐日页面
//       --concurrency N   日页面并发（默认 2，最多 4）
//       --retry-empty     补档时把进度里记为「当天没有数据」的日子也重取
//       --refresh-archive 重新下载旧下载表（默认用 data-raw/cboe-putcall/archive/ 里已下载的）
//
// 补档进度写在 data-raw/cboe-putcall/（不进 Git）：每取完一天追加一行，中途失败重跑会跳过已取到的日子。
// 只用 Node 内置模块（数据工作流不装依赖）。日页面解析复用 server/usDataCenter.mjs 的 parseCboeDaily。
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CBOE_DAILY, fetchCboeDailyStats } from '../server/usDataCenter.mjs'
import {
  ARCHIVE_BASE, ARCHIVE_SOURCES, COLUMNS, DAILY_PAGE_START, appendRows, compareOverlap, coverage, medianRatios, mergeSegments,
  missingTradingDays, nyseTradingDays, parseRatioArchiveCsv, parseVolumeCsv, rowFromDaily, rowsFromVolumeTables, trimRow,
} from './lib/cboe-putcall.mjs'
import { readDatasetPayload } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const OUTPUT = join(ROOT, 'public/data/cboe-putcall-daily.json')
const RAW_DIR = join(ROOT, 'data-raw/cboe-putcall')
const PROGRESS = join(RAW_DIR, 'daily-pages.jsonl')
const RECHECK_DAYS = 20

export const SOURCE_NOTE = 'Cboe 期权成交量 看跌 ÷ 看涨：1995-09 至 2003-10 只有总量比（Cboe 早期存档）；2003-10 至 2006-10 为 Cboe 2003–2012 存档；2006-11 至 2019-10-04 为 Cboe 旧下载表（totalpc / equitypc / indexpc.csv）；2019-10-07 起为 Cboe 每日市场统计页面。两种来源衔接处没有重叠日，口径可能不同（见 junction）。缺失的交易日登记在 missing，不补值。'

const sleep = ms => new Promise(r => setTimeout(r, ms))
const nyToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** 带重试地取一天：返回 { status: 'ok', row } | { status: 'empty' }；重试用尽抛错 */
export async function fetchDay(date, { fetcher = fetchCboeDailyStats, retries = 3, backoff = [2000, 6000, 15000], wait = sleep } = {}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const parsed = await fetcher(date, 20_000)
      // 页面没有这一天或回落到别的日期，都按「当天没有数据」处理
      if (!parsed || parsed.date !== date) return { status: 'empty' }
      return { status: 'ok', row: rowFromDaily(parsed) }
    } catch (error) {
      lastError = error
      // 格式不符（比率与成交量对不上）重试也没用
      if (/invalid/.test(error?.message ?? '')) break
      if (attempt < retries) await wait(backoff[Math.min(attempt, backoff.length - 1)])
    }
  }
  throw new Error(`${date}: ${lastError?.message ?? lastError}`)
}

/** 低并发逐日取数，每个 worker 两次请求之间停一会儿；onResult 每取完一天回调一次 */
export async function fetchDays(dates, { concurrency = 2, pause = 400, onResult, ...options } = {}) {
  const results = new Map()
  const errors = []
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, dates.length) }, async () => {
    while (cursor < dates.length) {
      const date = dates[cursor++]
      try {
        const result = await fetchDay(date, options)
        results.set(date, result)
        onResult?.(date, result)
      } catch (error) {
        errors.push({ date, error: error.message })
      }
      if (pause) await (options.wait ?? sleep)(pause)
    }
  }))
  return { results, errors }
}

// ---------------------------------------------------------------- 全量重建

async function archiveText(file, refresh) {
  const local = join(RAW_DIR, 'archive', file)
  if (!refresh && existsSync(local)) return readFileSync(local, 'utf8')
  const response = await fetch(ARCHIVE_BASE + file, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`)
  const text = await response.text()
  mkdirSync(dirname(local), { recursive: true })
  writeFileSync(local, text)
  return text
}

async function loadArchives(refresh) {
  const segments = []
  const comparable = {}
  const rejected = {}
  for (const source of ARCHIVE_SOURCES) {
    if (source.ratioOnly) {
      const { rows, rejected: bad } = parseRatioArchiveCsv(await archiveText(source.files.total, refresh))
      rejected[source.files.total] = bad
      // 拼接只用总量比；股票 / 指数两列（2003-10 起）与下一份存档重叠，只拿来核对
      segments.push({ id: source.id, rows: new Map([...rows].map(([d, r]) => [d, [d, r.total]])) })
      comparable[source.id] = new Map([...rows].map(([d, r]) => [d, trimRow([d, r.total, r.equity, r.index])]))
      continue
    }
    const tables = {}
    for (const [series, file] of Object.entries(source.files)) {
      const { rows, rejected: bad } = parseVolumeCsv(await archiveText(file, refresh))
      if (rows.size < 500) throw new Error(`${file} 行数不足：${rows.size}`)
      rejected[file] = bad
      tables[series] = rows
    }
    const rows = rowsFromVolumeTables(tables)
    segments.push({ id: source.id, rows })
    comparable[source.id] = rows
  }
  return { segments, comparable, rejected }
}

function readProgress() {
  const done = new Map()
  if (!existsSync(PROGRESS)) return done
  for (const line of readFileSync(PROGRESS, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line)
      if (item?.d && (item.s === 'ok' || item.s === 'empty')) done.set(item.d, item)
    } catch { /* 写到一半的行忽略 */ }
  }
  return done
}

async function backfill({ concurrency, retryEmpty, refreshArchive }) {
  const { segments, comparable, rejected } = await loadArchives(refreshArchive)
  const overlap = [
    compareOverlap(comparable['pcratioarchive'], comparable['pcarchive-2003'], { label: 'pcratioarchive.csv ↔ total/equity/indexpcarchive.csv' }),
    compareOverlap(comparable['pcarchive-2003'], comparable['pc-2006'], { label: 'total/equity/indexpcarchive.csv（2003–2012）↔ totalpc/equitypc/indexpc.csv（2006–2019）' }),
  ]
  for (const o of overlap) console.log(`重叠核对 ${o.label}：${o.from} 至 ${o.to} 共 ${o.days} 天；比率不一致 ${JSON.stringify(o.ratioDiff)}；成交量不一致 ${JSON.stringify(o.volumeDiff)}；平均差（后者−前者）${JSON.stringify(o.meanDiff)}；只在前者 ${o.onlyA} 天、只在后者 ${o.onlyB} 天`)

  const today = nyToday()
  const latest = nyseTradingDays(addDays(today, -7), today).at(-1)
  const wanted = nyseTradingDays(DAILY_PAGE_START, latest)
  const progress = readProgress()
  const todo = wanted.filter(d => !progress.has(d) || (retryEmpty && progress.get(d).s === 'empty'))
  console.log(`日页面：${wanted.length} 个交易日，进度里已有 ${wanted.length - todo.length} 天，本次要取 ${todo.length} 天（并发 ${concurrency}）`)
  mkdirSync(RAW_DIR, { recursive: true })
  let count = 0
  const { errors } = await fetchDays(todo, {
    concurrency,
    onResult(date, result) {
      // 最近一个交易日没数据多半是还没发布：不写进进度，下次照常再取
      if (result.status === 'empty' && date === latest) return
      appendFileSync(PROGRESS, `${JSON.stringify({ d: date, s: result.status, ...(result.row ? { row: result.row } : {}), at: new Date().toISOString() })}\n`)
      progress.set(date, { d: date, s: result.status, row: result.row })
      if (++count % 50 === 0) console.log(`  已取 ${count} / ${todo.length}（最近 ${date}）`)
    },
  })
  if (errors.length) console.warn(`有 ${errors.length} 天取数失败（下次重跑会重试）：${errors.slice(0, 10).map(e => e.date).join('、')}${errors.length > 10 ? '…' : ''}`)

  const daily = new Map()
  for (const date of wanted) {
    const item = progress.get(date)
    if (item?.s === 'ok' && Array.isArray(item.row)) daily.set(date, item.row)
  }
  const { rows, ranges } = mergeSegments([...segments, { id: 'daily-page', rows: daily }])
  const before = rows.filter(r => r[0] < DAILY_PAGE_START).slice(-60)
  const after = rows.filter(r => r[0] >= DAILY_PAGE_START).slice(0, 60)
  const junction = {
    note: '旧下载表最后一天 2019-10-04、日页面第一天 2019-10-07，没有重叠日；这里对照衔接前后各 60 个交易日的中位数，差异大说明两种来源统计范围不同',
    archiveLast60: { from: before[0]?.[0] ?? null, to: before.at(-1)?.[0] ?? null, median: medianRatios(before) },
    dailyFirst60: { from: after[0]?.[0] ?? null, to: after.at(-1)?.[0] ?? null, median: medianRatios(after) },
  }
  console.log(`衔接处中位数：旧表 ${JSON.stringify(junction.archiveLast60.median)} → 日页面 ${JSON.stringify(junction.dailyFirst60.median)}`)
  // 缺失：日页面时代内没有数据的交易日（含取数失败的），以及旧表时代总量比缺的交易日
  const failed = new Set(errors.map(e => e.date))
  const missing = missingTradingDays(rows, rows[0][0], latest).filter(d => d !== latest || failed.has(d))
  const payload = buildPayload({ rows, ranges, overlap, junction, missing, rejected })
  report(payload)
  const wrote = writeDatasetFile(OUTPUT, payload)
  console.log(wrote ? `已写入 ${OUTPUT}` : '内容没变，未改文件')
  if (errors.length) process.exitCode = 1
}

const SEGMENT_INFO = {
  pcratioarchive: { label: 'Cboe 早期存档（只有总量比）', url: `${ARCHIVE_BASE}pcratioarchive.csv` },
  'pcarchive-2003': { label: 'Cboe 2003–2012 存档', url: `${ARCHIVE_BASE}totalpcarchive.csv` },
  'pc-2006': { label: 'Cboe 旧下载表', url: `${ARCHIVE_BASE}totalpc.csv` },
  'daily-page': { label: 'Cboe 每日市场统计页面', url: CBOE_DAILY },
}

export function buildPayload({ rows, ranges, overlap, junction, missing, rejected }) {
  return {
    sourceNote: SOURCE_NOTE,
    columns: COLUMNS,
    segments: ranges.map(r => ({ ...r, ...SEGMENT_INFO[r.source] })),
    overlap,
    junction,
    rejectedArchiveLines: rejected,
    coverage: coverage(rows),
    missing,
    rows,
  }
}

function report(payload) {
  console.log(`共 ${payload.rows.length} 行（${payload.rows[0][0]} 至 ${payload.rows.at(-1)[0]}）`)
  for (const [name, c] of Object.entries(payload.coverage)) console.log(`  ${name}: ${c.rows} 行 ${c.from} 至 ${c.to}；带成交量 ${c.volumeRows} 行（${c.volumeFrom} 起）`)
  for (const s of payload.segments) console.log(`  段 ${s.source}: ${s.from} 至 ${s.to}，${s.rows} 行`)
  const daily = payload.missing.filter(d => d >= DAILY_PAGE_START)
  console.log(`  缺失交易日 ${payload.missing.length} 天（日页面时代 ${daily.length} 天${daily.length ? `：${daily.slice(-15).join('、')}` : ''}）`)
}

// ---------------------------------------------------------------- 日常追加

/**
 * 计算日常追加要取的日子：最后一行之后到今天的交易日，加上近 RECHECK_DAYS 天里登记为缺失的交易日。
 */
export function datesToFetch(payload, today) {
  const last = payload.rows.at(-1)[0]
  const newer = nyseTradingDays(addDays(last, 1), today)
  const since = addDays(today, -RECHECK_DAYS)
  const recheck = (payload.missing ?? []).filter(d => d >= since && d >= DAILY_PAGE_START && d <= today)
  return [...new Set([...recheck, ...newer])].sort()
}

/** 把一次日常取数的结果并进载荷：最近一个交易日还没发布不算缺失；最后一段（日页面）延长到新的末行 */
export function applyUpdate(payload, results, errors, today) {
  const fresh = []
  const empty = []
  for (const [date, result] of results) (result.status === 'ok' ? fresh.push(result.row) : empty.push(date))
  const latest = nyseTradingDays(addDays(today, -7), today).at(-1)
  // 最近一个交易日（含今天）没数据：多半是还没发布，下次再取；取数失败的日子在新行之后也先不登记
  const lastRow = payload.rows.at(-1)[0]
  const pending = [...empty.filter(d => d === latest), ...errors.map(e => e.date).filter(d => d > lastRow)]
  const failedOld = errors.map(e => e.date).filter(d => d <= lastRow)
  const { rows, missing } = appendRows(payload.rows, fresh, { missing: payload.missing ?? [], empty: [...empty, ...failedOld], pending })
  const segments = (payload.segments ?? []).map(s => ({ ...s }))
  const tail = segments.at(-1)
  if (tail?.source === 'daily-page') {
    const dailyRows = rows.filter(r => r[0] >= DAILY_PAGE_START)
    tail.to = dailyRows.at(-1)?.[0] ?? tail.to
    tail.rows = dailyRows.length
  }
  return { ...payload, segments, coverage: coverage(rows), missing, rows }
}

async function daily() {
  if (!existsSync(OUTPUT)) throw new Error(`${OUTPUT} 不存在，先跑 --backfill`)
  const payload = readDatasetPayload(OUTPUT)
  const today = nyToday()
  const dates = datesToFetch(payload, today)
  if (!dates.length) { console.log('没有要取的交易日'); return }
  console.log(`要取 ${dates.length} 天：${dates.join('、')}`)
  const { results, errors } = await fetchDays(dates, { concurrency: 1, pause: 300 })
  for (const [date, result] of results) console.log(`  ${date} ${result.status === 'ok' ? `总量 ${result.row[1]} 股票 ${result.row[2]} 指数 ${result.row[3]}` : '当天没有数据'}`)
  for (const e of errors) console.warn(`  ${e.date} 取数失败：${e.error}`)
  const next = applyUpdate(payload, results, errors, today)
  // 读回来的是整份旧外壳（含旧 generatedAt），envelopeFor 会原样沿用它；显式给本次生成时间，
  // 否则生成时间永远停在回填那天、asOf 却往前走（2026-12-04 因此挡住 Pages 测试）。内容没变时仍不写文件
  const wrote = writeDatasetFile(OUTPUT, next, { generatedAt: new Date().toISOString() })
  console.log(`${wrote ? '已更新' : '内容没变'}：最后一行 ${next.rows.at(-1)[0]}，缺失登记 ${next.missing.length} 天`)
  // 全部失败才算任务失败（个别日子没取到下次会重试）
  if (errors.length && !results.size) process.exitCode = 1
}

function parseArgs(argv) {
  const value = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined }
  return {
    backfill: argv.includes('--backfill'),
    retryEmpty: argv.includes('--retry-empty'),
    refreshArchive: argv.includes('--refresh-archive'),
    concurrency: Math.min(4, Math.max(1, Number(value('--concurrency')) || 2)),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2))
  ;(opts.backfill ? backfill(opts) : daily()).catch(error => { console.error(error.message); process.exitCode = 1 })
}
