#!/usr/bin/env node
// 扫描 public/data/strategy-kline/*.json 生成 index.json（16 张排名卡：有条目的列条目，没有的写 pending 原因）。
// 用法：node scripts/strategy-kline/build-index.mjs
import { writeIndex } from './lib/index-build.mjs'
import { sizeLine } from './lib/envelope.mjs'

const r = writeIndex()
for (const [id, rank] of Object.entries(r.index.ranks)) {
  console.log(`${id.padEnd(8)} ${rank.entries.length ? `${rank.entries.length} 条：${rank.entries.map(e => e.entryId).join('、')}` : `pending：${rank.pending}`}`)
}
console.log(sizeLine(r))
