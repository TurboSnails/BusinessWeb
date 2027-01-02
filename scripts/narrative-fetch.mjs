#!/usr/bin/env node
/**
 * 市场叙事引擎（/invest/narrative）的原始数据：同花顺概念指数目录 + 周 K，中证全指周 K 作基准。
 *
 *   node scripts/narrative-fetch.mjs            # 刷新目录（每周一次即可）与今年的周 K
 *
 * 落盘（data-raw/narrative/）：
 *   concepts.json          目录：指数代码、名称、同花顺「定义」原文、本站第一次看到它的日期（firstSeen，只增不改）
 *   weekly-YYYY.json       周 K 按年分区：{ year, benchmark: {dates, close}, series: { code: {dates, close, vol} } }
 *                          往年分区一旦写下就不再改（只追加未收完的年末和缺少的概念），避免供应商事后改数污染回放。
 * 来源：q.10jqka.com.cn 概念列表与详情页（GBK）、d.10jqka.com.cn v4 周线 all.js、腾讯 fqkline 周线（sh000985）。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fetchText, fetchJson, sleep } from './lib/http.mjs'
import { parseConceptDetail, parseConceptList, parseThsWeekly, parseTencentWeekly, weekKey } from './lib/narrative-engine.mjs'
import { addDays, hasHolidayCalendar, isTradingDay } from './lib/trading-calendar.mjs'

const DIR = 'data-raw/narrative'
const THS_HEADERS = { referer: 'http://q.10jqka.com.cn/' }
// 周线接口：如实报自动化客户端（浏览器 UA 在高频后被限流）；串行、每秒一次
const KLINE_HEADERS = { 'user-agent': 'data-fetch/1.0' }

/** 连着这么多个概念被 403 拒绝，就当来源不让取了 */
const BLOCKED_AFTER = 6

const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback)
function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(data) + '\n')
  renameSync(temp, file)
}

async function pool(items, n, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++
      try { out[k] = await fn(items[k], k) } catch (e) { out[k] = { error: e?.message ?? String(e) } }
    }
  }))
  return out
}

async function fetchCatalog(today) {
  const file = `${DIR}/concepts.json`
  const prev = readJson(file, { concepts: [] })
  const known = new Map(prev.concepts.map(c => [c.pageCode, c]))
  const html = await fetchText('http://q.10jqka.com.cn/gn/', { encoding: 'gbk', headers: THS_HEADERS, timeoutMs: 30_000, retries: 2 })
  const list = parseConceptList(html)
  if (list.length < 200) throw new Error(`同花顺概念列表只有 ${list.length} 个，疑似页面改版`)
  // 详情（定义、首屏成分）每 6 天整体刷新一次，其余时候只补新出现的概念
  const stale = !prev.updated || (Date.parse(today) - Date.parse(prev.updated)) / 86400_000 >= 6
  const fresh = list.filter(c => stale || !known.get(c.pageCode)?.code)
  console.log(`concepts: list ${list.length}, need detail ${fresh.length}`)
  const details = await pool(fresh, 3, async (c) => {
    const page = await fetchText(`http://q.10jqka.com.cn/gn/detail/code/${c.pageCode}/`, { encoding: 'gbk', headers: THS_HEADERS, timeoutMs: 30_000, retries: 2 })
    await sleep(250)
    return parseConceptDetail(page)
  })
  fresh.forEach((c, k) => {
    const d = details[k]
    if (!d || d.error || !d.code) { console.warn(`  detail fail ${c.pageCode} ${c.name}: ${d?.error ?? 'no code'}`); return }
    const old = known.get(c.pageCode)
    known.set(c.pageCode, { pageCode: c.pageCode, code: d.code, name: d.name || c.name, definition: d.definition, members: d.members, firstSeen: old?.firstSeen ?? today })
  })
  // 列表里消失的概念保留在目录（标 delisted），回放时它们的历史仍然有效，避免幸存者偏差进一步扩大
  const listed = new Set(list.map(c => c.pageCode))
  const concepts = [...known.values()].map(c => ({ ...c, delisted: listed.has(c.pageCode) ? undefined : (c.delisted ?? today) }))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
  const failedShare = details.filter(d => !d || d.error || !d.code).length / (fresh.length || 1)
  return { source: 'http://q.10jqka.com.cn/gn/', updated: stale && failedShare < 0.1 ? today : (prev.updated ?? null), concepts }
}

const daysBehind = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000

