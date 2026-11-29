#!/usr/bin/env node
// L-074 独立第二实现（Node.js，无第三方依赖）。只依据冻结的 SPEC.md（提交 f7002525）；
// SPEC 写「沿用 L-060」的口径以 docs/research/gsr-vix-bottom-2026-11-29/run.py 为准，信号计数口径对照 count.py。
// 未读取同目录 run.py / results.json / RESULTS.md 与页面数据。
// 用法：node docs/research/divergent-vol-2026-11-30/replication/run.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const INPUTS = {
  ro: ['docs/research/return-objective-2026-11-28/inputs.json', '1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38'],
  gsr: ['docs/research/gsr-vix-bottom-2026-11-29/inputs.json', 'a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215'],
  dv: ['docs/research/divergent-vol-2026-11-30/inputs.json', '8150e35b8c0e9aa59a1a812b70de1f51e043c17041b71ec8feb90b7dd9f3fe26'],
};
const J = {};
for (const [k, [p, h]] of Object.entries(INPUTS)) {
  const buf = readFileSync(resolve(ROOT, p));
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== h) throw new Error(`${p} SHA-256 不符：${got}`);
  J[k] = JSON.parse(buf.toString('utf8'));
}

const COST = 0.001;
const SPREAD = 0.015;
const SPREAD_STRESS = 0.03;
const NDQ_FEE = 0.002;

// ---------- 月份工具 ----------
const pad = (n, w) => String(n).padStart(w, '0');
function madd(m, k) {
  const y = +m.slice(0, 4);
  const mo = +m.slice(5, 7) - 1 + k;
  const yy = y + Math.floor(mo / 12);
  const mm = ((mo % 12) + 12) % 12;
  return `${pad(yy, 4)}-${pad(mm + 1, 2)}`;
}
function mrange(a, b) {
  const out = [];
  for (let m = a; m <= b; m = madd(m, 1)) out.push(m);
  return out;
}
const MAIN = mrange('1973-03', '2026-10');
const N = MAIN.length;
if (N !== 644) throw new Error('N != 644');
const MAINSET = new Set(MAIN);

// ---------- 信号 ----------
const spx = J.gsr.daily.spx; // [日期, 收盘]
const sigma = new Array(spx.length).fill(null); // σ(i)
{
  const logs = [];
  for (let j = 1; j < spx.length; j++) logs.push(Math.log(spx[j][1] / spx[j - 1][1]));
  for (let i = 20; i < spx.length; i++) {
    const w = logs.slice(i - 20, i);
    const mu = w.reduce((a, b) => a + b, 0) / 20;
    const v = w.reduce((a, x) => a + (x - mu) ** 2, 0) / 19;
    sigma[i] = Math.sqrt(v) * Math.sqrt(252) * 100;
  }
}
// 按月归组的 σ（只含有 σ 的交易日）
const sigByM = new Map();
for (let i = 20; i < spx.length; i++) {
  const m = spx[i][0].slice(0, 7);
  if (!sigByM.has(m)) sigByM.set(m, []);
  sigByM.get(m).push(sigma[i]);
}
const rvMonths = [...sigByM.keys()].sort();
const rvVals = rvMonths.map((m) => { const a = sigByM.get(m); return a.reduce((x, y) => x + y, 0) / a.length; });
const pRV = new Map();
rvMonths.forEach((m, i) => {
  const w = rvVals.slice(Math.max(0, i - 119), i + 1);
  if (w.length >= 60) pRV.set(m, w.filter((v) => v <= rvVals[i]).length / w.length);
});
// 深跌：每月最小的（收盘 / 含当日最近 252 日最高收盘 − 1）
const ddMin = new Map();
for (let i = 0; i < spx.length; i++) {
  let hi = -Infinity;
  for (let j = Math.max(0, i - 251); j <= i; j++) if (spx[j][1] > hi) hi = spx[j][1];
  const v = spx[i][1] / hi - 1;
  const m = spx[i][0].slice(0, 7);
  ddMin.set(m, Math.min(ddMin.has(m) ? ddMin.get(m) : 0, v));
}
// 月末收盘
const mclose = new Map();
for (const [d, c] of spx) mclose.set(d.slice(0, 7), c);
const mc = [...mclose.keys()].sort();
const mcIdx = new Map(mc.map((m, i) => [m, i]));

