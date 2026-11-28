import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const schema = json(join(here, '../results.schema.json'));
const manifest = json(join(here, '../../../../data-raw/hk-short-south/inputs-manifest.json'));
const deterministicTolerance = 1e-9;
const missing = undefined;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function record() {
  const differences = [];
  const counts = {};
  const count = (group, key) => {
    const totals = counts[group] ??= {checked: 0, differences: 0};
    totals[key]++;
  };
  function compare(group, path, main, replica, n) {
    if (isObject(main) && isObject(replica)) {
      for (const key of new Set([...Object.keys(main), ...Object.keys(replica)])) {
        compare(group, `${path}.${key}`, main[key], replica[key], n);
      }
      return;
    }
    if (Array.isArray(main) && Array.isArray(replica)) {
      compare(group, `${path}.length`, main.length, replica.length);
      for (let i = 0; i < Math.max(main.length, replica.length); i++) {
        compare(group, `${path}[${i}]`, main[i], replica[i], n);
      }
      return;
    }
    count(group, 'checked');
    let tolerance;
    let delta;
    const numeric = Number.isFinite(main) && Number.isFinite(replica);
    if (numeric) {
      delta = Math.abs(main - replica);
      if (n) {
        if (Math.min(main, replica) < 0 || Math.max(main, replica) > 1) throw new Error(`Invalid probability at ${path}`);
        const p = (main + replica) / 2;
        tolerance = 3 * Math.sqrt(p * (1 - p) / n) + 1 / n;
      } else tolerance = deterministicTolerance;
    }
    if (numeric ? delta <= tolerance : main === replica && main !== missing) return;
    count(group, 'differences');
    differences.push({group, path, reference: main === missing ? {missing: true} : main,
      replication: replica === missing ? {missing: true} : replica,
      ...(numeric ? {absolute_difference: delta, tolerance, ...(n ? {N: n} : {})} : {})});
  }
  return {compare, differences, counts};
}

const summarySchema = schema.properties.summaries.additionalProperties.additionalProperties.properties;
const summaryFields = Object.keys(summarySchema);
const summariesToReplication = {C1: 'C1', D4MED: 'D4MED', delay1w: 'delay1w', E2_q80: 'p80', E2_q95: 'p95',
  E2b: 'E2b', dur4: 'dur4', dur6: 'dur6', dur13: 'dur13', dur26: 'dur26', E1: 'E1', E5: 'E5', E6: 'E6'};
const windowNames = ['main', 'H1', 'H2', 'holdout'];
const pick = (object, keys) => Object.fromEntries(keys.map(key => [key, object?.[key]]));
const median = xs => xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;

function summary(replication) {
  if (!replication) return missing;
  const portfolios = [['C', 'C1'], ['Bavg', 'Bavg'], ['B100', 'B100']];
  const result = {sigma_ratio: replication.sigma_ratio, w_bar: replication.avg_w,
    p_reduced: replication.p_reduced, jensen: replication.jensen, trade_days: replication.trades, days: replication.days};
  for (const [mainName, replicaName] of portfolios) {
    const portfolio = replication[replicaName];
    if (!portfolio) continue;
    result[`vol_${mainName}`] = portfolio.volatility;
    result[`sharpe_${mainName}`] = portfolio.sharpe;
    result[`ann_ret_${mainName}`] = portfolio.annualized_return;
    result[`mdd_${mainName}`] = portfolio.mdd;
    result[`mdd_${mainName}_peak_trough`] = [portfolio.peak, portfolio.trough];
  }
  return result;
}

