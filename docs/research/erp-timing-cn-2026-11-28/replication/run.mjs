// L-057 独立第二实现（Node，无第三方依赖）。
// 只依据 PREREG.md（冻结提交 3906a52a）、DATA.md、SOURCES.md 与原始输入；没有读主实现 run.py / results.json / RESULTS.md。
// 2026-11-28 按 CLARIFY-1（manager 裁定 16 条）对齐口径。
// 用法：node docs/research/erp-timing-cn-2026-11-28/replication/run.mjs [--no-sim]
// 输出：同目录 results.json。解释与歧义见同目录 NOTES.md。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const RAW = path.join(ROOT, 'data-raw/erp-timing-cn/raw');
const ARGS = new Set(process.argv.slice(2));
const RUN_SIM = !ARGS.has('--no-sim');

// ---------------------------------------------------------------- 常数（PREREG 第三节）
const RF_ANN = 0.015, FEE_ANN = 0.002, COST = 0.001, COST_SENS = 0.003;
const RF = RF_ANN / 252, FEE = FEE_ANN / 252;
const MAIN_FROM = '2010-04-02', MAIN_TO = '2023-10-31';
const H1 = ['2010-04-02', '2016-12-30'], H2 = ['2017-01-03', '2023-10-31'];
const POST = ['2023-11-01', '2026-12-31'];
const SEED = 20261128, NSIM = 2000;

// ---------------------------------------------------------------- 工具
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ym = (d) => d.slice(0, 7);
const ymAdd = (m, k) => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + k; y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12; return `${y}-${String(mo + 1).padStart(2, '0')}`; };
const ymRange = (a, b) => { const out = []; for (let m = a; m <= b; m = ymAdd(m, 1)) out.push(m); return out; };
const mean = (a) => { let s = 0; for (const x of a) s += x; return s / a.length; };
const std = (a, ddof = 1) => { const m = mean(a); let s = 0; for (const x of a) s += (x - m) * (x - m); return Math.sqrt(s / (a.length - ddof)); };
const round = (x, k = 10) => (x == null || !Number.isFinite(x) ? x : Math.round(x * 10 ** k) / 10 ** k);

// ---------------------------------------------------------------- 输入：信号
const inputs = {};
function loadRows(name) { const p = path.join(RAW, `${name}.json`); inputs[`raw/${name}.json`] = sha256(p); return readJson(p); }

const lg = loadRows('lg_pe_csi300');
const iPE = lg.columns.indexOf('滚动市盈率');
const peLg = new Map(lg.rows.map((r) => [ym(r[0]), +r[iPE]])); // 月末（乐咕本身即月末）

const em = loadRows('em_bond_10y');
const iY = em.columns.indexOf('中国国债收益率10年');
const y10m = new Map(); // 当月最后一个有值日
for (const r of [...em.rows].sort((a, b) => (a[0] < b[0] ? -1 : 1))) if (r[iY] != null && Number.isFinite(+r[iY])) y10m.set(ym(r[0]), +r[iY]);

function csPeMonthly(code) {
  const d = loadRows(`csindex_pe_${code}`);
  const m = new Map(); const dates = [];
  for (const r of d.rows) { dates.push(r.date); if (r.peg != null && +r.peg > 0) m.set(ym(r.date), +r.peg); } // 月末最后一个有值交易日
  return { m, dates };
}
const cs300 = csPeMonthly('000300');
const cs985 = csPeMonthly('000985');

const sina = loadRows('sina_money_supply');
const iM1 = sina.columns.indexOf('货币(狭义货币M1)同比增长'), iM2 = sina.columns.indexOf('货币和准货币（广义货币M2）同比增长');
const M1_FIX = { '2018-06': 6.6, '2019-02': 2.0, '2022-12': 3.7 };
const m1 = new Map(), m2 = new Map();
for (const r of sina.rows) {
  const [y, mo] = r[0].split('.'); const k = `${y}-${String(+mo).padStart(2, '0')}`;
  if (r[iM1] != null) m1.set(k, +r[iM1]); if (r[iM2] != null) m2.set(k, +r[iM2]);
}
for (const [k, v] of Object.entries(M1_FIX)) m1.set(k, v);

const ebs = loadRows('lg_ebs_csi300');

// ---------------------------------------------------------------- 信号构造
// series: 有序 [[month, value]]（只含有值月份）。z 用 t 及之前 win 个观测（含 t），样本标准差。
function zSeries(series, win) {
  const out = new Map();
  for (let i = win - 1; i < series.length; i++) {
    const w = series.slice(i - win + 1, i + 1).map((x) => x[1]);
    out.set(series[i][0], (series[i][1] - mean(w)) / std(w, 1));
  }
  return out;
}
const tierOf = (z) => (z >= 1 ? 1.0 : z <= -1 ? 0.5 : 0.75);
const tiersFromZ = (zm) => new Map([...zm].map(([k, z]) => [k, tierOf(z)]));

const lgMonths = [...peLg.keys()].sort();
const erpS1 = lgMonths.filter((m) => y10m.has(m)).map((m) => [m, 100 / peLg.get(m) - y10m.get(m)]);
const eyE1 = lgMonths.map((m) => [m, 100 / peLg.get(m)]);
const erpS2 = [...cs300.m.keys()].sort().filter((m) => y10m.has(m)).map((m) => [m, 100 / cs300.m.get(m) - y10m.get(m)]);
const erpS3 = [...cs985.m.keys()].sort().filter((m) => y10m.has(m)).map((m) => [m, 100 / cs985.m.get(m) - y10m.get(m)]);

const zC1 = zSeries(erpS1, 60);
const tC1 = tiersFromZ(zC1);
const tE1 = tiersFromZ(zSeries(eyE1, 60));
const tS2 = tiersFromZ(zSeries(erpS2, 60));
const tS3 = tiersFromZ(zSeries(erpS3, 60));
const tV3 = Object.fromEntries([36, 48, 72, 84, 120].map((w) => [w, tiersFromZ(zSeries(erpS1, w))]));
const firstKey = (m) => [...m.keys()].sort()[0];

const DEC_FIRST = '2010-03', DEC_LAST_MAIN = '2023-10';
const mainMonths = ymRange(DEC_FIRST, DEC_LAST_MAIN);

// E6：信号整体晚一个月
const tE6 = new Map(); for (const [k, v] of tC1) tE6.set(ymAdd(k, 1), v);

// E3：扩张窗口分位（S1 ERP，2005-04 起，预热 36 个月；分位 = #{≤ 当前} ÷ n，含当月），≤20% → 50%，≥40% 恢复 100%
const tE3 = new Map(); {
  let cur = 1.0;
  for (let i = 0; i < erpS1.length; i++) {
    if (i + 1 < 36) continue;
    const v = erpS1[i][1]; let c = 0; for (let j = 0; j <= i; j++) if (erpS1[j][1] <= v) c++;
    const p = c / (i + 1);
    if (cur === 1.0 && p <= 0.2) cur = 0.5; else if (cur === 0.5 && p >= 0.4) cur = 1.0;
    tE3.set(erpS1[i][0], cur);
  }
}

// E4：站内股债息差页写法（乐咕日频股债利差 ×100，750 日滚动均值 ±2 倍总体标准差，最少 375 点），触下轨 50%，回到中轨 100%；取月末状态
const tE4 = new Map(); const e4Daily = []; {
  const rows = [...ebs.rows].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const v = rows.map((r) => +r[1] * 100); let cur = 1.0;
  for (let i = 0; i < v.length; i++) {
    const lo0 = Math.max(0, i - 749); const n = i - lo0 + 1;
    if (n < 375) continue;
    const w = v.slice(lo0, i + 1); const mid = mean(w); const sd = std(w, 0); const lower = mid - 2 * sd;
    if (cur === 1.0 && v[i] <= lower) cur = 0.5; else if (cur === 0.5 && v[i] >= mid) cur = 1.0;
    tE4.set(ym(rows[i][0]), cur); // 按日期顺序覆盖 → 月末状态（只用于月末重合度）
    e4Daily.push([rows[i][0].slice(0, 10), cur]);
  }
}

