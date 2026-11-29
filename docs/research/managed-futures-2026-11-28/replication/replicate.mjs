// L-055 independent second implementation (Node.js, no dependencies).
// Written from PREREG.md v2 (commit 7e19d8e2) only; see NOTES.md for readings.
// Usage: node replicate.mjs [repoRoot]   -> writes results.json next to this file.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSheet, serialToYm } from './xlsx-lite.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(process.argv[2] || join(HERE, '../../../..'));
const P = (p) => join(ROOT, p);

// ---------------------------------------------------------------- inputs
const FILES = {
  tsmom: ['data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx', '33470930e2269c0d97be4732ec2d9c27ddbc69ac8133b059a263e27400263eeb'],
  orig: ['data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Original-Paper-Data.xlsx', '91bdbae6366ccb0693581b690236dc14862562a98ee83052c4f440f8b6ae0db8'],
  century: ['data-raw/managed-futures/raw/aqr-Century-of-Factor-Premia-Monthly.xlsx', '0bf8ba978e64964282ead98a6a25691218d4517d07c98c89e2716706f6f0a127'],
  ff: ['docs/research/trend-1871-2026-11-26/inputs/ff-factors.json', '018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8'],
  tiers: ['docs/research/robustness-2026-11-25/inputs.json', '701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41'],
  holdout: ['docs/research/multi-asset-2026-11-25/holdout-tiers.json', 'c7625f13fac5e08db1cd865eae496bef00c42ff27c61fa1e6c5fb06bfe3c14c8'],
};
const YAHOO = {
  AQMIX: ['8be589aee984d748f7a1f377ef8d1b6aec1f1fd4f22f2c0230dde22f866979a3', '2010-02'],
  ASFYX: ['915af141c8b5be2c5aaded03c984d62bb1a467d685a49e0ce0b96672d2fc0303', '2010-09'],
  WTMF: ['ba69e7b1577ded33431b7312872321812ee486354598b7d94f491c43ca0239e1', '2011-02'],
  RYMFX: ['105b15ac9fbfce89f6593c10d1a699b0b2d3827593bd26e37c134ac6b7c5ca53', '2007-03'],
  DBMF: ['0ba573751fec3d7413e4f7907a76d55ce574ac06851aa0027157350b0cfbeefa', '2019-06'],
  KMLM: ['e006e5cbf3f6bba6934338541c656e76eff0dd6f9ff00f8392942f83fb58b2cb', '2021-01'],
  CTA: ['25ca7b163cf19405b6936758c7dcc1e202c298dee54ba4195e448be8265e54ff', '2022-04'],
  FMF: ['a6a13e069bd4113ef1526518189589c360e6197eb586d1a6f655c50b4bb68248', '2013-09'],
  PQTIX: ['e3bc6fe588b2eee295de0f8cbcb0faa7f1ee6ed32b337e8d482c1ee81eed8544', '2014-02'],
};
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
function fail(msg) { throw new Error(`ASSERTION FAILED (write CLARIFY): ${msg}`); }
const shaReport = {};
for (const [k, [f, h]] of Object.entries(FILES)) {
  const got = sha(P(f));
  if (got !== h) fail(`sha256 ${f} ${got} != ${h}`);
  shaReport[f] = got;
}
for (const [t, [h]] of Object.entries(YAHOO)) {
  const f = `data-raw/managed-futures/raw/yahoo-${t}-1d.json`;
  const got = sha(P(f));
  if (got !== h) fail(`sha256 ${f}`);
  shaReport[f] = got;
}

// ---------------------------------------------------------------- month helpers
const ymToN = (ym) => +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1);
const nToYm = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
const addM = (ym, k) => nToYm(ymToN(ym) + k);
const range = (a, b) => { const o = []; for (let n = ymToN(a); n <= ymToN(b); n++) o.push(nToYm(n)); return o; };

// ---------------------------------------------------------------- Ken French
const ff = JSON.parse(readFileSync(P(FILES.ff[0]), 'utf8'));
const RM = new Map(); const RF = new Map();
for (const [m, mkt, rf] of ff.rows) { RM.set(m, (mkt + rf) / 100); RF.set(m, rf / 100); }

// ---------------------------------------------------------------- tiers
const WT = { offense: 1.0, 'lean-offense': 0.85, neutral: 0.70, 'lean-defense': 0.50, defense: 0.30 };
const tierW = new Map();
for (const r of JSON.parse(readFileSync(P(FILES.tiers[0]), 'utf8')).realtime) {
  if (!(r.pageFinal in WT)) fail(`unknown tier ${r.pageFinal}`);
  tierW.set(r.d, WT[r.pageFinal]);
}
const holdW = new Map();
for (const [m, t] of JSON.parse(readFileSync(P(FILES.holdout[0]), 'utf8')).tiers) {
  if (!(t in WT)) fail(`unknown holdout tier ${t}`);
  holdW.set(m, WT[t]);
}