function verdict(r) {
  const L = r.main?.downside;
  const main = summary(r.main);
  const holdout = summary(r.holdout);
  const year = L?.largest_saving_leg?.trough.slice(0, 4);
  return {
    tier: r.decision?.tier, fail_condition: r.decision?.fail, G: r.decision?.G,
    G3_K: r.G3?.K, G3_p: r.G3?.p, G3_ratio_median: r.G3 && median(r.G3.shifts.map(x => x.sigma_ratio).sort((a, b) => a - b)),
    L_rel: L?.L_rel, L_vs_B100_report_only: L?.L_B100,
    drawdown_episodes: L?.legs.map(row => pick(row, ['peak', 'trough', 'B100', 'C1', 'Bavg', 'delta', 'open_at_window_end'])),
    concentration_share: L?.concentration, leave_max_out_L_rel: L?.L_rel_without_largest,
    leave_one_out_L_rel: L?.leave_one_out.map(x => x.L_rel), max_delta_episode_year: year,
    downgrade_concentration: r.decision?.downgrade.concentration,
    V1: Object.fromEntries([4, 6, 13, 26].map(key => [key, pick(summary(r.durations?.[key]), ['sigma_ratio', 'sharpe_C', 'sharpe_Bavg'])])),
    V1_bad_count: r.decision?.V1_failures.length, downgrade_V1: r.decision?.downgrade.V1,
    holdout_veto: r.decision?.downgrade.holdout_veto,
    holdout: pick(holdout, ['sigma_ratio', 'sharpe_C', 'sharpe_Bavg', 'mdd_C', 'mdd_Bavg', 'w_bar', 'p_reduced', 'jensen']),
    first_sentence_numbers: {X_sigma_ratio_main: main?.sigma_ratio, jensen_main: main?.jensen,
      Y_mdd_shallower_pp: r.main && r.main.mdd_saving * 100, Z_episode_year_max_saving: year,
      holdout_p_reduced: holdout?.p_reduced, holdout_w_bar: holdout?.w_bar},
  };
}

function reports(r) {
  const cost = summary(r.other_reports?.single_side_cost_0_20pct.main);
  const sig = {C1: 'D4VW', D4MED: 'D4MED', E2_q80: 'p80', E2_q95: 'p95', E2b: 'E2b'};
  return {
    'cost_0.20pct_main': pick(cost, ['sigma_ratio', 'sharpe_C', 'sharpe_Bavg', 'mdd_C', 'mdd_Bavg']),
    reduced_days_by_year: r.other_reports && Object.fromEntries(Object.entries(r.other_reports.annual).map(([year, stats]) => [year, stats.reduced_days])),
    rolling_252d_reduced_share: r.other_reports?.rolling_252d_reduced_share,
    episodes: Object.fromEntries(Object.entries(sig).map(([k, id]) => [k, pick(r.signal?.rules[id]?.episodes, ['total', 'main', 'holdout'])])),
  };
}

function mechanism(r) {
  const byWindow = (windows, fields) => Object.fromEntries(windows.map(key => [key, fields(r.mechanism?.[key])]));
  return {
    corr_D4VW_vs_4w_tracker_return: byWindow(['main', 'holdout', 'all_evaluable'], row =>
      ({corr: row?.d4vw_return_correlation, n_weeks: row?.observations})),
    trigger_episodes_up_4w_before: byWindow(['main', 'holdout'], row =>
      ({episodes: row?.trigger_episodes_with_return, up_before: row?.prior_4w_positive, share: row?.prior_4w_positive_share})),
    top20_proxy_contribution: byWindow(['main', 'holdout'], row =>
      ({trigger_weeks: row?.triggering_weeks, median_share_of_D4VW_from_top20: row?.top_20_short_value.median_share})),
    supplementary_factorlab_mcap_split: r.mechanism?.supplementary_factorlab_mcap_split,
    prereg_7_5_mechanism_wording_triggered: r.mechanism?.mechanical_price_effect_statement_required,
  };
}

