// L-094：A 股 15 指数择时的日净值（只产出序列，指标由 run.py 统一计算）。
// 拼接方式与 R-LV 净值逐字照 L-062 run.mjs（docs/research/etf-timing-lowvol-2026-11-29/run.mjs，冻结 68e2ca1c）；
// 信号与成交引擎 import 自 scripts/research/etf-strategy-oos/strategies.mjs（校验 SHA-256）。先复现 L-056 窗口数字（≤ 1e-9），不符即停。
// 用法（仓库根目录）：node docs/research/recent-health-2026-11-30/cn_series.mjs <输出路径>
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const OUT = process.argv[2]
if (!OUT) throw new Error('需要输出路径')
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const fail = (m) => { throw new Error('断言失败：' + m) }

const FILES = {
  strategies: ['scripts/research/etf-strategy-oos/strategies.mjs', '9570a34bd55439245012b9b8bfb2a2143b8d92acb346a301704501bb9edbbb82'],
  l056InputsClean: ['docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json', '353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0'],
  l018Inputs: ['docs/research/etf-volume-2026-11-25/inputs.json', '3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5'],
  inputsExtra: ['docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json', '8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df'],
}
const bufs = {}
for (const [k, [file, want]] of Object.entries(FILES)) {
  bufs[k] = fs.readFileSync(path.join(ROOT, file))
  if (sha256(bufs[k]) !== want) fail(`${file} SHA-256 不符`)
}
const { ratioTiming, timingGold, windowStats, COST } = await import(path.join(ROOT, FILES.strategies[0]))
if (COST !== 0.001) fail('COST')

const TARGETS = ['H00300', 'H00905', 'H00852', 'H00016', 'H00922', 'H00986', 'H00987', 'H00988', 'H00989', 'H00990', 'H00991', 'H00992', 'H00993', 'H00994', 'H00995']
const TIMING = ['000300', '000922']
const FAKE = new Set(['2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01'])
const A_END = '2010-12-31', L018_END = '2026-11-25', END = '2026-11-27'

const CLEAN = JSON.parse(bufs.l056InputsClean).series
const L018 = JSON.parse(bufs.l018Inputs)
const EXTRA = JSON.parse(bufs.inputsExtra)
const closes = {}
for (const code of [...TIMING, ...TARGETS]) {
  const src = (L018.targets[code] ?? L018.timing[code]).rows
  const a = CLEAN[code], b = src.filter(([d]) => d >= '2004-12-31' && d <= A_END && d !== '2008-01-01')
  if (a.length !== b.length || a.some(([d, c], i) => d !== b[i][0] || c !== b[i][1])) fail(`${code} L-018 与 inputs-clean 不一致`)
  const mid = src.filter(([d]) => d > A_END && d <= L018_END && !FAKE.has(d)).map(([d, c]) => [d, c])
  const tail = EXTRA.tail.series[code], midMap = new Map(mid)
  for (const [d, c] of tail) if (d <= L018_END && midMap.get(d) !== c) fail(`${code} 尾段 ${d} 不一致`)
  const rows = [...a, ...mid, ...tail.filter(([d]) => d > L018_END && d <= END)]
  for (let i = 1; i < rows.length; i++) if (!(rows[i][0] > rows[i - 1][0])) fail(`${code} 日期不递增`)
  if (rows.at(-1)[0] !== END) fail(`${code} 末日`)
  closes[code] = rows
}
const toBars = (rows) => rows.map(([date, close]) => ({ date, open: close, high: close, low: close, close }))
const BARS = Object.fromEntries(Object.entries(closes).map(([c, rows]) => [c, toBars(rows)]))
const cal = BARS.H00300.map((b) => b.date)
for (const c of [...TARGETS, '000922']) if (BARS[c].map((b) => b.date).join() !== cal.join()) fail(`${c} 日历`)
const LV_ROWS = EXTRA.lowvol.rows
const LV0 = cal.indexOf(LV_ROWS[0][0])
if (LV_ROWS[0][0] !== '2005-12-30' || LV0 < 0) fail('H20269 首日')
if (LV_ROWS.map((r) => r[0]).join() !== cal.slice(LV0).join()) fail('H20269 日历')
const N = cal.length
const idx = (d) => { const i = cal.indexOf(d); if (i < 0) fail(`${d} 非交易日`); return i }

const lv = new Array(N).fill(null)
for (let i = LV0; i < N; i++) lv[i] = LV_ROWS[i - LV0][1] // L-062 主口径 fee = 0：直接用原点位
function rlvEq(hold, pos, c) { // 逐字照 L-062
  const eq = new Array(N).fill(1)
  for (let i = 1; i < N; i++) {
    let v = eq[i - 1]
    if (pos[i - 1]) v *= hold[i] / hold[i - 1]
    else if (i > LV0) v *= lv[i] / lv[i - 1]
    if (pos[i] !== pos[i - 1]) v *= i > LV0 ? (1 - c) ** 2 : 1 - c
    if (i === LV0 && !pos[i]) v *= 1 - c
    eq[i] = v
  }
  return eq
}

const bull = ratioTiming(BARS['000300'], BARS['000922'])
const L056 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/research/etf-timing-confirm-2005-2026-11-28/results.json'), 'utf8'))
const BAR_DATES = cal.map((date) => ({ date }))
let maxDiff = 0
const series = {}
for (const code of TARGETS) {
  const bars = BARS[code], g = timingGold(bars, bull, { fill: 'close' })
  const hold = bars.map((b) => b.close)
  const W = L056.windows.W, ref = L056.main.perIndex[code]
  const s = windowStats(BAR_DATES, g.eq, W[0], W[1]), h = windowStats(BAR_DATES, hold, W[0], W[1])
  maxDiff = Math.max(maxDiff, Math.abs(s.annual - ref.W.rule.annual), Math.abs(s.dd - ref.W.rule.dd), Math.abs(h.annual - ref.W.hold.annual), Math.abs(h.dd - ref.W.hold.dd))
  series[code] = { hold, R0: g.eq, RLV: rlvEq(hold, g.pos, COST), pos: g.pos }
}
if (!(maxDiff < 1e-9)) fail('未复现 L-056：' + maxDiff)
idx('2010-01-04')
fs.writeFileSync(OUT, JSON.stringify({ dates: cal, lowvol: lv, series, l056MaxDiff: maxDiff }))
console.log(JSON.stringify({ N, first: cal[0], last: cal.at(-1), l056MaxDiff: maxDiff }))