// 上年最后一次抓取可能停在周中。只追加更晚的收盘，不改已观测的日期或冻结台账。
// 同周两条按原 buildPanel 的周一键取最后一条，因此周中已有读数必须全部收到收盘值。
export function completeYearEnd(old, fresh, frozenWeeks) {
  const last = old.benchmark.dates.at(-1)
  if (!last || !hasHolidayCalendar('cn', last) || old.year !== fresh.year) return null
  const closes = []
  for (let day = last; day <= old.year + '-12-31'; day = addDays(day, 1)) {
    if (!isTradingDay('cn', day)) continue
    let next = addDays(day, 1)
    while (weekKey(next) === weekKey(day) && !isTradingDay('cn', next)) next = addDays(next, 1)
    if (weekKey(next) !== weekKey(day) && day > last) closes.push(day)
  }
  if (!closes.length) return null
  const partial = weekKey(last) === weekKey(closes[0])
  const anchor = old.benchmark.dates.at(partial ? -2 : -1)
  if (!anchor || fresh.benchmark.close[fresh.benchmark.dates.indexOf(anchor)] !== old.benchmark.close.at(partial ? -2 : -1))
    throw Error('年末补齐前基准周线重叠值不符，保留原分区')
  const result = structuredClone(old)
  const active = Object.keys(old.series).filter(code => old.series[code].dates.at(-1) === last)
  if (!active.length) throw Error('年末缺少可核对的概念，保留原分区')
  for (const date of closes) {
    const i = fresh.benchmark.dates.indexOf(date)
    if (frozenWeeks.has(weekKey(date)) || i < 0 || !Number.isFinite(fresh.benchmark.close[i]) || fresh.benchmark.close[i] <= 0)
      throw Error(date + ' 已冻结或缺少基准周线，保留原分区')
    const missing = []
    for (const [code, row] of Object.entries(result.series)) {
      const source = fresh.series[code]
      const k = source?.dates.indexOf(date) ?? -1
      if (k < 0 || !Number.isFinite(source.close[k]) || source.close[k] <= 0 || fresh.stale?.includes(code)) { missing.push(code); continue }
      if (row.dates.at(-1) >= date) throw Error(code + ' 年末日期重叠，保留原分区')
      row.dates.push(date)
      row.close.push(source.close[k])
      row.vol.push(source.vol[k] ?? null)
    }
    const absent = active.filter(code => missing.includes(code))
    if (absent.length > active.length * 0.1 || (weekKey(date) === weekKey(last) && absent.length))
      throw Error(date + ' 年末概念收盘覆盖不足，保留原分区')
    result.benchmark.dates.push(date)
    result.benchmark.close.push(fresh.benchmark.close[i])
    result.stale = missing
  }
  return result
}

