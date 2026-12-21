#!/usr/bin/env node
// L-096 C1「五月半仓」→ 策略 K 线数据（view=tiers：满仓 / 半仓两档，沪深 300 全收益 H00300，只有收盘折线）。
// 用法：node scripts/strategy-kline/export-sellmay.mjs
// 引擎：docs/research/calendar-cn-2026-11-30/run.py 的 months_frac((5..10)) / W_single(0, frac) / run()，
// 由 py/calendar_cn_dump.py 只读导出（不跑 main()，不写 results.json）；这里 JS 独立重算日收益与净值，
// 与引擎逐日核对后，对账 results.json C1：9.76476%／−55.23813%（持有 H00300：8.62177%／−72.03562%）。
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { emit } from './export-l069-l117-io.mjs'
import { navStats, reconcileNav, reconcileLine, roundtripCheck, sigNav } from './lib/reconcile.mjs'
import { assertGzip, assertGzipBefore, closeBars, frozen, loadDump, maxAbsDiff, navOf, pct, RES_DIR, returnsOf, round, runJs } from './export-calendar-cn-common.mjs'

const TOL = 1e-7
const SHARE = { 1: '满仓（100%）', 0.5: '半仓（50%）' }

export function buildSellmay(dump = loadDump()) {
  const res = frozen()
  const n = dump.cal.length
  const R = returnsOf(dump)
  // 权重：第 s 行作用于前收至当收的收益（收益日 s）；5–10 月 0.5，其余 1；其余资金放现金
  const frac = dump.frac
  const W = frac.map(f => [f, 0, 0])
  const r = runJs(dump, R, W)
  const nav = navOf(r)
  const hold = navOf(R[0])
  const dEngine = maxAbsDiff(r.slice(1), dump.sell.r)
  const months = dump.cal.map(d => Number(d.slice(5, 7)))
  const fracOk = frac.every((f, s) => s === 0 || f === (months[s] >= 5 && months[s] <= 10 ? 0.5 : 1))

  // ---- 调仓：收益日 s 的权重与 s−1 不同 → 上一个交易日 CAL[s−1] 收盘调仓，CAL[s] 是首个按新仓计收益的日子 ----
  const changes = []
  for (let s = 1; s < n; s++) {
    const prev = s === 1 ? 1 : frac[s - 1]
    if (frac[s] !== prev) changes.push({ s, from: prev, to: frac[s] })
  }
  const tiers = changes.map(c => {
    const exec = dump.cal[c.s - 1], first = dump.cal[c.s]
    return {
      date: exec, from: SHARE[c.from], to: SHARE[c.to], equityShare: c.to,
      reason: c.to === 0.5
        ? `5 月起半仓：模型在上一个交易日 ${exec} 收盘调仓，5–10 月只持有沪深 300 全收益（H00300）50%，其余放现金（滞后 SHIBOR）；${first} 是首个按半仓计收益的日子（5 月首个交易日已是半仓收益，不是 ${first} 收盘才卖）。`
        : `11 月起恢复满仓：模型在上一个交易日 ${exec} 收盘调仓，回到沪深 300 全收益 100%；${first} 是首个按满仓计收益的日子。`,
    }
  })
  // 半仓段收益 vs 同期一直满仓（含进出各 0.05% 成本；出场成本引擎记在 11 月首个收益日，按 (1+r)/(1+R) 折回该段）
  const trades = []
  let wins = 0, stretches = 0
  for (const c of changes) {
    const exec = dump.cal[c.s - 1], first = dump.cal[c.s]
    const t = {
      signal: exec, exec, execAt: 'close', effective: first, side: 'adjust', targetWeight: c.to,
      legs: [{ code: 'H00300', weight: c.to }], price: null, rawPrice: null, status: 'filled', segment: 'research',
      reason: tiers[trades.length].reason,
    }
    if (c.to === 1) {
      let k = c.s - 1
      while (frac[k - 1] === 0.5) k--
      let m = 1, b = 1
      for (let s = k; s < c.s; s++) { m *= 1 + r[s]; b *= 1 + R[0][s] }
      // 出场成本引擎记在 11 月首个收益日 s：折回因子 (1+r_s)/(1+R_s) = (1+R_s−cost)/(1+R_s)，使逐段与日账精确一致
      const ret = m * (1 + r[c.s]) / (1 + R[0][c.s]) - 1
      t.ret = round(ret, 8); t.benchRet = round(b - 1, 8)
      stretches++; if (ret > b - 1) wins++
    }
    trades.push(t)
  }

  // ---- 对账 ----
  const e = res.C1.periods.main, h = res.hold.H00300.main
  const expected = { cagr: e.cagr, mdd: e.mdd, firstDay: dump.cal[0], lastDay: dump.cal.at(-1) }
  const stratNav = dump.cal.map((d, i) => [d, nav[i]])
  const benchNav = dump.cal.map((d, i) => [d, hold[i]])
  const eng = navStats(stratNav), engB = navStats(benchNav)
  const pubS = sigNav(stratNav), pubB = sigNav(benchNav)
  const benchOk = Math.abs(engB.cagr - h.cagr) <= TOL && Math.abs(engB.mdd - h.mdd) <= TOL
  const checks = [
    { name: 'JS 独立重算的日收益与原引擎 run() 逐日一致', ok: dEngine < 1e-12, detail: `最大绝对差 ${dEngine.toExponential(2)}，${n - 1} 个收益日` },
    { name: '引擎自带 periods.main 与 results.json C1 一致', ok: Math.abs(dump.sell.main.cagr - e.cagr) < 1e-12 && Math.abs(dump.sell.main.mdd - e.mdd) < 1e-12 },
    { name: '权重：5–10 月 0.5，其余 1（5319 个收益日）', ok: fracOk },
    { name: '调仓 44 次（22 年 × 进出各 1），半仓段 22 段', ok: changes.length === 44 && stretches === 22, detail: `${changes.length} 次、${stretches} 段` },
    { name: '每次调仓时点 = 首个收益日的上一个交易日（不是首个收益日）', ok: changes.every(c => dump.cal.indexOf(tiers[changes.indexOf(c)].date) === c.s - 1) },
    { name: `持有 H00300 对账 ${pct(h.cagr, 5)}／${pct(h.mdd, 5)}`, ok: benchOk, detail: `重算 ${pct(engB.cagr, 5)}／${pct(engB.mdd, 5)}` },
    roundtripCheck('策略', pubS, eng, { tol: 1e-6 }),
    roundtripCheck('持有沪深300', pubB, engB, { tol: 1e-6 }),
  ]
  const reconcile = reconcileNav({
    ref: `${RES_DIR}/results.json → C1.periods.main {cagr, mdd}；hold.H00300.main`,
    expected, nav: stratNav, tol: TOL, checks,
    basis: 'daily（A 股交易日，H00300 全收益）, net of 0.1% × 换手（5 月与 11 月各调一次，单次换手 0.5）；净值起点 2004-12-31 记 1，年化 = 日历天数 / 365.25；非股票部分按滞后 3 月 SHIBOR（早期用固定利率）计息',
  })

  const last = dump.cal.at(-1)
  const first = dump.cal[1]
  const track = {
    entryId: 'sellmay-csi300', rankId: 'sellmay', view: 'tiers',
    identity: {
      study: 'L-096 日历效应 C1（预注册 3df065fc）', researchDir: RES_DIR, engine: `${RES_DIR}/run.py months_frac / W_single / run`,
      candidate: 'C1 五月半仓（5–10 月沪深 300 全收益 50%，其余现金）', benchmark: '持有沪深 300 全收益（H00300），无成本',
    },
    summary: {
      ruleText: '每年 5 月到 10 月只持有沪深 300 全收益指数的一半，另一半放现金；11 月到次年 4 月满仓。模型在 4 月末与 10 月末的交易日收盘调仓，调仓后的下一个交易日起按新仓位计收益；每次调仓扣 0.1% × 换手。',
      windowLabel: `${first} 至 ${last}（研究窗口，22 年，日度）`,
      tradeCount: stretches, winCount: wins,
      current: `研究窗口末（${last}）：11 月，沪深 300 全收益满仓`,
      currentAsOf: last,
      strategy: { cagr: round(eng.cagr, 8), mdd: round(eng.mdd, 8) },
      benchmark: { label: '持有沪深 300 全收益', cagr: round(engB.cagr, 8), mdd: round(engB.mdd, 8) },
      caveat: '研究判定「历史未证伪」，但数据是看过的，不是样本外确认：回撤改善主要来自 2008 与 2015 两次恰好落在夏季的大跌；冬夏月度超额差 t 只有 1.46，924 种 6 个月组合里排第 73（p 0.079）。平均仓位 74.8%，同平均仓位恒定持有为 7.78%／−60.20%。全收益指数不可直接成交，调仓点是模型时点。尚未建立前推。',
    },
    segments: [
      { kind: 'research', from: first, to: last, label: '原研究窗口（2005-01-04 至 2026-11-27，5,319 个收益日）' },
      { kind: 'gap', from: '2026-11-28', to: null, label: '研究窗口末之后：未建前推，没有策略记录' },
    ],
    series: [{ seriesId: null, code: 'H00300', name: '沪深 300 全收益（H00300）', role: 'traded' }],
    trades, tiers: [{
      date: dump.cal[0], from: null, to: SHARE[1], equityShare: 1,
      reason: `初始满仓快照：净值起点 ${dump.cal[0]} 记 1，引擎起点权重为沪深 300 全收益 100%；首个收益日 ${dump.cal[1]}（1 月，满仓），第一次调仓在 ${tiers[0].date} 收盘。`,
    }, ...tiers],
    nav: { freq: 'D', strategy: pubS, benchmark: pubB },
    reconcile,
    notes: [
      '指数是中证全收益指数收盘（含分红），只有收盘价：主图为折线（shape=close），不伪造 OHLC；全收益指数不可直接成交，调仓点只是模型时点，没有成交价。',
      '权重数组第 s 行作用于「前收至当收」的收益日 s：5 月首个交易日已是半仓收益。所以调仓时点标在它的上一个交易日收盘（tiers.date、trades.exec），首个按新仓位计收益的日子在 trades.effective 与原因文字里。',
      '半仓档的权重是模型目标：引擎每日把仓位调回目标（日度再平衡），不是漂移后的实际暴露，所以不写 positions；档位里的 equityShare 即目标比例。',
      '半仓段 trades.ret / benchRet 在恢复满仓一笔上给出：该半仓段策略收益（已含进出成本）与同期一直满仓的收益；出场成本引擎记在 11 月首个收益日，按 (1+rNext−cost)/(1+rNext) 折回该段，使逐段复利与日账精确一致。',
      `净值起点 ${dump.cal[0]} 记 1；对账年化 = 日历天数 / 365.25；原引擎严格闸门用未舍入净值，公开净值取 8 位有效数字并做落盘重读对账。`,
      `summary.tradeCount = 半仓段数（${stretches} 段，每段一次降半仓加一次恢复满仓，共 ${changes.length} 次调仓）；winCount = 半仓段收益（扣成本）高于同期一直满仓的段数（${wins} 段）。`,
      '没有前推：日历规则可预知下一次调仓日，但预知不等于存在前推记录；本条目没有 2026-11-27 之后的数据。',
    ],
  }
  return { track, bars: [closeBars(dump, 'H00300', '沪深 300 全收益（H00300）')], eng, engB }
}

export function main() {
  const { track, bars } = buildSellmay()
  track.series[0].seriesId = bars[0].seriesId
  assertGzipBefore([[track.entryId, track], ...bars.map(b => [b.seriesId, b])])
  const out = []
  for (const b of bars) out.push(emit(`strategy-kline/bars/${b.seriesId}.json`, b))
  out.push(emit('strategy-kline/sellmay-csi300.json', track))
  for (const o of out) console.log(`${o.file}  ${o.bytes} B  gzip ${o.gzip} B`)
  assertGzip(out)
  console.log(reconcileLine('sellmay 策略', track.reconcile))
  const b = track.summary.benchmark
  console.log(`sellmay 持有 H00300: expected 8.6218%／-72.0356%  recomputed ${pct(b.cagr, 4)}／${pct(b.mdd, 4)}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