const panic = (m) => [0, 1, 2, 3, 4, 5].some((k) => (pRV.get(madd(m, -k)) ?? 0) >= 0.9);
const deep = (m, th = -0.15) => [0, 1, 2, 3, 4, 5].some((k) => (ddMin.get(madd(m, -k)) ?? 0) <= th);
function fade(m, X = 0.4) {
  let pk = -Infinity;
  for (let k = 0; k < 6; k++) for (const s of sigByM.get(madd(m, -k)) ?? []) if (s > pk) pk = s;
  const arr = sigByM.get(m);
  return arr[arr.length - 1] <= (1 - X) * pk;
}
function trend(m) {
  const i = mcIdx.get(m);
  const w = mc.slice(i - 9, i + 1);
  return mclose.get(m) >= w.reduce((a, x) => a + mclose.get(x), 0) / 10;
}
const S_MONTHS = MAIN.filter((m) => panic(m) && deep(m) && fade(m) && trend(m));

function windows(sig, lo = 2, hi = 7) {
  const out = new Set();
  for (const s of sig) for (let k = lo; k <= hi; k++) { const w = madd(s, k); if (MAINSET.has(w)) out.add(w); }
  return out;
}
function runs(win) {
  const out = [];
  for (const m of MAIN) {
    if (!win.has(m)) continue;
    const last = out[out.length - 1];
    if (last && last[last.length - 1] === madd(m, -1)) last.push(m);
    else out.push([m]);
  }
  return out;
}
const WIN = windows(S_MONTHS);
const WIN_LATE = windows(S_MONTHS, 3, 8);

// ---------- 收益数据 ----------
const rM = new Map(); const cM = new Map();
for (const [m, r, c] of J.ro.monthly.returns) { rM.set(m, r); cM.set(m, c); }
const tier = new Map(J.ro.monthly.timeline);
const share = J.ro.equityShare;
// 纳指：月均收盘涨跌 − 0.2%/12，不计股息
const ixAcc = new Map();
for (const [d, c] of J.dv.daily.ixic) {
  const m = d.slice(0, 7);
  if (!ixAcc.has(m)) ixAcc.set(m, [0, 0]);
  const a = ixAcc.get(m); a[0] += c; a[1] += 1;
}
const ixAvg = new Map([...ixAcc].map(([m, [s, n]]) => [m, s / n]));
const nM = new Map();
for (const m of MAIN) {
  const a = ixAvg.get(m), b = ixAvg.get(madd(m, -1));
  if (a === undefined || b === undefined) throw new Error(`纳指缺月 ${m}`);
  nM.set(m, a / b - 1 - NDQ_FEE / 12);
}

const v22 = (m) => share[tier.get(madd(m, -2))];
const m13 = (m) => Math.min(1.3, 1.3 * v22(m));

// 暴露：[标普, 纳指]
function exposures(rule, win = new Set(), K = null) {
  const out = new Map();
  for (const m of MAIN) {
    const inw = win.has(m);
    let e;
    switch (rule) {
      case 'BH': e = [1, 0]; break;
      case 'V22': e = [v22(m), 0]; break;
      case 'M13': e = [m13(m), 0]; break;
      case 'C1': e = inw ? [1.3, 0] : [v22(m), 0]; break;
      case 'C2': e = inw ? [0, 1] : [v22(m), 0]; break;
      case 'K': e = [K, 0]; break;
      default: throw new Error(rule);
    }
    out.set(m, e);
  }
  return out;
}

