#!/usr/bin/env node
// L-069 前推记录：每个美股交易日收盘后读金银比（GC=F ÷ SI=F）与 VIX，信号首次成立就记一笔「全仓白银、固定两个月」，
// 到期按收盘结算，对照同日买卖 SPY。写入 public/data/gsr-silver-forward/l069.json。
// 退出码：0 正常；1 抓取或其他错误（工作流失败，由 data-freshness 巡检告警）；2 已写入的读数或已结算交易被改写。
// 用法：node scripts/gsr-silver-forward-record.mjs
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { buildRecord, frozenViolations, parseCloses } from './lib/gsr-silver-forward.mjs'

const OUT = fileURLToPath(new URL('../public/data/gsr-silver-forward/l069.json', import.meta.url))
// 金银比分位要最近 2,520 个读数，取 2014 年起足够
const FROM = '2014-01-01'
const SYMBOLS = { spy: 'SPY', slv: 'SLV', gold: 'GC=F', silver: 'SI=F', vix: '^VIX' }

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

async function main() {
  const now = new Date()
  const prices = {}
  for (const [key, symbol] of Object.entries(SYMBOLS)) {
    const rows = parseCloses(await chart(symbol, now), symbol, now)
    if (rows.length < 2600 && key !== 'slv' && key !== 'spy') throw new Error(`${symbol} 历史不足（${rows.length} 行）`)
    prices[key] = new Map(rows)
  }
  const previous = readJson(OUT, null)
  const next = buildRecord({ previous, prices, generatedAt: now.toISOString() })
  const broken = frozenViolations(previous, next)
  if (broken.length) {
    console.error(`L-069 已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  // 统一外壳（规则见 scripts/lib/dataset-specs/forward.mjs）：只在顶层加字段，冻结的读数 / 行原样
  writeDatasetFile(OUT, next)
  const l = next.latest
  const open = next.trades.find(t => t.status !== 'closed')
  console.log(`L-069：${next.readings.length} 个交易日读数，${next.trades.length} 笔交易；`
    + (l ? `最新 ${l[0]} VIX ${l[1]}、金银比 ${l[2]}（分位 ${(l[3] * 100).toFixed(1)}%）、信号${l[4] ? '成立' : '未成立'}` : '尚无起点后读数')
    + (open ? `；持仓中：${open.signal} 信号，${open.buy ?? '待买入'} 买入，${open.expiry ?? '—'} 到期` : ''))
}

await main().catch(error => { console.error(error.message); process.exit(1) })
