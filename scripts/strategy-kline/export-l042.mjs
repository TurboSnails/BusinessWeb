#!/usr/bin/env node
// L-042 风格轮动 R2（除美国发达市场）→ 策略 K 线数据（view=rotation，无行情）：主样本与锁箱各一条。
// 用法：node scripts/strategy-kline/export-l042.mjs
// 引擎：docs/research/style-rotation-2026-11-28/run.py 的 weights(df,'R2',months)/simulate（经只读 export-l042-data.py 导入，不写 results.json）。
// 本脚本另用 JS 独立重放「权重 → 漂移 → 换手 → 扣费净收益」，并从落盘净值重算年化、回撤，对 results.json / confirm/results.json 对账。
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { writeKlineFile, sizeLine } from './lib/envelope.mjs'
import { reconcileNav, reconcileLine, roundtripCheck, sigNav, navStats } from './lib/reconcile.mjs'
import { ROOT, runPython, pct, spct, round, near, prevMonth } from './export-e-common.mjs'

const RES = path.join(ROOT, 'docs/research/style-rotation-2026-11-28')
export const INPUTS = {
  py: path.join(ROOT, 'scripts/strategy-kline/export-l042-data.py'),
  results: path.join(RES, 'results.json'),
  confirm: path.join(RES, 'confirm/results.json'),
}
const TOL = 1e-6
const COST = 0.001
const LEGS = ['V+', 'V-', 'M+', 'M-', 'P+', 'P-', 'I+', 'I-', 'S+', 'S-']
const FACTORS = {
  V: { f: '价值', pos: '大盘价值', neg: '大盘成长' },
  M: { f: '动量', pos: '大盘动量赢家', neg: '大盘动量输家' },
  P: { f: '盈利', pos: '大盘高盈利', neg: '大盘低盈利' },
  I: { f: '投资', pos: '大盘保守投资', neg: '大盘激进投资' },
  S: { f: '规模', pos: '小盘', neg: '大盘' },
}
const legName = leg => FACTORS[leg[0]][leg[1] === '+' ? 'pos' : 'neg']

/** 研究 simulate 的 JS 重放：每月 net = (1 + w·r)(1 − cost·Σ|w − 漂移权重|) − 1，首月换手 1 */
export function replay(weights, legRet) {
  let prev = null
  const net = [], to = []
  weights.forEach((w, i) => {
    const wv = LEGS.map(c => w[c]), rv = LEGS.map(c => legRet[i][c])
    const t = prev === null ? 1 : wv.reduce((a, x, k) => a + Math.abs(x - prev[k]), 0)
    const g = wv.reduce((a, x, k) => a + x * rv[k], 0)
    net.push((1 + g) * (1 - COST * t) - 1)
    to.push(t)
    const grown = wv.map((x, k) => x * (1 + rv[k]))
    const sum = grown.reduce((a, x) => a + x, 0)
    prev = grown.map(x => x / sum)
  })
  return { net, to }
}

/** 由四舍五入到 1e-10 的月收益差之和，独立推出目标权重（PREREG：>0 持正向腿，<0 持反向腿，=0 各一半） */
export function expectedWeights(pairDiff) {
  const w = Object.fromEntries(LEGS.map(c => [c, 0]))
  for (const [k, d] of Object.entries(pairDiff)) {
    if (d > 0) w[`${k}+`] += 0.2
    else if (d < 0) w[`${k}-`] += 0.2
    else { w[`${k}+`] += 0.1; w[`${k}-`] += 0.1 }
  }
  return w
}

const compoundNav = net => net.reduce((nav, r) => [...nav, nav.at(-1) * (1 + r)], [1])
const monthNav = (months, nav) => [[prevMonth(months[0]), nav[0]], ...months.map((m, i) => [m, nav[i + 1]])]

function periodsOf(s) {
  return s.months.map((h, i) => {
    const picks = LEGS.filter(c => s.weights[i][c] > 0).map(c => {
      const F = FACTORS[c[0]], d = s.pairDiff[i][c[0]]
      const why = d === 0 ? `${F.f}：近 12 月（${F.pos}−${F.neg}）月收益差之和为 0，两腿各一半` : `${F.f}：近 12 月（${F.pos}−${F.neg}）月收益差之和 ${spct(d, 1)}，持${legName(c)}`
      return { code: c, name: legName(c), weight: round(s.weights[i][c], 6), ret: round(s.legRet[i][c], 6), why }
    })
    return { decided: s.signal[i], from: h, to: h, picks, ret: round(s.net[i], 6), benchRet: round(s.baseNet[i], 6), turnover: round(s.turnover[i], 6) }
  })
}

