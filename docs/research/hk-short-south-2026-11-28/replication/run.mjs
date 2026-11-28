
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const rawRoot = resolve(here, '../../../../data-raw/hk-short-south');
const raw = join(rawRoot, 'raw');
const sourceText = readFileSync(join(rawRoot, 'SOURCES.md'), 'utf8');
const inputHashes = {};
const manifestPath = join(rawRoot, 'inputs-manifest.json');
const priceManifestBytes = existsSync(manifestPath) ? readFileSync(manifestPath) : null;
const priceManifest = priceManifestBytes ? JSON.parse(priceManifestBytes) : {};
const seed = 20261128;
const simulations = 2000;
const dayMs = 86_400_000;
const cost = 0.0005;
const tradingDaysPerYear = 252;
const dateNumber = text => Date.parse(text) / dayMs;
const isoDate = day => new Date(day * dayMs).toISOString().slice(0, 10);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const sorted = values => [...values].sort((a, b) => a - b);
const finite = value => typeof value === 'number' && Number.isFinite(value);

function csv(text) {
  return text.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/).filter(Boolean).map(line =>
    Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g),
      match => match[1]?.replaceAll('""', '"') ?? match[2]),
  );
}

function verify(path, expected) {
  const bytes = readFileSync(path);
  if (sha(bytes) !== expected) throw new Error(`SHA-256 mismatch: ${path}`);
  return bytes;
}

function verifiedRaw(name) {
  const row = sourceText.split('\n').find(line => line.includes(`\`${name}\``) || line.includes(`\`raw/${name}\``));
  const hash = row?.match(/\b[0-9a-f]{64}\b/)?.[0] ??
    (name.startsWith('prices/') ? priceManifest[name.slice(7)]?.sha256 : undefined);
  if (!hash) throw new Error(`No documented SHA-256 for ${name}`);
  inputHashes[name] = hash;
  return verify(join(raw, name), hash).toString('utf8');
}

function readWeeks() {
  const manifest = readFileSync(join(rawRoot, 'sfc-manifest.csv'));
  inputHashes['sfc-manifest.csv'] = sha(manifest);
  const rows = csv(manifest.toString('utf8')).slice(1);
  if (rows.length !== 743) throw new Error('Expected exactly 743 SFC snapshots');
  let rowCount = 0;
  const weeks = rows.map(([file, date, reportedRows, stocks, hash]) => {
    const bytes = verify(join(raw, 'sfc-spr', file), hash);
    const records = csv(bytes.toString('utf8')).slice(1);
    rowCount += records.length;
    const byCode = new Map();
    for (const [ref, code, , shares, value] of records) {
      const [d, m, y] = ref.trim().split('/');
      if (`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` !== date) throw new Error(`SFC date mismatch: ${file}`);
      const parse = text => Number(text.replaceAll(',', '').trim() || NaN);
      const shareCount = parse(shares);
      const shortValue = parse(value);
      if (!finite(shareCount) || !finite(shortValue)) continue;
      byCode.set(code.trim().padStart(5, '0'), {shares: shareCount, value: shortValue});
    }
    if (records.length !== Number(reportedRows) || byCode.size !== Number(stocks)) throw new Error(`SFC row count mismatch: ${file}`);
    return {date, day: dateNumber(date), byCode};
  }).sort((a, b) => a.day - b.day);
  if (rowCount !== 526803 || weeks[0].date !== '2012-08-31' || weeks.at(-1).date !== '2026-11-20') throw new Error('Unexpected SFC span');
  return weeks;
}

function changes(weeks, lag) {
  return weeks.map((week, index) => {
    if (index < lag) return null;
    const before = weeks[index - lag].byCode;
    const current = week.byCode;
    const pairs = [];
    let weight = 0;
    let rejectedSplit = 0;
    for (const [code, now] of current) {
      const prior = before.get(code);
      if (!prior || Math.min(now.shares, now.value, prior.shares, prior.value) <= 0) continue;
      const shareRatio = now.shares / prior.shares;
      const priceRatio = (now.value / now.shares) / (prior.value / prior.shares);
      if ((priceRatio < 1 / 1.8 || priceRatio > 1.8) && priceRatio * shareRatio > 0.8 && priceRatio * shareRatio < 1.25) {
        rejectedSplit++;
        continue;
      }
      pairs.push({code, logChange: Math.log(shareRatio), priorValue: prior.value, now});
      weight += prior.value;
    }
    const n = pairs.length;
    if (n < 30) return {n, rejectedSplit, vw: null, med: null, pairs};
    const logs = sorted(pairs.map(pair => pair.logChange));
    for (const pair of pairs) pair.contribution = pair.logChange * pair.priorValue / weight;
    return {
      n, rejectedSplit, pairs,
      vw: pairs.reduce((sum, pair) => sum + pair.contribution, 0),
      med: (logs[Math.floor(n / 2)] + logs[Math.floor((n - 1) / 2)]) / 2,
      effectiveStocks: 1 / pairs.reduce((sum, pair) => sum + (pair.priorValue / weight) ** 2, 0),
    };
  });
}

function threshold(series, quantile = 0.9, minimum = 104) {
  return series.map((value, index) => {
    const prior = sorted(series.slice(Math.max(0, index - 156), index).filter(finite));
    const q = prior.length >= minimum ? prior[Math.floor(quantile * prior.length)] : null;
    return {value, q, n: prior.length, trigger: q !== null && finite(value) ? value > q : null};
  });
}

function detrended(weekly) {
  let level = 0;
  const levels = weekly.map(change => (level += change?.vw ?? 0));
  return levels.map((current, i) => {
    if (i < 156) return null;
    const ys = levels.slice(i - 156, i);
    const interceptAtMeanX = mean(ys);
    const slope = ys.reduce((sum, value, x) => sum + (x - 77.5) * (value - interceptAtMeanX), 0) / 316355;
    return current - (interceptAtMeanX + slope * 78.5);
  });
}

function episodes(flags) {
  const groups = [];
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i].trigger) continue;
    const prior = groups.at(-1);
    if (prior && i - prior.at(-1) < 8) prior.push(i);
    else groups.push([i]);
  }
  return groups;
}

