#!/usr/bin/env node
// L-124 第一步：用生产实现（scripts/lib/stress-signal.mjs）在同一份原始下载上同时算 v1 与 v2，导出逐日读数给 compare.py。
// 口径见同目录 SPEC.md（冻结提交 19a080528）。原始文件：data-raw/bofa-css/raw/（只留本机，用 node scripts/stress-signal.mjs --save-raw 下载）。
// 用法：node docs/research/bofa-css-v2-2026-12-01/run_v2.mjs [原始文件夹]
// 输出：signals_v2.csv（date, share_v1, n_v1, on_v1, share_v2, n_v2, on_v2, acwi）、components_v2.json（分项起止、隐含波动顶替日、近 15 天命中）
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeStressSignal, computeStressSignalV2, loadRawInputs, loadRawInputsV2 } from '../../../scripts/lib/stress-signal.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const RAW = resolve(process.argv[2] ?? join(ROOT, 'data-raw/bofa-css/raw'))
/** 最后一个完整交易日（下载在 2026-12-01 纽约开盘前，Yahoo 可能带一根未收盘的当日 K 线，研究上截掉） */
const CUTOFF = '2026-11-30'

const src = loadRawInputs(RAW)
src.v2 = loadRawInputsV2(RAW)
const cut = s => {
  const keep = s.d.map(d => d <= CUTOFF)
  return { d: s.d.filter((_, i) => keep[i]), v: s.v.filter((_, i) => keep[i]) }
}
src.yahoo.acwi = cut(src.yahoo.acwi)
const v1 = computeStressSignal(src)
const v2 = computeStressSignalV2(src, v1)

const f = (x, k = 4) => (Number.isFinite(x) ? x.toFixed(k) : '')
const lines = ['date,share_v1,n_v1,on_v1,share_v2,n_v2,on_v2,acwi']
v1.axis.forEach((d, i) => {
  if (d < '1990-01-01') return
  lines.push([d, f(v1.share[i]), v1.n[i], v1.on[i], f(v2.share[i]), v2.n[i], v2.on[i], f(v1.acwi[i], 2)].join(','))
})
writeFileSync(join(HERE, 'signals_v2.csv'), `${lines.join('\n')}\n`)

const last = v1.axis.length - 1
const recent = []
for (let i = last - 14; i <= last; i += 1) {
  recent.push({
    date: v1.axis[i],
    v1: { share: Number(f(v1.share[i])), n: v1.n[i], on: v1.on[i], hits: v1.components.filter((_, k) => v1.hit[k][i]).map(c => c.name) },
    v2: { share: Number(f(v2.share[i])), n: v2.n[i], on: v2.on[i], hits: v2.items.filter((_, k) => v2.hit[k][i]).map(c => c.name) },
  })
}
const components = v2.items.map(c => ({
  id: c.id, name: c.name, base: c.base, implied: c.impliedLabel,
  first: c.firstObs, last: c.lastObs, impliedFirst: c.impliedFirstObs, impliedLast: c.impliedLastObs,
  impliedTakesOver: c.firstImpliedDate,
  impliedShareOfDaysSince: c.firstImpliedDate ? Number((c.usedImplied.slice(v1.axis.indexOf(c.firstImpliedDate)).reduce((a, b) => a + b, 0)
    / (last + 1 - v1.axis.indexOf(c.firstImpliedDate))).toFixed(4)) : null,
  firstDelta: (() => { const i = c.d10.findIndex(Number.isFinite); return i >= 0 ? v1.axis[i] : null })(),
}))
const raw = Object.fromEntries(readdirSync(RAW).sort().map(n => [n, createHash('sha256').update(readFileSync(join(RAW, n))).digest('hex')]))
writeFileSync(join(HERE, 'components_v2.json'), `${JSON.stringify({ spec: 'SPEC.md', cutoff: CUTOFF, axis: [v1.axis[0], v1.axis[last]], components, recent, rawSha256: raw }, null, 1)}\n`)
console.log(`axis ${v1.axis[0]} … ${v1.axis[last]}；v1 ${(v1.share[last] * 100).toFixed(1)}% / v2 ${(v2.share[last] * 100).toFixed(1)}%；v1 区间 ${v1.eps.length}，v2 区间 ${v2.eps.length}`)
