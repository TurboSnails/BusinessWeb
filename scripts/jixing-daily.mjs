// 今天几星 · 指数日报：读当日 table/star（及可选 global）输出，抓收盘点位，写出近 30 天索引 + 按日文件。
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isTradingDay, prevTradingDay } from './market-mood-lib.mjs'
import { csiPerfUrl, num, validDate } from './ths-market-lib.mjs'
import { buildIndex, diffDaily, fillCloses, mergeCloses, missingCloses, resolveStar, snapshotRows } from './jixing-daily-lib.mjs'
import { toEastmoneySecid } from './lib/security-id.mjs'
import { createHostBreaker, fetchKlineFromUrl } from './lib/cn-quotes-ths.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TABLE = join(ROOT, 'public/data/jixing-table.json')
const STAR = join(ROOT, 'public/data/jixing-star.json')
const STAR_RAW = join(ROOT, 'data-raw/jixing-star')
const OUT = join(ROOT, 'public/data/jixing-daily.json')
const RAW = join(ROOT, 'data-raw/jixing-daily')
const PUBLIC = join(ROOT, 'public/data')
const KEEP_PUBLIC = 60
const KEEP_INDEX = 30
const UA = { 'user-agent': 'Mozilla/5.0' }

const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
const dayFile = (date) => join(PUBLIC, `jixing-daily-${date}.json`)
const rawFile = (date) => join(RAW, `${date}.json`)

async function get(url, { headers = {} } = {}) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) { if (i >= 2) throw e; await new Promise(r => setTimeout(r, 1200 * (i + 1))) }
  }
}