// L-060 monthly_run 写法，第二资产换成纳指
function monthlyRun(exp, spread = SPREAD, cost = true) {
  const rets = [];
  let pe = null, pn = null;
  MAIN.forEach((m, i) => {
    const [e, s] = exp.get(m);
    const r = rM.get(m), c = cM.get(m), x = nM.get(m);
    const R = e * r + s * x + (1 - e - s) * c - Math.max(0, e + s - 1) * spread / 12;
    const k = i === 0 || !cost ? 0 : COST * (Math.abs(e - pe) + Math.abs(s - pn));
    rets.push((1 + R) * (1 - k) - 1);
    pe = (e * (1 + r)) / (1 + R);
    pn = (s * (1 + x)) / (1 + R);
  });
  return rets;
}

function stats(rets, months) {
  let nav = 1, peak = 1, mdd = 0, at = null;
  rets.forEach((R, i) => {
    nav *= 1 + R;
    if (nav >= peak) peak = nav;
    if (nav / peak - 1 < mdd) { mdd = nav / peak - 1; at = months[i]; }
  });
  const ex = rets.map((R, i) => R - cM.get(months[i]));
  const mu = ex.reduce((a, b) => a + b, 0) / ex.length;
  const sd = Math.sqrt(ex.reduce((a, v) => a + (v - mu) ** 2, 0) / (ex.length - 1));
  return { cagr: nav ** (12 / rets.length) - 1, mdd, mddTroughMonth: at, sharpe: (mu / sd) * Math.sqrt(12), months: rets.length };
}
function sub(rets, a, b) {
  const idx = [];
  MAIN.forEach((m, i) => { if (m >= a && m <= b) idx.push(i); });
  return stats(idx.map((i) => rets[i]), idx.map((i) => MAIN[i]));
}
const cagr = (rets) => stats(rets, MAIN).cagr;
const avgExp = (exp) => [...exp.values()].reduce((a, [e, s]) => a + e + s, 0) / N;

// ---------- 主计算 ----------
const EXP = {
  BH: exposures('BH'), V22: exposures('V22'), M13: exposures('M13'),
  C1: exposures('C1', WIN), C2: exposures('C2', WIN),
};
const R = Object.fromEntries(Object.entries(EXP).map(([k, e]) => [k, monthlyRun(e)]));
const ST = Object.fromEntries(Object.entries(R).map(([k, r]) => [k, stats(r, MAIN)]));
const base = ST.V22.cagr;

function placebo(rule, obs) {
  const flag = MAIN.map((m) => S_MONTHS.includes(m));
  const vals = [];
  for (let tau = 12; tau <= N - 12; tau++) {
    const shifted = MAIN.filter((_, i) => flag[(((i - tau) % N) + N) % N]);
    vals.push(cagr(monthlyRun(exposures(rule, windows(shifted)))) - base);
  }
  const ge = vals.filter((v) => v >= obs).length;
  const srt = [...vals].sort((a, b) => a - b);
  return { p: (1 + ge) / (1 + vals.length), shifts: vals.length, nullMedian: srt[Math.floor(srt.length / 2)], nullMean: vals.reduce((a, b) => a + b, 0) / vals.length };
}

