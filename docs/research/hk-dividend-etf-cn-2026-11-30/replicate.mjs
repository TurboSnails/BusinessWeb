// L-111 第二实现（Node，独立于 run.py）：自己解压快照、自己按分红送配表比例复权、自己对齐日期，
// 复算每只 ETF 在 W1 / W2 / W3 的关键数字，写 replication.json（不读 run.py / results.json；对比由 compare_replication.py 做）。
// 用法（研究目录内）：node replicate.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const END = '2026-11-27', W2 = '2024-09-02', W3 = '2022-12-30'

function snap(gzPath, manPath, key) {
  const raw = gunzipSync(readFileSync(gzPath))
  const want = JSON.parse(readFileSync(manPath, 'utf8'))._file[key]
  if (createHash('sha256').update(raw).digest('hex') !== want) throw new Error('sha mismatch ' + gzPath)
  return JSON.parse(raw.toString('utf8'))
}
const D = snap(join(HERE, 'inputs.json.gz'), join(HERE, 'inputs-manifest.json'), 'inputs.json.gz_sha256_uncompressed')
const L = join(HERE, '..', 'hk-timing-2026-11-30')
const O = snap(join(L, 'inputs.json.gz'), join(L, 'inputs-manifest.json'), 'inputs.json.gz_sha256_uncompressed')
const F = snap(join(HERE, 'inputs-fx.json.gz'), join(HERE, 'inputs-fx-manifest.json'), 'inputs-fx.json.gz_sha256_uncompressed')

// 序列：按日期排序的 [date, value] 数组，用 Map 查找
const toSeries = (rows, col = 1) => {
  const m = new Map()
  for (const r of rows) if (r[0] <= END) m.set(r[0], Number(r[col]))
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
}
const asMap = (s) => new Map(s)
const firstGE = (s, d) => { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m][0] < d) lo = m + 1; else hi = m } return lo }

function trLevel(close, divs, splits) {
  const n = close.length, Dv = new Array(n).fill(0), M = new Array(n).fill(1)
  for (const [d, v] of divs) { const j = firstGE(close, d); if (j > 0 && j < n) Dv[j] += v }
  for (const [d, k] of splits) { const j = firstGE(close, d); if (j > 0 && j < n) M[j] *= k }
  const out = [[close[0][0], 1]]
  for (let t = 1; t < n; t++) out.push([close[t][0], out[t - 1][1] * (close[t][1] * M[t] + Dv[t]) / close[t - 1][1]])
  return out
}
function events(code) {
  const f = D[`fhsp_${code}`], dv = new Map(), sp = []
  for (const d of f.dividends) dv.set(d.ex, (dv.get(d.ex) ?? 0) + d.per10 / 10)
  for (const s of f.splits) { const [a, b] = s.ratio.split(':').map(Number); sp.push([s.date, b / a]) }
  return { dv: [...dv.entries()], sp }
}
const cut = (s, a) => s.filter(([d]) => d >= a && d <= END)
const ann = (s) => { const days = (Date.parse(s.at(-1)[0]) - Date.parse(s[0][0])) / 864e5; return (s.at(-1)[1] / s[0][1]) ** (365.25 / days) - 1 }
const mdd = (s) => { let pk = -Infinity, m = 0; for (const [, v] of s) { pk = Math.max(pk, v); m = Math.min(m, v / pk - 1) } return m }
function pair(a, b, start) {
  const A = cut(a, start), Bm = asMap(cut(b, start))
  const x = [], y = []
  for (const [d, v] of A) if (Bm.has(d)) { x.push([d, v]); y.push([d, Bm.get(d)]) }
  return [x, y]
}
const sundayKey = (d) => { const t = new Date(d + 'T00:00:00Z'); const wd = (t.getUTCDay() + 6) % 7; return new Date(t.getTime() + (6 - wd) * 864e5).toISOString().slice(0, 10) }
function teWeekly(a, b) {
  const last = (s) => { const m = new Map(); for (const [d, v] of s) m.set(sundayKey(d), v); return [...m.values()] }
  const wa = last(a), wb = last(b), diffs = []
  for (let i = 1; i < wa.length; i++) diffs.push((wa[i] / wa[i - 1] - 1) - (wb[i] / wb[i - 1] - 1))
  const mu = diffs.reduce((s, x) => s + x, 0) / diffs.length
  return Math.sqrt(diffs.reduce((s, x) => s + (x - mu) ** 2, 0) / (diffs.length - 1)) * Math.sqrt(52)
}
const ratioOn = (a, b) => { const bm = asMap(b); return a.filter(([d]) => bm.has(d)).map(([d, v]) => [d, v / bm.get(d)]) }
const mulOn = (a, b) => { const bm = asMap(b); return a.filter(([d]) => bm.has(d)).map(([d, v]) => [d, v * bm.get(d)]) }
function mulFfill(s, fxs) { // 中间价沿用上一个可得值
  const out = []; let j = 0, cur = null
  for (const [d, v] of s) { while (j < fxs.length && fxs[j][0] <= d) cur = fxs[j++][1]; if (cur != null) out.push([d, v * cur]) }
  return out
}

