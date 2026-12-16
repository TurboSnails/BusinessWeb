// L-110 上线前核对第 2 步（SPEC 第七节）：用前推脚本同一份公式（scripts/lib/lv-timing-forward.mjs 的 macdCross / bullFlags / runShadow /
// prepare / makeRow / ledger / curveStats / averageWeights）在已有历史（日历 = asset_000300，2005-01-04 至 2026-11-27）上复算，
// 与 lv_fuse.py 原样运行导出的逐日序列（export_reference.py）对照：
//   ① 影子 T、牛熊、金叉、死叉逐日一致；
//   ② 固定起点回放（REPLAY_FROM 之后，前推脚本每次运行的做法）的 T 在 2025 年以后与全历史回放逐日一致，并给出各起点的收敛天数；
//   ③ z、C1 的 b 逐日一致；
//   ④ C1 / C2 逐日净值误差 < 1e-9；2014 起年化、最大回撤与 lv-fuse-results.json 一致。
// 输入与 lv_fuse.py 相同：data-raw/erp-timing-cn/raw 的 asset_H00300 / asset_000300（不入库，--raw 指定）、
// _base.ratio_close_000922 的三段 000922、inputs-extra.json 的 H20269、public/data/equity-bond-spread.json。
// 用法（仓库根目录）：
//   research-py/.venv/bin/python docs/research/lv-timing-forward-2026-11-30/export_reference.py --raw <raw> --out <ref.json>
//   node docs/research/lv-timing-forward-2026-11-30/check-formula.mjs --raw <raw> --ref <ref.json>   → 同目录 check-formula.json
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  BASE, REPLAY_FROM, WARMUP, WEIGHTS, averageWeights, bullFlags, col, curveStats, ledger, macdCross, makeRow, prepare, runShadow, spansOf,
} from '../../../scripts/lib/lv-timing-forward.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback }
const RAW = path.resolve(arg('--raw', path.join(ROOT, 'data-raw/erp-timing-cn/raw')))
const REF = arg('--ref')
if (!REF) throw new Error('缺 --ref（先运行 export_reference.py）')

const files = {
  H00300: path.join(RAW, 'asset_H00300.json'),
  '000300': path.join(RAW, 'asset_000300.json'),
  L056: path.join(ROOT, 'docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json'),
  L018: path.join(ROOT, 'docs/research/etf-volume-2026-11-25/inputs.json'),
  EXTRA: path.join(ROOT, 'docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json'),
  ERP: path.join(ROOT, 'public/data/equity-bond-spread.json'),
  LV_FUSE_RESULTS: path.join(ROOT, 'docs/research/dividend-spread-variants-2026-11-30/lv-fuse-results.json'),
}
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const dedupe = (pairs) => new Map([...new Map(pairs)].sort((a, b) => a[0].localeCompare(b[0]))) // 同日取最后一行

// ---------- 输入（与 _base.py / lv_fuse.py 相同的取法） ----------
const asset = (f) => dedupe(read(f).rows.map((r) => [r.date, Number(r.close)]))
const PX = asset(files['000300'])
const CAL = [...PX.keys()]
const TR = asset(files.H00300)
const FAKE = new Set(['2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01'])
const DIV = dedupe([
  ...read(files.L056).series['000922'].map(([d, c]) => [d, Number(c)]),
  ...read(files.L018).timing['000922'].rows.filter(([d]) => d > '2010-12-31' && d <= '2026-11-25' && !FAKE.has(d)).map(([d, c]) => [d, Number(c)]),
  ...read(files.EXTRA).tail.series['000922'].filter(([d]) => d > '2026-11-25').map(([d, c]) => [d, Number(c)]),
])
const lvRaw = dedupe(read(files.EXTRA).lowvol.rows.filter(([d]) => !d.endsWith('-01-01')).map(([d, c]) => [d, Number(c)]))
const ERP_ROWS = read(files.ERP).rows.filter((r) => r[0] <= CAL.at(-1))
const ref = read(REF)
if (JSON.stringify(ref.dates) !== JSON.stringify(CAL)) throw new Error('参考序列的日历与 asset_000300 不同')

// H20269 按 lv_fuse.py 的做法 ffill 到日历上，并记下哪些天是 ffill 的
const LV = new Map()
const lvFilled = []
let lastLv = null
for (const d of CAL) {
  if (lvRaw.has(d)) lastLv = lvRaw.get(d)
  else if (lastLv !== null) lvFilled.push(d)
  if (lastLv !== null) LV.set(d, lastLv)
}
const lvNotInCal = [...lvRaw.keys()].filter((d) => d >= '2008-01-02' && !PX.has(d))