function lowerBound(array, value) {
  let lo = 0;
  let hi = array.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (array[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const execution = (days, ref, delay = 7) => lowerBound(days, ref + delay) + 1;
const restoration = (days, executionIndex, weeks) => lowerBound(days, days[executionIndex] + weeks * 7);

function timedPosition(days, events, weeks) {
  const positions = new Float64Array(days.length);
  let next = 0;
  let restore = -1;
  for (let i = 0; i < days.length; i++) {
    if (i === events[next]) {
      restore = restoration(days, i, weeks);
      while (events[next] === i) next++;
    }
    positions[i] = i < restore ? 0.5 : 1;
  }
  return positions;
}

function windows(days, firstEvaluable) {
  const start = execution(days, firstEvaluable) + 1;
  const hold = lowerBound(days, dateNumber('2023-11-01'));
  const split = lowerBound(days, dateNumber('2019-04-01'));
  const end = lowerBound(days, dateNumber('2026-11-28'));
  return {main: [start, hold], H1: [start, split], H2: [split, hold], holdout: [hold, end]};
}

function schedules(days, weeks, flags, wins) {
  const position = (sequence, duration, delay = 7) => timedPosition(days,
    sequence.flatMap((item, i) => item.trigger ? [execution(days, weeks[i].day, delay)] : []), duration);
  const variants = {C1: position(flags.D4VW, 8), D4MED: position(flags.D4MED, 8), delay1w: position(flags.D4VW, 8, 14)};
  for (const duration of [4, 6, 13, 26]) variants[`dur${duration}`] = position(flags.D4VW, duration);
  for (const id of ['p80', 'p95', 'E2b']) variants[id] = position(flags[id], 8);
  return {variants, wins};
}

function exposures(positions, [start, end]) {
  if (start < 1 || end > positions.length || start >= end) throw new Error(`Invalid exposure window ${start}..${end}`);
  const w = positions.slice(start - 1, end - 1);
  const trades = w.map((weight, i) => Math.abs(positions[start + i] - weight));
  const avg = mean(w);
  return {w, trades, avg, pReduced: w.reduce((sum, weight) => sum + (weight === 0.5), 0) / w.length,
    jensen: Math.sqrt(w.reduce((sum, weight) => sum + weight ** 2, 0) / w.length) / avg};
}

function exposureReport(exp) {
  return {avg_w: exp.avg, p_reduced: exp.pReduced, jensen: exp.jensen,
    trades: exp.trades.reduce((n, trade) => n + (trade > 0), 0),
    turnover: exp.trades.reduce((n, trade) => n + trade, 0)};
}

function portfolio(exp, r, cash, fee = cost) {
  return {
    C1: r.map((value, i) => exp.w[i] * value + (1 - exp.w[i]) * cash[i] - fee * exp.trades[i]),
    Bavg: r.map((value, i) => exp.avg * value + (1 - exp.avg) * cash[i]),
    B100: r,
  };
}

function sampleMoments(values, cash) {
  let sum = 0;
  let sq = 0;
  let excessSum = 0;
  let excessSq = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    const excess = value - cash[i];
    sum += value;
    sq += value * value;
    excessSum += excess;
    excessSq += excess * excess;
  }
  const n = values.length;
  const volatility = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) * Math.sqrt(tradingDaysPerYear);
  const excessSd = Math.sqrt(Math.max(0, excessSq / n - (excessSum / n) ** 2));
  return {volatility, sharpe: excessSd > 0 ? excessSum / n / excessSd * Math.sqrt(tradingDaysPerYear) : null};
}

function drawdown(returns) {
  let nav = 1;
  let peakNav = 0;
  let peakIndex = 0;
  let result = {mdd: 0, peak: 0, trough: 0};
  for (let i = 0; i < returns.length; i++) {
    nav *= 1 + returns[i];
    if (nav > peakNav) {
      peakNav = nav;
      peakIndex = i;
    }
    const mdd = nav / peakNav - 1;
    if (mdd < result.mdd) result = {mdd, peak: peakIndex, trough: i};
  }
  return {...result, total_return: nav - 1};
}

function downLegs(returns) {
  const legs = [];
  let nav = 1 + returns[0];
  let peakIndex = 0;
  let peak = nav;
  let trough = nav;
  let troughIndex = 0;
  let inLeg = false;
  for (let i = 1; i < returns.length; i++) {
    nav *= 1 + returns[i];
    if (!inLeg) {
      if (nav > peak) {
        peakIndex = i;
        peak = nav;
      } else if (nav / peak - 1 <= -0.15) {
        troughIndex = i;
        trough = nav;
        inLeg = true;
      }
    } else if (nav < trough) {
      troughIndex = i;
      trough = nav;
    } else if (nav / trough - 1 >= 0.20) {
      legs.push([peakIndex, troughIndex, false]);
      peakIndex = i;
      peak = nav;
      inLeg = false;
    }
  }
  if (inLeg) legs.push([peakIndex, troughIndex, true]);
  return legs;
}

function compound(returns, start, end) {
  let value = 1;
  for (let i = start; i < end; i++) value *= 1 + returns[i];
  return value - 1;
}

function losses(values, dates) {
  const legs = downLegs(values.B100).map(([peak, trough, open_at_window_end], index) => {
    const [C1, Bavg, B100] = [values.C1, values.Bavg, values.B100].map(r => compound(r, peak + 1, trough + 1));
    return {index, peak: dates?.[peak], trough: dates?.[trough], C1, Bavg, B100, open_at_window_end, delta: C1 - Bavg};
  });
  const total = name => legs.reduce((sum, leg) => sum + leg[name], 0);
  const ratio = (a, b) => b < 0 ? a / b : null;
  const sumC = total('C1');
  const sumB = total('Bavg');
  const winningSavings = legs.reduce((sum, leg) => sum + Math.max(leg.delta, 0), 0);
  const largest = legs.reduce((best, leg) => best === null || leg.delta > best.delta ? leg : best, null);
  const leaveOneOut = legs.map(leg => ({index: leg.index, L_rel: ratio(sumC - leg.C1, sumB - leg.Bavg)}));
  const removed = largest && leaveOneOut[largest.index];
  const concentration = winningSavings > 0 ? largest.delta / winningSavings : null;
  return {L_rel: ratio(sumC, sumB), L_B100: ratio(sumC, total('B100')), legs,
    sum_C1: sumC, sum_Bavg: sumB, sum_B100: total('B100'), concentration, leave_one_out: leaveOneOut,
    largest_saving_leg: largest, L_rel_without_largest: removed?.L_rel ?? null,
    downgrade: (concentration !== null && concentration > 0.5) ||
      (legs.length >= 2 && sumB < 0 && (removed.L_rel === null || removed.L_rel > 0.95))};
}

function compare(exp, returns, cash, dates, fee = cost, detailed = true) {
  const daily = portfolio(exp, returns, cash, fee);
  const metrics = {};
  for (const name of ['C1', 'Bavg', 'B100']) {
    const {peak, trough, ...dd} = drawdown(daily[name]);
    metrics[name] = {...sampleMoments(daily[name], cash), ...dd,
      annualized_return: (1 + dd.total_return) ** (252 / returns.length) - 1,
      peak: dates?.[peak], trough: dates?.[trough]};
  }
  const {Bavg, B100} = metrics;
  if (finite(Bavg.sharpe) && Math.abs(Bavg.sharpe - B100.sharpe) > 1e-9) {
    throw new Error('Constant-weight Bavg and B100 excess-return Sharpe should agree');
  }
  return {...exposureReport(exp), days: returns.length, ...metrics,
    sigma_ratio: metrics.C1.volatility / metrics.Bavg.volatility,
    sharpe_difference: metrics.C1.sharpe - metrics.Bavg.sharpe,
    mdd_saving: metrics.C1.mdd - metrics.Bavg.mdd,
    ...(detailed ? {downside: losses(daily, dates)} : {})};
}

function placeboPlans(weights) {
  const n = weights.length;
  return Array.from({length: Math.floor(n / 20) - 1}, (_, j) => {
    const shift = 20 * (j + 1);
    const shifted = weights.map((_, i) => weights[(i - shift + n) % n]);
    const reduced = [];
    const trades = [];
    let start = null;
    for (let i = 0; i <= n; i++) {
      if (i < n && shifted[i] === 0.5) start ??= i;
      else if (start !== null) {
        reduced.push([start, i]);
        start = null;
      }
      // PREREG §7.2 G3 explicitly restarts the cost series against the last weight.
      if (i < n && shifted[i] !== shifted[(i + n - 1) % n]) trades.push(i);
    }
    return {shift, shifted, reduced, trades};
  });
}

function placebo(plans, returns, cash, avg, actualRatio, detailed) {
  // Relative to a 100% portfolio, a reduced day subtracts 0.5 * (r - cash).
  // Prefix sums allow the same statistic for each shifted interval without
  // materializing a returns matrix for every simulated path.
  const n = returns.length;
  const prefixSum = new Float64Array(n + 1);
  const prefixSq = new Float64Array(n + 1);
  const excess = new Float64Array(n);
  const bavg = new Float64Array(n);
  let total = 0;
  let squared = 0;
  for (let i = 0; i < n; i++) {
    const r = returns[i];
    const half = 0.5 * (r - cash[i]);
    excess[i] = half;
    bavg[i] = avg * r + (1 - avg) * cash[i];
    total += r;
    squared += r * r;
    prefixSum[i + 1] = prefixSum[i] + half;
    prefixSq[i + 1] = prefixSq[i] + half * (half - 2 * r);
  }
  const comparator = sampleMoments(bavg, cash);
  const fee = cost * 0.5;
  let count = 0;
  const shifts = [];
  for (const plan of plans) {
    let sum = total;
    let sq = squared;
    for (const [start, end] of plan.reduced) {
      sum -= prefixSum[end] - prefixSum[start];
      sq += prefixSq[end] - prefixSq[start];
    }
    for (const i of plan.trades) {
      sum -= fee;
      const base = returns[i] - (plan.shifted[i] === 0.5 ? excess[i] : 0);
      sq += fee * (fee - 2 * base);
    }
    const ratio = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) * Math.sqrt(tradingDaysPerYear) / comparator.volatility;
    count += ratio <= actualRatio;
    if (detailed) {
      const tradeDays = new Set(plan.trades);
      const shiftedReturns = returns.map((r, i) => plan.shifted[i] * r + (1 - plan.shifted[i]) * cash[i] - (tradeDays.has(i) ? fee : 0));
      const moments = sampleMoments(shiftedReturns, cash);
      if (Math.abs(moments.volatility / comparator.volatility - ratio) > 1e-12) throw new Error('Placebo calculation disagrees with direct comparison');
      shifts.push({shift_days: plan.shift, sigma_ratio: ratio, sharpe_difference: moments.sharpe - comparator.sharpe});
    }
  }
  return {K: plans.length, step: 20, count_le: count, p: (count + 1) / (plans.length + 1),
    ...(detailed ? {shifts} : {})};
}