// 指数
const h15 = toSeries(D.csi_h20915), h14 = toSeries(D.csi_h20914), h40 = toSeries(D.csi_h20840), h39 = toSeries(D.csi_h20839)
const fx = ratioOn(h15, h14)
const hsi = toSeries(O.yahoo_hsi_daily), p28 = toSeries(O.em_2800_fqt0), q28m = asMap(toSeries(O.em_2800_fqt2))
const div28 = []
for (let i = 1; i < p28.length; i++) {
  const a = q28m.get(p28[i][0]) - p28[i][1], b = q28m.get(p28[i - 1][0]) - p28[i - 1][1]
  if (Math.abs(a - b) > 1e-6) div28.push([p28[i][0], a - b])
}
// 恒指含息（港元）：r_t = 恒指日收益 + 除息日 D / 2800 前一恒指交易日的不复权收盘（沿用）
const p28AtHsi = []; { let j = 0, cur = null; for (const [d] of hsi) { while (j < p28.length && p28[j][0] <= d) cur = p28[j++][1]; p28AtHsi.push(cur) } }
const dy = new Array(hsi.length).fill(0)
for (const [d, v] of div28) { const j = firstGE(hsi, d); if (j > 0 && j < hsi.length) dy[j] += v / p28AtHsi[j - 1] }
const hsiTr = [[hsi[0][0], 1]]
for (let t = 1; t < hsi.length; t++) hsiTr.push([hsi[t][0], hsiTr[t - 1][1] * (1 + hsi[t][1] / hsi[t - 1][1] - 1 + dy[t])])
const hsiCny = mulOn(hsiTr, fx)
const gtr = toSeries(O.em_hsigtri_daily), gtrCny = mulOn(gtr, fx)
const mid = toSeries(F.safe_hkdcny_mid)
const h14Mid = mulFfill(h14, mid), h39Mid = mulFfill(h39, mid), gtrMid = mulFfill(gtr, mid)

const U = D.universe, SEL = U.selected, CONTROL = '159920'
const META = Object.fromEntries(U.candidates.map((c) => [c.code, c]))
const E = {}
for (const c of [...SEL, CONTROL]) {
  const close = toSeries(D[`tx_${c}_daily`], 2), nav = toSeries(D[`nav_${c}`], 1), { dv, sp } = events(c)
  const first = close[0][0]
  E[c] = { close, nav, first, P: trLevel(close, dv, sp), N: trLevel(nav.filter(([d]) => d >= first), dv, sp) }
}
const own = (c) => { const t = META[c].trackIndex ?? ''; return c === CONTROL ? [gtrCny, gtrMid] : t.startsWith('中证港股通高股息投资') ? [h15, h14Mid] : t.startsWith('中证港股通高股息精选') ? [h40, h39Mid] : null }

const out = {}
for (const c of [...SEL, CONTROL]) {
  out[c] = {}
  const e = E[c]
  for (const [w, start] of [['W1', e.first], ['W2', W2], ['W3', e.first > W3 ? e.first : W3]]) {
    const P = cut(e.P, start), N = cut(e.N, start), r = {}
    r.start = P[0][0]; r.price_ann = ann(P) * 100; r.price_mdd = mdd(P) * 100; r.nav_ann = ann(N) * 100; r.nav_mdd = mdd(N) * 100
    let [a, b] = pair(e.P, h15, start); r.vs_h20915_price_diff = (ann(a) - ann(b)) * 100; r.vs_h20915_price_te = teWeekly(a, b) * 100
    ;[a, b] = pair(e.P, h14Mid, start); r.vs_h20914mid_price_diff = (ann(a) - ann(b)) * 100
    const o = own(c)
    if (o) {
      ;[a, b] = pair(e.N, o[0], start); if (a.length > 20) { r.own_td = (ann(a) - ann(b)) * 100; r.own_te = teWeekly(a, b) * 100 }
      ;[a, b] = pair(e.N, o[1], start); if (a.length > 20) { r.own_mid_td = (ann(a) - ann(b)) * 100; r.own_mid_te = teWeekly(a, b) * 100 }
    }
    ;[a, b] = pair(h15, hsiCny, start)
    const keep = (s) => s.filter(([d]) => d >= P[0][0])
    a = keep(a); b = keep(b)
    const idxEx = ann(a) - ann(b); r.index_excess = idxEx * 100
    if (c !== CONTROL) {
      const [x, y] = pair(e.P, E[CONTROL].P, start)
      const ex = ann(x) - ann(y); r.excess_vs_159920 = ex * 100; r.retention = idxEx > 0.01 ? ex / idxEx : null
    }
    const nm = asMap(cut(e.nav, start)); const prem = cut(e.close, start).filter(([d]) => nm.has(d)).map(([d, v]) => v / nm.get(d) - 1)
    r.premium_mean = prem.reduce((s, x) => s + x, 0) / prem.length * 100
    out[c][w] = r
  }
}
writeFileSync(join(HERE, 'replication.json'), JSON.stringify({ note: 'L-111 第二实现（Node，独立）；单位同 results.json（百分数 / 比例）', etfs: out }, null, 1))
console.log('ok', Object.keys(out).length)
