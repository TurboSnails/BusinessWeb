#!/usr/bin/env node
// L-138 前推记录：L-132 探索格 X4「现行 v2.2（不借钱）+ 金融湍流时股票减半、减下来的仓位放管理期货」。
// 每月初读上月末 9 只 SPDR 板块 ETF 的湍流读数与实际公布的 v2.2 档位，结算上月 X4、现行 B、C2 与持有 SPY 的月收益。
// 写入 public/data/turbulence-mf-forward/l138.json。
// 退出码：0 正常（包括月末数据未齐、本次不结算）；1 抓取或其他错误；2 已写入的月末读数或月度收益被改写。
// 用法：node scripts/turbulence-mf-forward-record.mjs [--probe]
//   --probe：只确认接口可用、打印各品种行数与最近收盘日期，不计算、不写盘。
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { parseCloses } from './lib/gsr-silver-forward.mjs'
import { SECTORS, buildRecord, frozenViolations } from './lib/turbulence-mf-forward.mjs'

const OUT = fileURLToPath(new URL('../public/data/turbulence-mf-forward/l138.json', import.meta.url))
const MACRO = fileURLToPath(new URL('../public/data/macro-posture.json', import.meta.url))
// 板块 ETF 1998-12-22 上市；湍流要 1999-01 起的全部月收益（扩张分位用全部读数）
const FROM = '1998-12-01'
const SYMBOLS = { ...Object.fromEntries(SECTORS.map(s => [s, s])), spy: 'SPY', dbmf: 'DBMF', kmlm: 'KMLM', bil: 'BIL' }
const MIN_ROWS = { ...Object.fromEntries(SECTORS.map(s => [s, 6900])), spy: 6900, dbmf: 1000, kmlm: 1000, bil: 4000 }

async function chart(symbol, now) {
  const p1 = Math.floor(Date.parse(`${FROM}T00:00:00Z`) / 1000)
  const p2 = Math.floor(now.getTime() / 1000)
  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d&events=div`
  let lastError
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`${symbol}: ${lastError.message}`)
}

const pct = v => (v == null ? '—' : `${(v * 100).toFixed(2)}%`)

async function main() {
  const probe = process.argv.includes('--probe')
  const now = new Date()
  const closes = {}
  for (const [key, symbol] of Object.entries(SYMBOLS)) {
    const rows = parseCloses(await chart(symbol, now), symbol, now)
    if (probe) console.log(`${symbol}: ${rows.length} 行，${rows[0]?.[0]} 至 ${rows.at(-1)?.[0]}`)
    if (rows.length < MIN_ROWS[key]) throw new Error(`${symbol} 历史不足（${rows.length} 行）`)
    closes[key] = new Map(rows)
  }
  const macro = readJson(MACRO, {})
  const liveRows = macro?.backtest?.live?.rows ?? []
  if (probe) {
    const official = liveRows.filter(r => r.status === 'official').map(r => r.d)
    console.log(`macro-posture 前推记录：${liveRows.length} 行，正式定档 ${official.join('、') || '无'}`)
    console.log('L-138 probe 完成：接口可用，未计算、未写盘')
    return
  }
  const previous = readJson(OUT, null)
  const next = buildRecord({ previous, closes, liveRows, generatedAt: now.toISOString() })
  const broken = frozenViolations(previous, next)
  if (broken.length) {
    console.error(`L-138 已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  // 统一外壳（规则见 scripts/lib/dataset-specs/forward.mjs）：只在顶层加字段，冻结的读数 / 行原样
  writeDatasetFile(OUT, next)
  const l = next.latest
  const s = next.summary
  console.log(`L-138：${next.readings.length} 个月末读数，${next.months.length} 个前推收益月；`
    + (l
      ? `最新 ${l.m} 湍流读数 ${l.d}（门槛 ${l.threshold}）${l.turbulent ? '湍流' : '不湍流'}，档位 ${l.tier}（股票 ${l.w}）；${l.next.t} X4 股票 ${l.next.X4.eq} / 管理期货 ${l.next.X4.mf} / 现金 ${l.next.X4.cash}`
      : '尚无起点读数（等 2026-12 月末收盘与月末正式定档）')
    + (s.months ? `；累计 X4 ${pct(s.stats.X4.cum)}、现行 ${pct(s.stats.B.cum)}、SPY ${pct(s.stats.H.cum)}` : ''))
}

await main().catch(error => { console.error(error.message); process.exit(1) })
