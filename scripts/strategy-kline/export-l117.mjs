#!/usr/bin/env node
// L-117 三地四票 → 策略 K 线数据（view=tiers，A 股、港股各一条权重阶梯；美股固定 43%）。
// 用法：node scripts/strategy-kline/export-l117.mjs
// 收益月与权重直接取 docs/research/three-market-sizing-2026-12-01/results.json 已发布序列
// （f_series.C1.A/H、candidates.C1.returns、B_returns，共 235 个收益月），独立连乘复核 6.81034%／−45.25401%，
// 基准 6.63895%／−58.19788%。逐票原因来自只读的 export-l117-votes.py（不触发研究入口的写入），并与 f_series 逐月比对。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { emit } from './export-l069-l117-io.mjs'
import { reconcileNav } from './lib/reconcile.mjs'
import { buildBarSeries } from './lib/ohlc.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const RES = path.join(ROOT, 'docs/research')
export const INPUTS = {
  results: path.join(RES, 'three-market-sizing-2026-12-01/results.json'),
  votesPy: path.join(ROOT, 'scripts/strategy-kline/export-l117-votes.py'),
  python: path.join(ROOT, 'research-py/.venv/bin/python'),
  forward: path.join(ROOT, 'public/data/three-market-votes.json'),
  csiSnap: path.join(RES, 'cn-us-allocation-2026-11-30/inputs.json.gz'),
  hkSnap: path.join(RES, 'hk-timing-2026-11-30/inputs.json.gz'),
}
export const WEIGHT = { US: 0.43, A: 0.36, H: 0.21 }
const TOL = 1e-6 // 研究值保留到 1e-5 个百分点量级
const FROZEN = { // SPEC 之外的复核基准：RESULTS.md 与评审给出的 5 位小数
  c1: { cagr: 0.0681034, mdd: -0.4525401 },
  b: { cagr: 0.0663895, mdd: -0.5819788 },
}

const sha12 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12)
const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n
const pct = (x, n = 2) => `${(x * 100).toFixed(n)}%`

/** 月度收益 → 净值（含起点 1）与研究同口径统计：年化 = 期末净值^(12/n) − 1，回撤 = 月末峰谷 */
export function compound(months, returns) {
  const nav = [1]
  for (const m of months) {
    const r = returns[m]
    if (!Number.isFinite(r)) throw new Error(`收益月 ${m} 缺值`)
    nav.push(nav[nav.length - 1] * (1 + r))
  }
  let peak = nav[0]
  let mdd = 0
  let peakIdx = 0
  let peakAtTrough = 0
  let troughIdx = 0
  nav.forEach((v, i) => {
    if (v > peak) { peak = v; peakIdx = i }
    const dd = v / peak - 1
    if (dd < mdd) { mdd = dd; peakAtTrough = peakIdx; troughIdx = i }
  })
  const label = j => (j === 0 ? prevMonth(months[0]) : months[j - 1])
  return { nav, cagr: nav[nav.length - 1] ** (12 / months.length) - 1, mdd, peak: label(peakAtTrough), trough: label(troughIdx) }
}

export function nextMonth(m) {
  const [y, mo] = m.split('-').map(Number)
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
}