// ---------------------------------------------------------------- AQR TSMOM
const COLS = ['TSMOM', 'TSMOM^CM', 'TSMOM^EQ', 'TSMOM^FI', 'TSMOM^FX'];
function readTsmom(file, sheet, hdrRow) {
  const rows = readSheet(file, sheet);
  const hdr = rows.get(hdrRow);
  const idx = {};
  for (const [c, v] of hdr) if (typeof v === 'string' && COLS.includes(v.trim())) idx[v.trim()] = c;
  for (const c of COLS) if (idx[c] === undefined) fail(`${file} missing column ${c}`);
  const out = Object.fromEntries(COLS.map((c) => [c, new Map()]));
  const months = [];
  for (let r = hdrRow + 1; ; r++) {
    const row = rows.get(r);
    if (!row || typeof row.get(0) !== 'number') break;
    const ym = serialToYm(row.get(0));
    months.push(ym);
    for (const c of COLS) out[c].set(ym, row.get(idx[c]));
  }
  return { months, cols: out };
}
const TS = readTsmom(P(FILES.tsmom[0]), 'TSMOM Factors', 18);
{
  const exp = range('1985-01', '2026-05');
  if (TS.months.length !== 497) fail(`TSMOM months ${TS.months.length}`);
  if (TS.months.join() !== exp.join()) fail('TSMOM months not continuous 1985-01..2026-05');
  for (const c of COLS) for (const m of exp) {
    const v = TS.cols[c].get(m);
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(`TSMOM ${c} ${m} empty`);
    if (Math.abs(v) >= 0.5) fail(`TSMOM ${c} ${m} unit`);
  }
}
const ORIG = readTsmom(P(FILES.orig[0]), 'TSMOM factors', 11);

// ---------------------------------------------------------------- Century of Factor Premia
const CENT_COLS = ['Equity indices Market', 'Fixed income Market', 'Commodities Market'];
const CENT = CENT_COLS.map(() => new Map());
{
  const rows = readSheet(P(FILES.century[0]), 'Century of Factor Premia');
  const hdr = rows.get(19);
  [41, 42, 43].forEach((c, i) => { if ((hdr.get(c) || '').trim() !== CENT_COLS[i]) fail(`century col ${c} = ${hdr.get(c)}`); });
  for (let r = 20; ; r++) {
    const row = rows.get(r);
    if (!row) break;
    const a = row.get(0);
    if (typeof a !== 'string' || !/^\d\d\/\d\d\/\d{4}$/.test(a)) break;
    const ym = `${a.slice(6, 10)}-${a.slice(0, 2)}`;
    [41, 42, 43].forEach((c, i) => { const v = row.get(c); if (typeof v === 'number') CENT[i].set(ym, v); });
  }
  for (const m of range('1926-07', '1972-12')) for (let i = 0; i < 3; i++) {
    const v = CENT[i].get(m);
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(`century ${CENT_COLS[i]} ${m} empty`);
    if (Math.abs(v) >= 0.5) fail(`century ${CENT_COLS[i]} ${m} unit`);
  }
}

// ---------------------------------------------------------------- statistics
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
function sd(a) { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }
function corr(a, b) {
  const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return sab / Math.sqrt(saa * sbb);
}
function cagr(R) { let lg = 0; for (const r of R) lg += Math.log1p(r); return Math.exp(lg * 12 / R.length) - 1; }
function mdd(R, months) {
  let nav = 1, peak = 1, peakM = addM(months[0], -1) + '(start)', worst = 0, wp = null, wt = null;
  for (let i = 0; i < R.length; i++) {
    nav *= 1 + R[i];
    if (nav > peak) { peak = nav; peakM = months[i]; }
    const dd = nav / peak - 1;
    if (dd < worst) { worst = dd; wp = peakM; wt = months[i]; }
  }
  return { mdd: worst, peak: wp, trough: wt };
}
const vol = (R) => sd(R) * Math.sqrt(12);
function sharpe(R, months) { const ex = R.map((r, i) => r - RF.get(months[i])); return mean(ex) / sd(ex) * Math.sqrt(12); }
function stats(R, months) { const d = mdd(R, months); return { cagr: cagr(R), mdd: d.mdd, mddPeak: d.peak, mddTrough: d.trough, vol: vol(R), sharpe: sharpe(R, months), months: R.length }; }