function deterministic(main, r, check) {
  for (const key of ['study', 'prereg_commit']) check('identity', key, main[key], r[key]);
  check('input_check', 'input_check.sfc_files', main.input_check.sfc_files, r.signal?.files);
  check('input_check', 'input_check.mismatch', main.input_check.mismatch, []);
  check('input_check', 'input_check.inputs_manifest', main.input_check.inputs_manifest,
    Object.fromEntries(Object.keys(manifest).map(key => [key, r.hashes?.[`prices/${key}`]])));
  check('price_check', 'price_check.primary', main.price_check.primary, r.asset_sources?.primary_method);
  for (const [key, replicaKey] of Object.entries({primary_days: 'return_days', first: 'first_return_day', last: 'last_return_day'})) {
    check('price_check', `price_check.${key}`, main.price_check[key], r.asset_audit?.[replicaKey]);
  }
  check('price_check', 'price_check.eastmoney_dividends', main.price_check.eastmoney_dividends,
    r.asset_audit?.dividends_hkd.map(x => [x.date, x.hkd_per_unit]));
  const sheet = r.asset_audit?.hsi_factsheet;
  const sheetValues = sheet && Object.fromEntries(Object.entries(sheet.values).map(([key, row]) => [key,
    pick(row, ['tracker_TR', 'HSI_TRI_factsheet', 'diff_pp'])]));
  const sheetMain = main.price_check.third_source_hsi_tri_factsheet;
  check('price_check', 'price_check.third_source_hsi_tri_factsheet', pick(sheetMain, ['values', 'tolerance_pp_per_year', 'within_tolerance']),
    sheet && {...pick(sheet, ['tolerance_pp_per_year', 'within_tolerance']), values: sheetValues});

  check('windows', 'windows', main.windows, Object.fromEntries(Object.entries(r.historical_windows ?? {}).map(([key, w]) => [key, [w.start, w.end, w.days]])));
  for (const [mainRule, replicaRule] of Object.entries(summariesToReplication)) {
    const windows = mainRule === 'E1' ? ['E1_main', 'holdout'] : windowNames;
    for (const win of windows) {
      const path = `summaries.${mainRule}.${win}`;
      const rawMain = main.summaries?.[mainRule]?.[win];
      const replica = summary(r.summaries?.[replicaRule]?.[win]);
      // A missing expected leaf is reported even when both objects omit it.
      for (const key of summaryFields) check('summaries', `${path}.${key}`, rawMain?.[key], replica?.[key]);
      for (const extra of Object.keys(rawMain ?? {}).filter(key => !summaryFields.includes(key))) {
        check('summaries', `${path}.${extra}`, rawMain[extra], missing);
      }
    }
    for (const win of Object.keys(main.summaries?.[mainRule] ?? {}).filter(key => !windows.includes(key))) {
      check('summaries', `summaries.${mainRule}.${win}`, main.summaries[mainRule][win], missing);
    }
  }
  for (const rule of Object.keys(main.summaries ?? {}).filter(key => !(key in summariesToReplication))) {
    check('summaries', `summaries.${rule}`, main.summaries[rule], missing);
  }
  check('verdict', 'verdict', main.verdict, verdict(r));
  check('reports', 'reports', main.reports, reports(r));

  const mainMechanism = {...main.mechanism};
  if (/^未做（/.test(mainMechanism.supplementary_factorlab_mcap_split)) mainMechanism.supplementary_factorlab_mcap_split = 'not_computed';
  check('mechanism', 'mechanism', mainMechanism, mechanism(r));
  check('clarify1', 'CLARIFY-1.E4', 'not_computed', r.explorations?.E4);
}

const sensitivityFields = {iid_H0: 'iid_H0_at_1.00', garch_H0: 'garch_H0_at_1.00',
  'garch_H1_vol1.3': 'garch_vol1.3_at_1.00', 'garch_H1_vol1.5': 'garch_vol1.5_at_1.00'};

function simulationChecks(frozen, replica, check) {
  const historical = replica.simulation_C1;
  const forward = replica.forward_threshold;
  const refHistory = frozen.simulation_C1;
  const refForward = frozen.forward_threshold;
  const n = refHistory.n;
  check('simulation_structure', 'simulation_C1.n', n, historical?.n);
  check('simulation_structure', 'simulation_C1.seed', refHistory.seed, historical?.seed);
  check('simulation_structure', 'simulation_C1.span_days', refHistory.span[2], historical?.span_days);
  check('simulation_structure', 'forward_threshold.n', n, forward?.n);
  check('simulation_structure', 'forward_threshold.seed', refHistory.seed, forward?.seed);
  check('simulation_structure', 'forward_threshold.c', refForward.c, forward?.c);
  const proxy = forward?.proxy_segment;
  for (const key of ['start', 'end', 'days', 'episodes_in_segment']) {
    check('simulation_structure', `forward_threshold.proxy_segment.${key}`,
      refForward.proxy_segment[key], proxy?.[key === 'episodes_in_segment' ? 'episodes' : key]);
  }
  const section = refForward.sensitivity_all_segments;
  const replicas = forward?.sensitivity_all_segments;
  check('simulation_structure', 'forward_threshold.sensitivity.n_segments', section.n_segments, replicas?.n_segments);

  const rate = (path, a, b) => check('monte_carlo_vs_frozen', path, a, b, n);
  const rates = (path, a, b) => {
    for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) rate(`${path}.${key}`, a?.[key], b?.[key]);
  };
  rates('forward_threshold.proxy.pass_rates_at_c', refForward.pass_rates_at_c, proxy?.pass_rates_at_c);
  rates('forward_threshold.proxy.pass_rates_at_1', refForward['pass_rates_at_1.00'], proxy?.pass_rates_at_1);
  rates('forward_threshold.proxy.mdd_not_deeper_rate', refForward.mdd_not_deeper_rate, proxy?.mdd_not_deeper_rate);

  const segment = (reference, row, path, referenceOnly = false) => {
    for (const key of ['within_main', 'episodes_in_segment', 'days', 'c']) if (key in reference) {
      const group = referenceOnly && key === 'c' ? 'simulation_report_only' : 'simulation_structure';
      check(group, `${path}.${key}`, reference[key], row?.[key === 'episodes_in_segment' ? 'episodes' : key]);
    }
    for (const [replicaKey, refKey] of Object.entries(sensitivityFields)) {
      rate(`${path}.pass_rates_at_1.${replicaKey}`, reference[refKey], row?.pass_rates_at_1[replicaKey]);
    }
  };
  for (const row of section.segments) {
    segment(row, replicas?.segments.find(actual => actual.segment_index === row.segment_index),
      `forward_threshold.sensitivity.segments[${row.segment_index}]`);
  }
  segment(section.reference_last_36m_of_main, replicas?.reference_last_36m_of_main, 'forward_threshold.sensitivity.reference_last_36m_of_main', true);
  const names = {concentration: 'downgrade_concentration', V1: 'downgrade_V1',
    '历史核对未证伪': 'tier:历史核对未证伪', '历史核对部分成立': 'tier:历史核对部分成立',
    '不稳定': 'tier:不稳定', '不通过': 'tier:不通过'};
  const historicalRateKeys = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'joint_G1_G6', 'concentration', 'V1',
    'holdout_veto', '历史核对未证伪', '历史核对部分成立', '不稳定', '不通过'];
  for (const [scenario, reference] of Object.entries(refHistory.results)) {
    for (const key of historicalRateKeys) {
      rate(`simulation_C1.results.${scenario}.${key}`, reference[names[key] ?? key] ?? 0, historical?.results[scenario]?.rates[key]);
    }
  }
}