function assessment({main, H1, H2, holdout, delay1w, D4MED, durations, G3}) {
  const stable = result => result.sigma_ratio < 1 && result.mdd_saving >= 0;
  const G = {
    G1: main.sigma_ratio <= 0.97 && main.sharpe_difference >= 0,
    G2: main.mdd_saving >= 0.03 && main.downside.L_rel !== null && main.downside.L_rel <= 0.90,
    G3: G3.p <= 0.10,
    G4: stable(H1) && stable(H2),
    G5: delay1w.sigma_ratio < 1 && D4MED.sigma_ratio < 1,
    G6: main.C1.sharpe >= main.B100.sharpe,
  };
  const v1Failures = Object.entries(durations).filter(([, result]) => result.sigma_ratio >= 1 || result.sharpe_difference < 0).map(([key]) => key);
  const holdoutTests = {sigma: holdout.sigma_ratio >= 1, sharpe: holdout.sharpe_difference < -0.05, mdd: holdout.mdd_saving < 0};
  const downgrade = {concentration: main.downside.downgrade, V1: v1Failures.length >= 3,
    holdout_veto: Object.values(holdoutTests).some(Boolean)};
  const fail = main.sigma_ratio >= 1 || main.sharpe_difference < -0.05;
  const allG = Object.values(G).every(Boolean);
  let tier = fail ? '不通过' : allG ? '历史核对未证伪' : G.G1 ? '历史核对部分成立' : '不稳定';
  if (tier === '历史核对未证伪' && (downgrade.concentration || downgrade.V1)) tier = '历史核对部分成立';
  if (G.G1 && !fail && downgrade.holdout_veto) tier = '不稳定';
  return {G, all_G: allG, downgrade, holdout_tests: holdoutTests, V1_failures: v1Failures, fail, tier};
}

function dateRange(days, [start, end]) {
  return {start: isoDate(days[start]), end: isoDate(days[end - 1]), days: end - start};
}

function compareInWindow(days, data, schedule, window, extraCost = cost, detailed = true) {
  const [start, end] = window;
  return compare(exposures(schedule, window), data.returns.slice(start, end), data.cash.slice(start, end),
    days.slice(start, end).map(isoDate), extraCost, detailed);
}

function evaluateHistorical(days, data, {variants, wins}, detailed) {
  const run = (variant, window = 'main') => compareInWindow(days, data, variants[variant], wins[window], cost, detailed);
  const main = run('C1');
  const H1 = run('C1', 'H1');
  const H2 = run('C1', 'H2');
  const holdout = run('C1', 'holdout');
  const delay1w = run('delay1w');
  const D4MED = run('D4MED');
  const durations = Object.fromEntries([4, 6, 13, 26].map(weeks => [weeks, run(`dur${weeks}`)]));
  const [a, b] = wins.main;
  const weights = exposures(variants.C1, wins.main).w;
  const G3 = placebo(placeboPlans(weights), data.returns.slice(a, b), data.cash.slice(a, b), main.avg_w, main.sigma_ratio, detailed);
  return {main, H1, H2, holdout, delay1w, D4MED, durations, G3,
    decision: assessment({main, H1, H2, holdout, delay1w, D4MED, durations, G3})};
}

function approxTradingDays() {
  const bytes = readFileSync(join(here, 'xhkg-holidays.json'));
  inputHashes['replication/xhkg-holidays.json'] = sha(bytes);
  const holidays = new Set(JSON.parse(bytes).closures);
  const days = [];
  for (let d = dateNumber('2012-08-01'); d <= dateNumber('2027-06-30'); d++) {
    const dow = (d + 4) % 7;
    if (dow !== 0 && dow !== 6 && !holidays.has(isoDate(d))) days.push(d);
  }
  return days;
}