// erfc to ~double precision: power series for |x|<2, Lentz continued fraction otherwise
function erfc(x) {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2) {
    let term = x, sum = x, n = 0;
    while (Math.abs(term) > 1e-18 * Math.abs(sum)) { n++; term *= -x * x / n; sum += term / (2 * n + 1); if (n > 500) break; }
    return 1 - 2 / Math.sqrt(Math.PI) * sum;
  }
  // erfc(x) = exp(-x^2)/sqrt(pi) * 1/(x + (1/2)/(x + 1/(x + (3/2)/(x + ...))))
  const tiny = 1e-300; let f = x, C = x, D = 0;
  for (let n = 1; n < 500; n++) {
    const a = n / 2;
    D = x + a * D; if (Math.abs(D) < tiny) D = tiny; D = 1 / D;
    C = x + a / C; if (Math.abs(C) < tiny) C = tiny;
    const delta = C * D; f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / f;
}
const upperTail = (z) => 0.5 * erfc(z / Math.SQRT2); // 1 - Phi(z)

// Newey-West (Bartlett, L = 3) on D = Ra - Rb, one-sided p for mean > 0
function neweyWest(Ra, Rb) {
  const D = Ra.map((r, i) => r - Rb[i]); const T = D.length; const Dbar = mean(D);
  const e = D.map((d) => d - Dbar);
  const gamma = (L) => { let s = 0; for (let t = L; t < T; t++) s += e[t] * e[t - L]; return s / T; };
  let V = gamma(0); for (let L = 1; L <= 3; L++) V += 2 * (1 - L / 4) * gamma(L);
  const se = Math.sqrt(V / T); const t = Dbar / se;
  return { meanDiffMonthly: Dbar, se, t, p: upperTail(t), T };
}

// ---------------------------------------------------------------- satellite (5.1)
// k(t-1) = min(cap, target / sigma(t-1)); sigma from factor months <= t-1 (from series start),
// >= 24 months, expanding < 60, rolling 60 thereafter; ddof 1; * sqrt(12).
function scaleSeries(fac, facMonths, { target = 0.10, cap = 3, minN = 24, win = 60 } = {}) {
  const k = new Map();
  for (let i = 0; i <= facMonths.length; i++) {
    // i = number of months available up to (and including) month facMonths[i-1]
    if (i < minN) continue;
    const lo = Math.max(0, i - win);
    const xs = facMonths.slice(lo, i).map((m) => fac.get(m));
    const s = sd(xs) * Math.sqrt(12);
    const t = addM(facMonths[i - 1], 1); // applies to the next return month
    k.set(t, Math.min(cap, target / s));
  }
  return k;
}
function satellite(fac, facMonths, phi, { scale = true } = {}) {
  const k = scale ? scaleSeries(fac, facMonths) : null;
  const out = new Map();
  for (const m of facMonths) {
    const kk = scale ? k.get(m) : 1;
    if (kk === undefined) continue;
    out.set(m, RF.get(m) + kk * fac.get(m) - phi / 12);
  }
  return { r: out, k };
}

// ---------------------------------------------------------------- portfolios (5.2)
// wfn(t) -> { eq, s }; sat: Map month -> satellite return
function portfolio(months, wfn, sat, { spread = 0.015, cost = 0, costS = true } = {}) {
  const R = []; let prev = null;
  for (const t of months) {
    const { eq, s } = wfn(t);
    const c = 1 - eq - s;
    const rf = RF.get(t);
    const rc = c >= 0 ? rf : rf + spread / 12;
    let rs = 0;
    if (s !== 0) { rs = sat.get(t); if (rs === undefined) fail(`no satellite return ${t}`); }
    let r = eq * RM.get(t) + s * rs + c * rc;
    if (cost && prev) r -= cost * (Math.abs(eq - prev.eq) + (costS ? Math.abs(s - prev.s) : 0));
    prev = { eq, s };
    R.push(r);
  }
  return R;
}
const lagW = (lag) => (t) => { const w = tierW.get(addM(t, -lag)); if (w === undefined) fail(`no tier for ${addM(t, -lag)}`); return w; };
const m13Eq = (w) => Math.min(1.3, 1.3 * w);
const RULES = {
  M13: (w) => ({ eq: m13Eq(w), s: 0 }),
  C1: (w, sMax = 0.15) => { const eq = m13Eq(w); return { eq, s: Math.min(sMax, 1.3 - eq) }; },
  C2: (w) => ({ eq: Math.min(m13Eq(w), 1.15), s: 0.15 }),
  E1: (w) => ({ eq: w, s: Math.min(0.15, 1 - w) }),
  B0: (w) => ({ eq: w, s: 0 }),
  H: () => ({ eq: 1, s: 0 }),
  Eplus: (w) => ({ eq: Math.min(1.3, 1.3 * w + 0.15), s: 0 }),
};
const mk = (rule, lag = 1, ...extra) => (t) => RULES[rule](lagW(lag)(t), ...extra);