function buildOne(s, o) {
  const months = s.months
  // JS 独立重放
  const wDiff = Math.max(...s.months.flatMap((_, i) => LEGS.map(c => Math.abs(s.weights[i][c] - expectedWeights(s.pairDiff[i])[c]))))
  const rep = replay(s.weights, s.legRet)
  const netDiff = Math.max(...rep.net.map((x, i) => Math.abs(x - s.net[i])))
  const toDiff = Math.max(...rep.to.map((x, i) => Math.abs(x - s.turnover[i])))
  const baseW = months.map(() => Object.fromEntries(LEGS.map(c => [c, 0.1])))
  const repB = replay(baseW, s.legRet)
  const baseDiff = Math.max(...repB.net.map((x, i) => Math.abs(x - s.baseNet[i])))
  const navSv = compoundNav(s.net), navBv = compoundNav(s.baseNet)
  const navS = monthNav(months, navSv), navB = monthNav(months, navBv)
  const stat = { basis: 'periods', yearDays: 12 }
  const engS = navStats(navS, stat), engB = navStats(navB, stat)
  const pubS = sigNav(navS), pubB = sigNav(navB)
  const avgTurn = (s.turnover.slice(1).reduce((a, x) => a + x, 0) / (months.length - 1)) * 12
  const checks = [
    { name: `月份 ${months.length} 个，${months[0]} 至 ${months.at(-1)}`, ok: months.length === o.n && months[0] === o.first && months.at(-1) === o.last },
    { name: '目标权重 = 五对月收益差之和（>0 正向腿、<0 反向腿、=0 各半）的 JS 独立推导，共 ' + months.length + ' 月', ok: wDiff < 1e-12, detail: `最大差 ${wDiff}` },
    { name: '每月权重合计 1，五对各 0.2', ok: s.weights.every(w => near(LEGS.reduce((a, c) => a + w[c], 0), 1, 1e-12) && ['V', 'M', 'P', 'I', 'S'].every(k => near(w[`${k}+`] + w[`${k}-`], 0.2, 1e-12))) },
    { name: '净收益、换手由 JS 重放（漂移、成本 0.1% × Σ|Δ权重|）与研究 simulate 相等', ok: netDiff < 1e-12 && toDiff < 1e-12, detail: `净收益最大差 ${netDiff}、换手最大差 ${toDiff}` },
    { name: 'B0 等权十腿（每月再平衡）同法重放与研究相等', ok: baseDiff < 1e-12, detail: `最大差 ${baseDiff}` },
    { name: '首月换手 1（从现金建仓）', ok: s.turnover[0] === 1 && s.baseTurnover[0] === 1 },
    { name: `对照 B0 年化/回撤对冻结 ${pct(o.expB.cagr, 5)}／${pct(o.expB.mdd, 5)}`, ok: near(engB.cagr, o.expB.cagr, TOL) && near(engB.mdd, o.expB.mdd, TOL), detail: `重算 ${pct(engB.cagr, 5)}／${pct(engB.mdd, 5)}` },
    { name: `夏普 ${s.sharpe.toFixed(4)}、B0 ${s.baseSharpe.toFixed(4)} 对冻结（引擎值，未在 JS 重算无风险利率）`, ok: near(s.sharpe, o.expSharpe, 1e-9) && near(s.baseSharpe, o.expBaseSharpe, 1e-9) },
    ...(o.extraChecks?.(s, engS) ?? []),
    roundtripCheck('策略净值', pubS, engS, { stats: stat, tol: 1e-6 }),
    roundtripCheck('B0 对照净值', pubB, engB, { stats: stat, tol: 1e-6 }),
  ]
  const reconcile = reconcileNav({
    ref: o.ref, expected: { cagr: o.exp.cagr, mdd: o.exp.mdd, firstDay: prevMonth(months[0]), lastDay: months.at(-1) },
    nav: navS, tol: TOL, checks, stats: stat,
    basis: 'monthly 美元计价，各腿为 Ken French 市值加权组合；月末调回目标权重，成本 0.1% × Σ|目标权重 − 漂移后权重|，首月从现金建仓换手 1；回撤按月末净值，起点 = 首个持有月的上月末（记 1）',
  })
  console.log(reconcileLine(o.entryId, reconcile))
  return { periods: periodsOf(s), pubS, pubB, engS, engB, reconcile, avgTurn }
}