// E2′：C1 档位 + 剪刀差 12 个月变化 ±1 档（限 50%–100%）。决策月 t 用统计月 t−1；d_t = SC'_{t−1} − SC'_{t−13}，
// SC' 把每年 1、2 月替换为两者平均；2 月末决策沿用 1 月末决策的 d。
const sc = new Map(); for (const [k, a] of m1) if (m2.has(k)) sc.set(k, a - m2.get(k));
const scAvg = new Map(sc);
for (const k of sc.keys()) if (k.endsWith('-01')) { const f = k.slice(0, 5) + '02'; if (sc.has(f)) { const a = (sc.get(k) + sc.get(f)) / 2; scAvg.set(k, a); scAvg.set(f, a); } }
const dE2 = new Map();
for (const t of ymRange('2005-01', '2026-12')) {
  const s = ymAdd(t, -1), s12 = ymAdd(t, -13);
  if (t.endsWith('-02')) { const prev = dE2.get(ymAdd(t, -1)); if (prev !== undefined) dE2.set(t, prev); continue; }
  if (scAvg.has(s) && scAvg.has(s12)) dE2.set(t, scAvg.get(s) - scAvg.get(s12));
}
const tE2 = new Map();
for (const [t, c] of tC1) {
  if (!dE2.has(t)) continue; const d = dE2.get(t);
  const step = d > 0 ? 1 : d < 0 ? -1 : 0; const idx = Math.min(2, Math.max(0, [0.5, 0.75, 1.0].indexOf(c) + step));
  tE2.set(t, [0.5, 0.75, 1.0][idx]);
}

