#!/usr/bin/env node
// 校验：中证官网 index-perf 的 000832 日行情（含开高低）与 L-093 研究冻结收盘是否一致，以及 OHLC 是否完整合法。
// 用法：node scripts/strategy-kline/check-l093-csindex-ohlc.mjs   （联网，公开接口，只读，不写任何文件）
// 结论决定 l093 的背景行情用 ohlc 还是 close 形状（export-l093.mjs 按 lib/ohlc.mjs 规则：任何一根缺高低就整条退收盘折线）。
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { ROOT } from './export-e-common.mjs'
import { ohlcProblems } from './lib/ohlc.mjs'

const SNAP = path.join(ROOT, 'docs/research/cbond-double-low-2026-11-30/inputs.json.gz')
const snap = JSON.parse(zlib.gunzipSync(fs.readFileSync(SNAP)).toString('utf8'))
const frozen = new Map(snap.cs_000832)
const rows = new Map()
for (const [a, b] of [['20180101', '20201231'], ['20210101', '20231231'], ['20240101', '20261231']]) {
  const res = await fetch(`https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000832&startDate=${a}&endDate=${b}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = await res.json()
  for (const r of body.data ?? []) rows.set(`${r.tradeDate.slice(0, 4)}-${r.tradeDate.slice(4, 6)}-${r.tradeDate.slice(6)}`, [r.open, r.high, r.low, r.close])
  await new Promise(r => setTimeout(r, 3000))
}
const days = [...rows.keys()].filter(d => d <= '2026-11-27').sort()
const mismatch = days.filter(d => frozen.has(d) && Math.abs(rows.get(d)[3] / frozen.get(d) - 1) > 1e-6)
const missingFrozen = days.filter(d => !frozen.has(d))
const nullOhlc = days.filter(d => rows.get(d).slice(0, 3).some(v => v == null))
const complete = days.filter(d => !nullOhlc.includes(d)).map(d => [d, ...rows.get(d)])
console.log(`官网 ${days.length} 行（2018-01-01 至 2026-11-27）；与冻结收盘不一致 ${mismatch.length} 行；官网有而冻结没有 ${missingFrozen.length} 行 ${missingFrozen.join(',')}`)
console.log(`开高低为空 ${nullOhlc.length} 行：${nullOhlc.join(',')}；其余 ${complete.length} 行 OHLC 违规 ${ohlcProblems(complete).length} 行`)