// ---------------------------------------------------------------- windows and satellites
const FULL = range('1987-01', '2026-05');
const SUB1 = range('1987-01', '2009-12');
const SUB2 = range('2010-01', '2026-05');
if (FULL.length !== 473 || SUB1.length !== 276 || SUB2.length !== 197) fail('window lengths');
const SAT15 = satellite(TS.cols.TSMOM, TS.months, 0.015);
const SAT30 = satellite(TS.cols.TSMOM, TS.months, 0.030);
if (!SAT15.k.has('1987-01') || SAT15.k.has('1986-12')) fail('first k must apply to 1987-01');

const sliceR = (R, months, sub) => { const s = months.indexOf(sub[0]); return R.slice(s, s + sub.length); };

// ---------------------------------------------------------------- gate evaluation (generic for C1 / C2 / E1)
function yearlyD3(Ra, Rb, months) {
  const inc = new Map();
  months.forEach((m, i) => { const y = m.slice(0, 4); inc.set(y, (inc.get(y) || 0) + Math.log1p(Ra[i]) - Math.log1p(Rb[i])); });
  const sorted = [...inc.entries()].sort((a, b) => b[1] - a[1]);
  const top2 = sorted.slice(0, 2).map(([y]) => y);
  const keep = months.map((m, i) => (top2.includes(m.slice(0, 4)) ? -1 : i)).filter((i) => i >= 0);
  const a = keep.map((i) => Ra[i]), b = keep.map((i) => Rb[i]);
  return { top2Years: top2.map((y) => ({ year: y, logIncrement: inc.get(y) })), monthsRemaining: keep.length, cagrCand: cagr(a), cagrBase: cagr(b), deltaCagr: cagr(a) - cagr(b) };
}

// proxy 1929-07..1972-12 (6.1)
const VETO = range('1929-07', '1972-12');
if (VETO.length !== 522) fail('veto window length');
const proxyQ = (() => {
  const xMonths = range('1926-07', '1972-12');
  const q = new Map(); const detail = [];
  for (const t of range('1927-07', '1972-12')) {
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      const x = CENT[i];
      let prod = 1; for (let j = 1; j <= 12; j++) prod *= 1 + x.get(addM(t, -j));
      const g = prod - 1; const sgn = g > 0 ? 1 : g < 0 ? -1 : 0;
      const hist = xMonths.filter((m) => ymToN(m) <= ymToN(t) - 1);
      if (hist.length < 12) fail(`proxy sigma ${t}`);
      const sig = sd(hist.slice(-36).map((m) => x.get(m))) * Math.sqrt(12);
      sum += sgn * (0.10 / sig) * x.get(t);
    }
    q.set(t, sum / 3);
  }
  return q;
})();
const PROXY_SAT = satellite(proxyQ, range('1927-07', '1972-12'), 0.015);
if (!PROXY_SAT.k.has('1929-07') || PROXY_SAT.k.has('1929-06')) fail('proxy first k must be 1929-07');
const proxyEqM13 = (t) => (ymToN(t) < ymToN('1959-10') ? 0.91 : m13Eq(holdW.get(addM(t, -1))));
const proxyEqB0 = (t) => (ymToN(t) < ymToN('1959-10') ? 0.70 : holdW.get(addM(t, -1)));
for (const t of VETO) if (ymToN(t) >= ymToN('1959-10') && holdW.get(addM(t, -1)) === undefined) fail(`holdout ${t}`);
const PROXY = {
  M13: (t) => ({ eq: proxyEqM13(t), s: 0 }),
  C1: (t) => { const eq = proxyEqM13(t); return { eq, s: Math.min(0.15, 1.3 - eq) }; },
  C2: (t) => ({ eq: Math.min(proxyEqM13(t), 1.15), s: 0.15 }),
  B0: (t) => ({ eq: proxyEqB0(t), s: 0 }),
  E1: (t) => { const eq = proxyEqB0(t); return { eq, s: Math.min(0.15, 1 - eq) }; },
  H: () => ({ eq: 1, s: 0 }),
};