function addMonths(day, months) {
  const original = new Date(day * dayMs);
  const y = original.getUTCFullYear();
  const m = original.getUTCMonth() + months;
  const lastInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(original.getUTCDate(), lastInMonth)) / dayMs;
}

function normalFactory(initialSeed) {
  // Mulberry32 and Box–Muller. Seed each scenario pair identically, independently
  // of the RNG implementation used by the frozen diagnostics.
  let state = initialSeed >>> 0;
  const uniform = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let a = state;
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  return () => {
    if (spare !== null) {
      const z = spare;
      spare = null;
      return z;
    }
    const radial = Math.sqrt(-2 * Math.log(1 - uniform()));
    const angle = 2 * Math.PI * uniform();
    spare = radial * Math.sin(angle);
    return radial * Math.cos(angle);
  };
}

const simulationMean = 0.08 / tradingDaysPerYear;
const simulationSigma = 0.22 / Math.sqrt(tradingDaysPerYear);
const simulationCash = 0.015 / tradingDaysPerYear;
const scenarioList = {
  H0: [1, 0],
  'H1_vol1.3': [1.3, 0],
  'H1_vol1.5': [1.5, 0],
  'H1_mean-10pp': [1, 0.10 / tradingDaysPerYear],
  'H1_mean-20pp': [1, 0.20 / tradingDaysPerYear],
};

function pathFactory(kind, length) {
  const normal = normalFactory(seed);
  return () => {
    const result = new Float64Array(length);
    const constant = simulationSigma ** 2 * 0.02;
    let variance = simulationSigma ** 2;
    let innovation = 0;
    for (let i = -500; i < length; i++) {
      if (kind === 'garch') variance = constant + 0.08 * innovation ** 2 + 0.90 * variance;
      innovation = Math.sqrt(variance) * normal();
      if (i >= 0) result[i] = innovation;
    }
    return result;
  };
}

function simulateReturns(innovations, weights, [scale, shift]) {
  return innovations.map((innovation, i) => weights[i] === 0.5
    ? simulationMean + innovation * scale - shift
    : simulationMean + innovation);
}

function summaryQuantiles(values, probabilities = [0.05, 0.50, 0.95]) {
  const series = sorted(values);
  return Object.fromEntries(probabilities.map(p => {
    const i = p * (series.length - 1);
    const j = Math.floor(i);
    return [p, series[j] + (i - j) * (series[Math.ceil(i)] - series[j])];
  }));
}

function simulatedHistorical({variants, wins}) {
  const first = wins.main[0];
  const last = wins.holdout[1];
  const weights = exposures(variants.C1, [first, last]).w;
  const setup = (variant, window) => {
    const w = wins[window];
    const [a, b] = w.map(i => i - first);
    return {exp: exposures(variants[variant], w), a, b, cash: new Float64Array(b - a).fill(simulationCash)};
  };
  const setups = {
    main: setup('C1', 'main'), H1: setup('C1', 'H1'), H2: setup('C1', 'H2'), holdout: setup('C1', 'holdout'),
    delay1w: setup('delay1w', 'main'), D4MED: setup('D4MED', 'main'),
  };
  const durationSetups = Object.fromEntries([4, 6, 13, 26].map(n => [n, setup(`dur${n}`, 'main')]));
  const plans = placeboPlans(setups.main.exp.w);
  const out = {};
  for (const kind of ['iid', 'garch']) {
    const generator = pathFactory(kind, weights.length);
    const accumulators = Object.fromEntries(Object.keys(scenarioList).map(key => [key, {
      counts: Object.fromEntries(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'joint_G1_G6', 'concentration', 'V1', 'holdout_veto',
        '历史核对未证伪', '历史核对部分成立', '不稳定', '不通过'].map(v => [v, 0])),
      main: [], holdout: [], sharpe: [],
    }]));
    for (let i = 0; i < simulations; i++) {
      const innovations = generator();
      for (const [key, scenario] of Object.entries(scenarioList)) {
        const returns = simulateReturns(innovations, weights, scenario);
        const run = ({exp, a, b, cash}, lossesNeeded) => compare(exp, returns.subarray(a, b), cash, undefined, cost, lossesNeeded);
        const ratings = Object.fromEntries(Object.entries(setups).map(([id, options]) => [id, run(options, id === 'main')]));
        const durations = Object.fromEntries(Object.entries(durationSetups).map(([weeks, options]) => [weeks, run(options, false)]));
        const {a, b, cash, exp} = setups.main;
        const G3 = placebo(plans, returns.subarray(a, b), cash, exp.avg, ratings.main.sigma_ratio, false);
        const verdict = assessment({...ratings, durations, G3});
        const box = accumulators[key];
        for (const [name, valid] of Object.entries({...verdict.G, ...verdict.downgrade, joint_G1_G6: verdict.all_G})) box.counts[name] += valid;
        box.counts[verdict.tier]++;
        box.main.push(ratings.main.sigma_ratio);
        box.holdout.push(ratings.holdout.sigma_ratio);
        box.sharpe.push(ratings.main.sharpe_difference);
      }
    }
    for (const [key, box] of Object.entries(accumulators)) {
      out[`${kind}_${key}`] = {rates: Object.fromEntries(Object.entries(box.counts).map(([name, n]) => [name, n / simulations])),
        sigma_ratio_main: summaryQuantiles(box.main), sigma_ratio_holdout: summaryQuantiles(box.holdout, [0.50]),
        sharpe_difference: summaryQuantiles(box.sharpe, [0.50, 0.90, 0.95])};
    }
  }
  return {seed, n: simulations, span_days: weights.length, annual_drift: 0.08, annual_volatility: 0.22,
    annual_cash: 0.015, cost_per_unit: cost, garch: {alpha: 0.08, beta: 0.90, burn_in_days: 500}, results: out};
}

function simulatedForward(exp, allScenarios) {
  const cash = new Float64Array(exp.w.length).fill(simulationCash);
  const comparable = {};
  for (const kind of ['iid', 'garch']) {
    const generate = pathFactory(kind, exp.w.length);
    const relevant = Object.entries(scenarioList).filter(([key]) =>
      allScenarios || key === 'H0' || (kind === 'garch' && key.startsWith('H1_vol')));
    for (const [key] of relevant) comparable[`${kind}_${key}`] = {ratio: [], mddOk: []};
    for (let i = 0; i < simulations; i++) {
      const innovation = generate();
      for (const [key, scenario] of relevant) {
        const series = simulateReturns(innovation, exp.w, scenario);
        const result = compare(exp, series, cash, undefined, cost, false);
        const box = comparable[`${kind}_${key}`];
        box.ratio.push(result.sigma_ratio);
        box.mddOk.push(result.mdd_saving >= 0);
      }
    }
  }
  const rate = ({ratio, mddOk}, c) => ratio.reduce((n, value, i) => n + (value <= c && mddOk[i]), 0) / simulations;
  let threshold;
  for (let step = 200; step >= 0; step--) {
    const c = step / 200;
    if (rate(comparable.garch_H0, c) <= 0.10) {
      threshold = c;
      break;
    }
  }
  const rates = c => Object.fromEntries(Object.entries(comparable).map(([key, box]) => [key, rate(box, c)]));
  return {c: threshold, pass_rates_at_c: rates(threshold), pass_rates_at_1: rates(1),
    ...(allScenarios ? {sigma_ratio_median: Object.fromEntries(Object.entries(comparable).map(([key, box]) =>
      [key, summaryQuantiles(box.ratio, [0.50])[0.5]])),
    mdd_not_deeper_rate: Object.fromEntries(Object.entries(comparable).map(([key, box]) =>
      [key, mean(box.mddOk)]))} : {})};
}