// ---------------------------------------------------------------- 资产（冻结后由主实现工作者取，记在 SOURCES.md）
// 按 SOURCES.md 登记的文件读取；支持 rows=[{date, close}] / rows=[[date, close]] / columns+rows 三种形状。
function loadDaily(fileRel, label) {
  const p = path.join(ROOT, fileRel); if (!fs.existsSync(p)) return null;
  inputs[fileRel] = sha256(p);
  const d = readJson(p); let rows = d.rows ?? d.data ?? d;
  let out;
  if (Array.isArray(rows) && rows.length && Array.isArray(rows[0])) {
    const cols = d.columns ?? []; const iD = Math.max(0, cols.findIndex((c) => /date|日期/i.test(c)));
    let iC = cols.findIndex((c) => /^(close|收盘|tclose)$/i.test(c)); if (iC < 0) iC = 1;
    out = rows.map((r) => [String(r[iD]).slice(0, 10), +r[iC]]);
  } else {
    const kC = ['close', 'tclose', 'closePrice', '收盘'].find((k) => rows[0] && k in rows[0]);
    const kD = ['date', 'tradeDate', '日期'].find((k) => rows[0] && k in rows[0]);
    out = rows.map((r) => [String(r[kD]).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3').slice(0, 10), +r[kC]]);
  }
  out = out.filter((x) => Number.isFinite(x[1]) && x[1] > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const dedup = []; for (const x of out) if (!dedup.length || dedup[dedup.length - 1][0] !== x[0]) dedup.push(x);
  return { label, file: fileRel, rows: dedup };
}
const ASSET_FILES = JSON.parse(process.env.L057_ASSETS ?? 'null') ?? {
  H00300: 'data-raw/erp-timing-cn/raw/asset_H00300.json',
  H00985: 'data-raw/erp-timing-cn/raw/asset_H00985.json',
  P000300: 'data-raw/erp-timing-cn/raw/asset_000300.json',
  SHIBOR3M: 'data-raw/erp-timing-cn/raw/shibor_3m.json',
};
const assetH300Raw = loadDaily(ASSET_FILES.H00300, 'H00300');
const assetH985Raw = ASSET_FILES.H00985 ? loadDaily(ASSET_FILES.H00985, 'H00985') : null;
const priceP300 = ASSET_FILES.P000300 ? loadDaily(ASSET_FILES.P000300, '000300') : null;
// 交易日历 = 000300 价格指数的日期（SOURCES.md「冻结后取数：资产」：全收益指数多出的 2018-06-18 端午节行剔除，收益并入下一交易日）
const onCal = (a) => { if (!a || !priceP300) return a; const c = new Set(priceP300.rows.map((x) => x[0])); return { ...a, rows: a.rows.filter((x) => c.has(x[0])), dropped: a.rows.filter((x) => !c.has(x[0])).map((x) => x[0]) }; };
const assetH300 = onCal(assetH300Raw);
const assetH985 = onCal(assetH985Raw);

// ---------------------------------------------------------------- 日度机制（PREREG 第三节）
// cal: 交易日数组；monthTier: Map(month → 档位)。返回整段日历上的 w(d)（NaN = 无仓位定义）与成交日成本单位 tr(d)。
function lastTradingDays(cal) { const m = new Map(); cal.forEach((d, i) => m.set(ym(d), i)); return m; }
function dailyWeights(cal, monthTier, fill = null) {
  const N = cal.length, w = new Float64Array(N).fill(NaN), ltd = lastTradingDays(cal);
  const decs = [...ltd.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [m, i] of decs) {
    let t = monthTier.get(m); if (t === undefined) t = fill; if (t === null || t === undefined) continue;
    for (let j = i + 2; j < N; j++) w[j] = t; // D+1 收盘成交，D+2 起生效；后写覆盖前写
  }
  const tr = new Float64Array(N); // 成交日 d：|w(d+1) − w(d)|
  for (let j = 0; j + 1 < N; j++) if (Number.isFinite(w[j]) && Number.isFinite(w[j + 1])) tr[j] = Math.abs(w[j + 1] - w[j]);
  return { w, tr };
}
// CLARIFY-1 #7：日频状态（在信号自身日期上计算）前向填充到交易日历；第 d 日收盘的状态从 d+2 起生效，成本记在 d+1
function dailyWeightsFromDaily(cal, states) {
  const N = cal.length, s = new Float64Array(N).fill(NaN); let j = -1;
  for (let i = 0; i < N; i++) { while (j + 1 < states.length && states[j + 1][0] <= cal[i]) j++; if (j >= 0) s[i] = states[j][1]; }
  const w = new Float64Array(N).fill(NaN); for (let i = 2; i < N; i++) w[i] = s[i - 2];
  const tr = new Float64Array(N); for (let i = 0; i + 1 < N; i++) if (Number.isFinite(w[i]) && Number.isFinite(w[i + 1])) tr[i] = Math.abs(w[i + 1] - w[i]);
  return { w, tr };
}
function idxRange(cal, from, to) { let a = cal.findIndex((d) => d >= from), b = -1; for (let i = cal.length - 1; i >= 0; i--) if (cal[i] <= to) { b = i; break; } return [a, b]; }

// 主度量
// CLARIFY-1 #4：净值从 1.0 起算，首日前的 1.0 计入峰值；峰为初始 1.0 时峰日记为窗口首日。rfArr：逐日现金（夏普超额用）
function metrics(R, dates, rfArr = null) {
  const n = R.length; const nav = new Float64Array(n); let v = 1; let peak = 1, peakD = dates[0], mdd = 0, mddPeak = dates[0], mddTrough = null;
  let peak0 = -Infinity, mdd0 = 0; // 不含起点 1 的写法
  for (let i = 0; i < n; i++) {
    v *= 1 + R[i]; nav[i] = v;
    if (v > peak) { peak = v; peakD = dates[i]; }
    const dd = v / peak - 1; if (dd < mdd) { mdd = dd; mddPeak = peakD; mddTrough = dates[i]; }
    if (v > peak0) peak0 = v; const dd0 = v / peak0 - 1; if (dd0 < mdd0) mdd0 = dd0;
  }
  const ex = Array.from(R, (x, i) => x - (rfArr ? rfArr[i] : RF));
  return {
    sigma: std(R, 1) * Math.sqrt(252), sigma_ddof0: std(R, 0) * Math.sqrt(252),
    sharpe: (mean(ex) / std(ex, 1)) * Math.sqrt(252), sharpe_ddof0: (mean(ex) / std(ex, 0)) * Math.sqrt(252),
    mdd, mdd_peak: mddPeak, mdd_trough: mddTrough, mdd_excl_start: mdd0,
    total_return: v - 1, ann_return: v ** (252 / n) - 1, days: n,
  };
}

function buildEngine(asset) {
  const cal = asset.rows.map((x) => x[0]); const px = asset.rows.map((x) => x[1]);
  const r = new Float64Array(cal.length); for (let i = 1; i < cal.length; i++) r[i] = px[i] / px[i - 1] - 1; r[0] = NaN;
  return { cal, r };
}

// 一个策略在一个窗口上的 C / Bc 结果
function evalWindow(E, W, from, to, opts = {}) {
  const cost = opts.cost ?? COST, rf = opts.rf ?? null; // rf: 可选逐日现金收益数组
  const [a, b] = idxRange(E.cal, from, to);
  const dates = E.cal.slice(a, b + 1);
  const w = Array.from(W.w.slice(a, b + 1)), tr = Array.from(W.tr.slice(a, b + 1));
  if (w.some((x) => !Number.isFinite(x))) throw new Error(`窗口 ${from}..${to} 存在未定义仓位`);
  const r = Array.from(E.r.slice(a, b + 1)); const rfd = (i) => (rf ? rf[a + i] : RF);
  const wbar = mean(w);
  const C = w.map((wi, i) => wi * r[i] + (1 - wi) * rfd(i) - wi * FEE - cost * tr[i]);
  const Bc = r.map((ri, i) => wbar * ri + (1 - wbar) * rfd(i) - wbar * FEE);
  const B0 = r.map((ri) => ri - FEE); // CLARIFY-1 #11
  const rfs = rf ? r.map((_, i) => rfd(i)) : null;
  const mC = metrics(C, dates, rfs), mB = metrics(Bc, dates, rfs), m0 = metrics(B0, dates, rfs);
  return { from: dates[0], to: dates[dates.length - 1], days: dates.length, w_bar: wbar, C: mC, Bc: mB, B0: m0,
    sigma_ratio: mC.sigma / mB.sigma, mdd_diff_pp: (mC.mdd - mB.mdd) * 100, sharpe_diff: mC.sharpe - mB.sharpe,
    jensen_daily: Math.sqrt(mean(w.map((x) => x * x))) / wbar, _C: C, _Bc: Bc, _w: w, _r: r, _dates: dates };
}
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')));

// ---------------------------------------------------------------- 结果对象
const res = {
  study: 'L-057', implementation: 'independent second implementation (Node, no deps)', prereg: 'docs/research/erp-timing-cn-2026-11-28/PREREG.md @ 3906a52a',
  generated_at: new Date().toISOString(), node: process.version, inputs,
};

// 信号核对
const monthlyMain = mainMonths.map((m) => tC1.get(m));
const cnt = (arr) => ({ '0.5': arr.filter((x) => x === 0.5).length, '0.75': arr.filter((x) => x === 0.75).length, '1.0': arr.filter((x) => x === 1).length });
const switches = (arr) => arr.reduce((s, x, i) => s + (i > 0 && x !== arr[i - 1] ? 1 : 0), 0);
const jensenM = (arr) => Math.sqrt(mean(arr.map((x) => x * x))) / mean(arr);
const entries = mainMonths.filter((m, i) => i > 0 && tC1.get(m) === 0.5 && tC1.get(mainMonths[i - 1]) !== 0.5);
res.signal = {
  C1: {
    first_signal: firstKey(zC1), z_window: 60, std: 'sample (n-1)', include_current_month: true,
    main_decision_months: mainMonths.length, tier_months: cnt(monthlyMain), avg_position_monthly: mean(monthlyMain), switches: switches(monthlyMain),
    expensive_new_entries: entries.length,
    jensen_monthly: { all: jensenM(monthlyMain), H1_to_2016_11: jensenM(ymRange(DEC_FIRST, '2016-11').map((m) => tC1.get(m))), H2_from_2016_12: jensenM(ymRange('2016-12', DEC_LAST_MAIN).map((m) => tC1.get(m))) },
    z_2010_03: zC1.get('2010-03'), z_2026_10: zC1.get('2026-10'), tier_2026_10: tC1.get('2026-10'), z_2026_11: zC1.get('2026-11'), tier_2026_11_prev_tier: tC1.get('2026-11'),
    by_month: Object.fromEntries([...zC1].filter(([m]) => m >= DEC_FIRST).map(([m, z]) => [m, { erp: erpS1.find((x) => x[0] === m)[1], z, tier: tierOf(z) }])),
  },
};
// DATA.md / diag-results 的确定性核对项
{
  const agreeMonths = ymRange('2016-07', DEC_LAST_MAIN).filter((m) => tC1.has(m) && tS2.has(m));
  const ct = {}; for (const m of agreeMonths) { const k = `${tC1.get(m)}|${tS2.get(m)}`; ct[k] = (ct[k] ?? 0) + 1; }
  const e4m = mainMonths.filter((m) => tE4.has(m));
  const win = {};
  for (const wl of [36, 48, 60, 72, 84, 120]) {
    const t = wl === 60 ? tC1 : tV3[wl]; const arr = mainMonths.map((m) => t.get(m) ?? 0.75);
    win[wl] = { first_signal: mainMonths.find((m) => t.has(m)), months_with_signal: mainMonths.filter((m) => t.has(m)).length, tier_months: cnt(arr), avg_pos: mean(arr), switches: switches(arr), jensen: jensenM(arr) };
  }
  const flipStats = (dmap) => {
    const ms = mainMonths.filter((m) => dmap.has(m)); let flips = 0, ff = 0, neg = 0;
    ms.forEach((m, i) => { const d = dmap.get(m); if (d < 0) neg++; if (i > 0 && Math.sign(d) !== Math.sign(dmap.get(ms[i - 1]))) { flips++; if (/-0[23]$/.test(m)) ff++; } });
    return { months: ms.length, flips, flips_in_feb_mar_decisions: ff, neg_months: neg };
  };
  const dRaw = new Map(); for (const t of ymRange('2005-01', '2026-12')) { const s = ymAdd(t, -1), s12 = ymAdd(t, -13); if (sc.has(s) && sc.has(s12)) dRaw.set(t, sc.get(s) - sc.get(s12)); }
  const e2arr = mainMonths.map((m) => tE2.get(m));
  res.diag_checks = {
    S1_vs_S2_tiers_2016_07_2023_10: { months: agreeMonths.length, from: agreeMonths[0], agree: agreeMonths.filter((m) => tC1.get(m) === tS2.get(m)).length, contingency: ct,
      avg_pos_s1: mean(agreeMonths.map((m) => tC1.get(m))), avg_pos_s2: mean(agreeMonths.map((m) => tS2.get(m))), S2_first_z: firstKey(tS2), S3_first_z: firstKey(tS3) },
    E4_vs_C1_month_end: { months: e4m.length, e4_reduced: e4m.filter((m) => tE4.get(m) < 1).length, c1_50: e4m.filter((m) => tC1.get(m) === 0.5).length,
      both: e4m.filter((m) => tE4.get(m) < 1 && tC1.get(m) === 0.5).length, e4_red_c1_75: e4m.filter((m) => tE4.get(m) < 1 && tC1.get(m) === 0.75).length, e4_red_c1_100: e4m.filter((m) => tE4.get(m) < 1 && tC1.get(m) === 1).length },
    window_sensitivity_counts: win,
    E2prime_d12_flips: { raw_no_avg: flipStats(dRaw), prereg_rule: flipStats(new Map(mainMonths.filter((m) => dE2.has(m)).map((m) => [m, dE2.get(m)]))) },
    E2prime_tiers: { tier_months: cnt(e2arr), avg_pos: mean(e2arr), switches: switches(e2arr), jensen_monthly: jensenM(e2arr) },
    E1_tiers: { first: firstKey(tE1), tier_months: cnt(mainMonths.map((m) => tE1.get(m))), switches: switches(mainMonths.map((m) => tE1.get(m))) },
    E3_main_window: { first_signal: firstKey(tE3), reduced_months: mainMonths.filter((m) => tE3.get(m) === 0.5).length, switches: switches(mainMonths.map((m) => tE3.get(m))) },
    E6_switches: switches(mainMonths.map((m) => tE6.get(m) ?? 0.75)),
  };
}

// ---------------------------------------------------------------- RNG（xoshiro256**，splitmix64 播种；正态用 Marsaglia polar）
function makeRng(seed) {
  let x = BigInt(seed); const M = (1n << 64n) - 1n;
  const sm = () => { x = (x + 0x9e3779b97f4a7c15n) & M; let z = x; z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M; z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M; return z ^ (z >> 31n); };
  // 用 4 个 32 位分量的 xoshiro128** 以避免 BigInt 热路径
  const s = new Uint32Array(4); for (let i = 0; i < 4; i++) s[i] = Number(sm() & 0xffffffffn);
  const rotl = (v, k) => (v << k) | (v >>> (32 - k));
  const nextU32 = () => { const r = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0; const t = s[1] << 9; s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11); return r; };
  const uniform = () => (nextU32() * 2 ** -32 + nextU32()) * 2 ** -32 || 1e-300; // 53 位以上精度足够
  let spare = null;
  const normal = () => { if (spare !== null) { const v = spare; spare = null; return v; } let u, v, q; do { u = 2 * uniform() - 1; v = 2 * uniform() - 1; q = u * u + v * v; } while (q >= 1 || q === 0); const f = Math.sqrt(-2 * Math.log(q) / q); spare = v * f; return u * f; };
  return { normal };
}

// ---------------------------------------------------------------- 模拟（PREREG 第十节、第九节 (c)）
function mddOf(R) { let v = 1, pk = 1, m = 0; for (let i = 0; i < R.length; i++) { v *= 1 + R[i]; if (v > pk) pk = v; const d = v / pk - 1; if (d < m) m = d; } return m; }
function stdArr(R, a = 0, b = R.length) { let s = 0; for (let i = a; i < b; i++) s += R[i]; const m = s / (b - a); let q = 0; for (let i = a; i < b; i++) q += (R[i] - m) ** 2; return Math.sqrt(q / (b - a - 1)); }
function simReturns(kind, rng, n, MU, SIG) {
  const out = new Float64Array(n);
  if (kind === 'iid') { for (let i = 0; i < n; i++) out[i] = MU + SIG * rng.normal(); return out; }
  const a = 0.08, bb = 0.9, om = SIG * SIG * (1 - a - bb); let h = SIG * SIG, e = 0;
  for (let i = 0; i < n + 500; i++) { h = om + a * e * e + bb * h; e = Math.sqrt(h) * rng.normal(); if (i >= 500) out[i - 500] = MU + e; }
  return out;
}
// 20% 交替峰谷分段（完整段：确认谷底之后反弹 ≥ 20%）
function episodes(r) {
  const eps = []; let nav = 1; const navs = new Float64Array(r.length); for (let i = 0; i < r.length; i++) { nav *= 1 + r[i]; navs[i] = nav; }
  let pk = 0, tr = 0, bear = false;
  for (let i = 1; i < r.length; i++) {
    if (!bear) { if (navs[i] > navs[pk]) pk = i; else if (navs[i] / navs[pk] - 1 <= -0.2) { bear = true; tr = i; } }
    else { if (navs[i] < navs[tr]) tr = i; else if (navs[i] / navs[tr] - 1 >= 0.2) { eps.push([pk, tr]); bear = false; pk = i; } }
  }
  return eps;
}

function runSimulations(cal) {
  // C1 实际日仓位序列（只用交易日历）
  const Wd = dailyWeights(cal, tC1);
  const [a, b] = idxRange(cal, MAIN_FROM, MAIN_TO);
  const W = Float64Array.from(Wd.w.slice(a, b + 1)), TR = Float64Array.from(Wd.tr.slice(a, b + 1)); const N = W.length;
  const dates = cal.slice(a, b + 1); const nH1 = dates.filter((d) => d <= '2016-12-31').length;
  const wbar = mean(W), wbH = [mean(W.subarray(0, nH1)), mean(W.subarray(nH1))];
  const shifts = []; for (let k = 250; k < N - 250; k += 21) shifts.push(k);
  const MU = 0.08 / 252, SIG = 0.25 / Math.sqrt(252);
  const C = new Float64Array(N), B = new Float64Array(N), Ck = new Float64Array(N);
  const sharpe = (x) => { let s = 0; for (const v of x) s += v - RF; const m = s / x.length; return m / stdArr(x); };
  const evalPath = (r) => {
    for (let i = 0; i < N; i++) { C[i] = W[i] * r[i] + (1 - W[i]) * RF - W[i] * FEE - COST * TR[i]; B[i] = wbar * r[i] + (1 - wbar) * RF - wbar * FEE; }
    const sB = stdArr(B), sr = stdArr(C) / sB;
    const g = { G1: sr <= 0.95, G2: mddOf(C) - mddOf(B) >= 0.03, G3: sharpe(C) >= sharpe(B) };
    let ok4 = true;
    for (const [s0, s1, wb] of [[0, nH1, wbH[0]], [nH1, N, wbH[1]]]) {
      const ch = C.subarray(s0, s1); const bh = new Float64Array(s1 - s0); for (let i = s0; i < s1; i++) bh[i - s0] = wb * r[i] + (1 - wb) * RF - wb * FEE;
      ok4 = ok4 && stdArr(ch) / stdArr(bh) < 1 && mddOf(ch) >= mddOf(bh);
    }
    g.G4 = ok4;
    let le = 0;
    for (const k of shifts) {
      for (let i = 0; i < N; i++) { const wi = W[(i - k + N) % N], wn = i + 1 < N ? W[(i + 1 - k + N) % N] : wi; Ck[i] = wi * r[i] + (1 - wi) * RF - wi * FEE - COST * Math.abs(wn - wi); }
      if (stdArr(Ck) / sB <= sr) le++;
    }
    g.G5 = (le + 1) / (shifts.length + 1) <= 0.1;
    const eps = episodes(r); let lc = 0, lb = 0;
    for (const [p, t] of eps) { let x = 1, y = 1; for (let i = p + 1; i <= t; i++) { x *= 1 + C[i]; y *= 1 + B[i]; } lc += x - 1; lb += y - 1; }
    g.G6 = eps.length > 0 && lb < 0 ? lc / lb <= 0.9 : false;
    return { g, sr, neps: eps.length };
  };
  const expensive = Array.from(W, (x) => x === 0.5);
  const out = {};
  for (const kind of ['iid', 'garch']) for (const mult of [1.0, 1.3, 1.5]) {
    const rng = makeRng(SEED); const c = { G1: 0, G2: 0, G3: 0, G4: 0, G5: 0, G6: 0, joint_G1_G6: 0, G1_G2_G4: 0, ratio_lt_1_not_fail: 0 }; const srs = [];
    for (let s = 0; s < NSIM; s++) {
      const r = simReturns(kind, rng, N, MU, SIG); if (mult !== 1) for (let i = 0; i < N; i++) if (expensive[i]) r[i] = MU + (r[i] - MU) * mult;
      const { g, sr } = evalPath(r); srs.push(sr);
      for (const k of ['G1', 'G2', 'G3', 'G4', 'G5', 'G6']) c[k] += g[k] ? 1 : 0;
      c.joint_G1_G6 += g.G1 && g.G2 && g.G3 && g.G4 && g.G5 && g.G6 ? 1 : 0; c.G1_G2_G4 += g.G1 && g.G2 && g.G4 ? 1 : 0; c.ratio_lt_1_not_fail += sr < 1 ? 1 : 0;
    }
    srs.sort((x, y) => x - y); const q = (p) => srs[Math.round(p * (srs.length - 1))];
    out[`${kind}_x${mult.toFixed(1)}`] = { ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v / NSIM])), sigma_ratio_median: (srs[999] + srs[1000]) / 2, sigma_ratio_p05: q(0.05), sigma_ratio_p95: q(0.95) };
    process.stderr.write(`sim ${kind} x${mult} ${JSON.stringify(out[`${kind}_x${mult.toFixed(1)}`])}\n`);
  }
  return { calendar: { days: N, from: dates[0], to: dates[N - 1], avg_w: wbar, jensen_daily: Math.sqrt(mean(Array.from(W, (x) => x * x))) / wbar, shifts_K: shifts.length, k_first: shifts[0], k_last: shifts[shifts.length - 1] }, results: out };
}