const out = {
  meta: {
    spec: 'docs/research/divergent-vol-2026-11-30/SPEC.md（冻结提交 f7002525）',
    impl: 'replication/run.mjs（Node.js 独立第二实现）',
    mainWindow: ['1973-03', '2026-10', N],
    inputsSha256: Object.fromEntries(Object.values(INPUTS)),
  },
  signal: {
    signalMonths: S_MONTHS,
    nSignalMonths: S_MONTHS.length,
    windowMonths: WIN.size,
    nWindows: runs(WIN).length,
    windows: runs(WIN).map((w) => [w[0], w[w.length - 1], w.length]),
    lateWindowMonths: WIN_LATE.size,
    nLateWindows: runs(WIN_LATE).length,
  },
  monthly: {},
  G4: {},
  G5a: {},
  G6: {},
  stressC1: {},
};
for (const k of ['BH', 'V22', 'M13', 'C1', 'C2']) {
  out.monthly[k] = { cagr: ST[k].cagr, mdd: ST[k].mdd, mddTroughMonth: ST[k].mddTroughMonth, sharpe: ST[k].sharpe, avgExposure: avgExp(EXP[k]) };
}
for (const k of ['C1', 'C2']) {
  out.monthly[k].deltaVsV22 = ST[k].cagr - base;
  const h1 = sub(R[k], '1973-03', '1999-12').cagr - sub(R.V22, '1973-03', '1999-12').cagr;
  const h2 = sub(R[k], '2000-01', '2026-10').cagr - sub(R.V22, '2000-01', '2026-10').cagr;
  out.G4[k] = { h1, h2 };
  out.G5a[k] = { deltaLate: cagr(monthlyRun(exposures(k, WIN_LATE))) - base };
}
const stressC1 = cagr(monthlyRun(EXP.C1, SPREAD_STRESS));
const stressV22 = cagr(monthlyRun(EXP.V22, SPREAD_STRESS));
out.stressC1 = { c1Cagr: stressC1, v22Cagr: stressV22, delta: stressC1 - stressV22 };
for (const k of ['C1', 'C2']) out.G6[k] = placebo(k, out.monthly[k].deltaVsV22);
// Holm（两个 p）
{
  const ps = ['C1', 'C2'].map((k) => [k, out.G6[k].p]).sort((a, b) => a[1] - b[1]);
  const adj1 = Math.min(1, 2 * ps[0][1]);
  const adj2 = Math.min(1, Math.max(adj1, ps[1][1]));
  out.G6.holm = { [ps[0][0]]: adj1, [ps[1][0]]: adj2 };
}
// 复现核对（RETURN-OBJECTIVE：M13 无成本 11.64% / −25.94%，BH 无成本 11.09% / −48.95%）
out.replicationCheck = {
  M13_noCost: (({ cagr, mdd }) => ({ cagr, mdd }))(stats(monthlyRun(EXP.M13, SPREAD, false), MAIN)),
  BH_noCost: (({ cagr, mdd }) => ({ cagr, mdd }))(stats(monthlyRun(EXP.BH, SPREAD, false), MAIN)),
};

writeFileSync(resolve(HERE, 'results.json'), JSON.stringify(out, null, 2) + '\n');

// ---------- 终端汇总 ----------
const pc = (v, d = 2) => `${(v * 100).toFixed(d)}%`;
const pp = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}pp`;
console.log(`主信号 S：信号月 ${S_MONTHS.length}，独立窗口 ${out.signal.nWindows}，窗口月 ${WIN.size}`);
for (const w of out.signal.windows) console.log(`  ${w[0]} 至 ${w[1]}（${w[2]} 个月）`);
console.log(`  晚一个月窗口：${out.signal.nLateWindows} 段，${WIN_LATE.size} 个月`);
console.log('\n规则    年化      最大回撤   夏普   平均暴露  对 v2.2');
for (const k of ['BH', 'V22', 'M13', 'C1', 'C2']) {
  const s = out.monthly[k];
  console.log(`${k.padEnd(6)} ${pc(s.cagr).padStart(7)}  ${pc(s.mdd).padStart(8)}  ${s.sharpe.toFixed(3)}  ${s.avgExposure.toFixed(4)}   ${pp(s.cagr - base)}`);
}
for (const k of ['C1', 'C2']) {
  console.log(`\n${k}: G4 h1 ${pp(out.G4[k].h1)}  h2 ${pp(out.G4[k].h2)} | G5(a) ${pp(out.G5a[k].deltaLate)} | G6 p ${out.G6[k].p.toFixed(4)}（${out.G6[k].shifts} 次，中位数 ${pp(out.G6[k].nullMedian)}，Holm ${out.G6.holm[k].toFixed(4)}）`);
}
console.log(`\nC1 借款 RF+3%：${pc(stressC1)}，对 v2.2 ${pp(out.stressC1.delta)}`);
console.log(`复现核对：M13 无成本 ${pc(out.replicationCheck.M13_noCost.cagr)} / ${pc(out.replicationCheck.M13_noCost.mdd)}；BH 无成本 ${pc(out.replicationCheck.BH_noCost.cagr)} / ${pc(out.replicationCheck.BH_noCost.mdd)}`);