function forwardCalibration(days, weeks, groups, positions, wins) {
  const groupStarts = groups.map(indices => execution(days, weeks[indices[0]].day));
  const candidates = [];
  for (let i = 0; i + 8 < groups.length; i++) {
    const start = groupStarts[i];
    const rawEnd = restoration(days, execution(days, weeks[groups[i + 8].at(-1)].day), 8) + 1;
    const end = Math.max(rawEnd, lowerBound(days, addMonths(days[start], 36)));
    if (end > wins.holdout[1]) continue;
    candidates.push({i, start, rawEnd, end, count: groupStarts.filter(j => j >= start && j < end).length});
  }
  const chosen = candidates.filter(x => x.count === 9).sort((a, b) => (a.end - a.start) - (b.end - b.start) || a.start - b.start)[0];
  const simulate = (candidate, full) => {
    const bounds = [candidate.start, candidate.end];
    const exp = exposures(positions, bounds);
    return {...dateRange(days, bounds), ...exposureReport(exp), episodes: candidate.count,
      within_main: candidate.end <= wins.main[1], ...simulatedForward(exp, full)};
  };
  const refEnd = wins.main[1];
  const refStart = lowerBound(days, addMonths(days[refEnd - 1], -36)) + 1;
  const segments = candidates.map(segment => {
    const {start, end, ...data} = simulate(segment, false);
    return {segment_index: segment.i, ...data};
  });
  const summary = Object.fromEntries([['within_main', true], ['spans_holdout', false]].map(([key, inMain]) => {
    const selected = segments.filter(item => item.within_main === inMain);
    const range = series => [Math.min(...series), Math.max(...series)];
    return [key, {n: selected.length, c_values: [...new Set(selected.map(item => item.c))],
      garch_H0_at_1: range(selected.map(item => item.pass_rates_at_1.garch_H0)),
      garch_vol1_3_at_1: range(selected.map(item => item.pass_rates_at_1['garch_H1_vol1.3'])),
      garch_vol1_5_at_1: range(selected.map(item => item.pass_rates_at_1['garch_H1_vol1.5']))}];
  }));
  const proxy = simulate(chosen, true);
  return {seed, n: simulations, c: proxy.c, proxy_segment: proxy,
    sensitivity_all_segments: {n_segments: segments.length, summary, segments,
      reference_last_36m_of_main: simulate({start: refStart, end: refEnd, count: null}, false)}};
}

function countGroups(groups, weeks) {
  const byYear = {};
  let main = 0;
  let holdout = 0;
  let singleWeekMain = 0;
  for (const group of groups) {
    const date = weeks[group[0]].date;
    const year = date.slice(0, 4);
    byYear[year] = (byYear[year] ?? 0) + 1;
    if (date < '2023-11-01') {
      main++;
      singleWeekMain += group.length === 1;
    } else holdout++;
  }
  return {total: groups.length, main, holdout, single_week_main: singleWeekMain, by_year: byYear};
}

function signalSummary(weeks, d4, flags) {
  const changed = d4.filter(Boolean);
  return {files: weeks.length, rows: 526803, first_ref: weeks[0].date, last_ref: weeks.at(-1).date,
    first_evaluable_ref: weeks[flags.D4VW.findIndex(item => item.trigger !== null)].date,
    matched_min: Math.min(...changed.map(x => x.n)), split_excluded_total: changed.reduce((sum, x) => sum + x.rejectedSplit, 0),
    rules: Object.fromEntries(Object.entries(flags).map(([key, list]) => [key, {
      non_null: list.filter(item => finite(item.value)).length,
      evaluable: list.filter(item => item.trigger !== null).length,
      triggering_weeks: list.filter(item => item.trigger).length,
      episodes: countGroups(episodes(list), weeks),
    }]))};
}

function jsonRaw(name) {
  return JSON.parse(verifiedRaw(name));
}

function southbound(days) {
  const rawData = jsonRaw('em-south-deal-006.json').data.sort((a, b) => a.TRADE_DATE.localeCompare(b.TRADE_DATE));
  const position = new Float64Array(days.length);
  const orders = new Map();
  const history = [];
  let prior = null;
  for (const row of rawData) {
    const signal = dateNumber(row.TRADE_DATE.slice(0, 10));
    if (finite(row.NET_DEAL_AMT)) prior = row.NET_DEAL_AMT;
    else if (row.TRADE_DATE.slice(0, 10) !== '2025-02-04' || prior === null) throw new Error('Unexpected E1 cash-flow gap');
    history.push(prior);
    const next = lowerBound(days, signal + 1);
    if (history.length >= 20 && next < days.length) {
      orders.set(next, mean(history.slice(-20)) < 0 ? 0.5 : 1);
    }
  }
  let target = 1;
  for (let i = 0; i < days.length; i++) {
    target = orders.get(i) ?? target;
    position[i] = target;
  }
  return position;
}

function groupsByPeriod(days, groupKey) {
  const indices = [];
  let key = null;
  for (let i = 0; i < days.length; i++) {
    const next = groupKey(days[i]);
    if (next !== key) indices.push(i);
    else indices[indices.length - 1] = i;
    key = next;
  }
  return indices;
}

function simpleVolatility(days, dailyReturns) {
  const closes = groupsByPeriod(days, day => Math.floor((day + 3) / 7));
  const levels = closes.map(i => i >= 20
    ? sampleMoments(dailyReturns.subarray(i - 19, i + 1), new Float64Array(20)).volatility
    : null);
  const rules = threshold(levels, 0.9, 156);
  const events = rules.flatMap((rule, i) => rule.trigger ? [closes[i] + 1] : []);
  return timedPosition(days, events, 8);
}

function movingAverage(days, prices) {
  const closes = groupsByPeriod(days, day => isoDate(day).slice(0, 7));
  const positions = new Float64Array(days.length).fill(1);
  for (let i = 9; i < closes.length - 1; i++) {
    const current = prices[closes[i]];
    const reference = mean(closes.slice(i - 9, i + 1).map(index => prices[index]));
    positions.fill(current < reference ? 0.5 : 1, closes[i] + 1, closes[i + 1] + 1);
  }
  return positions;
}