// ---------- ① 全历史回放 ----------
const ctx = prepare({ calendar: CAL, h00300: TR, px300: PX, px922: DIV, erpRows: ERP_ROWS, frozen: true })
const diff = (a, b) => a.reduce((n, x, i) => n + (Number(x) !== Number(b[i]) ? 1 : 0), 0)
const full = {
  T: diff(ctx.position, ref.T), bull: diff(ctx.bull, ref.bull), gold: diff(ctx.gold, ref.gold), dead: diff(ctx.dead, ref.dead),
  days: CAL.length, from: CAL[0], to: CAL.at(-1), trades: ctx.position.reduce((n, x, i) => n + (i && x !== ctx.position[i - 1] ? 1 : 0), 0),
}

// ---------- ② 固定起点回放（前推脚本的做法）与收敛 ----------
function windowed(startIdx) {
  const closes = ctx.closes.slice(startIdx)
  const { gold, dead } = macdCross(closes)
  const bull = bullFlags(CAL.slice(startIdx).map((d) => PX.get(d)), CAL.slice(startIdx).map((d) => DIV.get(d)))
  return runShadow(gold, dead, bull, WARMUP, { frozen: true })
}
const agreeFrom = (startIdx, w) => { // 从哪一天起与全历史回放持续一致到数据末（持仓与挂起指令都一致）
  let k = CAL.length - 1
  while (k >= startIdx && w.position[k - startIdx] === ctx.position[k] && w.pending[k - startIdx] === ctx.pending[k]) k -= 1
  return k + 1
}
const fixedStart = CAL.findIndex((d) => d > REPLAY_FROM) // 前推脚本丢掉官网 startDate 那一行
const fw = windowed(fixedStart)
const since2025 = CAL.findIndex((d) => d >= '2025-01-02')
let fixedMismatch2025 = 0
for (let k = since2025; k < CAL.length; k++) if (fw.position[k - fixedStart] !== ctx.position[k] || fw.pending[k - fixedStart] !== ctx.pending[k]) fixedMismatch2025 += 1
const fixedAgree = agreeFrom(fixedStart, fw)
// 每个月第一个交易日作为起点（2008 年起）：收敛需要多少个交易日
const lags = []
for (let s = CAL.findIndex((d) => d >= '2008-01-01'); s < CAL.length - 260; s++) {
  if (CAL[s].slice(0, 7) === CAL[s - 1].slice(0, 7)) continue
  const a = agreeFrom(s, windowed(s))
  lags.push({ start: CAL[s], agreeFrom: CAL[a] ?? null, bars: a - s })
}
const worst = lags.reduce((m, x) => (x.bars > m.bars ? x : m), lags[0])
const replay = {
  replayFrom: REPLAY_FROM, firstBar: CAL[fixedStart], agreeFrom: CAL[fixedAgree], barsToAgree: fixedAgree - fixedStart,
  mismatchSince2025: fixedMismatch2025, checkedDaysSince2025: CAL.length - since2025,
  pendingAtEnd: { fixed: fw.pending.at(-1), full: ctx.pending.at(-1) },
  monthlyStarts: { count: lags.length, maxBars: worst.bars, worst, over480: lags.filter((x) => x.bars > 480).length,
    p95Bars: [...lags.map((x) => x.bars)].sort((a, b) => a - b)[Math.floor(lags.length * 0.95)] },
}