async function fetchWeekly(concepts) {
  const thisYear = new Date(Date.now() + 8 * 3600_000).getUTCFullYear()
  const benchBody = await fetchJson('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000985,week,2014-01-01,2099-12-31,1200,qfq', { timeoutMs: 30_000, retries: 2 })
  const bench = parseTencentWeekly(benchBody, 'sh000985')
  if (bench.dates.length < 500) throw new Error(`中证全指周线只有 ${bench.dates.length} 根`)
  // 单个概念的周线缓存在 .cache/narrative（当天有效），被限流中断后重跑可续传；同花顺对已停更概念返回 502，记为失败不重试
  const cacheDir = '.cache/narrative'
  mkdirSync(cacheDir, { recursive: true })
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  // 同花顺连续请求一百来次后开始回 502：串行、每次间隔 1 秒，5xx 重试两次，连续失败 3 个概念就歇 20 秒
  let streak = 0, done = 0, refused = 0
  const fetchOne = async (c) => {
    const cf = `${cacheDir}/${c.code}.json`
    const cached = readJson(cf, null)
    if (cached?.day === day) return cached.data
    // 对方明确拒绝（403）：连着 BLOCKED_AFTER 个就不再请求，免得三百多个挨个等到任务超时
    if (refused >= BLOCKED_AFTER) throw new Error('来源拒绝访问，不再请求')
    try {
      const text = await fetchText(`https://d.10jqka.com.cn/v4/line/bk_${c.code}/11/all.js`, { headers: KLINE_HEADERS, timeoutMs: 20_000, retries: 2, retryDelayMs: 3000, retryOn: ({ status, kind }) => kind !== 'http' || status >= 500 })
      const data = parseThsWeekly(text)
      writeFileSync(cf, JSON.stringify({ day, data }))
      streak = 0; refused = 0
      if (++done % 20 === 0) console.log(`  weekly fetched ${done}`)
      return data
    } catch (e) {
      console.warn(`  ${c.code} ${c.name}: ${e?.message ?? e}`)
      refused = e?.status === 403 ? refused + 1 : 0
      if (refused >= BLOCKED_AFTER) { console.warn(`  连续 ${refused} 个被拒绝（HTTP 403），停止请求`); throw e }
      if (++streak >= 3) { await sleep(20_000); streak = 0 }
      throw e
    } finally { await sleep(1000) }
  }
  const raw = await pool(concepts, 1, fetchOne)
  // 第二轮：歇 30 秒后把失败的再试一次（同花顺 502 多半是瞬时限流）
  const retryIdx = raw.map((r, k) => (!r || r.error ? k : -1)).filter(k => k >= 0)
  if (retryIdx.length && refused < BLOCKED_AFTER) {
    console.log(`  retry ${retryIdx.length} after 30s`)
    await sleep(30_000)
    const again = await pool(retryIdx.map(k => concepts[k]), 1, fetchOne)
    retryIdx.forEach((k, j) => { if (again[j] && !again[j].error) raw[k] = again[j] })
  }
  const failed = []
  const years = new Map()
  const put = (y) => { if (!years.has(y)) years.set(y, { year: y, benchmark: { dates: [], close: [] }, series: {} }); return years.get(y) }
  bench.dates.forEach((d, i) => { const p = put(Number(d.slice(0, 4))); p.benchmark.dates.push(d); p.benchmark.close.push(bench.close[i]) })
  concepts.forEach((c, k) => {
    const s = raw[k]
    if (!s || s.error || !s.dates?.length) { failed.push(c.code); return }
    // 同花顺 CDN 偶尔给出旧缓存（序列停在几周前）：落后基准超过 28 天当作没取到，沿用上次的序列
    if (daysBehind(s.dates[s.dates.length - 1], bench.dates[bench.dates.length - 1]) > 28 && !c.delisted) { failed.push(c.code); return }
    s.dates.forEach((d, i) => {
      if (d < bench.dates[0]) return // 基准（中证全指周线）之前的数据回放用不上
      const p = put(Number(d.slice(0, 4)))
      const row = (p.series[c.code] ??= { dates: [], close: [], vol: [] })
      row.dates.push(d); row.close.push(s.close[i]); row.vol.push(s.vol[i])
    })
  })
  console.log(`weekly: ${concepts.length - failed.length}/${concepts.length} ok${failed.length ? `, failed ${failed.join(',')}` : ''}`)
  if (failed.length > concepts.length * 0.5) throw new Error(refused >= BLOCKED_AFTER ? '同花顺拒绝访问周线接口（HTTP 403），这次没有新数据，页面继续显示上次的并写明日期' : `周线失败过多：${failed.length}（已成功的缓存在 .cache/narrative，稍后重跑可续传）`)
  saveWeekly(years, thisYear, failed)
}

export function saveWeekly(years, thisYear, failed, dir = DIR, warn = console.warn) {
  const ledger = `${dir}/ledger`
  const frozenWeeks = new Set((existsSync(ledger) ? readdirSync(ledger) : [])
    .filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).map(f => weekKey(f.slice(0, 10))))
  let wrote = 0
  for (const [y, part] of [...years].sort((a, b) => a[0] - b[0])) {
    const file = `${dir}/weekly-${y}.json`
    if (y < thisYear && existsSync(file)) {
      const old = readJson(file)
      let tail = null
      if (y === thisYear - 1) {
        try { tail = completeYearEnd(old, part, frozenWeeks) }
        catch (error) {
          warn(`::warning::${y} 年末未补齐，${error.message}。继续更新本年。`)
          continue
        }
      }
      const added = Object.keys(part.series).filter(code => !old.series[code])
      if (!added.length && !tail) continue
      const next = tail ?? old
      for (const code of added) next.series[code] = part.series[code]
      writeJson(file, next); wrote++
      continue
    }
    // 今年分区：没取到的概念沿用上次的序列（标在 stale 里），引擎对缺最新一周的概念不排名
    const prev = readJson(file, null)
    part.stale = []
    if (prev) for (const code of failed) if (prev.series?.[code]) { part.series[code] = prev.series[code]; part.stale.push(code) }
    writeJson(file, part); wrote++
  }
  console.log(`wrote ${wrote} partition(s)${failed.length ? `, ${failed.length} concept(s) kept from last run` : ''}`)
}

export async function main() {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const catalog = await fetchCatalog(today)
  await fetchWeekly(catalog.concepts.filter(c => c.code))
  writeJson(DIR + '/concepts.json', catalog)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then(code => process.exit(code ?? 0)).catch((e) => { console.error(e); process.exit(1) })
}
