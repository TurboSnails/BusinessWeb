#!/usr/bin/env node
// L-071：用生产代码 evaluate 重算 v2.2 档位，只替换趋势标记（不算任何收益）。
// 输出 tiers.json：每个信号月的档位编号（0 进攻 … 4 防守），供 run.py 使用。
// 用法：node docs/research/divergent-trend-2026-11-30/build_tiers.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const { evaluate, TIERS } = await import(pathToFileURL(resolve(ROOT, 'scripts/lib/macro-posture/model.mjs')).href)
const R2 = JSON.parse(readFileSync(resolve(ROOT, 'docs/research/robustness-2026-11-25/inputs.json'), 'utf8'))

const ORDER = TIERS.map(t => t.id)
const price = new Map(R2.price)
const months = R2.realtime.map(r => r.d)
const allMonths = R2.price.map(p => p[0])
const idx = new Map(allMonths.map((d, i) => [d, i]))
const P = d => price.get(d)
const back = (d, k) => allMonths[idx.get(d) - k]

function signals(d) {
  const p = P(d)
  const win = Array.from({ length: 10 }, (_, k) => P(back(d, k)))
  const ma10 = win.reduce((a, b) => a + b, 0) / 10
  const hi12 = Math.max(...Array.from({ length: 12 }, (_, k) => P(back(d, k))))
  return {
    below: p < ma10,
    mom3: p > P(back(d, 3)), mom6: p > P(back(d, 6)), mom12: p > P(back(d, 12)),
    dd12: p / hi12 - 1,
  }
}

const sig = months.map(signals)
let mismatchBelow = 0
R2.realtime.forEach((r, i) => { if (r.below !== sig[i].below) mismatchBelow++ })
if (mismatchBelow) throw new Error(`自算破位与 R2 below 不一致 ${mismatchBelow} 个月`)

const tierOf = (i, below) => {
  const res = evaluate({ components: R2.realtime[i].components, tactical: { below } })
  return { final: ORDER.indexOf(res.final.tier), regime: ORDER.indexOf(res.regime.tier) }
}
const encode = arr => arr.join('')

const base = months.map((_, i) => tierOf(i, sig[i].below))
let mismatchPage = 0
R2.realtime.forEach((r, i) => { if (ORDER[base[i].final] !== r.pageFinal) mismatchPage++ })
if (mismatchPage) throw new Error(`重算档位与页面不一致 ${mismatchPage} 个月`)

const variant = rule => encode(months.map((_, i) => tierOf(i, rule(sig[i])).final))
const out = {
  note: 'L-071 档位：每个字符是一个信号月的档位编号（0 进攻、1 偏进攻、2 中性、3 偏防守、4 防守）；regime 为未经趋势修正的宏观档。只用生产代码 evaluate 重算，不含收益。',
  generatedBy: 'build_tiers.mjs',
  tierOrder: ORDER,
  months,
  checks: { belowMismatch: mismatchBelow, pageMismatch: mismatchPage },
  base: encode(base.map(b => b.final)),
  regime: encode(base.map(b => b.regime)),
  C2: variant(s => s.below && !s.mom3),
  E10a: variant(() => false),
  E10b: variant(s => s.below && s.dd12 <= -0.10),
  E10c: variant(s => [s.below, !s.mom12, !s.mom6, !s.mom3].filter(Boolean).length >= 3),
}

// C2 安慰剂：在破位月里随机抽同样多的月份解除破位
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const belowIdx = months.map((_, i) => i).filter(i => sig[i].below)
const overrideIdx = belowIdx.filter(i => sig[i].mom3)
const rand = mulberry32(20261130)
const DRAWS = 2000
const placebo = []
for (let k = 0; k < DRAWS; k++) {
  const pool = belowIdx.slice()
  for (let j = pool.length - 1; j > 0; j--) { // Fisher–Yates
    const r = Math.floor(rand() * (j + 1));
    [pool[j], pool[r]] = [pool[r], pool[j]]
  }
  const off = new Set(pool.slice(0, overrideIdx.length))
  placebo.push(encode(months.map((_, i) => tierOf(i, sig[i].below && !off.has(i)).final)))
}
out.C2placebo = { draws: DRAWS, seed: 20261130, belowMonths: belowIdx.length, overrideMonths: overrideIdx.length,
  overrideList: overrideIdx.map(i => months[i]), series: placebo }

writeFileSync(resolve(HERE, 'tiers.json'), JSON.stringify(out))
console.log({ months: months.length, below: belowIdx.length, overrides: overrideIdx.length,
  changedC2: [...out.C2].filter((c, i) => c !== out.base[i]).length })