export function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number)
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`
}

const TICKETS = {
  A: {
    V: '估值票：沪深 300 滚动 PE 处于近 10 年 80% 分位以上为不利',
    T: '趋势票：沪深 300 月末价低于近 10 个月均线为不利',
    L: '资金面票：中国短端利率较 3 个月前升 ≥ 1 个百分点为不利',
    G: '全球票：美国 v2.2 档位为 defense / lean-defense 为不利',
  },
  H: {
    V: '估值票：恒指 PE 处于近 10 年 80% 分位以上为不利',
    T: '趋势票：恒指月末价低于近 10 个月均线为不利',
    L: '资金面票：HIBOR 较 3 个月前升 ≥ 1 个百分点为不利',
    G: '全球票：美国 v2.2 档位为 defense / lean-defense 为不利',
  },
}
const SHORT = { V: '估值票', T: '趋势票', L: '资金面票', G: '全球票' }
const NAMES = { A: '沪深300（A 股）', H: '恒生指数（港股）' }

/** 一个市场的阶梯：只存权重比例变化的月份；reason 逐票写明有利/不利 */
export function buildTiers(market, months, votes, f) {
  const out = []
  let prev = null
  for (const t of months) {
    const v = votes[market][t]
    const share = f[market][t]
    if (Math.abs(v.f - share) > 1e-12) throw new Error(`${market} ${t}：票数导出的 f=${v.f} 与研究发布 f_series=${share} 不一致`)
    const fav = 4 - Object.values(v.unfavorable).reduce((a, b) => a + b, 0)
    if (Math.abs(fav / 4 - share) > 1e-12) throw new Error(`${market} ${t}：有利票数 ${fav} 与 f 不符`)
    if (prev !== null && prev === share) continue
    const lines = ['V', 'T', 'L', 'G'].map(k => `${SHORT[k]}${v.unfavorable[k] ? '不利' : '有利'}`)
    out.push({
      date: t,
      from: prev === null ? null : tierLabel(prev),
      to: tierLabel(share),
      equityShare: share,
      portfolioWeight: round(share * WEIGHT[market], 6),
      reason: `收益月 ${t} 沿用信号月 ${v.signal} 末的四张票：${lines.join('、')}。有利 ${fav}/4，持有${NAMES[market]}满配的 ${pct(share, 0)}（占组合 ${pct(share * WEIGHT[market], 1)}），其余放人民币现金。`,
    })
    prev = share
  }
  return out
}
const tierLabel = share => `${share * 4}/4 张有利（${pct(share, 0)}）`

export function runVotesHelper() {
  if (!fs.existsSync(INPUTS.python)) throw new Error(`缺少 ${path.relative(ROOT, INPUTS.python)}，无法只读导出逐票原因`)
  const out = execFileSync(INPUTS.python, ['-I', INPUTS.votesPy], { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', cwd: ROOT })
  return JSON.parse(out)
}

export function buildL117(votes = runVotesHelper()) {
  const res = JSON.parse(fs.readFileSync(INPUTS.results))
  const months = Object.keys(res.candidates.C1.returns)
  if (months.length !== 235 || months[0] !== '2007-04' || months.at(-1) !== '2026-10') throw new Error('收益月不是 2007-04 至 2026-10 的 235 个月')
  if (JSON.stringify(months) !== JSON.stringify(Object.keys(res.B_returns))) throw new Error('C1 与 B 的收益月不一致')
  if (JSON.stringify(months) !== JSON.stringify(votes.months)) throw new Error('逐票导出的月份与研究不一致')
  const f = res.f_series.C1

  const c1 = compound(months, res.candidates.C1.returns)
  const b = compound(months, res.B_returns)
  const expC1 = res.candidates.C1.main
  const expB = res.B
  const fwd = JSON.parse(fs.readFileSync(INPUTS.forward))

  const tiers = { A: buildTiers('A', months, votes.markets, f), H: buildTiers('H', months, votes.markets, f) }
  const checks = [
    { name: '收益月 235 个，2007-04 至 2026-10', ok: months.length === 235 },
    { name: 'C1 年化/回撤对冻结 6.81034%／−45.25401%（5 位小数）', ok: Math.abs(c1.cagr - FROZEN.c1.cagr) < 1e-7 && Math.abs(c1.mdd - FROZEN.c1.mdd) < 1e-7, detail: `重算 ${pct(c1.cagr, 5)}／${pct(c1.mdd, 5)}` },
    { name: '基准 B 年化/回撤对冻结 6.63895%／−58.19788%（5 位小数）', ok: Math.abs(b.cagr - FROZEN.b.cagr) < 1e-7 && Math.abs(b.mdd - FROZEN.b.mdd) < 1e-7, detail: `重算 ${pct(b.cagr, 5)}／${pct(b.mdd, 5)}` },
    { name: 'C1 回撤峰谷 2007-10 → 2009-02', ok: c1.peak === expC1.peak && c1.trough === expC1.trough, detail: `${c1.peak} → ${c1.trough}` },
    { name: '基准 B 回撤峰谷与 C1 相同（2007-10 → 2009-02）', ok: b.peak === expB.peak && b.trough === expB.trough },
    { name: '逐票导出的有利票比例与 f_series.C1.A/H 逐月相等（235×2）', ok: true },
    { name: '权重阶梯：A 股/港股比例只取 0.25/0.5/0.75/1', ok: ['A', 'H'].every(m => months.every(t => [0.25, 0.5, 0.75, 1].includes(f[m][t]))) },
    { name: '前推文件可读：冻结行、returns、missing 为数组', ok: [fwd.rows, fwd.returns, fwd.missing].every(Array.isArray) },
  ]
  const bad = checks.filter(c => !c.ok)
  if (bad.length) throw new Error(`L-117 对账失败：${bad.map(c => `${c.name}（${c.detail ?? ''}）`).join('；')}`)
  const monthNav = nav => [[prevMonth(months[0]), nav[0]], ...months.map((m, i) => [m, nav[i + 1]])]
  const reconcile = reconcileNav({
    ref: 'docs/research/three-market-sizing-2026-12-01/results.json → candidates.C1.{main,returns}, B, B_returns, f_series.C1',
    expected: { cagr: expC1.cagr, mdd: expC1.mdd, firstDay: prevMonth(expC1.start), lastDay: expC1.end },
    nav: monthNav(c1.nav), tol: TOL, checks,
    stats: { basis: 'periods', yearDays: 12 }, // 年化 = 期末净值^(12/收益月数) − 1，起点为首个收益月的上月末
    basis: 'monthly 人民币全收益组合（美股 43% 固定；A 36%、H 21% 各乘有利票比例，其余人民币现金）；研究引擎已扣资产年费（美 1.0%、A 0.2%、H 0.6%）与调仓成本 0.15% × 换手；回撤按月末净值，起点 = 首个收益月的上月末（记 1）',
  })
  // 基准 B 另做同口径对账（失败则整体不写文件）
  reconcileNav({
    ref: 'results.json → B, B_returns', expected: { cagr: expB.cagr, mdd: expB.mdd, firstDay: prevMonth(expB.start), lastDay: expB.end },
    nav: monthNav(b.nav), tol: TOL, stats: { basis: 'periods', yearDays: 12 }, basis: 'monthly',
  })

  // ---- 行情：月度指数收盘（价格指数，不是研究使用的全收益序列）----
  const barSeries = (market, code, name, snap, snapFile, source) => buildBarSeries({
    seriesId: `${code.toLowerCase()}-price-monthly-${snap.slice(0, 8)}`,
    code, name, currency: market === 'A' ? 'CNY' : 'HKD', adjust: 'none', freq: 'M', dp: 2,
    rows: Object.entries(votes.close[market]).sort(([a], [z]) => (a < z ? -1 : 1)).map(([d, v]) => [d, null, null, null, v]),
    source,
    frozen: { file: path.relative(ROOT, snapFile), sha: snap },
  }).series
  const csi = barSeries('A', '000300', '沪深300（价格指数，月末收盘）', sha12(INPUTS.csiSnap), INPUTS.csiSnap,
    '研究冻结输入 cn-us-allocation-2026-11-30 的 csi_000300 日收盘取月末最后一个交易日。价格指数；组合收益用全收益指数 H00300，两者差在分红。月度 K 线（无开高低）。')
  const hsi = barSeries('H', 'HSI', '恒生指数（价格指数，月末收盘）', sha12(INPUTS.hkSnap), INPUTS.hkSnap,
    '研究冻结输入 hk-timing-2026-11-30 的 yahoo_hsi_daily 日收盘取月末。价格指数；组合收益另含 2800 分红近似与港元兑人民币汇率。月度 K 线（无开高低）。')

  const navPts = nav => [[prevMonth(months[0]), 1], ...months.map((m, i) => [m, round(nav[i + 1], 5)])]
  const nav = { freq: 'M', strategy: navPts(c1.nav), benchmark: navPts(b.nav) }

  const common = {
    identity: {
      study: 'L-117 三地分仓位（预注册 76046f0d）', researchDir: 'docs/research/three-market-sizing-2026-12-01',
      engine: 'run.py port()/engine()（已发布 results.json）', candidate: 'C1 按票数比例',
      benchmark: 'B：固定 43/36/21，月末调回',
    },
    segments: [
      { kind: 'research', from: '2007-04', to: '2026-10', label: '原研究窗口（235 个收益月）' },
      { kind: 'gap', from: nextMonth('2026-10'), to: fwd.since, label: `收益月 ${nextMonth('2026-10')} 至 ${fwd.since}：研究已结束，前推尚无冻结权重（前推首个记录月 ${fwd.since} 的票冻结后才用于 ${nextMonth(fwd.since)} 收益）` },
      { kind: 'forward', from: nextMonth(fwd.since), to: null, label: `正式前推收益月（自 ${nextMonth(fwd.since)}；只记录，凑满 36 个有效冻结月才首次判定）` },
    ],
    reconcile,
  }
  const estimate = fwd.current
  const obsDates = estimate ? Object.values(estimate.markets).flatMap(v => Object.values(v.inputs).map(i => i?.date)).filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() : []
  const estimateAsOf = obsDates.at(-1) ?? fwd.asOf
  const estText = m => {
    const cm = estimate.markets[m]
    return cm.favorable == null ? `${m === 'A' ? 'A 股' : '港股'}缺读数（${Object.entries(cm.votes).filter(([, v]) => v == null).map(([k]) => ({ valuation: '估值', trend: '趋势', liquidity: '资金面', global: '全球' })[k]).join('、')}票），暂无结论` : `${m === 'A' ? 'A 股' : '港股'}有利 ${cm.favorable}/4（${pct(cm.share, 0)}）`
  }
  const currentText = estimate ? `${estimate.month} 当前估计（未冻结，月末才定；读数到 ${estimateAsOf}）：${estText('A')}；${estText('H')}` : '无当月估计'
  const lastSh = m => f[m][months.at(-1)]
  const researchEndText = `研究窗口末（${months.at(-1)}）：A 股有利 ${lastSh('A') * 4}/4（${pct(lastSh('A'), 0)}），港股有利 ${lastSh('H') * 4}/4（${pct(lastSh('H'), 0)}）；美股固定 43%`
  const summaryBase = {
    ruleText: 'A 股、港股各数四张票（本地估值、本地趋势、本地资金面、美国 v2.2 全球票）；有利几张就拿几成（0/25/50/75/100%），不用的放人民币现金。美股固定 43%，不随票变。三个市场按 43/36/21 的满配权重，月末调回。',
    windowLabel: '2007-04 至 2026-10（研究窗口，235 个收益月，月度）',
    tradeCount: null,
    current: researchEndText,
    currentAsOf: '2026-10-30',
    strategy: { cagr: round(c1.cagr, 8), mdd: round(c1.mdd, 8) },
    benchmark: { label: 'B：固定 43/36/21', cagr: round(b.cagr, 8), mdd: round(b.mdd, 8) },
    caveat: '年化只比同平均仓位一直持有多 0.14 个百分点，好处大半来自 2008 年；2015 年起回撤只浅 2.9 个百分点、年化少 0.18，2020 年起少 0.68、2023 年起少 1.57。月度模型权重，不是逐笔成交，没有成交价。',
  }
  const notesBase = [
    '这是组合级结果：年化与回撤属于「美股 43% 固定 + A 股 36%×票比例 + 港股 21%×票比例」的整体，不属于单一市场；A 股与港股各一条条目只拆开展示各自的权重阶梯，数字相同。',
    '美股固定 43%（标普 500 全收益，人民币计价），不随票变化，未单独成条目。',
    '收益月 t 使用信号月 t−1 末的票（已按收益月对齐，不需再移一月）。TierChange.date 为收益月，equityShare 为该市场满配的比例（有利票数 ÷ 4）；占组合比例 = equityShare × 36%（A）或 21%（H）。',
    '月度 K 线：只有月末指数收盘（折线，无开高低）；价格指数，不是研究使用的全收益序列。',
    '净值为月末，起点为 2007-03 收盘记 1；回撤按月末峰谷，没有日内与日度回撤。',
  ]

  const entries = ['A', 'H'].map(m => {
    const mWeight = pct(WEIGHT[m], 0)
    const series = m === 'A' ? csi : hsi
    return {
      entryId: m === 'A' ? 'l117-c1-a' : 'l117-c1-h', rankId: 'l117', view: 'tiers',
      ...common,
      summary: {
        ...summaryBase,
        ruleText: `${summaryBase.ruleText}（本条展示 ${NAMES[m]} 这一腿，满配 ${mWeight}。）`,
      },
      series: [{ seriesId: series.seriesId, code: series.code, name: series.name, role: 'reference' }],
      tiers: tiers[m],
      nav,
      notes: [...notesBase, `四张票的判定：${Object.values(TICKETS[m]).join('；')}。`, `tiers.equityShare 是该腿本地满配比例（有利票数 ÷ 4），tiers.portfolioWeight 是占组合的目标权重（× ${mWeight}），都是按收益月的目标，未计月内漂移，不是实际暴露；剩余部分为人民币现金。`],
    }
  })

  // ---- 前推：冻结行（rows/returns）与当前估计（current）分开；读数与冻结月随源文件增加，不固定 ----
  const returnsSorted = [...fwd.returns].sort((x, y) => (x.month < y.month ? -1 : 1))
  const rowByMonth = new Map(fwd.rows.map(r => [r.month, r]))
  const voteName = { valuation: '估值票', trend: '趋势票', liquidity: '资金面票', global: '全球票' }
  const fwdTiers = []
  for (const m of ['A', 'H']) {
    let prev = null
    for (const r of returnsSorted) {
      const share = m === 'A' ? r.fA : r.fH
      if (share == null || share === prev) continue
      const row = rowByMonth.get(r.signalMonth)
      const votesText = r.signalStatus === 'frozen' && row
        ? `信号月 ${r.signalMonth} 末冻结的票：${Object.entries(row.markets[m].votes).map(([k, v]) => `${voteName[k]}${v ? '不利' : '有利'}`).join('、')}。`
        : `信号月 ${r.signalMonth} 缺读数（missing），沿用${r.carryFrom ?? '无前月，按固定 43/36/21'}的冻结权重。`
      fwdTiers.push({
        date: r.month, from: prev === null ? null : `${NAMES[m]} ${tierLabel(prev)}`, to: `${NAMES[m]} ${tierLabel(share)}`,
        equityShare: share, portfolioWeight: round(share * WEIGHT[m], 6),
        reason: `冻结的目标权重，收益月 ${r.month}。${votesText}有利 ${share * 4}/4，持有${NAMES[m]}满配的 ${pct(share, 0)}（占组合 ${pct(share * WEIGHT[m], 1)}）；不是已实现收益。`,
      })
      prev = share
    }
  }
  fwdTiers.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
  const frozenMonths = fwd.rows.map(r => r.month)
  const firstRecorded = fwd.since
  const lastRecorded = [frozenMonths.at(-1), estimate?.month].filter(Boolean).sort().at(-1) ?? firstRecorded
  const fchecks = [
    { name: `冻结行 ${fwd.rows.length}、returns ${fwd.returns.length}、missing ${fwd.missing.length}（随前推增加）`, ok: fwdTiers.length === 0 || returnsSorted.length > 0 },
    { name: '冻结行与 returns 的月份都不早于 since，且信号月 + 1 = 收益月', ok: fwd.rows.every(r => r.month >= fwd.since) && fwd.returns.every(r => r.month === nextMonth(r.signalMonth) && r.signalMonth >= fwd.since) },
    { name: '首个收益月不早于 since 的下一月（2026-12 记录月 → 最早 2027-01 收益）', ok: returnsSorted.every(r => r.month >= nextMonth(fwd.since)) },
    { name: '当前估计未冻结（tierStatus=estimate）且当月不在冻结行中', ok: !estimate || (estimate.tierStatus === 'estimate' && !rowByMonth.has(estimate.month)) },
    { name: '区间不倒置：记录月首 ≤ 末', ok: firstRecorded <= lastRecorded, detail: `${firstRecorded} → ${lastRecorded}` },
  ]
  const forward = {
    entryId: 'l117-forward', rankId: 'l117', view: 'tiers',
    identity: { ...common.identity, study: 'L-117 前推（2026-12 起，只记录不操作）' },
    summary: {
      ruleText: summaryBase.ruleText,
      windowLabel: `前推自 ${fwd.since}（记录月；冻结行 ${fwd.rows.length} 条，收益月目标权重 ${fwd.returns.length} 条，missing ${fwd.missing.length} 条）`,
      tradeCount: null,
      current: currentText,
      currentAsOf: estimateAsOf,
      strategy: { cagr: null, mdd: null },
      benchmark: { label: 'B：固定 43/36/21', cagr: null, mdd: null },
      caveat: '前推只有目标权重与当前估计，没有收益：「当前」是月中估计，月末才冻结，之前会变，不计入判定；冻结的目标权重也不是已实现收益。缺读数的票不能当有利或不利。本文件是导出时的快照，不随前推自动刷新。',
    },
    segments: common.segments.filter(s => s.kind !== 'research'),
    series: [],
    tiers: fwdTiers,
    reconcile: {
      mode: 'readings-only',
      ref: 'public/data/three-market-votes.json → rows, returns, missing, current',
      expected: { cagr: null, mdd: null, firstDay: firstRecorded, lastDay: lastRecorded },
      recomputed: { cagr: null, mdd: null, firstDay: firstRecorded, lastDay: lastRecorded },
      tol: 0,
      checks: fchecks,
      basis: '前推只记录票与目标权重，无净值、无收益；只核对冻结行、收益月与估计状态，不报年化与回撤。源文件外壳 asOf=' + fwd.asOf + '，当前估计读数到 ' + estimateAsOf,
    },
    notes: [
      `前推记录的是月末四张票冻结后的目标权重，不是已实现收益；首次判定需 36 个有效冻结月（名义 ${fwd.firstJudge}）。`,
      `三个日期不同：源数据外壳截至 ${fwd.asOf}；当前估计读数到 ${estimateAsOf}；已冻结收益月 ${returnsSorted.length ? `${returnsSorted[0].month} 至 ${returnsSorted.at(-1).month}` : '暂无（最早 ' + nextMonth(fwd.since) + '）'}。`,
      'tiers 里 A 股与港股合在一个列表，from/to 带市场名；portfolioWeight = 满配比例 × 36%（A）或 21%（H）。',
      ...(estimate ? [
        `估计来源：${Object.entries(estimate.markets).map(([m, v]) => `${m}：PE ${v.inputs.pe.value ?? '缺'}（${v.inputs.pe.date ?? '—'}）、价格 ${v.inputs.price.value}、利率 ${v.inputs.rate.value}（3 个月前 ${v.inputs.ratePrev3.value}）`).join('；')}。`,
        `美国 v2.2 全球票档位：${estimate.markets.A.inputs.tier.value}（${estimate.markets.A.inputs.tier.status}）。`,
      ] : []),
    ],
  }
  if (forward.reconcile.checks.some(c => !c.ok)) throw new Error(`前推对账失败：${forward.reconcile.checks.filter(c => !c.ok).map(c => c.name)}`)
  return { entries, forward, bars: [csi, hsi] }
}

export function main() {
  const { entries, forward, bars } = buildL117()
  const out = []
  for (const b of bars) out.push(emit(`strategy-kline/bars/${b.seriesId}.json`, b, { asOf: '2026-10-30' }))
  for (const e of entries) out.push(emit(`strategy-kline/${e.entryId}.json`, e, { asOf: '2026-10-30' }))
  out.push(emit('strategy-kline/l117-forward.json', forward, { asOf: forward.summary.currentAsOf }))
  for (const o of out) console.log(`${o.file}  ${o.bytes} B  gzip ${o.gzip} B`)
  const r = entries[0].reconcile
  console.log(`对账 L-117 C1：expected ${pct(r.expected.cagr, 5)}／${pct(r.expected.mdd, 5)}  recomputed ${pct(r.recomputed.cagr, 5)}／${pct(r.recomputed.mdd, 5)}`)
  const s = entries[0].summary.benchmark
  console.log(`基准 B：expected 6.63895%／-58.19788%  recomputed ${pct(s.cagr, 5)}／${pct(s.mdd, 5)}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
