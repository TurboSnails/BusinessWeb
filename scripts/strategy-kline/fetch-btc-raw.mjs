#!/usr/bin/env node
// 一次性取回 L-039 的 6 个 Bitstamp BTC/USD 日 K 响应（data-raw/crypto-trend/SOURCES.md 登记的公开 URL），
// 逐个核对字节 SHA-256，不符就报错退出（不写不合格的文件）。
// 用法：node scripts/strategy-kline/fetch-btc-raw.mjs --out <新建的空目录>
// 然后：node scripts/strategy-kline/export-l039.mjs --raw-dir <该目录>
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './lib/envelope.mjs'
import { parseBtcSources, sha256 } from './lib/btc-bars.mjs'

const i = process.argv.indexOf('--out')
const out = i > 0 ? process.argv[i + 1] : null
if (!out) { console.error('用法：fetch-btc-raw.mjs --out <目录>'); process.exit(2) }
const sources = parseBtcSources(fs.readFileSync(path.join(ROOT, 'data-raw/crypto-trend/SOURCES.md'), 'utf8'))
fs.mkdirSync(out, { recursive: true })
for (const s of sources) {
  const res = await fetch(s.url)
  if (!res.ok) throw new Error(`${s.name}：HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (sha256(buf) !== s.sha) throw new Error(`${s.name}：SHA-256 ${sha256(buf)} 与 SOURCES.md ${s.sha} 不符`)
  fs.writeFileSync(path.join(out, s.name), buf)
  console.log(`${s.name} ${buf.length} B sha 一致`)
}
