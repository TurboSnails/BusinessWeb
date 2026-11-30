// L-087 口径核对第 2 步：用前推脚本同一份 computeDay（scripts/lib/limitdown-forward.mjs）重算 check_formula.py 导出的抽样日，
// 与 L-047 的跌停占比逐日、逐股对照。只用 2020-08-24 至 2023-10-31 的数据（锁箱之前）。
//   node docs/research/limitdown-forward-2026-11-30/check-formula.mjs <fixture.json>  → 同目录 check-formula.json
import fs from 'node:fs'
import path from 'node:path'
import { THRESHOLD, computeDay } from '../../../scripts/lib/limitdown-forward.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const cal = fx.calendar
if (cal.at(-1) > '2023-10-31') throw new Error('fixture 含 2023-10-31 以后的日期')
const ts = (d) => Date.parse(`${d}T15:00:30+08:00`) / 1000

const perDay = []
let numMismatch = 0, numMismatchElig = 0, denomOnlyJs = 0, denomOnly47 = 0, trigDisagree = 0
for (const [date, { ld47, rows }] of Object.entries(fx.days)) {
  const snap = rows.map(([code, st, close, ref, amount, list]) => ({ f12: code, f14: st ? '*ST样本' : '样本', f2: close, f18: ref, f6: amount, f26: list, f124: ts(date) }))
  const day = computeDay(snap, date, cal)
  const jsDown = new Set(day.downCodes)
  let elig47 = 0, down47 = 0
  for (const [code, , , , , , e, dn] of rows) {
    if (e) { elig47 += 1; if (dn) down47 += 1 }
  }
  // 逐股：同在两边样本里的股票，跌停判断是否一致
  const jsElig = new Set(snap.filter((r) => computeDay([r], date, cal).eligible === 1).map((r) => r.f12))
  for (const [code, , , , , , e, dn] of rows) {
    if (e && jsElig.has(code) && dn !== jsDown.has(code)) numMismatchElig += 1
    if (dn !== jsDown.has(code) && (e || jsElig.has(code))) numMismatch += 1
    if (jsElig.has(code) && !e) denomOnlyJs += 1
    if (!jsElig.has(code) && e) denomOnly47 += 1
  }
  if ((day.ld >= THRESHOLD) !== (ld47 >= THRESHOLD)) trigDisagree += 1
  perDay.push({ date, ld47: ld47 === null ? null : Math.round(ld47 * 1e6) / 1e6, ldJs: Math.round(day.ld * 1e6) / 1e6, diff: Math.round((day.ld - ld47) * 1e6) / 1e6, down47, downJs: day.down, elig47, eligJs: day.eligible })
}
const diffs = perDay.map((d) => Math.abs(d.diff))
const out = {
  note: 'L-087 口径核对：前推 JS 公式（东财快照口径：简称判 ST、按上市日历日数判「满 60 个交易日」、按代码判板块比例）对 L-047 跌停占比（factorlab cn prices.parquet，2020-08-24 至 2023-10-31 抽样）。',
  days: perDay.length,
  maxAbsDiff: Math.max(...diffs),
  meanAbsDiff: diffs.reduce((a, b) => a + b, 0) / diffs.length,
  triggerDisagreements: trigDisagree,
  stockLimitDownMismatchBothEligible: numMismatchElig,
  stockLimitDownMismatchAny: numMismatch,
  eligibleOnlyInJs: denomOnlyJs,
  eligibleOnlyInL047: denomOnly47,
  daysAtOrAbove5pct: perDay.filter((d) => d.ld47 >= THRESHOLD).map((d) => [d.date, d.ld47, d.ldJs]),
  perDay,
}
fs.writeFileSync(path.join(HERE, 'check-formula.json'), `${JSON.stringify(out, null, 1)}\n`)
console.log(JSON.stringify({ ...out, perDay: undefined }, null, 1))
