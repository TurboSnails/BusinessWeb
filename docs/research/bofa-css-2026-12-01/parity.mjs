#!/usr/bin/env node
// L-119 复刻的 Node 实现（scripts/lib/stress-signal.mjs）与 Python 参考实现（run.py → signals.csv、results.json）逐日核对。
// 只在本机跑（原始文件在 data-raw/bofa-css/raw/，已 gitignore），不进 CI。
// 用法：node docs/research/bofa-css-2026-12-01/parity.mjs [原始文件夹]
// 比对：1990 年起每日 share（signals.csv 保留 4 位小数）、可用分项数 n、开启 on；信号区间列表；
//       results.json recent 里最近 15 天的命中分项与 OFR 读数。任何不一致退出码 1。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeStressSignal, loadRawInputs } from '../../../scripts/lib/stress-signal.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const RAW = resolve(process.argv[2] ?? join(ROOT, 'data-raw/bofa-css/raw'))

const res = computeStressSignal(loadRawInputs(RAW))
const pos = new Map(res.axis.map((d, i) => [d, i]))

const lines = readFileSync(join(HERE, 'signals.csv'), 'utf8').trim().split('\n').slice(1)
let maxRounded = 0
let maxRaw = 0
let shareMismatch = 0
let nMismatch = 0
let onMismatch = 0
let missingDays = 0
const examples = []
for (const line of lines) {
  const [date, shareText, nText, onText] = line.split(',')
  const i = pos.get(date)
  if (i === undefined) { missingDays += 1; continue }
  const ref = shareText === '' ? NaN : Number(shareText)
  const mine = res.share[i]
  if (Number.isNaN(ref) !== Number.isNaN(mine)) {
    shareMismatch += 1
    if (examples.length < 10) examples.push(`${date} share 参考 ${shareText || '空'} / Node ${mine}`)
  } else if (!Number.isNaN(ref)) {
    const rounded = Number(mine.toFixed(4))
    const dr = Math.abs(rounded - ref)
    maxRounded = Math.max(maxRounded, dr)
    maxRaw = Math.max(maxRaw, Math.abs(mine - ref))
    if (dr > 1e-9) {
      shareMismatch += 1
      if (examples.length < 10) examples.push(`${date} share 参考 ${ref} / Node ${rounded}（n ${nText} / ${res.n[i]}）`)
    }
  }
  if (Number(nText) !== res.n[i]) {
    nMismatch += 1
    if (examples.length < 10) examples.push(`${date} n 参考 ${nText} / Node ${res.n[i]}`)
  }
  if (Number(onText) !== res.on[i]) {
    onMismatch += 1
    if (examples.length < 10) examples.push(`${date} on 参考 ${onText} / Node ${res.on[i]}`)
  }
}

const results = JSON.parse(readFileSync(join(HERE, 'results.json'), 'utf8'))
const epsMine = res.eps.map(([s, e]) => [res.axis[s], e === null ? null : res.axis[e]])
const epsRef = results.episodes.replica
const epsMismatch = JSON.stringify(epsMine) !== JSON.stringify(epsRef)

const keyOf = new Map(res.components.map(c => [c.name, c.key]))
let recentMismatch = 0
let maxOfr = 0
for (const r of results.recent) {
  const i = pos.get(r.date)
  const hits = res.components.filter((_, k) => res.hit[k][i]).map(c => c.key)
  if (JSON.stringify(hits) !== JSON.stringify(r.hits)) {
    recentMismatch += 1
    examples.push(`${r.date} 命中 参考 ${r.hits.join('、')} / Node ${hits.join('、')}`)
  }
  if (r.ofr_d10_over_sd !== null) {
    const mine = Number(res.ofr.ratio[i].toFixed(2))
    maxOfr = Math.max(maxOfr, Math.abs(mine - r.ofr_d10_over_sd))
  }
}
const last = res.axis.length - 1

console.log(JSON.stringify({
  raw: RAW,
  axis: [res.axis[0], res.axis[last]],
  days: lines.length,
  missingDays,
  share: { maxAbsDiffRounded4: maxRounded, maxAbsDiffVsRounded: maxRaw, mismatches: shareMismatch },
  nMismatches: nMismatch,
  onMismatches: onMismatch,
  episodes: { node: epsMine.length, reference: epsRef.length, identical: !epsMismatch },
  recent: { days: results.recent.length, hitMismatches: recentMismatch, maxAbsDiffOfrRatio2dp: maxOfr },
  latest: {
    date: res.axis[last], share: Number(res.share[last].toFixed(4)), n: res.n[last], on: res.on[last],
    hits: res.components.filter((_, k) => res.hit[k][last]).map(c => c.name),
  },
  examples,
}, null, 1))
void keyOf
process.exit(shareMismatch || nMismatch || onMismatch || missingDays || epsMismatch || recentMismatch || maxOfr > 0 ? 1 : 0)