function rollingReport(days, schedule, win) {
  const [start, end] = win;
  const annual = {};
  const rolling = [];
  const prefix = new Float64Array(end + 1);
  for (let i = 1; i < end; i++) {
    const isReduced = schedule[i - 1] === 0.5;
    prefix[i + 1] = prefix[i] + isReduced;
    if (i < start) continue;
    const year = isoDate(days[i]).slice(0, 4);
    const group = annual[year] ??= {days: 0, reduced_days: 0};
    group.days++;
    group.reduced_days += isReduced;
    if (i === end - 1 || Math.floor((days[i] + 3) / 7) !== Math.floor((days[i + 1] + 3) / 7)) {
      const left = lowerBound(days, days[i] - 363);
      if (days[i] - 363 >= days[start]) {
        rolling.push({date: isoDate(days[i]), p_reduced: (prefix[i + 1] - prefix[left]) / (i - left + 1)});
      }
    }
  }
  let max = -Infinity;
  let maxDate = null;
  let last = null;
  for (let i = start + 251; i < end; i++) {
    last = (prefix[i + 1] - prefix[i - 251]) / 252;
    if (last > max) {
      max = last;
      maxDate = isoDate(days[i]);
    }
  }
  return {annual, reduced_share_52w: rolling, rolling_252d_reduced_share: {
    max, max_date: maxDate, last, last_date: isoDate(days[end - 1]),
  }};
}

function correlation(rows) {
  const x = mean(rows.map(row => row[0]));
  const y = mean(rows.map(row => row[1]));
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (const [a, b] of rows) {
    xy += (a - x) * (b - y);
    xx += (a - x) ** 2;
    yy += (b - y) ** 2;
  }
  return xy / Math.sqrt(xx * yy);
}

function mechanism(weeks, d4, flags, groups, days, prices, wins) {
  const allFourWeek = [];
  const fundReturn = (i, byCalendar) => {
    const current = lowerBound(days, weeks[i].day + 1) - 1;
    const startDay = byCalendar ? weeks[i].day - 28 : weeks[i - 4].day;
    const before = lowerBound(days, startDay + 1) - 1;
    return before >= 0 ? prices[current] / prices[before] - 1 : null;
  };
  const firstSeen = new Map();
  for (let i = 0; i < weeks.length; i++) {
    for (const code of weeks[i].byCode.keys()) if (!firstSeen.has(code)) firstSeen.set(code, i);
  }
  const report = (start, end) => {
    const segmentStarts = groups.map(indices => indices[0]).filter(i => weeks[i].day >= start && weeks[i].day <= end);
    const fourWeek = [];
    const fourCalendarWeeks = [];
    const triggered = [];
    for (let i = 4; i < weeks.length; i++) {
      if (weeks[i].day < start || weeks[i].day > end || !finite(d4[i]?.vw)) continue;
      const recentReturn = fundReturn(i, false);
      if (finite(recentReturn)) {
        fourWeek.push([d4[i].vw, recentReturn]);
        allFourWeek.push([d4[i].vw, recentReturn]);
        fourCalendarWeeks.push([d4[i].vw, fundReturn(i, true)]);
      }
      if (flags.D4VW[i].trigger) {
        const proxy = new Set([...weeks[i].byCode].sort((a, b) => b[1].value - a[1].value || a[0].localeCompare(b[0])).slice(0, 20).map(([code]) => code));
        const result = {vw: d4[i].vw, proxy: 0, other: 0, new: 0};
        for (const pair of d4[i].pairs) {
          if (proxy.has(pair.code)) result.proxy += pair.contribution;
          else result.other += pair.contribution;
          if (i - firstSeen.get(pair.code) < 52) result.new += pair.contribution;
        }
        triggered.push(result);
      }
    }
    const values = segmentStarts.map(i => fundReturn(i, false)).filter(finite);
    const contribution = key => ({
      average_contribution: mean(triggered.map(x => x[key])),
      median_share: summaryQuantiles(triggered.filter(x => x.vw !== 0).map(x => x[key] / x.vw), [0.5])[0.5],
    });
    return {observations: fourWeek.length, d4vw_return_correlation: correlation(fourWeek),
      d4vw_return_correlation_28_calendar_days: correlation(fourCalendarWeeks),
      trigger_episodes_with_return: values.length, prior_4w_positive: values.filter(x => x > 0).length,
      prior_4w_positive_share: values.filter(x => x > 0).length / values.length, triggering_weeks: triggered.length,
      top_20_short_value: contribution('proxy'), outside_top_20: contribution('other'), first_seen_within_52_files: contribution('new')};
  };
  const main = report(weeks[flags.D4VW.findIndex(item => item.trigger !== null)].day, days[wins.main[1] - 1]);
  const holdout = report(days[wins.holdout[0]], days[wins.holdout[1] - 1]);
  const wordingThreshold = report => report.prior_4w_positive_share > 0.5 || report.d4vw_return_correlation > 0;
  return {main, holdout, all_evaluable: {observations: allFourWeek.length, d4vw_return_correlation: correlation(allFourWeek)},
    supplementary_factorlab_mcap_split: 'not_computed',
    mechanical_price_effect_statement_required: wordingThreshold(main)};
}

function withinMonteCarlo(a, b, n, rounded = false) {
  const average = (a + b) / 2;
  const tolerance = 3 * Math.sqrt(average * (1 - average) / n) + 1 / n;
  return {actual: a, reference: b, difference: Math.abs(a - b), tolerance,
    passed: Math.abs(a - b) <= tolerance, rounded_reference: rounded};
}

function compareFrozenDiagnostics(forward, historical) {
  const reference = JSON.parse(readFileSync(join(here, '../diag-results.json')));
  const expected = reference.forward_threshold;
  const checks = {};
  const compareRates = (target, actual, frozen) => {
    for (const [label, rate] of Object.entries(actual)) {
      if (finite(frozen[label])) target[label] = withinMonteCarlo(rate, frozen[label], simulations);
    }
  };
  compareRates(checks, forward.proxy_segment.pass_rates_at_c, expected.pass_rates_at_c);
  const fieldMap = {iid_H0: 'iid_H0_at_1.00', garch_H0: 'garch_H0_at_1.00',
    'garch_H1_vol1.3': 'garch_vol1.3_at_1.00', 'garch_H1_vol1.5': 'garch_vol1.5_at_1.00'};
  const segmentChecks = forward.sensitivity_all_segments.segments.map(segment => {
    const expectedSegment = expected.sensitivity_all_segments.segments.find(x => x.segment_index === segment.segment_index);
    if (!expectedSegment) return {segment_index: segment.segment_index, missing_reference: true};
    const rates = {};
    compareRates(rates, segment.pass_rates_at_1, Object.fromEntries(Object.entries(fieldMap).map(([k, v]) => [k, expectedSegment[v]])));
    return {segment_index: segment.segment_index, same_days: segment.days === expectedSegment.days,
      same_c: segment.c === expectedSegment.c, rates};
  });
  const ref36Checks = {};
  compareRates(ref36Checks, forward.sensitivity_all_segments.reference_last_36m_of_main.pass_rates_at_1,
    Object.fromEntries(Object.entries(fieldMap).map(([k, v]) => [k, expected.sensitivity_all_segments.reference_last_36m_of_main[v]])));
  const historicalChecks = {};
  const specialNames = {concentration: 'downgrade_concentration', V1: 'downgrade_V1',
    '历史核对未证伪': 'tier:历史核对未证伪', '历史核对部分成立': 'tier:历史核对部分成立',
    '不稳定': 'tier:不稳定', '不通过': 'tier:不通过'};
  for (const [label, value] of Object.entries(historical.results)) {
    const frozen = reference.simulation_C1.results[label];
    historicalChecks[label] = Object.fromEntries(Object.entries(value.rates).map(([key, rate]) => [
      key, withinMonteCarlo(rate, frozen[specialNames[key] ?? key] ?? 0, simulations),
    ]));
  }
  return {proxy_rates: checks, sensitivity: segmentChecks, reference_last_36m: ref36Checks, historical: historicalChecks};
}