function forwardThreshold(cal) {
  const cm = mainMonths; const ent = cm.filter((m, i) => i > 0 && tC1.get(m) === 0.5 && tC1.get(cm[i - 1]) !== 0.5);
  const span = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5)) + 1;
  const cands = []; for (let i = 0; i + 2 < ent.length; i++) cands.push([span(ent[i], ent[i + 2]), ent[i], ent[i + 2]]);
  cands.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : 1));
  const [minSpan, sa, sb] = cands[0];
  let months = ymRange(sa, sb); if (months.length < 60) months = ymRange(sa, ymAdd(sa, 59));
  const nEnt = ent.filter((e) => e >= months[0] && e <= months[months.length - 1]).length;
  const ltd = lastTradingDays(cal);
  const i0 = ltd.get(months[0]) + 2; const nxt = ymAdd(months[months.length - 1], 1); const i1 = ltd.get(nxt) + 1; // 区段后一个决策日的 D+1
  const n = i1 - i0 + 1; const W = new Float64Array(n), T = new Float64Array(n);
  for (const m of months) { const s = ltd.get(m) + 2 - i0, e = ltd.get(ymAdd(m, 1)) + 1 - i0; for (let j = s; j <= e; j++) W[j] = tC1.get(m); }
  for (const m of months.slice(1)) T[ltd.get(m) + 1 - i0] = Math.abs(tC1.get(m) - tC1.get(ymAdd(m, -1)));
  const wbar = mean(W); const proxy = { first_month: months[0], last_month: months[months.length - 1], decision_months: months.length, minimal_span_months: minSpan,
    entries_in_segment: nEnt, entries_all_main: ent.length, days: n, first_day: cal[i0], last_day: cal[i1], avg_w: wbar, jensen: Math.sqrt(mean(Array.from(W, (x) => x * x))) / wbar };
  if (!RUN_SIM) return { proxy_segment: proxy };
  const MU = 0.08 / 252, SIG = 0.25 / Math.sqrt(252); const exp = Array.from(W, (x) => x === 0.5);
  const C = new Float64Array(n), B = new Float64Array(n); const sims = {};
  for (const kind of ['iid', 'garch']) for (const mult of [1.0, 1.3, 1.5]) {
    const rng = makeRng(SEED); const rs = new Float64Array(NSIM), ok = new Uint8Array(NSIM);
    for (let s = 0; s < NSIM; s++) {
      const r = simReturns(kind, rng, n, MU, SIG); if (mult !== 1) for (let i = 0; i < n; i++) if (exp[i]) r[i] = MU + (r[i] - MU) * mult;
      for (let i = 0; i < n; i++) { C[i] = W[i] * r[i] + (1 - W[i]) * RF - W[i] * FEE - COST * T[i]; B[i] = wbar * r[i] + (1 - wbar) * RF - wbar * FEE; }
      rs[s] = stdArr(C) / stdArr(B); ok[s] = mddOf(C) >= mddOf(B) ? 1 : 0;
    }
    sims[`${kind}_x${mult.toFixed(1)}`] = { rs, ok };
  }
  const rate = (key, c) => { const { rs, ok } = sims[key]; let k = 0; for (let i = 0; i < NSIM; i++) if (rs[i] <= c && ok[i]) k++; return k / NSIM; };
  let cThr = null; const grid = {};
  for (let j = 0; j <= 60; j++) { const c = Math.round((1 - 0.005 * j) * 1000) / 1000; const p = rate('garch_x1.0', c); grid[c.toFixed(3)] = p; if (cThr === null && p <= 0.1) cThr = c; if (cThr !== null && j > 6) break; }
  const keys = Object.keys(sims); const med = (a) => { const s = Array.from(a).sort((x, y) => x - y); return (s[NSIM / 2 - 1] + s[NSIM / 2]) / 2; };
  return { proxy_segment: proxy, rule: 'c = 使 P(σ比 ≤ c 且 MDD(C1) 不深于 MDD(Bc) | GARCH H0) ≤ 0.10 的最大值，0.005 网格自 1.00 向下，c ≤ 1.00', c: cThr,
    garch_h0_pass_rate_grid: grid,
    pass_rates_at_c: Object.fromEntries(keys.map((k) => [k, rate(k, cThr)])), pass_rates_at_0_99: Object.fromEntries(keys.map((k) => [k, rate(k, 0.99)])),
    pass_rates_at_0_95: Object.fromEntries(keys.map((k) => [k, rate(k, 0.95)])), pass_rates_at_1_00: Object.fromEntries(keys.map((k) => [k, rate(k, 1.0)])),
    sigma_ratio_median: Object.fromEntries(keys.map((k) => [k, med(sims[k].rs)])), mdd_not_deeper_rate: Object.fromEntries(keys.map((k) => [k, mean(Array.from(sims[k].ok))])) };
}