/** 中证 perf：tradeDate YYYYMMDD → close。 */
function parseCloses(body, code) {
  const out = new Map()
  if (!Array.isArray(body?.data)) return out
  for (const row of body.data) {
    if (String(row?.indexCode) !== code) continue
    const d = String(row?.tradeDate ?? '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
    const close = num(row?.close)
    if (validDate(d) && close > 0) out.set(d, close)
  }
  return out
}

// 日 K 连续失败的域名熔断 2 分钟，直接换下一家（运行器上 push2his 连接超时、腾讯 WAF 501 时每只指数都要等满重试）
const klineGet = createHostBreaker({ threshold: 2, cooldownMs: 120_000, log: m => console.log(`日 K：${m}`) })(get)

/** 国证运行表无日期校验时仅作补充；主路径用中证 perf。深市代码走日 K：东财 → 腾讯 → 新浪（都是不复权收盘点位）。 */
async function emClose(code, start, end) {
  const sec = toEastmoneySecid({ market: 'cn', code, assetType: 'index' }) ?? `1.${code}`
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${sec}&fields1=f1,f2,f3&fields2=f51,f53&klt=101&fqt=0&beg=${start.replaceAll('-', '')}&end=${end.replaceAll('-', '')}`
  const body = await fetchKlineFromUrl(url, { get: klineGet })
  const out = new Map()
  for (const line of body?.data?.klines ?? []) {
    const [d, close] = String(line).split(',')
    const c = num(close)
    if (validDate(d) && c > 0) out.set(d, c)
  }
  return out
}

async function fetchCloses(codes, start, end) {
  // start = 前一交易日，end = 数据日
  const result = {}
  const csi = codes.filter(c => !c.startsWith('399'))
  const cni = codes.filter(c => c.startsWith('399'))
  for (let i = 0; i < csi.length; i += 6) {
    await Promise.all(csi.slice(i, i + 6).map(async code => {
      try {
        const map = parseCloses(await get(csiPerfUrl(code, start, end)), code)
        if (map.size) result[code] = Object.fromEntries(map)
      } catch (e) { console.log(`收盘 ${code} 失败：${e.message}`) }
    }))
  }
  for (let i = 0; i < cni.length; i += 4) {
    await Promise.all(cni.slice(i, i + 4).map(async code => {
      try {
        const map = await emClose(code, start, end)
        if (map.size) result[code] = Object.fromEntries(map)
      } catch (e) { console.log(`收盘 ${code} 失败：${e.message}`) }
    }))
  }
  // 中证官网当天收盘常常晚更新：缺的换日 K（东财 → 腾讯 → 新浪）再取一次
  const late = missingCloses(csi, result, [start, end])
  for (let i = 0; i < late.length; i += 4) {
    await Promise.all(late.slice(i, i + 4).map(async code => {
      try {
        const map = await emClose(code, start, end)
        if (map.size) result[code] = mergeCloses(result[code], Object.fromEntries(map))
      } catch (e) { console.log(`收盘 ${code} 备用来源失败：${e.message}`) }
    }))
  }
  return result
}

function prunePublic() {
  const files = fs.readdirSync(PUBLIC).filter(f => /^jixing-daily-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse()
  for (const f of files.slice(KEEP_PUBLIC)) fs.unlinkSync(join(PUBLIC, f))
}

async function main() {
  const table = readJson(TABLE)
  const star = readJson(STAR)
  if (!table?.asOf || !Array.isArray(table.rows) || !table.rows.length) {
    console.log('指数日报：缺少估值表，跳过')
    return
  }
  const asOf = table.asOf
  if (!isTradingDay(asOf)) {
    console.log(`指数日报：${asOf} 非交易日，跳过`)
    return
  }
  const prevAsOf = prevTradingDay(asOf)
  const existing = readJson(rawFile(asOf))
  if (existing?.asOf === asOf && existing.complete) {
    // 仍刷新索引与公开文件
  }

  const codes = table.rows.map(r => r.code)
  const start = prevAsOf
  const closesByCode = await fetchCloses(codes, start, asOf)
  const closesToday = Object.fromEntries(codes.map(c => [c, closesByCode[c]?.[asOf] ?? null]))
  const closesPrev = Object.fromEntries(codes.map(c => [c, closesByCode[c]?.[prevAsOf] ?? null]))

  const rawStar = readJson(join(STAR_RAW, `${asOf}.json`))
  const starToday = resolveStar(star, asOf, rawStar)
  const todaySnap = {
    asOf,
    ...starToday,
    rows: snapshotRows(table.rows, closesToday),
    complete: codes.every(c => closesToday[c] > 0),
  }

  // 前日快照：只认确切前一交易日 raw，不拿更早顶替
  let prevSnap = readJson(rawFile(prevAsOf))
  if (!prevSnap || prevSnap.asOf !== prevAsOf) prevSnap = null
  prevSnap = fillCloses(prevSnap, closesPrev) // 前一天的快照缺收盘时用本次取到的补上；缺整份快照时仍不写 stub

  const diff = diffDaily(todaySnap, prevSnap)
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    ...diff,
    note: diff.missingPrev
      ? `缺少前一交易日（${prevAsOf}）完整日报快照，变化列均为 null，不拿更早日期顶替。`
      : null,
  }

  fs.mkdirSync(RAW, { recursive: true })
  fs.writeFileSync(rawFile(asOf), JSON.stringify({ ...todaySnap, generatedAt: payload.generatedAt }) + '\n')
  writeDatasetFile(dayFile(asOf), payload) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
  prunePublic()

  const dates = fs.readdirSync(PUBLIC)
    .map(f => /^jixing-daily-(\d{4}-\d{2}-\d{2})\.json$/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .reverse()
  const latest = payload
  // 索引里嵌最新一份全文；体积控制：若过大则只放摘要（仍带 version:1）
  let indexLatest = latest
  const probe = JSON.stringify({ version: 1, dates: dates.slice(0, KEEP_INDEX), latest })
  if (probe.length > 75_000) {
    indexLatest = {
      version: 1,
      asOf: latest.asOf,
      prevDate: latest.prevDate,
      missingPrev: latest.missingPrev,
      star: latest.star,
      starBasis: latest.starBasis,
      starAsOf: latest.starAsOf,
      starPrev: latest.starPrev,
      starChange: latest.starChange,
      counts: latest.counts,
      countsDelta: latest.countsDelta,
      transitions: latest.transitions,
      note: latest.note,
      rows: [],
      truncated: true,
    }
  }
  const index = buildIndex(dates.slice(0, KEEP_INDEX).map(date => ({ date })), indexLatest, KEEP_INDEX)
  index.latest = indexLatest
  writeDatasetFile(OUT, index) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
  const size = fs.statSync(OUT).size
  console.log(`指数日报：${asOf}（前日 ${prevAsOf}${diff.missingPrev ? ' 缺快照' : ''}），星级 ${starToday.starBasis} ${starToday.star ?? 'null'}（星级数据日 ${starToday.starAsOf ?? '—'}），索引 ${size} 字节，日期 ${index.dates.length} 个`)
}

main().catch(e => {
  console.error(`指数日报失败：${e.message}`)
  process.exitCode = 1
})