const prereg = readFileSync(join(here, '../PREREG.md'));
inputHashes['PREREG.md'] = sha(prereg);
if (inputHashes['PREREG.md'] !== '70de31586384eb7b1aa14dc10236f5bfa098a542277b291c0b0756339878e21a') {
  throw new Error('PREREG.md differs from frozen commit f5683d76');
}
const weeks = readWeeks();
const d4 = changes(weeks, 4);
const vw = d4.map(value => value?.vw ?? null);
const flags = {
  D4VW: threshold(vw),
  D4MED: threshold(d4.map(value => value?.med ?? null)),
  p80: threshold(vw, 0.8),
  p95: threshold(vw, 0.95),
  E2b: threshold(detrended(changes(weeks, 1))),
};
const groups = episodes(flags.D4VW);
const firstEvaluable = weeks[flags.D4VW.findIndex(item => item.trigger !== null)].day;
const approxDays = approxTradingDays();
const approx = schedules(approxDays, weeks, flags, windows(approxDays, firstEvaluable));
const out = {
  study: 'L-058', prereg_commit: 'f5683d76', hashes: inputHashes,
  signal: signalSummary(weeks, d4, flags),
  diagnostic_windows: Object.fromEntries(Object.entries(approx.wins).map(([name, win]) =>
    [name, {...dateRange(approxDays, win), ...exposureReport(exposures(approx.variants.C1, win))}])),
};

if (process.argv.includes('--signals-only')) {
  console.log(JSON.stringify(out, null, 2));
} else {
  if (!process.argv.includes('--assets-only')) {
    out.forward_threshold = forwardCalibration(approxDays, weeks, groups, approx.variants.C1, approx.wins);
    out.simulation_C1 = simulatedHistorical(approx);
    out.monte_carlo_vs_frozen_diagnostics = compareFrozenDiagnostics(out.forward_threshold, out.simulation_C1);
  }
  if (!process.argv.includes('--simulations-only')) Object.assign(out, historicalFromAssets(weeks, d4, flags, groups, firstEvaluable));
  const output = JSON.stringify(out, null, 2) + '\n';
  if (process.argv.includes('--assets-only') || process.argv.includes('--simulations-only')) process.stdout.write(output);
  else writeFileSync(join(here, 'results.json'), output);
}

function manifestSnapshot(name) {
  const hash = priceManifest[name]?.sha256;
  if (!hash) throw new Error(`Missing shared inputs-manifest.json SHA-256: ${name}`);
  const path = `prices/${name}`;
  const bytes = verify(join(raw, path), hash);
  inputHashes[path] = hash;
  return bytes;
}

function emPrices(input) {
  const lines = input.data?.klines ?? input.klines ?? input.response?.data?.klines;
  if (!Array.isArray(lines)) throw new Error('Eastmoney response lacks klines');
  return new Map(lines.flatMap(line => {
    const [date, , close] = line.split(',');
    const price = Number(close);
    return price > 0 ? [[date, price]] : [];
  }));
}

function totalReturnFromEM(rawClose, additiveClose) {
  if (rawClose.size !== additiveClose.size) throw new Error('Eastmoney fqt0/fqt2 row counts differ');
  const series = new Map();
  const payouts = [];
  let prevClose = null;
  let prevGap = null;
  let level = 1;
  for (const [date, close] of [...rawClose.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!additiveClose.has(date)) throw new Error(`Missing Eastmoney fqt2 row on ${date}`);
    const gap = Math.round((additiveClose.get(date) - close) * 1000);
    const payout = prevGap === null ? 0 : (gap - prevGap) / 1000;
    if (payout < 0) throw new Error(`Unexpected negative additive adjustment on ${date}`);
    if (payout > 0) payouts.push({date, hkd_per_unit: payout});
    if (prevClose !== null) level *= (close + payout) / prevClose;
    series.set(date, level);
    prevGap = gap;
    prevClose = close;
  }
  return {series, payouts};
}

function hiborRates(input) {
  const rows = Array.isArray(input) ? input : input.result?.records ?? input.records ?? input.data;
  if (!Array.isArray(rows)) throw new Error('HKMA response lacks HIBOR records');
  return new Map(rows.flatMap(row => {
    const date = row.end_of_day ?? row.date;
    const value = row.hibor_fixing_1m ?? row.ir_1m ?? row.hibor_1m ?? row.hibor_1_month ?? row.hibor1m ?? row['1m'];
    if (!date) throw new Error('HKMA HIBOR record lacks date');
    const rate = value === null || value === undefined || value === '' ? NaN : Number(value);
    return finite(rate) ? [[String(date).slice(0, 10), rate]] : [];
  }));
}