export function buildAll() {
  const d = runPython(INPUTS.py)
  const res = JSON.parse(fs.readFileSync(INPUTS.results, 'utf8'))
  const conf = JSON.parse(fs.readFileSync(INPUTS.confirm, 'utf8'))
  const rM = res.markets.dxus, cM = conf.markets.dxus, cv = conf.verdicts.R2
  const cumToCagr = (cum, n) => (1 + cum) ** (12 / n) - 1

  const main = buildOne(d.main, {
    entryId: 'l042-r2', n: 384, first: '1991-11', last: '2023-10',
    ref: 'docs/research/style-rotation-2026-11-28/results.json → markets.dxus.{R2,B0}',
    exp: { cagr: rM.R2.cagr, mdd: rM.R2.maxDd }, expB: { cagr: rM.B0.cagr, mdd: rM.B0.maxDd },
    expSharpe: rM.R2.sharpe, expBaseSharpe: rM.B0.sharpe,
    extraChecks: (s) => [
      { name: `年换手（首月除外，月均换手 × 12）对 results.json R2.turnover ${rM.R2.turnover.toFixed(4)}`, ok: near((s.turnover.slice(1).reduce((a, x) => a + x, 0) / 383) * 12, rM.R2.turnover, 1e-9) },
      { name: '全量文件与主样本文件在 1991-11 至 2023-10 的腿收益逐格相同', ok: d.fullVsMainMaxAbs === 0, detail: `最大绝对差 ${d.fullVsMainMaxAbs}` },
    ],
  })
  const lockExpCagr = cumToCagr(cM.R2.cum, 35)
  const lock = buildOne(d.lock, {
    entryId: 'l042-r2-lockbox', n: 35, first: '2023-11', last: '2026-09',
    ref: 'docs/research/style-rotation-2026-11-28/confirm/results.json → markets.dxus.{R2,B0}（累计收益 cum 换算年化）',
    exp: { cagr: lockExpCagr, mdd: cM.R2.maxDd }, expB: { cagr: cumToCagr(cM.B0.cum, 35), mdd: cM.B0.maxDd },
    expSharpe: cM.R2.sharpe, expBaseSharpe: cM.B0.sharpe,
    extraChecks: (s) => [
      { name: `累计收益对冻结 R2 ${pct(cM.R2.cum, 4)}、B0 ${pct(cM.B0.cum, 4)}`, ok: near(compoundNav(s.net).at(-1) - 1, cM.R2.cum, 1e-9) && near(compoundNav(s.baseNet).at(-1) - 1, cM.B0.cum, 1e-9) },
      { name: `夏普差（R2 − B0）对冻结 dS ${cM.R2.dS.toFixed(4)}`, ok: near(s.sharpe - s.baseSharpe, cM.R2.dS, 1e-9) },
    ],
  })

  const lastPicks = ps => ps.at(-1).picks.map(p => `${FACTORS[p.code[0]].f}取${p.name}${p.weight === 0.2 ? '' : '（一半）'}`).join('、')
  const common = {
    rankId: 'l042', view: 'rotation',
    identity: (cand) => ({
      study: 'L-042 风格轮动（因子动量，只做多）', researchDir: 'docs/research/style-rotation-2026-11-28',
      engine: 'run.py weights(df,\'R2\',months)、simulate；confirm/run_confirm.py（锁箱）', candidate: cand, benchmark: 'B0：十条腿等权，每月再平衡（同成本）',
    }),
    series: [],
  }
  const ruleText = '五对风格（价值/成长、动量、盈利、投资、小盘/大盘）各占 20%；每对看过去 12 个月「正向腿−反向腿」月收益差之和，大于 0 持正向腿、小于 0 持反向腿、等于 0 各一半；月末调仓，成本 0.1%×换手。市场：除美国发达市场（美元）。'
  const mainTrack = {
    entryId: 'l042-r2', ...common, identity: common.identity('R2 时序因子动量（五对各选一边）'),
    summary: {
      ruleText, windowLabel: '1991-11 至 2023-10（主样本，384 个月，月度）', tradeCount: null,
      current: `研究窗口末（2023-10）：持有 ${lastPicks(main.periods)}（五对各 20%，平手时各 10%）。主样本截至 2023-10-31；锁箱段（2023-11 至 2026-09，截至 2026-09-30）见锁箱条目`,
      currentAsOf: '2023-10-31',
      strategy: { cagr: round(main.engS.cagr, 8), mdd: round(main.engS.mdd, 8) },
      benchmark: { label: 'B0 十腿等权', cagr: round(main.engB.cagr, 8), mdd: round(main.engB.mdd, 8) },
      caveat: `研究判定「${res.candidates.R2.verdict}」（G1–G5 全过）。夏普比 B0 高 ${(rM.R2.sharpe - rM.B0.sharpe).toFixed(3)}（${rM.R2.sharpe.toFixed(3)} 对 ${rM.B0.sharpe.toFixed(3)}），年化多约 ${((main.engS.cagr - main.engB.cagr) * 100).toFixed(2)} 个百分点，回撤仍深（${pct(main.engS.mdd, 1)}）。年换手约 ${(main.avgTurn * 100).toFixed(0)}%。各腿是 Ken French 市值加权组合，不是可买的基金；站内 style-rotation-shadow 是 ETF 代理，规则与费用有差异，只作后续观察。`,
    },
    segments: [
      { kind: 'warmup', from: '1990-11', to: '1991-10', label: '暖机：用来算首月信号的 12 个月回看' },
      { kind: 'research', from: '1991-11', to: '2023-10', label: '主样本（除美国发达市场，384 个月）' },
    ],
    periods: main.periods, nav: { freq: 'M', strategy: main.pubS, benchmark: main.pubB }, reconcile: main.reconcile,
    notes: [
      '轮动视图：没有单一标的，不画行情；每月一行持仓（五对各选一边，最多 10 条腿）。period.decided 是用到信号的上个月，from=to=持有月（YYYY-MM）。',
      'picks[].weight 是月初目标权重（月末调回后），不是月内漂移后暴露；picks[].ret 是该腿当月收益（美元，未扣成本）；period.ret 是组合当月净收益（扣 0.1% × 换手）；benchRet 是 B0 十腿等权同法净收益；turnover 是 Σ|目标权重 − 漂移后权重|（买卖合计），首月 1 为建仓。',
      '腿定义：价值＝大盘价值/大盘成长，动量＝大盘动量赢家/输家，盈利＝大盘高/低盈利，投资＝大盘保守/激进投资，规模＝小盘/大盘；全部取自 Ken French 数据库的 2×3 组合，市值加权。',
      '净值起点为 1991-10 月末记 1；年化 = 期末净值^(12/月数) − 1，回撤按月末，与研究同口径。',
      '锁箱（2023-11 至 2026-09）在另一条条目里单列，各段独立起算，不与主样本拼成一条净值。',
    ],
  }
  const lockTrack = {
    entryId: 'l042-r2-lockbox', ...common, identity: common.identity('R2 时序因子动量（锁箱确认）'),
    summary: {
      ruleText, windowLabel: '2023-11 至 2026-09（锁箱，35 个月，月度，独立起算）', tradeCount: null,
      current: `研究窗口末（2026-09）：持有 ${lastPicks(lock.periods)}。锁箱截至 2026-09-30；主样本（1991-11 至 2023-10，截至 2023-10-31）见主样本条目，两段各自起算`,
      currentAsOf: '2026-09-30',
      strategy: { cagr: round(lock.engS.cagr, 8), mdd: round(lock.engS.mdd, 8) },
      benchmark: { label: 'B0 十腿等权', cagr: round(lock.engB.cagr, 8), mdd: round(lock.engB.mdd, 8) },
      caveat: `锁箱判定「${cv.verdict}」：夏普 ${cM.R2.sharpe.toFixed(3)}，比 B0（${cM.B0.sharpe.toFixed(3)}）高 ${cM.R2.dS.toFixed(3)}；块自助 p=${cv.p_boot_dxus.toFixed(4)}（Holm 后 ${cv.p_holm.toFixed(4)}）。只有 35 个月，累计收益 ${pct(cM.R2.cum, 1)} 对 B0 ${pct(cM.B0.cum, 1)}，最大回撤仅 ${pct(cM.R2.maxDd, 1)}；年化由累计收益换算，不要和主样本年化直接比。2026-10 起没有计算，也没有前推。`,
    },
    segments: [{ kind: 'lockbox', from: '2023-11', to: '2026-09', label: '锁箱（除美国发达市场，35 个月；预注册后解封一次）' }],
    periods: lock.periods, nav: { freq: 'M', strategy: lock.pubS, benchmark: lock.pubB }, reconcile: lock.reconcile,
    notes: [
      '锁箱段独立起算（首月从现金建仓，换手 1），净值起点为 2023-10 月末记 1；不与主样本拼接。',
      '权重用到的 12 个月回看包含 2023-11 之前的主样本月份（读 confirm/legs_dxus_full.csv，SHA-256 对 MANIFEST 校验）。',
      '其余口径同主样本条目：腿定义、权重、成本、换手、weight 与 ret 的含义见该条 notes。',
      `年化由累计收益 ${pct(cM.R2.cum, 4)} 按 12/35 换算：${pct(lockExpCagr, 4)}。`,
    ],
  }
  return { entries: [mainTrack, lockTrack], asOf: { 'l042-r2': '2023-10-31', 'l042-r2-lockbox': '2026-09-30' } }
}

function main() {
  const { entries, asOf } = buildAll()
  for (const t of entries) {
    const g = gzipSync(JSON.stringify(t)).length // 写出前先查
    if (g > 100 * 1024 - 2048) throw new Error(`${t.entryId} 预估 gzip ${g} 接近或超过 100 KB，未写任何文件`)
  }
  const out = entries.map(t => writeKlineFile(`${t.entryId}.json`, t, { asOf: asOf[t.entryId] }))
  for (const r of out) console.log(sizeLine(r))
  for (const r of out) if (r.gzip > 100 * 1024) throw new Error(`${r.rel} gzip ${r.gzip} > 100 KB`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