function evaluate(cand, base) {
  const R = (rule, months, sat = SAT15.r, lag = 1, o = {}) => portfolio(months, mk(rule, lag), sat, o);
  const Rc = R(cand, FULL), Rb = R(base, FULL), Rh = R('H', FULL);
  const sc = stats(Rc, FULL), sb = stats(Rb, FULL), sh = stats(Rh, FULL);
  const nw = neweyWest(Rc, Rb);
  const dC = sc.cagr - sb.cagr;
  const G1 = sc.cagr > sh.cagr && sc.mdd > sh.mdd;
  const G2parts = { deltaGe030: dC >= 0.003, pLe005: nw.p <= 0.05, mddWithin1pp: sc.mdd >= sb.mdd - 0.01 };
  const G2 = Object.values(G2parts).every(Boolean);
  const subs = {};
  let G3 = true; let G3zero = true;
  for (const [name, sub] of [['1987-2009', SUB1], ['2010-2026', SUB2]]) {
    const a = sliceR(Rc, FULL, sub), b = sliceR(Rb, FULL, sub), h = sliceR(Rh, FULL, sub);
    const sa = stats(a, sub), sbb = stats(b, sub), shh = stats(h, sub);
    const d = sa.cagr - sbb.cagr; const ddiff = sa.mdd - sbb.mdd;
    const ok = d > 0 && sa.mdd >= sbb.mdd - 0.01;
    G3 = G3 && ok; G3zero = G3zero && d > 0 && sa.mdd >= sbb.mdd;
    subs[name] = { cand: sa, base: sbb, H: shh, deltaCagr: d, mddDiff: ddiff, nw: neweyWest(a, b), condition: ok, beatsMarketBothWays: { cand: sa.cagr > shh.cagr && sa.mdd > shh.mdd, base: sbb.cagr > shh.cagr && sbb.mdd > shh.mdd } };
  }
  // G4 stress fee 3%
  const Rc3 = R(cand, FULL, SAT30.r); const sc3 = stats(Rc3, FULL);
  const g4G1 = sc3.cagr > sh.cagr && sc3.mdd > sh.mdd; const d4 = sc3.cagr - sb.cagr;
  const G4 = g4G1 && d4 > 0;
  // D1 one month late (t-2 for candidate and base)
  const RcL = R(cand, FULL, SAT15.r, 2), RbL = R(base, FULL, SAT15.r, 2);
  const scL = stats(RcL, FULL), sbL = stats(RbL, FULL);
  const dL = scL.cagr - sbL.cagr; const d1G1 = scL.cagr > sh.cagr && scL.mdd > sh.mdd;
  const D1 = dL <= 0 || !d1G1;
  // D2 proxy veto
  const Pc = portfolio(VETO, PROXY[cand], PROXY_SAT.r), Pb = portfolio(VETO, PROXY[base], PROXY_SAT.r), Ph = portfolio(VETO, PROXY.H, PROXY_SAT.r);
  const pc = stats(Pc, VETO), pb = stats(Pb, VETO), ph = stats(Ph, VETO);
  const dP = pc.cagr - pb.cagr; const mP = pc.mdd - pb.mdd;
  const D2 = dP < -0.0025 || mP <= -0.01;
  // D3 concentration
  const d3 = yearlyD3(Rc, Rb, FULL); const D3 = d3.deltaCagr <= 0;
  const gates = { G1, G2, G3, G4 }; const downgrades = { D1, D2, D3 };
  const grade = gradeOf(gates, downgrades, dC);
  // zero tolerance (report): G2 with MDD(C1) >= MDD(base)
  const G2zero = G2parts.deltaGe030 && G2parts.pLe005 && sc.mdd >= sb.mdd;
  const gradeZeroG2 = gradeOf({ ...gates, G2: G2zero }, downgrades, dC);
  const gradeZeroG2G3 = gradeOf({ ...gates, G2: G2zero, G3: G3zero }, downgrades, dC);
  return {
    full: { cand: sc, base: sb, H: sh, deltaCagr: dC, mddDiff: sc.mdd - sb.mdd, nw },
    subperiods: subs,
    G1: { pass: G1, cagrCand: sc.cagr, cagrH: sh.cagr, mddCand: sc.mdd, mddH: sh.mdd },
    G2: { pass: G2, ...G2parts, deltaCagr: dC, t: nw.t, p: nw.p, mddCand: sc.mdd, mddBase: sb.mdd, mddDiff: sc.mdd - sb.mdd },
    G3: { pass: G3 },
    G4: { pass: G4, fee: 0.03, cand3: sc3, deltaCagr: d4, G1holds: g4G1 },
    D1: { triggered: D1, candLate: scL, baseLate: sbL, deltaCagr: dL, G1holds: d1G1 },
    D2: { triggered: D2, cand: pc, base: pb, H: ph, deltaCagr: dP, mddDiff: mP, nw: neweyWest(Pc, Pb) },
    D3: { triggered: D3, ...d3 },
    grade,
    zeroTolerance: { mddNotDeeper: sc.mdd >= sb.mdd, mddDiff: sc.mdd - sb.mdd, G2zero, gradeZeroToleranceG2: gradeZeroG2, gradeZeroToleranceG2andG3: gradeZeroG2G3, G3zero },
  };
}
function gradeOf(g, d, dC) {
  const anyD = d.D1 || d.D2 || d.D3;
  if (g.G1 && g.G2 && g.G3 && g.G4 && !anyD) return '通过（历史）';
  if (g.G2) return '部分成立';
  if (dC <= 0) return '不起作用';
  return '未证实';
}

