#!/usr/bin/env node
// L-086 前推影子记录：L-078 R2「谷底回补 + 管理期货补位」。每月初读上月末的标普回补信号与实际公布的 v2.2 档位，
// 结算上月 R2、现行 B、E1（现行 + 管理期货、不回补）与持有 SPY 的月收益。写入 public/data/refill-shadow/l086.json。
// 退出码：0 正常（包括月末数据未齐、本次不结算）；1 抓取或其他错误；2 已写入的月末读数或月度收益被改写。
// 用法：node scripts/refill-shadow-record.mjs
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { parseCloses } from './lib/gsr-silver-forward.mjs'
import { addMonth, buildRecord, frozenViolations } from './lib/refill-shadow.mjs'

const OUT = fileURLToPath(new URL('../public/data/refill-shadow/l086.json', import.meta.url))
const MACRO = fileURLToPath(new URL('../public/data/macro-posture.json', import.meta.url))
// 恐慌分位要最近 120 个月的月均 20 日波动，2000 年起足够（2010 年以后的读数与全历史逐位相同）
const FROM = '2000-01-01'
const SYMBOLS = { gspc: '^GSPC', spy: 'SPY', dbmf: 'DBMF', kmlm: 'KMLM', bil: 'BIL' }
const MIN_ROWS = { gspc: 6000, spy: 6000, dbmf: 1000, kmlm: 1000, bil: 4000 }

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

/** 返回第一个缺失的收益月。有缺口时保留上一份已发布账本。 */
export function writeRefillRecord(file, next) {
  let month = next.since
  for (const row of next.months) {
    if (row.t !== month) return month
    month = addMonth(month, 1)
  }
  // 已冻结的月末读数必有同月收益，起点月除外。档位待确认时可以先结算收益。
  const latestReading = next.readings.at(-1)?.m
  if (latestReading && month <= latestReading) return month
  // 统一外壳只加顶层字段，已冻结的读数和收益原样保留。
  writeDatasetFile(file, next, {}, { key: 'refill-shadow/l086.json' })
  return null
}

async function main() {
  const now = new Date()
  const closes = {}
  for (const [key, symbol] of Object.entries(SYMBOLS)) {
    const rows = parseCloses(await chart(symbol, now), symbol, now)
    if (rows.length < MIN_ROWS[key]) throw new Error(`${symbol} 历史不足（${rows.length} 行）`)
    closes[key] = new Map(rows)
  }
  const macro = readJson(MACRO, {})
  const liveRows = macro?.backtest?.live?.rows ?? []
  const previous = readJson(OUT, null)
  const next = buildRecord({ previous, closes, liveRows, generatedAt: now.toISOString() })
  const broken = frozenViolations(previous, next)
  if (broken.length) {
    console.error(`L-086 已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  const missing = writeRefillRecord(OUT, next)
  if (missing) {
    console.log(`L-086 缺少 ${missing} 月度收益，本轮不写账本，下次重试。`)
    return
  }
  const l = next.latest
  const s = next.summary
  console.log(`L-086：${next.readings.length} 个月末读数，${next.months.length} 个前推收益月；`
    + (l
      ? `最新 ${l.m} 档位 ${l.tier}（股票 ${l.w}），回补信号${l.S ? '成立' : '未成立'}、站在十个月均线${l.T ? '上' : '下'}；${l.next.t} ${l.next.refill ? '回补' : '不回补'}，R2 股票 ${l.next.R2.eq} / 管理期货 ${l.next.R2.mf}`
      : '尚无起点读数（等 2026-11 月末收盘与月末正式定档）')
    + (s.months ? `；累计 R2 ${pct(s.stats.R2.cum)}、B ${pct(s.stats.B.cum)}、E1 ${pct(s.stats.E1.cum)}、SPY ${pct(s.stats.H.cum)}` : ''))
}

if (import.meta.main) await main().catch(error => { console.error(error.message); process.exit(1) })
