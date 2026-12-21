#!/usr/bin/env node
// L-096 C2「春节前后 3 日换中证 1000」→ 策略 K 线数据（view=events：22 个窗口，每年一个）。
// 用法：node scripts/strategy-kline/export-cny.mjs
// 引擎：docs/research/calendar-cn-2026-11-30/run.py 的 W_switch(window_days(3,3)) / run()，由 py/calendar_cn_dump.py 只读导出；
// JS 独立重算并逐日核对，对账 results.json C2：11.06276%／−71.85467%（持有 H00300：8.62177%／−72.03562%）。
// 窗口 = 春节休市前 3 个交易收益日 + 休市后 3 个交易收益日（共 6 个收益日，春节休市本身没有 K 线）；22 年共 132 个收益日。
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { emit } from './export-l069-l117-io.mjs'
import { navStats, reconcileNav, reconcileLine, roundtripCheck, sigNav } from './lib/reconcile.mjs'
import { assertGzip, assertGzipBefore, closeBars, frozen, loadDump, maxAbsDiff, navOf, pct, RES_DIR, returnsOf, round, runJs } from './export-calendar-cn-common.mjs'

const TOL = 1e-7

export function buildCny(dump = loadDump()) {
  const res = frozen()
  const n = dump.cal.length
  const R = returnsOf(dump)
  const inWin = new Set(dump.cnyDays)
  // 权重：窗口收益日持有中证 1000（H00852），其余沪深 300（H00300）
  const W = Array.from({ length: n }, (_, s) => (inWin.has(s) ? [0, 0, 1] : [1, 0, 0]))
  const r = runJs(dump, R, W)
  const nav = navOf(r)
  const hold = navOf(R[0])
  const dEngine = maxAbsDiff(r.slice(1), dump.cny.r)

  // ---- 窗口：b = 休市前最后一个交易日，a = 休市后第一个交易日；收益日 b−2..b、a..a+2 ----
  const wins = Object.entries(dump.cnyAB).map(([cny, [b, a]]) => ({ cny, b, a, idx: [b - 2, b - 1, b, a, a + 1, a + 2] })).sort((x, y) => x.b - y.b)
  const contiguous = wins.every(w => w.idx.every((v, i) => i === 0 || v === w.idx[i - 1] + 1))
  const winDays = wins.flatMap(w => w.idx)
  const sameSet = winDays.length === inWin.size && winDays.every(v => inWin.has(v))
    const trades = []
  let winCount = 0
  let engineGap = 0
  for (const w of wins) {
    const entry = dump.cal[w.idx[0] - 1], eff = dump.cal[w.idx[0]]
    const exit = dump.cal[w.idx[5]], next = dump.cal[w.idx[5] + 1]
    let m = 1, b = 1
    for (const i of w.idx) { m *= 1 + r[i]; b *= 1 + R[0][i] }
    // 进场成本已在 r（首个窗口日）；出场成本引擎记在窗口后首个收益日 j，折回因子 (1+r_j)/(1+R_j) = (1+R_j−cost)/(1+R_j)
    const j = w.idx[5] + 1
    const ret = m * (1 + r[j]) / (1 + R[0][j]) - 1
    engineGap = Math.max(engineGap, Math.abs(m * (1 + r[j]) - (1 + ret) * (1 + R[0][j])))
    if (ret > b - 1) winCount++
    const hol = `春节休市（${dump.cal[w.b]} 收盘后至 ${dump.cal[w.a]} 开市前）`
    trades.push({
      signal: entry, exec: entry, execAt: 'close', effective: eff, side: 'switch', targetWeight: 1,
      legs: [{ code: 'H00852', weight: 1 }, { code: 'H00300', weight: 0 }], price: null, rawPrice: null, status: 'filled', segment: 'research',
      reason: `${hol}前 3 个交易收益日 ${dump.cal[w.idx[0]]}、${dump.cal[w.idx[1]]}、${dump.cal[w.idx[2]]} 起持有中证 1000 全收益（H00852）：模型在上一个交易日 ${entry} 收盘由沪深 300 全收益（H00300）换入，${eff} 是首个按新仓计收益的日子；卖一只买一只，扣 0.2%。`,
    })
    trades.push({
      signal: exit, exec: exit, execAt: 'close', effective: next, side: 'switch', targetWeight: 1,
      legs: [{ code: 'H00300', weight: 1 }, { code: 'H00852', weight: 0 }], price: null, rawPrice: null, status: 'filled', segment: 'research',
      reason: `休市后 3 个交易收益日（${dump.cal[w.idx[3]]}、${dump.cal[w.idx[4]]}、${dump.cal[w.idx[5]]}）持有结束：${exit} 收盘由中证 1000 全收益换回沪深 300 全收益，${next} 起按沪深 300 计收益；扣 0.2%。这个窗口中证 1000 ${pct(ret)}（已扣进出共 0.4%），同窗口一直持有沪深 300 ${pct(b - 1)}。`,
      ret: round(ret, 8), benchRet: round(b - 1, 8),
    })
  }

  // ---- 对账 ----
  const e = res.C2.periods.main, h = res.hold.H00300.main
  const expected = { cagr: e.cagr, mdd: e.mdd, firstDay: dump.cal[0], lastDay: dump.cal.at(-1) }
  const stratNav = dump.cal.map((d, i) => [d, nav[i]])
  const benchNav = dump.cal.map((d, i) => [d, hold[i]])
  const eng = navStats(stratNav), engB = navStats(benchNav)
  const pubS = sigNav(stratNav), pubB = sigNav(benchNav)
  const checks = [
    { name: 'JS 独立重算的日收益与原引擎 run() 逐日一致', ok: dEngine < 1e-12, detail: `最大绝对差 ${dEngine.toExponential(2)}，${n - 1} 个收益日` },
    { name: '引擎自带 periods.main 与 results.json C2 一致', ok: Math.abs(dump.cny.main.cagr - e.cagr) < 1e-12 && Math.abs(dump.cny.main.mdd - e.mdd) < 1e-12 },
    { name: '22 个窗口、每窗 6 个连续收益日，共 132 个，与 window_days(3,3) 同集合', ok: wins.length === 22 && contiguous && winDays.length === 132 && sameSet, detail: `${wins.length} 窗、${winDays.length} 日` },
    { name: '每个窗口前一个交易日收盘换入、窗口末日收盘换回（44 笔切换）', ok: trades.length === 44 && trades.every(t => t.signal === t.exec) },
    { name: '窗口净收益与引擎逐日账精确一致（出场成本按 (1+rNext−cost)/(1+rNext) 折回窗口）', ok: engineGap < 1e-12, detail: `最大差 ${engineGap.toExponential(2)}` },
    { name: `持有 H00300 对账 ${pct(h.cagr, 5)}／${pct(h.mdd, 5)}`, ok: Math.abs(engB.cagr - h.cagr) <= TOL && Math.abs(engB.mdd - h.mdd) <= TOL, detail: `重算 ${pct(engB.cagr, 5)}／${pct(engB.mdd, 5)}` },
    roundtripCheck('策略', pubS, eng, { tol: 1e-6 }),
    roundtripCheck('持有沪深300', pubB, engB, { tol: 1e-6 }),
  ]
  const reconcile = reconcileNav({
    ref: `${RES_DIR}/results.json → C2.periods.main {cagr, mdd}；hold.H00300.main`,
    expected, nav: stratNav, tol: TOL, checks,
    basis: 'daily（A 股交易日，H00300 / H00852 全收益）, net of 0.1% × 换手（每次切换卖一只买一只，换手 2，扣 0.2%；22 年 44 次）；净值起点 2004-12-31 记 1，年化 = 日历天数 / 365.25',
  })

  const last = dump.cal.at(-1)
  const first = dump.cal[1]
  const track = {
    entryId: 'cny-switch', rankId: 'cny', view: 'events',
    identity: {
      study: 'L-096 日历效应 C2（预注册 3df065fc）', researchDir: RES_DIR, engine: `${RES_DIR}/run.py W_switch(window_days(3,3)) / run`,
      candidate: 'C2 春节前后 3 日换中证 1000', benchmark: '持有沪深 300 全收益（H00300），无成本',
    },
    summary: {
      ruleText: '平时持有沪深 300 全收益指数。每年春节休市前 3 个交易日和休市后 3 个交易日（共 6 个收益日）换成中证 1000 全收益指数；窗口前一个交易日收盘换入，窗口末日收盘换回，每次切换卖一只买一只，扣 0.2%。',
      windowLabel: `${first} 至 ${last}（研究窗口，22 个春节，132 个小盘收益日）`,
      tradeCount: wins.length, winCount,
      current: `研究窗口末（${last}）：持有沪深 300 全收益（2027 年春节窗口尚未开始）`,
      currentAsOf: last,
      strategy: { cagr: round(eng.cagr, 8), mdd: round(eng.mdd, 8) },
      benchmark: { label: '持有沪深 300 全收益', cagr: round(engB.cagr, 8), mdd: round(engB.mdd, 8) },
      caveat: '研究判定「部分成立（历史）」：只有成本翻倍一项差一点没过（增量 +1.996 对门槛 +2.0 个百分点），页面显示不通过；数据是看过的，不是样本外确认。增量主要来自节后三天小盘跑赢（节后中证 1000 日均超额 +0.92%，t 3.58），节前三天两个指数差不多。全收益指数不可直接成交，换仓点是模型时点。尚未建立前推。',
    },
    segments: [
      { kind: 'research', from: first, to: last, label: '原研究窗口（2005-01-04 至 2026-11-27，22 个春节窗口）' },
      { kind: 'gap', from: '2026-11-28', to: null, label: '研究窗口末之后：未建前推，没有策略记录' },
    ],
    series: [
      { seriesId: null, code: 'H00852', name: '中证 1000 全收益（H00852）', role: 'traded' },
      { seriesId: null, code: 'H00300', name: '沪深 300 全收益（H00300）', role: 'benchmark' },
    ],
    trades,
    nav: { freq: 'D', strategy: pubS, benchmark: pubB },
    reconcile,
    notes: [
      '两条指数都是中证全收益指数收盘，只有收盘价：主图为折线（shape=close），不伪造 OHLC；换仓点是模型时点，没有成交价。',
      '窗口 = 春节休市前 3 个交易收益日 + 休市后 3 个交易收益日，共 6 个连续的收益日；春节休市本身没有 K 线，所以不是「每年 7 天」。每年一个窗口，22 年共 132 个小盘收益日。',
      '权重第 s 行作用于收益日 s：模型在窗口首个收益日的上一个交易日收盘换入（trades.exec），首个按新仓计收益的日子是 trades.effective；窗口末日收盘换回，下一个收益日起按沪深 300 计收益。前端可按 legs 配对：换入一笔 legs 里权重为 1 的是 H00852，换出一笔权重为 1 的是 H00300。',
      '收益是 H00852 与 H00300 全收益之差；每次切换卖一只、买一只，换手 2，扣 0.2%，一个窗口进出共 0.4%。引擎把出场成本记在窗口后的首个收益日，trades.ret 按 (1+rNext−cost)/(1+rNext) 把它折回窗口（净收益，与日账一致）；benchRet 是同窗口一直持有沪深 300 的收益，无成本。',
      '净值起点 2004-12-31 记 1；对账年化 = 日历天数 / 365.25；原引擎严格闸门用未舍入净值，公开净值取 8 位有效数字并做落盘重读对账。',
      '没有前推：春节日期可预知，但预知不等于存在前推记录；本条目没有 2026-11-27 之后的数据。',
    ],
  }
  return { track, bars: [closeBars(dump, 'H00852', '中证 1000 全收益（H00852）'), closeBars(dump, 'H00300', '沪深 300 全收益（H00300）')] }
}

export function main() {
  const { track, bars } = buildCny()
  track.series[0].seriesId = bars[0].seriesId
  track.series[1].seriesId = bars[1].seriesId
  assertGzipBefore([[track.entryId, track], ...bars.map(b => [b.seriesId, b])])
  const out = []
  for (const b of bars) out.push(emit(`strategy-kline/bars/${b.seriesId}.json`, b))
  out.push(emit('strategy-kline/cny-switch.json', track))
  for (const o of out) console.log(`${o.file}  ${o.bytes} B  gzip ${o.gzip} B`)
  assertGzip(out)
  console.log(reconcileLine('cny 策略', track.reconcile))
  const b = track.summary.benchmark
  console.log(`cny 持有 H00300: expected 8.6218%／-72.0356%  recomputed ${pct(b.cagr, 4)}／${pct(b.mdd, 4)}`)
  console.log(`窗口 ${track.summary.tradeCount} 个，小盘跑赢 ${track.summary.winCount} 个`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
