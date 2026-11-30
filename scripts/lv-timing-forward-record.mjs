#!/usr/bin/env node
// L-110 前推记录：每个 A 股交易日收盘后，用中证指数官网收盘（H00300、H20269、000300、000922）回放沪深 300 影子择时，
// 读站内股债息差（public/data/equity-bond-spread.json）算 z，记下两个候选（LV-F2、LV-MIX50）的仓位，重算净值，
// 写入 public/data/lv-timing-forward/l110.json。口径与判定见 docs/research/lv-timing-forward-2026-11-30/SPEC.md。
// 影子状态每次从 REPLAY_FROM（2023-12-01）起用官网收盘回放（已记录日用已记收盘），固定起点 → 每次结果相同；
// 历史核对见 docs/research/lv-timing-forward-2026-11-30/check-formula.json（任一月初起点 ≤ 152 个交易日即与全历史回放一致）。
// 退出码：0 正常；1 抓取或其他错误，或本次新记下漏记的交易日（工作流失败，由 data-freshness 巡检告警）；
//         2 已写入内容被改写（不写文件），或官网重取的收盘 / 复算的影子信号与已记值不符（冻结值不改，照常追加后报错）。
// 用法：node scripts/lv-timing-forward-record.mjs           正常记录（2026-12-01 之前只写 2026-11-30 基点行）
//       node scripts/lv-timing-forward-record.mjs --probe   只检查各接口可用（只打印行数与日期，不计算、不写文件）
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { CODES, REPLAY_FROM, buildRecord, frozenViolations, parseCsindex } from './lib/lv-timing-forward.mjs'

const OUT = fileURLToPath(new URL('../public/data/lv-timing-forward/l110.json', import.meta.url))
const SPREAD = fileURLToPath(new URL('../public/data/equity-bond-spread.json', import.meta.url))
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const probe = process.argv.includes('--probe')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function req(url, tries = 3) {
  let last
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', referer: 'https://www.csindex.com.cn/' }, signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (error) {
      last = error
      await sleep(3000 * (attempt + 1))
    }
  }
  throw last
}

/** 中证指数官网 index-perf：endDate 不含当天，所以传明天；startDate 那一行由 parseCsindex 丢掉 */
async function csindex(code, from, toExclusive) {
  const url = `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${code}&startDate=${from.replaceAll('-', '')}&endDate=${toExclusive.replaceAll('-', '')}`
  return parseCsindex(await req(url), code, from)
}

function beijingNow(now) {
  const bj = new Date(now.getTime() + 8 * 3600_000)
  const tomorrow = new Date(bj.getTime() + 864e5)
  return { today: bj.toISOString().slice(0, 10), tomorrow: tomorrow.toISOString().slice(0, 10), minutes: bj.getUTCHours() * 60 + bj.getUTCMinutes() }
}

async function fetchAll(tomorrow) {
  const out = {}
  let first = true
  for (const [key, code] of Object.entries(CODES)) {
    if (!first) await sleep(1500)
    first = false
    out[key] = await csindex(code, REPLAY_FROM, tomorrow)
  }
  return out
}

async function main() {
  const now = new Date()
  const { today, tomorrow, minutes } = beijingNow(now)
  const series = await fetchAll(tomorrow)
  const calendar = [...series.px.keys()]
  if (calendar.length < 400) throw new Error(`000300 只取到 ${calendar.length} 个交易日`)
  const lastBar = calendar.at(-1)
  // 最近一个已收盘的交易日（以官网已发布 000300 收盘的交易日为准）
  const closedDay = lastBar < today || minutes >= 15 * 60 + 10 ? lastBar : calendar.at(-2)
  const spread = readJson(SPREAD, null)
  if (!Array.isArray(spread?.rows) || !spread.rows.length) throw new Error('equity-bond-spread.json 没有 rows')

  if (probe) {
    const fmt = (m) => `${m.size} 行（${[...m.keys()][0]} 至 ${[...m.keys()].at(-1)}）`
    console.log(`探测（北京 ${today}）：000300 ${fmt(series.px)}，000922 ${fmt(series.div)}，H00300 ${fmt(series.hs)}，H20269 ${fmt(series.lv)}；`
      + `最近已收盘 ${closedDay}，当天 H00300 ${series.hs.get(closedDay) ?? '无'}、H20269 ${series.lv.get(closedDay) ?? '无'}；`
      + `股债息差 ${spread.rows.length} 行（最新 ${spread.rows.at(-1)[0]}，window ${spread.window}）。未计算、未写入。`)
    return
  }
  if (spread.window !== undefined && spread.window !== 750) console.log(`注意：equity-bond-spread.json 的 window 是 ${spread.window}，L-110 按冻结口径仍用 750`)

  const previous = readJson(OUT, null)
  const { record, added, newlyMissing, conflicts, deferred } = buildRecord({
    previous, calendar, h00300: series.hs, h20269: series.lv, px300: series.px, px922: series.div,
    erpRows: spread.rows, closedDay, today, generatedAt: now.toISOString(),
  })
  const broken = frozenViolations(previous, record)
  if (broken.length) {
    console.error(`L-110 已冻结内容被改写：${broken.join('、')}，停止（未写入）`)
    process.exit(2)
  }
  // 统一外壳（规则见 scripts/lib/dataset-specs/forward.mjs）：只在顶层加字段，冻结的读数 / 行原样
  writeDatasetFile(OUT, record)
  const s = record.state
  const f2 = record.summary?.strategies?.LVF2, mix = record.summary?.strategies?.LVMIX50, hold = record.summary?.strategies?.HOLD300
  const pct = (x) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(2)}%`)
  console.log(`L-110：${record.days.length} 行（含基点），${record.missing.length} 个漏记日；`
    + (added.length ? `本次写入 ${added.join('、')}；` : '本次没有新行；')
    + (deferred ? `${deferred}；` : '')
    + (s ? `截至 ${s.asOf} 影子 ${s.shadow ? '持有' : '空仓'}${s.pending ? `（下一交易日${s.pending === 'buy' ? '买入' : '卖出'}）` : ''}，z ${s.z?.toFixed(3)}（${s.erpDate}），下一交易日 C1 底仓 ${s.bF2Next * 100}%` : '尚无记录')
    + (record.summary ? `；累计 LV-F2 ${pct(f2.total)}、LV-MIX50 ${pct(mix.total)}、沪深 300 ${pct(hold.total)}` : ''))
  let code = 0
  if (conflicts.length) {
    console.error(`L-110 核对不符（冻结值未改）：${conflicts.join('；')}`)
    code = 2
  }
  if (newlyMissing.length) {
    console.error(`L-110 漏记交易日：${newlyMissing.join('、')}（仓位沿用上一日，不补录）`)
    code = code || 1
  }
  if (code) process.exit(code)
}

await main().catch((error) => { console.error(error.message); process.exit(1) })
