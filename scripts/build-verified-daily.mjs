// 只摘录 L-157 和各原研究已发布的汇总，避免向浏览器发送整份报告或混用旧研究的夏普、分段数据。
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const target = new URL('../src/features/strategy-lab/data/verified-daily.json', import.meta.url)
const stats = ({ cagr, mdd, sharpe }) => ({ cagr, mdd, sharpe })
const comparator = ({ cagr, mdd, sharpe, d_cagr, d_mdd, pass }) => {
  if (![cagr, mdd, sharpe, d_cagr, d_mdd].every(Number.isFinite) || typeof pass !== 'boolean') {
    throw new Error('第二对照字段不完整')
  }
  return { cagr, mdd, sharpe, d_cagr, d_mdd, pass }
}
const selected = {
  us: ['L-007/v2.2', 'SPEC-CAP80', 'L-077/K1', 'L-077/K2', 'L-078/R2', 'L-078/R1', 'L-078/B', 'L-078/R2-nosustain'],
  cn: ['L-092/C1', 'L-092/C2', 'L-096/C1', 'L-096/C2', 'L-117/C1', 'L-117/C2'],
  alt: ['L-098/C1', 'L-098/C2'],
}
const daily = {}
for (const [dir, ids] of Object.entries(selected)) {
  const file = new URL(`../docs/research/full-rebacktest-2026-12-22/${dir}/results.json`, import.meta.url)
  const report = JSON.parse(readFileSync(file, 'utf8'))
  for (const id of ids) {
    const matches = report.filter(x => x.id === id)
    if (matches.length !== 1 || matches[0].freq !== 'D') throw new Error(`缺少唯一的日频结果 ${id}`)
    const x = matches[0]
    const { window, strategy, benchmark, d_cagr, d_mdd, pass } = x
    const row = { window, strategy: stats(strategy), benchmark: stats(benchmark), d_cagr, d_mdd, pass, crisis2008: x.crisis?.['2008']?.strategy_mdd ?? null }
    if (id === 'L-007/v2.2') {
      const s = x.segments['2015+']
      if (![s.cagr, s.bench_cagr, s.d_cagr].every(Number.isFinite)) throw new Error('缺少 v2.2 的 2015 年以来分段')
      row.since2015 = { cagr: s.cagr, benchmark: s.bench_cagr, d_cagr: s.d_cagr }
    }
    if (id.startsWith('L-078/')) {
      const s = x.segments['2010+']
      row.since2010 = { cagr: s.cagr, benchmark: s.bench_cagr }
    }
    if (id.startsWith('L-077/') || id === 'L-078/R2' || id === 'L-078/R1') {
      const label = id.startsWith('L-077/') ? '现行 v2.2（同口径）' : '现行 v2.2（不回补、无管理期货）'
      row.v22 = comparator(x.alt_benchmarks.find(b => b.name === label))
    }
    if (dir === 'cn') {
      const s = x.segments['2020+']
      row.since2020 = { cagr: s.cagr, benchmark: s.b_cagr }
    }
    if (id.startsWith('L-092/')) row.equalWeight = comparator(x.alt_benchmarks.find(b => b.name === '五类等权（每月调回）'))
    if (id.startsWith('L-096/') || id.startsWith('L-117/') || id === 'L-007/v2.2' || id === 'SPEC-CAP80') {
      row.sameExposure = comparator(x.same_exposure)
    }
    daily[id] = row
  }
}
// 只取已发布的汇总数，保留精度。不读逐日行情，不把原报告中的净值曲线打包到页面。
const published = dir => JSON.parse(readFileSync(new URL(`../docs/research/${dir}/results.json`, import.meta.url), 'utf8'))
const pair = (ann, mdd) => {
  if (![ann, mdd].every(Number.isFinite)) throw new Error('对照缺少已发布的年化或回撤')
  return { cagr: ann, mdd }
}
const pct = x => pair(x.ann * 100, x.mdd * 100)
const { candidates } = JSON.parse(readFileSync(new URL('objective-rescore.json', target), 'utf8'))
function checkSample(id, n, counts) {
  if (!Number.isSafeInteger(n) || n < 1 || counts.some(count => count !== n)) {
    throw new Error(`${id} 候选与对照的样本数不一致`)
  }
}
function checkCandidate(id, window, strategy) {
  const rows = candidates.filter(c => c.study + '/' + c.key === id)
  if (rows.length !== 1 || !isDeepStrictEqual(rows[0].window, window) ||
      !['cagr', 'mdd'].every(k => Number.isFinite(rows[0][k]) && Math.abs(rows[0][k] - strategy[k]) <= 0.005)) {
    throw new Error(`${id} 与原复算候选的区间或指标不一致`)
  }
  return strategy
}
const hk = published('hk-short-south-2026-11-28')
const hkWindow = name => {
  const x = hk.summaries.C1[name]
  const [start, end, n] = hk.windows[name]
  checkSample('L-058/' + name, n, [x.days])
  const read = k => pair(100 * x['ann_ret_' + k], 100 * x['mdd_' + k])
  const strategy = read('C')
  if (name === 'main') checkCandidate('L-058/C1', [start, end], strategy)
  return { window: [start, end], strategy, hold: read('B100'), sameExposure: read('Bavg') }
}
const rotation = published('rotation-generalize-2026-11-30')
const pool = key => {
  const x = rotation[key]
  const id = 'L-099/' + key
  checkSample(id, x.n_days, [x.stats.n, x.H.n, x.EW.n])
  const strategy = checkCandidate(id, x.window, pct(x.stats))
  return { window: x.window, strategy, hold: pct(x.H), equalWeight: pct(x.EW) }
}
// L-102 以百分点发布，L-106 以比例发布。保留各候选的原精度，算完差值再舍入。
const allocation = published('cn-us-allocation-2026-11-30')
const combo = published('cross-market-combo-2026-11-30')
checkSample('L-102', allocation.n, [allocation.stats.C1.n, allocation.stats.U.n])
checkSample('L-106', combo.window.main[2], [combo.main.C1.n, combo.main.C2.n, combo.main.SPXi.n])
const controls = {
  'L-058/C1': hkWindow('main'),
  'L-058/holdout': hkWindow('holdout'),
  'L-099/C1': pool('C1'),
  'L-099/C2': pool('C2'),
  'L-102': {
    C1: checkCandidate('L-102/C1', allocation.window, pair(allocation.stats.C1.ann, allocation.stats.C1.mdd)),
    market: pair(allocation.stats.U.ann, allocation.stats.U.mdd),
  },
  'L-106': {
    C1: checkCandidate('L-106/C1', combo.window.main.slice(0, 2), pct(combo.main.C1)),
    C2: checkCandidate('L-106/C2', combo.window.main.slice(0, 2), pct(combo.main.C2)),
    market: pct(combo.main.SPXi),
  },
}

for (const [file, data] of [[target, daily], [new URL('published-controls.json', target), controls]]) {
  if (process.argv.includes('--check')) {
    if (!isDeepStrictEqual(data, JSON.parse(readFileSync(file, 'utf8')))) throw new Error('请重新运行 node scripts/build-verified-daily.mjs')
  } else {
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
  }
}