// 模拟所用交易日历：有资产数据时用 H00300 日历，否则用中证官网 000300 文件的交易日（与 diag.py 同）
// 模拟只用交易所交易日历（中证官网 000300 文件的全部交易日，与 diag.py 同；不含 H00300 文件里的 2018-06-18 节假日行）
const simCal = cs300.dates;
res.simulation_calendar_source = 'csindex_pe_000300.json dates (exchange calendar, = diag.py)';
res.forward_threshold = forwardThreshold(simCal);
if (RUN_SIM) res.simulation_C1 = { n: NSIM, seed: SEED, rng: 'xoshiro128** seeded by splitmix64(seed) + Marsaglia polar (≠ numpy；按蒙特卡洛容差比对)', mu_annual: 0.08, vol_annual: 0.25, garch: { alpha: 0.08, beta: 0.9, burn_in: 500 }, cost_on: 'trade day D+1', ...runSimulations(simCal) };

// 与冻结前诊断（diag-results.json，PREREG 第十节表格来源）按蒙特卡洛容差比对：|p₁−p₂| ≤ 3·√(p̄(1−p̄)/N) + 1/N
if (RUN_SIM) {
  const dpath = path.join(HERE, '..', 'diag-results.json'); inputs['docs/research/erp-timing-cn-2026-11-28/diag-results.json'] = sha256(dpath);
  const D = readJson(dpath); const tol = (a, b) => 3 * Math.sqrt(((a + b) / 2) * (1 - (a + b) / 2) / NSIM) + 1 / NSIM;
  const cmp = (a, b) => ({ mine: a, prereg: b, diff: a - b, tol: tol(a, b), ok: Math.abs(a - b) <= tol(a, b) });
  const rows = []; const mc = { simulation_C1: {}, forward_threshold: {} };
  for (const [k, v] of Object.entries(res.simulation_C1.results)) {
    const ref = D.simulation_C1.results[k.replace('x1.0', 'x1.0').replace(/x(\d)\.(\d)$/, 'x$1.$2')]; if (!ref) continue; mc.simulation_C1[k] = {};
    for (const g of ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'joint_G1_G6', 'G1_G2_G4', 'ratio_lt_1_not_fail']) { const c = cmp(v[g], ref[g]); mc.simulation_C1[k][g] = c; rows.push(c.ok); }
    // σ 比中位数：中位数标准误 ≈ 1.2533·σ̂/√N，σ̂ 由 5%–95% 区间估计；容差 3 倍标准误
    const se = 1.2533 * ((ref.sigma_ratio_p95 - ref.sigma_ratio_p05) / (2 * 1.645)) / Math.sqrt(NSIM);
    mc.simulation_C1[k].sigma_ratio_median = { mine: v.sigma_ratio_median, prereg: ref.sigma_ratio_median, tol: 3 * se, ok: Math.abs(v.sigma_ratio_median - ref.sigma_ratio_median) <= 3 * se };
    rows.push(mc.simulation_C1[k].sigma_ratio_median.ok);
  }
  const F = res.forward_threshold, DF = D.forward_threshold;
  for (const [mine, ref] of [['pass_rates_at_0_99', 'pass_rates_at_c'], ['pass_rates_at_0_95', 'pass_rates_at_0.95'], ['pass_rates_at_1_00', 'pass_rates_at_1.00'], ['mdd_not_deeper_rate', 'mdd_not_deeper_rate']]) {
    mc.forward_threshold[mine] = {};
    for (const [k, v] of Object.entries(F[mine])) { const c = cmp(v, DF[ref][k]); mc.forward_threshold[mine][k] = c; rows.push(c.ok); }
  }
  mc.forward_threshold.c = { mine: F.c, prereg: DF.c, ok: F.c === DF.c };
  mc.note = 'diag.py 的 simulation_C1 把成本记在生效首日（其注释「为简化」），本实现按 PREREG 第三节记在成交日 D+1；前推校准两者都记在成交日。';
  // CLARIFY-1 #16：GARCH H0 的 G4 单项只报告，不计入容差判定
  mc.simulation_C1['garch_x1.0'].G4.report_only = true;
  const okAll = rows.length - 1; const okIn = rows.filter(Boolean).length - (mc.simulation_C1['garch_x1.0'].G4.ok ? 1 : 0);
  mc.summary = { compared_excluding_report_only: okAll, within_tolerance: okIn, report_only: ['simulation_C1.garch_x1.0.G4'] };
  res.mc_comparison_vs_diag = mc;
}