function compareResults(main, replica, frozen) {
  const report = record();
  deterministic(main, replica, report.compare);
  simulationChecks(frozen, replica, report.compare);
  const reportOnlyGroups = new Set(['simulation_report_only', 'monte_carlo_vs_frozen']);
  const differences = report.differences.map(row => ({...row, report_only: reportOnlyGroups.has(row.group)}));
  const reportOnly = differences.filter(row => row.report_only).length;
  return {tolerance: {deterministic: deterministicTolerance, probability: '3 * sqrt(p_avg * (1 - p_avg) / N) + 1 / N'},
    blocking_differences: differences.length - reportOnly, report_only_differences: reportOnly, counts: report.counts, differences};
}

function selfTest(main, replica, frozen) {
  const baseline = compareResults(main, replica, frozen);
  const edited = structuredClone(replica);
  const mainVol = main.summaries.C1.main.vol_B100;
  edited.summaries.C1.main.B100.volatility = mainVol + 2e-9;
  edited.summaries.C1.H1.B100.volatility = main.summaries.C1.H1.vol_B100 + 5e-10;
  edited.decision.G.G3 = !main.verdict.G.G3;
  delete edited.summaries.C1.H2.B100.peak;
  edited.forward_threshold.proxy_segment.pass_rates_at_c.garch_H0 = 0.5;
  const diff = compareResults(main, edited, frozen).differences;
  assert.ok(diff.some(x => x.path === 'summaries.C1.main.vol_B100' && x.tolerance === 1e-9));
  assert.ok(!diff.some(x => x.path === 'summaries.C1.H1.vol_B100'));
  assert.ok(diff.some(x => x.path === 'verdict.G.G3'));
  assert.ok(diff.some(x => x.path === 'summaries.C1.H2.mdd_B100_peak_trough[0]' && x.replication.missing));
  assert.ok(diff.some(x => x.path === 'forward_threshold.proxy.pass_rates_at_c.garch_H0' && x.N === 2000 && x.report_only));
  assert.ok(!baseline.differences.some(x => x.path === 'forward_threshold.proxy.pass_rates_at_c.garch_H0'));
  console.log('5 self-tests passed: deterministic threshold, within tolerance, Boolean, missing date, Monte Carlo.');
}

const args = process.argv.slice(2);
const paths = args.filter(value => !value.startsWith('--'));
const main = json(paths[0] ?? join(here, '../results.json'));
const replica = json(paths[1] ?? join(here, 'results.json'));
const frozen = json(paths[2] ?? join(here, '../diag-results.json'));
if (args.includes('--self-test')) selfTest(main, replica, frozen);
else {
  const report = compareResults(main, replica, frozen);
  console.log(JSON.stringify(report, null, 2));
  if (report.blocking_differences) process.exitCode = 1;
}