const C1 = evaluate('C1', 'M13');
const C2 = evaluate('C2', 'M13');
const E1 = evaluate('E1', 'B0');

// ---------------------------------------------------------------- comparisons E+ and M_sigma (report)
const Rc1 = portfolio(FULL, mk('C1'), SAT15.r);
const Rm13 = portfolio(FULL, mk('M13'), SAT15.r);
const RB0 = portfolio(FULL, mk('B0'), SAT15.r);
const Rep = portfolio(FULL, mk('Eplus'), SAT15.r);
const targetVol = vol(Rc1);
const msig = (c) => portfolio(FULL, (t) => ({ eq: Math.min(1.3, c * lagW(1)(t)), s: 0 }), SAT15.r);
let lo = 0, hi = 4.34, cSig = NaN, it = 0;
{
  let fl = vol(msig(lo)) - targetVol, fh = vol(msig(hi)) - targetVol;
  if (fl * fh > 0) fail('M_sigma bisection bracket');
  while (it++ < 500) {
    const mid = (lo + hi) / 2; const fm = vol(msig(mid)) - targetVol;
    cSig = mid;
    if (Math.abs(fm) < 1e-10) break;
    if ((fm < 0) === (fl < 0)) { lo = mid; fl = fm; } else { hi = mid; fh = fm; }
  }
}
const Rms = msig(cSig);
const cmp = {};
for (const [name, sub] of [['full', FULL], ['1987-2009', SUB1], ['2010-2026', SUB2]]) {
  const g = (R) => stats(sliceR(R, FULL, sub), sub);
  const c1 = g(Rc1), ep = g(Rep), ms = g(Rms);
  cmp[name] = { C1: c1, Eplus: ep, Msigma: ms, C1minusEplus: c1.cagr - ep.cagr, C1minusMsigma: c1.cagr - ms.cagr };
}

// ---------------------------------------------------------------- crisis metrics (report 4)
const EPIS = [['1987-08', '1987-11'], ['1990-05', '1990-10'], ['1998-06', '1998-08'], ['2000-08', '2002-09'], ['2007-10', '2009-02'], ['2020-01', '2020-03'], ['2021-12', '2022-09']];
const BIG = ['1987-08', '2000-08', '2007-10', '2020-01', '2021-12'];
function crisis(Ra, Rb) {
  const idx = (m) => FULL.indexOf(m);
  const per = EPIS.map(([p, tr]) => {
    const ms = range(addM(p, 1), tr); let la = 0, lb = 0;
    for (const m of ms) { la += Math.log1p(Ra[idx(m)]); lb += Math.log1p(Rb[idx(m)]); }
    const post = range(addM(tr, 1), addM(tr, 6)); let pa = 1, pb = 1;
    for (const m of post) { pa *= 1 + Ra[idx(m)]; pb *= 1 + Rb[idx(m)]; }
    return { peak: p, trough: tr, logCand: la, logBase: lb, candWins: la > lb, post6CumCand: pa - 1, post6CumBase: pb - 1, post6Diff: (pa - 1) - (pb - 1) };
  });
  const L = (list) => list.reduce((s, e) => s + e.logCand, 0) / list.reduce((s, e) => s + e.logBase, 0);
  const loo = per.map((_, i) => L(per.filter((__, j) => j !== i)));
  const big = per.filter((e) => BIG.includes(e.peak));
  return { episodes: per, L7: L(per), wins7: per.filter((e) => e.candWins).length, L5: L(big), wins5: big.filter((e) => e.candWins).length, leaveOneOutL: { min: Math.min(...loo), max: Math.max(...loo) }, post6DiffSum: per.reduce((s, e) => s + e.post6Diff, 0) };
}
const crisisC1 = crisis(Rc1, Rm13);