// ---------- ③ ④ 逐日行与净值（基点 = lv_fuse.py 的 FIRST，2008-01-02） ----------
const FIRST = ref.first
const days = []
for (let i = FIRST; i < CAL.length; i++) days.push(makeRow(ctx, CAL[i], { h20269: LV.get(CAL[i]), prevRow: days.at(-1) ?? null, base: i === FIRST }))
const spans = spansOf(days, [])
let zMax = 0, bMismatch = 0, stale = 0
days.forEach((r, j) => {
  const i = FIRST + j
  zMax = Math.max(zMax, Math.abs(col(r, 'z') - ref.zc[i]))
  if (col(r, 'bF2') !== ref.bF2[i]) bMismatch += 1
  if (col(r, 'flags').includes('erpStale')) stale += 1
})
const navCheck = {}
for (const [key, refKey] of [['LVF2', 'navLVF2'], ['LVMIX50', 'navLVMIX50']]) {
  const nav = ledger(days, spans, WEIGHTS[key], { frozen: true })
  // 前推口径基点净值 = 1（建仓成本记入第一个收益日）；lv_fuse.py 的 nav[FIRST] 已扣建仓成本，之后两者逐日相同
  const w0 = WEIGHTS[key](days[0])
  const base = 1 - 0.001 * (Math.abs(w0[0]) + Math.abs(w0[1]))
  let maxAbs = Math.abs(nav[0] * base - ref[refKey][FIRST]), maxRel = 0
  for (let j = 1; j < nav.length; j++) {
    const a = nav[j], b = ref[refKey][FIRST + j]
    maxAbs = Math.max(maxAbs, Math.abs(a - b)); maxRel = Math.max(maxRel, Math.abs(a / b - 1))
  }
  // 2014 起（曲线以 2013-12-31 收盘为 1），与 lv-fuse-results.json 对照
  const i0 = CAL.indexOf('2014-01-02') - FIRST
  const slice = nav.slice(i0 - 1)
  const dates = days.slice(i0 - 1).map((r) => r[0])
  const s = curveStats(slice, dates, slice.length - 1)
  const w = averageWeights(days.slice(i0 - 1), spansOf(days.slice(i0 - 1), []), WEIGHTS[key])
  const published = read(files.LV_FUSE_RESULTS).windows[key === 'LVF2' ? 'LV-F2：红利低波 30/50/70% + 其余影子' : 'LV-MIX50：50% 红利低波 + 50% 影子做沪深300']['2014 起']
  navCheck[key] = {
    days: nav.length, maxAbsError: maxAbs, maxRelError: maxRel,
    from2014: { annual: s.annual, maxDrawdown: s.maxDrawdown, total: s.total, avgLv: w[0], avgHs: w[1] },
    published2014: { annual: published.annual, mdd: published.mdd, total: published.total, lvW: published.lvW, hsW: published.hsW },
    diff2014: {
      annual: Math.abs(s.annual - published.annual), maxDrawdown: Math.abs(s.maxDrawdown - published.mdd), total: Math.abs(s.total - published.total),
      avgLv: Math.abs(w[0] - published.lvW), avgHs: Math.abs(w[1] - published.hsW),
    },
  }
}

const TOL = 1e-9
const pass = full.T === 0 && full.bull === 0 && full.gold === 0 && full.dead === 0 && fixedMismatch2025 === 0 && bMismatch === 0 && stale === 0
  && Object.values(navCheck).every((c) => c.maxAbsError < TOL && Object.values(c.diff2014).every((x) => x < TOL))
const out = {
  study: 'L-110',
  status: pass ? 'pass' : 'FAIL',
  generatedAt: new Date().toISOString(),
  tolerance: TOL,
  inputs: Object.fromEntries(Object.entries({ ...files, REF }).map(([k, f]) => [k, { file: path.relative(ROOT, f).startsWith('..') ? path.basename(f) : path.relative(ROOT, f), sha256: sha(f) }])),
  calendar: { days: CAL.length, from: CAL[0], to: CAL.at(-1), navFrom: CAL[FIRST] },
  shadowFullHistory: full,
  shadowFixedReplay: replay,
  erp: {
    zMaxAbsDiff: zMax, zNote: '记录里的 z 保留 8 位小数，差异来自取整（≤ 5e-9）；lv_fuse.py 用 pandas rolling，这里逐窗口两遍求和',
    bF2Mismatch: bMismatch, erpStaleRows: stale,
  },
  h20269: {
    ffilledDays: lvFilled.filter((d) => d >= CAL[FIRST]).length, ffilledDates: lvFilled.filter((d) => d >= CAL[FIRST]),
    rawDatesNotInCalendar: lvNotInCal,
    note: 'lv_fuse.py 把 H20269 按日历 ffill；前推脚本要求当天官网有 H20269 收盘，否则不写这一天（等下一次运行或记漏记）',
  },
  nav: navCheck,
  basePoint: BASE,
  notes: [
    '净值基点口径：前推记录基点（2026-11-30）净值记 1，建仓成本记入第一个收益日；lv_fuse.py 的起点净值已扣建仓成本。核对时把前推净值乘以（1 − 建仓成本）后与 lv_fuse.py 逐日比较，即同一条曲线。',
    '2014 起指标：曲线以 2013-12-31 收盘为 1，年化按日历日 / 365.25，与 _base.metric_values 相同。',
  ],
}
fs.writeFileSync(path.join(HERE, 'check-formula.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log(JSON.stringify({ status: out.status, full, replay: { ...replay, monthlyStarts: { ...replay.monthlyStarts, worst: replay.monthlyStarts.worst } }, erp: out.erp, h20269: out.h20269.ffilledDays, nav: navCheck }, null, 1))
if (!pass) process.exit(1)