// ---------------------------------------------------------------- 资产部分
const SEGMENTS = (() => {
  const c = readJson(path.join(ROOT, 'docs/research/lowvol-core-cn-2026-11-28/counts.json')); inputs['docs/research/lowvol-core-cn-2026-11-28/counts.json'] = sha256(path.join(ROOT, 'docs/research/lowvol-core-cn-2026-11-28/counts.json'));
  return c.series.H00300.zigzag20;
})();

if (!assetH300) {
  res.asset_status = `缺少资产文件 ${ASSET_FILES.H00300}；只完成信号与模拟部分`;
} else {
  const E = buildEngine(assetH300);
  res.asset = { calendar: 'asset_000300.json dates', H00300: { file: assetH300.file, rows_raw: assetH300Raw.rows.length, rows_used: assetH300.rows.length, dropped_not_on_calendar: assetH300.dropped, from: E.cal[0], to: E.cal[E.cal.length - 1] } };
  // 日历核对：资产交易日 vs 中证官网 PE 文件的交易日
  { const s = new Set(cs300.dates), t = new Set(E.cal); res.asset.H00300.calendar_vs_csindex_pe_file = { only_in_asset: E.cal.filter((d) => !s.has(d) && d >= '2005-01-04' && d <= cs300.dates.at(-1)).slice(0, 20), only_in_pe_file: cs300.dates.filter((d) => !t.has(d) && d >= E.cal[0]).slice(0, 20) }; }

  const WC1 = dailyWeights(E.cal, tC1);
  const main = evalWindow(E, WC1, MAIN_FROM, MAIN_TO);
  const h1 = evalWindow(E, WC1, ...H1), h2 = evalWindow(E, WC1, ...H2);
  const post = evalWindow(E, WC1, ...POST);

  // B0（一直 100%，扣年费）与 Bc*
  const B0 = main._r.map((x) => x - FEE);
  const mB0 = metrics(B0, main._dates);
  const sdR = std(main._r, 1); const kStar = main.C.sigma / Math.sqrt(252) / sdR;
  const BcStar = main._r.map((x) => kStar * x + (1 - kStar) * RF - kStar * FEE);
  const mBcStar = metrics(BcStar, main._dates);

  // G5 循环平移
  const N = main._w.length; const shifts = []; for (let k = 250; k < N - 250; k += 21) shifts.push(k);
  const sBc = std(main._Bc, 1); const ratios = [];
  for (const k of shifts) {
    const wk = main._w.map((_, i) => main._w[(i - k + N) % N]);
    const Ck = wk.map((wi, i) => wi * main._r[i] + (1 - wi) * RF - wi * FEE - COST * (i + 1 < N ? Math.abs(wk[i + 1] - wi) : 0));
    ratios.push(std(Ck, 1) / sBc);
  }
  const pG5 = (ratios.filter((x) => x <= main.sigma_ratio).length + 1) / (shifts.length + 1);

  // 大跌段
  const segs = SEGMENTS.filter((s) => s.confirmed && s.peak >= MAIN_FROM && s.trough <= MAIN_TO);
  const segRet = (R, dates, p, t) => { let v = 1; for (let i = 0; i < dates.length; i++) if (dates[i] > p && dates[i] <= t) v *= 1 + R[i]; return v - 1; };
  const segTab = segs.map((s) => { const c = segRet(main._C, main._dates, s.peak, s.trough), b = segRet(main._Bc, main._dates, s.peak, s.trough); return { peak: s.peak, trough: s.trough, C1: c, Bc: b, delta: Math.abs(b) - Math.abs(c) }; });
  const Lof = (tab) => tab.reduce((s, x) => s + x.C1, 0) / tab.reduce((s, x) => s + x.Bc, 0);
  const L = Lof(segTab);
  const loo = segTab.map((s, i) => ({ dropped: `${s.peak}..${s.trough}`, L: Lof(segTab.filter((_, j) => j !== i)) }));
  const is2015 = (s) => s.peak.startsWith('2015');
  const looDrop2015 = Lof(segTab.filter((s) => !is2015(s)));
  const merged2015 = { peak: '2015-06-08', trough: '2016-01-28', C1: segRet(main._C, main._dates, '2015-06-08', '2016-01-28'), Bc: segRet(main._Bc, main._dates, '2015-06-08', '2016-01-28') };
  const segTabMerged = [...segTab.filter((s) => !is2015(s)), merged2015];
  const posSum = segTab.reduce((s, x) => s + Math.max(x.delta, 0), 0);
  const iMax = segTab.reduce((bi, x, i) => (x.delta > segTab[bi].delta ? i : bi), 0);
  const maxShare = posSum > 0 ? segTab[iMax].delta / posSum : null;
  const LdropMax = Lof(segTab.filter((_, j) => j !== iMax));
  const open2021 = { peak: '2021-02-10', to: MAIN_TO, C1: segRet(main._C, main._dates, '2021-02-10', MAIN_TO), Bc: segRet(main._Bc, main._dates, '2021-02-10', MAIN_TO) };

  // 否决项
  const V1 = (() => { const W = dailyWeights(E.cal, tS2); const first = firstKey(tS2); const ltd = lastTradingDays(E.cal); const from = E.cal[ltd.get(first) + 2]; const x = evalWindow(E, W, from, MAIN_TO);
    const Wf = dailyWeights(E.cal, new Map([...tS2]), null); const alt = (() => { const t = new Map(tS2); for (const m of ymRange('2016-06', first)) if (!t.has(m)) t.set(m, 0.75); const W2 = dailyWeights(E.cal, t); return evalWindow(E, W2, E.cal[ltd.get('2016-06') + 2], MAIN_TO); })();
    return { first_z: first, primary: strip(x), alt_from_2016_07_with_75pct_fill: { from: alt.from, sigma_ratio: alt.sigma_ratio, mdd_diff_pp: alt.mdd_diff_pp } }; })();
  let V2p = null, tV2p = null;
  if (priceP300) {
    const pm = new Map(); for (const [d, p] of priceP300.rows) pm.set(ym(d), p); // 月末收盘
    const ser = []; for (const m of lgMonths) { const m4 = ymAdd(m, -4); if (pm.has(m) && pm.has(m4) && peLg.has(m4) && y10m.has(m)) ser.push([m, (pm.get(m4) / peLg.get(m4)) / pm.get(m) * 100 - y10m.get(m)]); }
    tV2p = tiersFromZ(zSeries(ser, 60));
    const W = dailyWeights(E.cal, tV2p, 0.75); const x = evalWindow(E, W, MAIN_FROM, MAIN_TO);
    const ltd = lastTradingDays(E.cal); const first = firstKey(tV2p); const W2 = dailyWeights(E.cal, tV2p); const alt = evalWindow(E, W2, E.cal[ltd.get(first) + 2], MAIN_TO);
    V2p = { first_ey_prime: ser[0][0], first_z: first, fill_before_first_signal: 0.75, primary: strip(x), alt_from_first_signal: { from: alt.from, sigma_ratio: alt.sigma_ratio, mdd_diff_pp: alt.mdd_diff_pp },
      tier_months_main: cnt(mainMonths.map((m) => tV2p.get(m) ?? 0.75)), agree_with_C1_months: mainMonths.filter((m) => tV2p.get(m) === tC1.get(m)).length };
  }
  // CLARIFY-1 #2 敏感性：60 个日历月、窗口内缺月则不给信号
  const zCalendar = (series, win) => { const m = new Map(series); const out = new Map();
    for (const [t] of series) { const ks = ymRange(ymAdd(t, -(win - 1)), t); if (!ks.every((k) => m.has(k))) continue; const w = ks.map((k) => m.get(k)); out.set(t, (m.get(t) - mean(w)) / std(w, 1)); } return out; };
  const calAlt = (Eng, ser) => { const t = tiersFromZ(zCalendar(ser, 60)); const first = firstKey(t); const ltd = lastTradingDays(Eng.cal); const x = evalWindow(Eng, dailyWeights(Eng.cal, t), Eng.cal[ltd.get(first) + 2], MAIN_TO);
    return { first_decision: first, window: [x.from, x.to], sigma_ratio: x.sigma_ratio, mdd_diff_pp: x.mdd_diff_pp }; };
  const clarifyAlt = { V1_calendar_months: calAlt(E, erpS2), E5_calendar_months: assetH985 ? calAlt(buildEngine(assetH985), erpS3) : null };
  const V3 = Object.fromEntries([36, 48, 72, 84, 120].map((wl) => { const W = dailyWeights(E.cal, tV3[wl], 0.75); const x = evalWindow(E, W, MAIN_FROM, MAIN_TO); return [wl, strip(x)]; }));
  const v3Over = Object.values(V3).filter((x) => x.sigma_ratio > 1).length;

  // 探索项
  const runRule = (t, fill = null, opts = {}) => strip(evalWindow(E, dailyWeights(E.cal, t, fill), MAIN_FROM, MAIN_TO, opts));
  const E1 = runRule(tE1);
  const E2p = runRule(tE2);
  const E3 = runRule(tE3);
  const E4 = { ...strip(evalWindow(E, dailyWeightsFromDaily(E.cal, e4Daily), MAIN_FROM, MAIN_TO)), monthly_variant_sigma_ratio: runRule(tE4).sigma_ratio,
    overlap_with_C1: res.diag_checks.E4_vs_C1_month_end };
  const E6 = runRule(tE6, 0.75);
  let E5 = null;
  if (assetH985) { const E9 = buildEngine(assetH985); const ltd = lastTradingDays(E9.cal); const first = firstKey(tS3); const x = evalWindow(E9, dailyWeights(E9.cal, tS3), E9.cal[ltd.get(first) + 2], MAIN_TO); E5 = { asset: 'H00985', first_z: first, ...strip(x) }; }
  const cost03 = strip(evalWindow(E, WC1, MAIN_FROM, MAIN_TO, { cost: COST_SENS }));
  // 现金敏感性（CLARIFY-1 #8）：第 m 月各交易日 rf = 上一月最后一个有值日的 3 个月 Shibor ÷ 100 ÷ 252；夏普超额用逐日 rf
  let shibor = null;
  if (ASSET_FILES.SHIBOR3M && fs.existsSync(path.join(ROOT, ASSET_FILES.SHIBOR3M))) {
    inputs[ASSET_FILES.SHIBOR3M] = sha256(path.join(ROOT, ASSET_FILES.SHIBOR3M));
    const sr = readJson(path.join(ROOT, ASSET_FILES.SHIBOR3M)).rows.filter((x) => x[1] != null).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const lastOfMonth = new Map(); for (const [d, v] of sr) lastOfMonth.set(ym(d), +v);
    const rfArr = new Float64Array(E.cal.length);
    for (let i = 0; i < E.cal.length; i++) { const v = lastOfMonth.get(ymAdd(ym(E.cal[i]), -1)); rfArr[i] = v === undefined ? NaN : v / 100 / 252; }
    shibor = strip(evalWindow(E, WC1, MAIN_FROM, MAIN_TO, { rf: rfArr }));
  }

  // 判定
  const G = {
    G1: { value: main.sigma_ratio, threshold: '≤ 0.95', pass: main.sigma_ratio <= 0.95 },
    G2: { value_pp: main.mdd_diff_pp, threshold: 'MDD(C1) − MDD(Bc) ≥ +3pp', pass: main.C.mdd - main.Bc.mdd >= 0.03 },
    G3: { sharpe_C1: main.C.sharpe, sharpe_Bc: main.Bc.sharpe, pass: main.C.sharpe >= main.Bc.sharpe },
    G4: { H1_sigma_ratio: h1.sigma_ratio, H1_mdd_diff_pp: h1.mdd_diff_pp, H2_sigma_ratio: h2.sigma_ratio, H2_mdd_diff_pp: h2.mdd_diff_pp,
      pass: h1.sigma_ratio < 1 && h1.C.mdd >= h1.Bc.mdd && h2.sigma_ratio < 1 && h2.C.mdd >= h2.Bc.mdd },
    G5: { p: pG5, K: shifts.length, count_le: ratios.filter((x) => x <= main.sigma_ratio).length, k_first: shifts[0], k_last: shifts.at(-1), pass: pG5 <= 0.1 },
    G6: { L, pass: L <= 0.9 },
  };
  const downgrades = {
    V1: { sigma_ratio: V1.primary.sigma_ratio, triggered: V1.primary.sigma_ratio > 1 },
    V2prime: V2p ? { sigma_ratio: V2p.primary.sigma_ratio, triggered: V2p.primary.sigma_ratio > 1 } : { status: '缺 000300 价格，未计算' },
    V3: { windows_ratio_gt_1: v3Over, triggered: v3Over >= 3 },
    single_event: { max_delta_segment: `${segTab[iMax].peak}..${segTab[iMax].trough}`, L_without_max: LdropMax, max_share: maxShare, triggered: LdropMax > 0.95 || (maxShare !== null && maxShare > 0.5) },
    audit_2005_2011: { status: '未取得中证官方 2005–2011 PE，不适用' },
  };
  const anyDown = downgrades.V1.triggered || downgrades.V2prime.triggered === true || downgrades.V3.triggered || downgrades.single_event.triggered;
  const allG = Object.values(G).every((x) => x.pass);
  let verdict;
  if (allG && !anyDown) verdict = '历史核对未证伪';
  else if (G.G1.pass && G.G2.pass && G.G4.pass) verdict = '历史核对部分成立';
  else if (main.sigma_ratio < 1) verdict = '不稳定';
  else verdict = '不通过';
  const e1Statement = E1.sigma_ratio <= main.sigma_ratio;

  const mddInOpen = (m) => m.mdd_trough >= '2021-02-10';
  res.main_window = {
    C1: strip(main), B0: mB0, Bc_star: { k: kStar, ...mBcStar },
    mdd_attribution: { C1: { peak: main.C.mdd_peak, trough: main.C.mdd_trough, in_2021_02_10_open_drawdown: mddInOpen(main.C) }, Bc: { peak: main.Bc.mdd_peak, trough: main.Bc.mdd_trough, in_2021_02_10_open_drawdown: mddInOpen(main.Bc) } },
  };
  res.halves = { H1: strip(h1), H2: strip(h2) };
  res.gates = G;
  res.drawdown_segments = { source: 'lowvol-core-cn counts.json H00300 zigzag20', segments: segTab, L, leave_one_out: loo, leave_out_2015_both: looDrop2015 /* CLARIFY-1 #9 另报 */,
    merged_2015_as_one_segment: { L: Lof(segTabMerged), merged: merged2015, note: 'CLARIFY-1 #9 主口径' },
    segments_B0: segs.map((s) => ({ peak: s.peak, trough: s.trough, B0: segRet(main._r.map((x) => x - FEE), main._dates, s.peak, s.trough) })), max_delta_share: maxShare, open_2021_02_10_to_2023_10_31: open2021 };
  res.downgrades = downgrades;
  res.verdict = { conclusion: verdict, all_gates_pass: allG, any_downgrade: anyDown, E1_no_increment_statement_required: e1Statement };
  res.jensen = { daily_main: main.jensen_daily, daily_H1: h1.jensen_daily, daily_H2: h2.jensen_daily, monthly: res.signal.C1.jensen_monthly };
  res.vetoes = { V1, V2prime: V2p, V3 };
  res.explore = { E1, E2prime: E2p, E3, E4, E5, E6, cost_0_3pct: cost03, cash_shibor_3m: shibor };
  res.post_2023_11 = strip(post);
  res.tier_daily_main = { tier_days: cnt(main._w), avg_w: main.w_bar };
  { const dm = ymRange(DEC_FIRST, '2023-09'); const arr = dm.map((m) => tC1.get(m));
    res.C1_decisions_affecting_main = { decision_months: dm.length, tier_months: cnt(arr), switches: switches(arr), expensive_entries: dm.filter((m, i) => i > 0 && tC1.get(m) === 0.5 && tC1.get(dm[i - 1]) !== 0.5).length,
      E3_reduced_months: dm.filter((m) => tE3.get(m) === 0.5).length }; }
  { const s = [...ratios].sort((x, y) => x - y); const n = s.length; res.gates.G5.ratio_min = s[0]; res.gates.G5.ratio_max = s[n - 1]; res.gates.G5.ratio_median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
  res.clarify_alternatives = clarifyAlt;
  res.E7_Bc_star = { k: kStar, ...mBcStar };
  // 逐日样本（便于两实现逐位对照）：首个换档（2011-05 决策）前后、主窗口首尾
  const sample = (from, to) => main._dates.map((d, i) => ({ d, w: main._w[i], tr: W_TR(d), r: main._r[i], C: main._C[i], Bc: main._Bc[i] })).filter((x) => x.d >= from && x.d <= to);
  const W_TR = (d) => WC1.tr[E.cal.indexOf(d)];
  res.daily_sample = { around_2011_05_switch: sample('2011-05-27', '2011-06-07'), first_days: sample('2010-03-29', '2010-04-08'), last_days: sample('2023-10-26', '2023-10-31'),
    cum_C1_main: main._C.reduce((v, x) => v * (1 + x), 1) - 1, cum_Bc_main: main._Bc.reduce((v, x) => v * (1 + x), 1) - 1 };
  res.placebo_G5_ratios = { k: shifts, ratios };
  // 敏感性：保留资产文件原样（含 2018-06-18 节假日行）
  {
    const extra = assetH300.dropped ?? [];
    const E2 = buildEngine(assetH300Raw);
    const W2 = dailyWeights(E2.cal, tC1); const m2_ = evalWindow(E2, W2, MAIN_FROM, MAIN_TO), a1 = evalWindow(E2, W2, ...H1), a2 = evalWindow(E2, W2, ...H2);
    const N2 = m2_._w.length, sB2 = std(m2_._Bc, 1); let le = 0, K2 = 0;
    for (let k = 250; k < N2 - 250; k += 21) { K2++; const wk = m2_._w.map((_, i) => m2_._w[(i - k + N2) % N2]); const Ck = wk.map((wi, i) => wi * m2_._r[i] + (1 - wi) * RF - wi * FEE - COST * (i + 1 < N2 ? Math.abs(wk[i + 1] - wi) : 0)); if (std(Ck, 1) / sB2 <= m2_.sigma_ratio) le++; }
    res.sensitivity_keep_holiday_row = { kept_rows: extra, main_days: N2, sigma_ratio: m2_.sigma_ratio, mdd_diff_pp: m2_.mdd_diff_pp, sharpe_C1: m2_.C.sharpe, sharpe_Bc: m2_.Bc.sharpe, w_bar: m2_.w_bar,
      H1_sigma_ratio: a1.sigma_ratio, H2_sigma_ratio: a2.sigma_ratio, H2_mdd_diff_pp: a2.mdd_diff_pp, G5_p: (le + 1) / (K2 + 1), G5_K: K2, jensen_daily: m2_.jensen_daily };
  }
  res.headline = `C1 相对同平均仓位恒定持有，年化波动之比为 ${main.sigma_ratio.toFixed(4)}（詹森基线 ${main.jensen_daily.toFixed(4)}），最大回撤${main.mdd_diff_pp >= 0 ? '浅' : '深'} ${Math.abs(main.mdd_diff_pp).toFixed(2)} 个百分点；结论：${verdict}`;
}

fs.writeFileSync(path.join(HERE, 'results.json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify({ verdict: res.verdict, headline: res.headline, asset_status: res.asset_status, c: res.forward_threshold?.c }, null, 1));