// ---------------------------------------------------------------- sensitivities (report 5)
function variant(candFn, baseFn, candSat, opt = {}, optBase = opt) {
  const a = portfolio(FULL, candFn, candSat, opt), b = portfolio(FULL, baseFn, candSat, optBase);
  const sa = stats(a, FULL), sb = stats(b, FULL); const nw = neweyWest(a, b);
  const s1 = sliceR(a, FULL, SUB1), b1 = sliceR(b, FULL, SUB1), s2 = sliceR(a, FULL, SUB2), b2 = sliceR(b, FULL, SUB2);
  return { cagrCand: sa.cagr, cagrBase: sb.cagr, deltaCagr: sa.cagr - sb.cagr, t: nw.t, p: nw.p, mddCand: sa.mdd, mddBase: sb.mdd, mddDiff: sa.mdd - sb.mdd, sharpeCand: sa.sharpe, volCand: sa.vol, delta1987_2009: cagr(s1) - cagr(b1), delta2010_2026: cagr(s2) - cagr(b2) };
}
// HOP 2/20 with high-water mark on excess index E (starts at 1 before 1987-01)
const hopSat = (() => {
  const out = new Map(); let E = 1, hwm = 1;
  for (const t of FULL) {
    const g = SAT15.k.get(t) * TS.cols.TSMOM.get(t);
    const prev = E;
    let Em = prev * (1 + g - 0.02 / 12);
    if (Em > hwm) { Em -= 0.2 * (Em - hwm); hwm = Em; }
    E = Em;
    out.set(t, RF.get(t) + E / prev - 1);
  }
  return out;
})();
const sens = {
  borrowSpread3pct: variant(mk('C1'), mk('M13'), SAT15.r, { spread: 0.03 }),
  turnoverCost10bp: variant(mk('C1'), mk('M13'), SAT15.r, { cost: 0.001 }, { cost: 0.001 }),
  satellite10pct: variant(mk('C1', 1, 0.10), mk('M13'), SAT15.r),
  satellite20pct: variant(mk('C1', 1, 0.20), mk('M13'), SAT15.r),
  hop2and20: variant(mk('C1'), mk('M13'), hopSat),
  noVolScaling: variant(mk('C1'), mk('M13'), satellite(TS.cols.TSMOM, TS.months, 0.015, { scale: false }).r),
};
for (const c of ['TSMOM^CM', 'TSMOM^EQ', 'TSMOM^FI', 'TSMOM^FX']) sens[`subfactor_${c}`] = variant(mk('C1'), mk('M13'), satellite(TS.cols[c], TS.months, 0.015).r);
sens.fee3pct = variant(mk('C1'), mk('M13'), SAT30.r);
sens.oneMonthLate = variant(mk('C1', 2), mk('M13', 2), SAT15.r);

// satellite-only descriptives (summary statistics only)
const satDesc = (() => {
  const xs = FULL.map((m) => SAT15.r.get(m)); const ks = FULL.map((m) => SAT15.k.get(m));
  const gross = FULL.map((m) => SAT15.k.get(m) * TS.cols.TSMOM.get(m));
  return { cagrNet15: cagr(xs), volNet15: vol(xs), sharpeNet15: sharpe(xs, FULL), kMean: mean(ks), kMin: Math.min(...ks), kMax: Math.max(...ks), kFirst: SAT15.k.get('1987-01'), grossScaledExcessAnnVol: vol(gross), corrWithMarketExcess: corr(xs.map((x, i) => x - RF.get(FULL[i])), FULL.map((m) => RM.get(m) - RF.get(m))),
    // added after the crosscheck to explain a report-only definitional difference (main uses raw returns)
    corrWithMarketRaw: corr(xs, FULL.map((m) => RM.get(m))) };
})();

// ---------------------------------------------------------------- version check (report 6)
const versionCheck = {};
{
  const ov = range('1985-01', '2009-12').filter((m) => ORIG.cols.TSMOM.has(m));
  for (const c of COLS) {
    const a = ov.map((m) => TS.cols[c].get(m)), b = ov.map((m) => ORIG.cols[c].get(m));
    versionCheck[c] = { months: ov.length, corr: corr(a, b), meanAbsDiff: mean(a.map((x, i) => Math.abs(x - b[i]))) };
  }
}

// ---------------------------------------------------------------- ETF / mutual funds (report 7)
function monthlyAdj(ticker) {
  const j = JSON.parse(readFileSync(P(`data-raw/managed-futures/raw/yahoo-${ticker}-1d.json`), 'utf8'));
  const res = j.chart.result[0]; const adj = res.indicators.adjclose[0].adjclose;
  const last = new Map();
  res.timestamp.forEach((ts, i) => {
    if (adj[i] == null) return;
    const d = new Date((ts + (res.meta.gmtoffset || 0)) * 1000);
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    last.set(ym, adj[i]); // timestamps ascending -> last write = last trading day
  });
  return last;
}
const ETF_END = '2026-09';
const etf = {};
const etfRet = {};
for (const [t, [, start]] of Object.entries(YAHOO)) {
  const px = monthlyAdj(t); const r = new Map();
  for (const m of range(start, ETF_END)) {
    const a = px.get(m), b = px.get(addM(m, -1));
    if (a == null || b == null) fail(`${t} missing month-end price ${m}`);
    r.set(m, a / b - 1);
  }
  etfRet[t] = r;
}
function etfEval(t, start) {
  const ms = range(start, ETF_END);
  const a = portfolio(ms, mk('C1'), etfRet[t]), b = portfolio(ms, mk('M13'), etfRet[t]);
  const sa = stats(a, ms), sb = stats(b, ms); const nw = neweyWest(a, b);
  const ov = ms.filter((m) => ymToN(m) <= ymToN('2026-05'));
  const prodOnly = stats(ms.map((m) => etfRet[t].get(m)), ms);
  return { window: [start, ETF_END], months: ms.length, cagrC1: sa.cagr, cagrM13: sb.cagr, deltaCagr: sa.cagr - sb.cagr, t: nw.t, p: nw.p, mddC1: sa.mdd, mddM13: sb.mdd, mddDiff: sa.mdd - sb.mdd, productCagr: prodOnly.cagr, productVol: prodOnly.vol, corrWithAqrSatellite: corr(ov.map((m) => etfRet[t].get(m)), ov.map((m) => SAT15.r.get(m))), corrMonths: ov.length };
}
for (const [t, [, start]] of Object.entries(YAHOO)) etf[t] = etfEval(t, start);
const etfCommon = {};
for (const t of ['AQMIX', 'ASFYX', 'WTMF', 'RYMFX']) etfCommon[t] = etfEval(t, '2011-02');