function dateAlignedAssetData() {
  const fqt0 = 'em-2800-fqt0.json';
  const fqt2 = 'em-2800-fqt2.json';
  const hibor = 'hkma-hibor-1m.json';
  const factsheet = 'hsi-factsheet.pdf';
  for (const name of Object.keys(priceManifest)) manifestSnapshot(name);
  const emTotal = totalReturnFromEM(emPrices(JSON.parse(manifestSnapshot(fqt0))), emPrices(JSON.parse(manifestSnapshot(fqt2))));
  const main = emTotal.series;

  const days = [...main.keys()].filter(date => date <= '2026-11-27').sort().map(dateNumber);
  const prices = Float64Array.from(days, day => main.get(isoDate(day)));
  const returns = prices.map((price, i) => i > 0 ? price / prices[i - 1] - 1 : NaN);
  const dailyRates = hiborRates(JSON.parse(manifestSnapshot(hibor)));
  const rates = [...dailyRates.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  let k = 0;
  const forwardFilled = [];
  const cash = Float64Array.from(days, (day, i) => {
    if (!i) return NaN;
    const date = isoDate(days[i - 1]);
    while (k + 1 < rates.length && rates[k + 1][0] <= date) k++;
    if (rates[k][0] > date) return NaN;
    if (rates[k][0] !== date) forwardFilled.push(isoDate(day));
    return rates[k][1] / 100 / 365 * (day - days[i - 1]);
  });
  if (isoDate(days.at(-1)) !== '2026-11-27' || isoDate(days[0]) >= '2014-10-01') {
    throw new Error('Tracker Fund daily snapshot does not cover the frozen historical windows');
  }
  const sourceAudit = assetAudit(days, prices, emTotal.payouts, factsheet);
  return {days, prices, returns, cash, sourceAudit, sources: {
    fund_primary: [`prices/${fqt0}`, `prices/${fqt2}`], primary_method: 'eastmoney_derived_tr',
    fund_secondary: null, cash: `prices/${hibor}`, hsi_net_total_return: null,
    fund_method: 'Eastmoney fqt0 + cash distributions inferred from additive fqt2',
    cash_carried_days_in_history: forwardFilled.filter(date => date >= '2014-10-01').length,
    cash_snapshot_first: rates[0]?.[0], cash_snapshot_last: rates.at(-1)?.[0]}};
}

function assetAudit(days, prices, payouts, factsheet) {
  const {last, note} = priceManifest[factsheet];
  const end = lowerBound(days, dateNumber(last) + 1) - 1;
  const byYear = {};
  for (let i = 0; i < days.length; i++) byYear[isoDate(days[i]).slice(0, 4)] = prices[i];
  const annual = Object.keys(byYear).flatMap(year => {
    const prior = byYear[String(Number(year) - 1)];
    return prior ? [[year, byYear[year] / prior - 1]] : [];
  });
  const values = Object.fromEntries([['1y', 1], ['3y_ann', 3], ['5y_ann', 5]].map(([key, years]) => {
    const duration = note.match(new RegExp(`${years} 年(?:年化)? ([+−-]?[0-9.]+)%`));
    if (!duration) throw new Error(`Missing factsheet figure: ${key}`);
    const HSI_TRI_factsheet = Number(duration[1].replace('−', '-')) / 100;
    const start = lowerBound(days, addMonths(days[end], -12 * years) + 1) - 1;
    const tracker_TR = (prices[end] / prices[start]) ** (1 / years) - 1;
    return [key, {tracker_TR, HSI_TRI_factsheet, diff_pp: 100 * (tracker_TR - HSI_TRI_factsheet),
      start: isoDate(days[start]), end: isoDate(days[end])}];
  }));
  return {second_source: null, return_days: days.length - 1, first_return_day: isoDate(days[1]), last_return_day: isoDate(days.at(-1)),
    annual_fund_returns: Object.fromEntries(annual), dividends_hkd: payouts,
    hsi_factsheet: {file: `prices/${factsheet}`, note, annual_net_series_available: false, values,
      tolerance_pp_per_year: 0.5, within_tolerance: Object.values(values).every(row => Math.abs(row.diff_pp) <= 0.5)}};
}

function historicalFromAssets(weeks, d4, flags, groups, firstEvaluable) {
  if (priceManifestBytes) inputHashes['inputs-manifest.json'] = sha(priceManifestBytes);
  const data = dateAlignedAssetData();
  const {days} = data;
  const setup = schedules(days, weeks, flags, windows(days, firstEvaluable));
  const {wins, variants} = setup;
  const start = wins.main[0];
  const end = wins.holdout[1];
  if (![...data.returns.slice(start, end), ...data.cash.slice(start, end)].every(finite)) {
    throw new Error('Historical windows contain an unpriceable ETF or HIBOR day');
  }
  const historical = evaluateHistorical(days, data, setup, true);
  const e1Window = [lowerBound(days, dateNumber('2015-01-01')), wins.main[1]];
  const e1 = southbound(days);
  const e5 = simpleVolatility(days, data.returns);
  const e6 = movingAverage(days, data.prices);
  const e5Report = compareInWindow(days, data, e5, wins.main);
  const weeksMain = groupsByPeriod(days, day => Math.floor((day + 3) / 7)).filter(i => start <= i && i < wins.main[1]);
  const c1Reduced = weeksMain.filter(i => variants.C1[i - 1] === 0.5);
  const bothReduced = c1Reduced.filter(i => e5[i - 1] === 0.5).length;
  const e5Reduced = weeksMain.filter(i => e5[i - 1] === 0.5).length;
  const explore = {
    E1: {window: dateRange(days, e1Window), ...compareInWindow(days, data, e1, e1Window)},
    E2: Object.fromEntries(['p80', 'p95'].map(id => [id,
      Object.fromEntries(['main', 'holdout'].map(win => [win, compareInWindow(days, data, variants[id], wins[win])]))])),
    E2b: Object.fromEntries(['main', 'holdout'].map(win => [win, compareInWindow(days, data, variants.E2b, wins[win])])),
    E4: 'not_computed',
    E5: {...e5Report, sigma_ratio_minus_C1: e5Report.sigma_ratio - historical.main.sigma_ratio,
      reduced_weeks: {C1: c1Reduced.length, E5: e5Reduced, both: bothReduced, overlap_share_of_C1: bothReduced / c1Reduced.length,
        jaccard: bothReduced / (c1Reduced.length + e5Reduced - bothReduced)}},
    E6: compareInWindow(days, data, e6, wins.main),
    F1: '仅前推，判定另行预注册',
    F2: '仅前推，判定另行预注册',
  };
  const summaries = Object.fromEntries(Object.entries({...variants, E5: e5, E6: e6}).map(([rule, positions]) =>
    [rule, Object.fromEntries(Object.entries(wins).map(([win, window]) => [win, compareInWindow(days, data, positions, window, cost, false)]))]));
  summaries.E1 = {
    E1_main: compareInWindow(days, data, e1, e1Window, cost, false),
    holdout: compareInWindow(days, data, e1, wins.holdout, cost, false),
  };
  const reported = rollingReport(days, variants.C1, [start, end]);
  const datesOut = Object.fromEntries(Object.entries(wins).map(([key, win]) => [key, dateRange(days, win)]));
  const lastReference = weeks.findLastIndex((_, i) => flags.D4VW[i].trigger);
  const lastExecution = execution(days, weeks[lastReference].day);
  const lastExecDate = lastExecution < days.length ? isoDate(days[lastExecution]) : null;
  const latestRestore = variants.C1[end - 1] < 1 && lastExecDate !== null
    ? isoDate(days[lastExecution] + 56)
    : null;
  return {asset_sources: data.sources, asset_audit: data.sourceAudit,
    historical_windows: {...datesOut, E1_main: dateRange(days, e1Window)}, summaries, ...historical, explorations: explore,
    mechanism: mechanism(weeks, d4, flags, groups, days, data.prices, wins),
    other_reports: {single_side_cost_0_20pct: Object.fromEntries(Object.entries(wins).map(([win, bounds]) =>
      [win, compareInWindow(days, data, variants.C1, bounds, 0.002)])), ...reported},
    forward_init_state: {date: '2026-11-27', target_position: variants.C1[end - 1],
      restoration_earliest_calendar_date: latestRestore},
    weather_closed_reference_dates: weeks.filter(week => week.day >= days[0] && week.day <= days.at(-1) &&
      days[lowerBound(days, week.day)] !== week.day).map(week => week.date)};
}