// ---------------------------------------------------------------- benchmarks vs PREREG section 2 table
const bench = {};
for (const [name, ms] of [['1987-2026', FULL], ['1987-2009', SUB1], ['2010-2026', SUB2]]) {
  bench[name] = Object.fromEntries(['B0', 'M13', 'H'].map((r) => [r, stats(sliceR({ B0: RB0, M13: Rm13, H: portfolio(FULL, mk('H'), SAT15.r) }[r], FULL, ms), ms)]));
}
bench.late = Object.fromEntries(['B0', 'M13'].map((r) => [r, stats(portfolio(FULL, mk(r, 2), SAT15.r), FULL)]));
bench.veto = Object.fromEntries(['B0', 'M13', 'H'].map((r) => [r, stats(portfolio(VETO, PROXY[r], PROXY_SAT.r), VETO)]));

// ---------------------------------------------------------------- output (summary statistics only; AQR terms)
const results = {
  study: 'L-055 managed futures satellite on M13 — independent replication (Node.js)',
  prereg: 'docs/research/managed-futures-2026-11-28/PREREG.md v2 (frozen at 7e19d8e2)',
  generatedAt: new Date().toISOString(),
  dataCredit: 'Data: AQR Capital Management, LLC.',
  inputsSha256: shaReport,
  windows: { full: [FULL[0], FULL.at(-1), FULL.length], sub1: [SUB1[0], SUB1.at(-1), SUB1.length], sub2: [SUB2[0], SUB2.at(-1), SUB2.length], veto: [VETO[0], VETO.at(-1), VETO.length] },
  headline: {
    C1: C1.full.cand, M13: C1.full.base, H: C1.full.H,
    deltaCagr_C1_M13: C1.full.deltaCagr, nwT: C1.full.nw.t, nwP: C1.full.nw.p,
    gates: { G1: C1.G1.pass, G2: C1.G2.pass, G3: C1.G3.pass, G4: C1.G4.pass },
    downgrades: { D1: C1.D1.triggered, D2: C1.D2.triggered, D3: C1.D3.triggered },
    grade: C1.grade,
    pageLabel: C1.grade === '通过（历史）' ? '通过（历史）' : '不通过',
  },
  C1, reportOnly: { C2, E1, comparisons: { McSigma_c: cSig, targetVol, ...cmp }, crisisC1, sensitivities: sens, satelliteDescriptives: satDesc, versionCheck, etf, etfCommonWindow2011_02: etfCommon },
  benchmarksCheck: bench,
  proxyDescriptives: { firstK: PROXY_SAT.k.get('1929-07'), satCagr: cagr(VETO.map((m) => PROXY_SAT.r.get(m))), satVol: vol(VETO.map((m) => PROXY_SAT.r.get(m))) },
};
writeFileSync(join(HERE, 'results.json'), JSON.stringify(results, null, 2) + '\n');
const pct = (x) => (x * 100).toFixed(4) + '%';
console.log('C1', pct(C1.full.cand.cagr), pct(C1.full.cand.mdd), C1.full.cand.mddPeak, C1.full.cand.mddTrough);
console.log('M13', pct(C1.full.base.cagr), pct(C1.full.base.mdd), C1.full.base.mddPeak, C1.full.base.mddTrough);
console.log('H', pct(C1.full.H.cagr), pct(C1.full.H.mdd));
console.log('dCAGR', pct(C1.full.deltaCagr), 't', C1.full.nw.t.toFixed(4), 'p', C1.full.nw.p.toFixed(6));
console.log('gates', JSON.stringify(results.headline.gates), JSON.stringify(results.headline.downgrades), C1.grade);
