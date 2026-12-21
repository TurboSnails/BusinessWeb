#!/usr/bin/env node
// L-087 跌停潮半仓 K 线导出：行情分片 2 个（510300 历史 OHLC、H00300 前推收盘）、条目 2 个
//   l087-s1：L-108 execution-audit A3 的 S1（510300 场内价 + 现实成本 + 成交可行性，规模 100 万），2012-07-02 至 2023-10-31，
//            用原 run.py 的 pos_engine 导出（py/l087_export.py），对账 6.09%／−39.35%（未舍入 6.090813%／−39.354188%）；
//   l087-forward：public/data/limitdown-forward/l087.json（H00300 单列，缺测与零触发分开），只有读数，不拼接。
// 2023-11 至前推起点（2026-11-30）留白：该段的 A 股跌停数据在 L-047 锁箱里，不回填。
// 对账不过就抛错、不写任何文件。用法（仓库根目录）：node scripts/strategy-kline/export-l087.mjs
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { ROOT, KLINE_DIR, sizeLine, source } from './lib/envelope.mjs'
import { buildBarSeries, seriesIdOf } from './lib/ohlc.mjs'
import { navStats, reconcileNav, reconcileReadings, reconcileLine, roundtripCheck, sigNav, sig8 } from './lib/reconcile.mjs'
import { stageAndWrite } from './export-d-io.mjs'
import { adjustEtf } from './lib/etf-adjust.mjs'

const RESEARCH = 'docs/research/execution-audit-cn-2026-11-30'
const FORWARD = 'public/data/limitdown-forward/l087.json'
const L095 = 'docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz'
const sha256 = buf => createHash('sha256').update(buf).digest('hex')
const r6 = v => Math.round(v * 1e6) / 1e6
const r5 = v => Math.round(v * 1e5) / 1e5
const pctTxt = (v, d = 2) => `${(v * 100).toFixed(d)}%`
const signed = v => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}%`
const closeRows = pairs => pairs.map(([d, c]) => [d, null, null, null, c])

export function runEngine(root = ROOT) {
  const out = execFileSync(path.join(root, 'research-py/.venv/bin/python'), ['-I', path.join(root, 'scripts/strategy-kline/py/l087_export.py')], { cwd: root, maxBuffer: 1 << 29, encoding: 'utf8' })
  return JSON.parse(out)
}

/** 变更点：值变化才记（起点必记） */
const changes = (pairs) => pairs.filter((p, i, a) => i === 0 || p[1] !== a[i - 1][1])

export function buildHistory(eng, root = ROOT) {
  const results = JSON.parse(fs.readFileSync(path.join(root, RESEARCH, 'results.json')))
  const win = results.rules.A3.windows.full
  const exp = { s1: win.S1, trades: results.rules.A3.trades.S1 }
  const days = eng.days // 起点（2012-06-29）+ 每个收益日
  const idx = new Map(days.map((d, i) => [d, i]))
  const cashD = eng.cash
  // ---- 独立重算日收益与净值 ----
  const rr = eng.rows.map((row, k) => row.cur * eng.rPx[k + 1] + (1 - row.cur) * cashD - row.cost)
  const dR = Math.max(...rr.map((v, k) => Math.abs(v - eng.r[k])))
  const nav = [1], hold = [1]
  let v = eng.first, h = eng.firstControl
  rr.forEach((x, k) => { v *= 1 + x; nav.push(v); h *= 1 + eng.rControl[k]; hold.push(h) })
  const navPairs = days.map((d, i) => [d, nav[i]]), holdPairs = days.map((d, i) => [d, hold[i]])
  const sNav = navStats(navPairs), sHold = navStats(holdPairs)
  // 对照也独立重算：满仓 510300 价格收益 + 起点同样的建仓成本
  const holdR = eng.rows.map((row, k) => eng.rPx[k + 1])
  let h2 = eng.firstControl; let dHold = 0
  holdR.forEach((x, k) => { h2 *= 1 + x; dHold = Math.max(dHold, Math.abs(h2 - hold[k + 1])) })

  // ---- 窗口与成交 ----
  const trig = new Set(eng.triggers)
  const ldAt = d => eng.ld[d]
  const ldMissing = days.filter(d => eng.ld[d] === null || eng.ld[d] === undefined)
  const exactBars = eng.bars510300
  const barOf = new Map(exactBars.map(b => [b.date, b]))
  const trades = []
  const relation = []
  let open = null
  const windows = []
  // 起点建仓
  const base = days[0]
  trades.push({
    signal: base, exec: base, execAt: 'close', effective: days[1], side: 'buy', targetWeight: 1,
    legs: [{ code: '510300', weight: 1 }], price: r5(barOf.get(base).pc), rawPrice: barOf.get(base).rawC, status: 'filled', segment: 'research',
    reason: `研究窗口起点：2012-06-29 收盘按目标仓位（满仓）建仓 510300，扣一次现实买入成本 ${(eng.buildCost * 1e4).toFixed(1)} bp；起点之前是否处于半仓窗口不管（按满仓）。`,
  })
  for (const [exec, side, costFrac, deferDays] of eng.log) {
    const e = idx.get(exec)
    const eff = days[e + 1]
    const bar = barOf.get(exec)
    const common = { exec, execAt: 'close', effective: eff, price: r5(bar.pc), rawPrice: bar.rawC, status: deferDays > 0 ? 'delayed' : 'filled', segment: 'research' }
    if (side === 'sell') {
      const sig = days[e - 1]
      relation.push({ kind: 'cut', signal: sig, exec, eff, ok: trig.has(sig) && ldAt(sig) >= 0.05 && idx.get(exec) === idx.get(sig) + 1 && idx.get(eff) === idx.get(exec) + 1 })
      open = { cutIdx: e, signal: sig, ld: ldAt(sig), costFrac }
      trades.push({
        ...common, signal: sig, side: 'adjust', targetWeight: 0.5, legs: [{ code: '510300', weight: 0.5 }],
        reason: `${sig} 收盘全市场跌停占比 ${pctTxt(ldAt(sig))}（≥ 5% 触发）；次一交易日 ${exec} 收盘把 510300 仓位降到 50%，半仓作用于 ${eff} 起的收益（信号 t、执行 t+1 收盘、新仓作用 t+2），共 20 个交易日，窗口内再次触发则从最后一次触发起顺延。成交成本 ${(costFrac * 1e4).toFixed(1)} bp${deferDays > 0 ? `；因跌停或停牌延迟 ${deferDays} 个交易日` : '（成交可行，无延期）'}。`,
      })
    } else {
      // 恢复满仓：执行日 = 最后一次触发 t′ 之后第 21 个交易日收盘（半仓覆盖 t′+2 … t′+21，t′+22 起满仓）
      const lastIdx = e + 1 - 22
      const lastTrig = days[lastIdx]
      const inWindow = eng.triggers.filter(t => t >= open.signal && t <= lastTrig)
      relation.push({ kind: 'restore', signal: lastTrig, exec, eff, ok: trig.has(lastTrig) && inWindow.at(-1) === lastTrig })
      // 窗口收益：策略（含进出成本）与同段一直满仓
      // rr[k] 对应收益日 days[k+1]；恢复在 days[e] 收盘成交，其后的收益日（days[e+1]）已是满仓，不属于窗口。
      // 恢复成本在引擎里记在 days[e+1] 的收益里，只把成本带回：乘该日策略因子 ÷ 满仓市场因子。
      let s = 1, hh = 1
      for (let k = open.cutIdx; k < e; k++) { s *= 1 + rr[k]; hh *= 1 + eng.rControl[k] }
      s *= (1 + rr[e]) / (1 + eng.rControl[e])
      const ret = s - 1, benchRet = hh - 1
      windows.push({ from: days[open.cutIdx + 1], cut: days[open.cutIdx], restore: exec, triggers: inWindow, ret, benchRet })
      trades.push({
        ...common, signal: lastTrig, side: 'adjust', targetWeight: 1, legs: [{ code: '510300', weight: 1 }],
        reason: `${lastTrig} 是这个窗口最后一次触发${inWindow.length > 1 ? `（窗口内共触发 ${inWindow.length} 次：${inWindow.join('、')}，顺延至最后一次）` : '（窗口内只触发 1 次）'}；半仓持续 20 个交易日后无新触发，${exec} 收盘恢复满仓，${eff} 起承担满仓收益。成交成本 ${(costFrac * 1e4).toFixed(1)} bp${deferDays > 0 ? `；延迟 ${deferDays} 个交易日` : ''}。这一窗口（${days[open.cutIdx + 1]} 至 ${exec}）：半仓策略 ${signed(ret)}（含进出成本），同段一直满仓 ${signed(benchRet)}。`,
        ret: r6(ret), benchRet: r6(benchRet),
      })
      open = null
    }
  }
  const nCut = eng.log.filter(x => x[1] === 'sell').length
  const helped = windows.filter(w => w.ret > w.benchRet).length
  // 窗口末状态
  const lastRow = eng.rows.at(-1)
  const lastEnd = days.at(-1)
  // positions 记「收盘后实际仓位」：成交发生在执行日收盘，所以变更点是执行日而不是收益日
  const posPts = [[base, 1]]
  for (const [exec, side] of eng.log) posPts.push([exec, side === 'sell' ? 0.5 : 1])

  const ldPts = days.map(d => [d, Math.round(eng.ld[d] * 1e5) / 1e5])
  const expected = { cagr: exp.s1.ann / 100, mdd: exp.s1.mdd / 100, firstDay: days[0], lastDay: lastEnd }
  const tol = 1e-7
  const navPub = sigNav(navPairs), holdPub = sigNav(holdPairs)

  // ---- 行情分片：L-108 引擎自己的 510300 复权四价（新浪），不用第一批 L-095 分片（2018 年起，且开收与新浪相差最多 0.05%）----
  const sha = eng.sha.own.slice(0, 12)
  const seriesId = seriesIdOf({ code: '510300', venue: 'sina', adjust: 'ratio-dividend', part: 'l087', sha })
  const built = buildBarSeries({
    seriesId, code: '510300', name: '沪深 300 ETF', currency: 'CNY', adjust: 'ratio-dividend', freq: 'D',
    rows: exactBars.map(b => [b.date, b.po, b.ph, b.pl, b.pc, b.vol]),
    source: '新浪不复权日 K（L-108 inputs.json.gz etf.510300：开高低收、成交量＝份），按 L-108 引擎的分红比例复权（run.py etf_events / build_P，四价同一变换）；坐标是复权价，成交标注的原价另见 rawPrice。窗口 2012-06-29 至 2023-10-31。',
    frozen: { file: `${RESEARCH}/inputs.json.gz`, sha },
  })
  // 与 L-095 东财日 K（第一批行情用的来源）逐日对照：只报告差异，不作为通过条件（新浪与东财原价本来有极小差）
  const l095 = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, L095))))
  const a095 = adjustEtf('510300', l095)
  const m095 = new Map(a095.adj.map(b => [b.date, b]))
  const cross = { miss: 0, maxRel: 0, days: 0 }
  for (const b of exactBars) { const x = m095.get(b.date); if (!x) { cross.miss++; continue } cross.days++; cross.maxRel = Math.max(cross.maxRel, Math.abs(b.pc / x.close - 1), Math.abs(b.po / x.open - 1)) }

  const checks = [
    { name: '复写 pos_engine 的 S1 日收益与原函数逐位相同（Python 断言），JS 由逐日仓位与成本独立重算日收益，最大差 ≤ 1e-15', ok: dR <= 1e-15, detail: `最大差 ${dR.toExponential(2)}，${rr.length} 个收益日` },
    { name: '成交日志笔数 40、延期 0 与 results.json rules.A3.trades.S1 相同（跌停潮 20 个窗口，进出各一）', ok: eng.log.length === exp.trades.n && eng.log.filter(x => x[3] > 0).length === exp.trades.deferred && nCut === windows.length, detail: `重算 ${eng.log.length} 笔、延期 ${eng.log.filter(x => x[3] > 0).length}，窗口 ${windows.length}；研究 ${exp.trades.n} 笔、延期 ${exp.trades.deferred}` },
    { name: '每次降仓：信号日在触发日表里且跌停占比 ≥ 5%，执行 = 信号后第 1 个交易日收盘，新仓作用日 = 第 2 个交易日（t、t+1、t+2）', ok: relation.filter(r => r.kind === 'cut').every(r => r.ok), detail: `${relation.filter(r => r.kind === 'cut').length} 次` },
    { name: '每次恢复：执行日 = 最后一次触发后第 21 个交易日收盘（半仓覆盖 t′+2 … t′+21），且该日确是窗口内最后一次触发', ok: relation.filter(r => r.kind === 'restore').every(r => r.ok), detail: `${relation.filter(r => r.kind === 'restore').length} 次` },
    { name: '一直满仓 510300（同成本口径）对照：年化、回撤与研究 ctrlAnn / ctrlMdd 相同（1e-7）', ok: Math.abs(sHold.cagr - win.S1.ctrlAnn / 100) <= tol && Math.abs(sHold.mdd - win.S1.ctrlMdd / 100) <= tol && dHold <= 1e-15, detail: `${pctTxt(sHold.cagr, 6)} / ${signed(sHold.mdd)}；研究 ${win.S1.ctrlAnn.toFixed(6)}% / ${win.S1.ctrlMdd.toFixed(6)}%` },
    { name: '跌停占比逐日有读数：窗口内缺测日 0 个（缺测与零触发分开；缺测日不会被当成零触发）', ok: ldMissing.length === 0, detail: `缺测 ${ldMissing.length} 个；触发日 ${eng.triggers.length} 个` },
    { name: '510300 分片：OHLC 合法、窗口内每个交易日都有 K 线', ok: built.shape === 'ohlc' && built.problems.length === 0 && exactBars.length === days.length, detail: `shape=${built.shape}，不合法 ${built.problems.length} 根，${exactBars.length} 根` },
    { name: '与 L-095 东财复权日 K（第一批来源）逐日对照：窗口内日期齐全，开、收相对差 ≤ 1e-3（新浪与东财原价有极小差，仅报告）', ok: cross.miss === 0 && cross.maxRel <= 1e-3, detail: `${cross.days} 个共同日，最大相对差 ${cross.maxRel.toExponential(2)}` },
    { name: 'S1 年化、回撤的交叉：Python seg_stats 与 JS navStats 相同（1e-9）', ok: Math.abs(sNav.cagr - eng.stats.S1.ann / 100) < 1e-9 && Math.abs(sNav.mdd - eng.stats.S1.mdd / 100) < 1e-9, detail: `Python ${eng.stats.S1.ann.toFixed(6)}% / ${eng.stats.S1.mdd.toFixed(6)}%` },
    roundtripCheck('S1 策略', navPub, sNav),
    roundtripCheck('一直满仓', holdPub, sHold),
  ]
  const reconcile = reconcileNav({
    ref: `${RESEARCH}/results.json → rules.A3.windows.full.S1 {ann, mdd}（run.py pos_rule("A3", E_A3, CASH_15, "2023-10-31") 的 S1 步，百分数）`,
    expected, nav: navPairs, tol, checks,
    basis: 'daily（510300 场内价收益），仓位目标按 L-108 A3：触发日 t 收盘出信号，t+1 收盘降到 50%，t+2 起承担，窗口 20 个交易日可顺延；现实成本（佣金 + 冲击）+ 成交可行性（跌停、停牌则延期），规模 100 万；现金 1.5%/252；年化按日历日 365.25',
  })
  const heldNow = lastRow.cur
  const track = {
    entryId: 'l087-s1', rankId: 'l087', view: 'timing',
    identity: {
      study: 'L-087 / L-108 A3 S1', researchDir: RESEARCH,
      engine: `${RESEARCH}/run.py pos_engine(mode="realF")（pos_rule A3 的 S1 步；导出 scripts/strategy-kline/py/l087_export.py）`,
      candidate: 'S1：510300 场内价 + 现实成本 + 成交可行性（规模 100 万）',
      benchmark: '同口径一直满仓 510300（S1 对照，起点同样扣一次建仓成本）',
    },
    summary: {
      ruleText: '全市场跌停占比（非 ST、有成交、上市满 60 个交易日的 A 股中收盘跌停的比例）≥ 5% 时，次一交易日收盘把沪深 300 ETF（510300）仓位降到 50%，半仓作用于再下一个交易日起的 20 个交易日；窗口内再次触发则从最后一次触发起顺延；之后恢复满仓。降仓部分按 1.5% 年化计息；成交按现实成本，遇跌停或停牌顺延。',
      windowLabel: `${eng.window[0]} 至 ${eng.window[1]}（L-108 历史锚点，到 2023-10-31 为止）`,
      tradeCount: nCut, winCount: helped,
      current: `研究窗口末（${lastEnd}）：${heldNow === 1 ? '满仓' : '半仓'}510300；2023-11 起至前推起点（2026-11-30）没有记录（锁箱留白），现在的状态见前推条目`,
      currentAsOf: lastEnd,
      strategy: { cagr: r6(sNav.cagr), mdd: r6(sNav.mdd) },
      benchmark: { label: '一直满仓 510300（同成本口径）', cagr: r6(sHold.cagr), mdd: r6(sHold.mdd) },
      caveat: `这是 L-108 把原研究（沪深 300 全收益指数，2006-02 至 2023-10，10.60%／−58.23%）搬到可执行的 510300 场内价后的结果：年化 ${pctTxt(sNav.cagr)}、回撤 ${signed(sNav.mdd)}，对照满仓 ${pctTxt(sHold.cagr)}／${signed(sHold.mdd)}。「次数」是降仓窗口数（${nCut} 个，含顺延）；「盈」指窗口内半仓策略（含进出成本）跑赢同段满仓的窗口数 ${helped} 个。2023-11 起的历史是锁箱，不在此条目内，前推另见 l087-forward，二者不拼接。`,
    },
    segments: [
      { kind: 'research', from: eng.window[0], to: eng.window[1], label: `L-108 历史锚点（净值自 ${base} 收盘 = 1，首个收益日 ${eng.window[0]}）` },
      { kind: 'gap', from: '2023-11-01', to: '2026-11-30', label: '留白：2023-11 至前推起点之间的 A 股跌停数据在 L-047 锁箱里，不读、不回填；前推起点按满仓' },
      { kind: 'forward', from: '2026-12-01', to: null, label: '正式前推（H00300 全收益，另见 l087-forward）' },
    ],
    series: [{ seriesId, code: '510300', name: '沪深 300 ETF', role: 'traded' }],
    trades,
    positions: posPts,
    nav: { freq: 'D', strategy: navPub, benchmark: holdPub },
    overlays: [
      { id: 'ld-ratio', label: '全市场跌停占比（≥ 5% 触发）', type: 'line', pane: 'sub', points: ldPts },
      { id: 'ld-threshold', label: '触发线 5%', type: 'step', pane: 'sub', points: [[days[0], 0.05], [days.at(-1), 0.05]] },
    ],
    reconcile,
    notes: [
      '行情是 510300 的复权价（L-108 引擎自己的新浪日 K，按 L-095 同类事件比例复权；四价同一变换）。没有复用第一批 L-095 东财分片：第一批只覆盖 2018 年起，且与新浪原价逐日相比最大相差约 0.05%，成交标注与引擎必须同一坐标；两个来源的差异已在对账里报告。',
      '信号 t：收盘后算全市场跌停占比 ≥ 5%；执行 t+1 收盘（成交价取当日复权收盘，原价另见 rawPrice）；新仓作用 t+2 起的收益。恢复满仓同理：窗口最后一次触发后第 21 个交易日收盘调回，第 22 个交易日起满仓。',
      '重复触发延长窗口：窗口内再次触发不产生新的成交，只把窗口顺延；每次恢复满仓的原因里列出该窗口内全部触发日。',
      '仓位 positions 是收盘后的实际仓位（成交在执行日收盘）。引擎每日把仓位保持在目标上，没有漂移，所以实际仓位等于目标；部分调仓不强行配成买卖一对，事件 side 记为 adjust。',
      `成交可行性：510300 在调仓日从未封板，窗口内 ${eng.log.length} 笔全部当日成交（无延期、无取消）；平均成本约 ${(exp.trades.avgCostBp).toFixed(1)} bp 每笔。跌停占比读数窗口内逐日齐全（缺测 0 个），缺测与零触发在前推条目里分开标记。`,
      '展示用的 nav 取 8 位有效数字；对账分两道闸：原引擎用未舍入值，另有一项把落盘净值按 JSON 往返重读后重算年化、回撤（差 ≤ 1e-6）。',
    ],
  }
  return { track, bars: [built.series], stats: { sNav, sHold, exp, dR, windows, cross, nCut, helped, triggers: eng.triggers.length } }
}

/** 前推：H00300 单列；缺测（missing）与已观察到的零触发分开；遇到新读数、新触发、新缺测都不抛错 */
export function buildForward(rec, fwdSha) {
  const closes = rec.closes, readings = rec.readings
  const cal = closes.map(r => r[0])
  const R = closes.map((r, i) => (i === 0 ? null : r[1] / closes[i - 1][1] - 1))
  const trigDays = readings.filter(r => r[4] === 1).map(r => r[0])
  const missing = rec.missing
  const { threshold, hold, cut, cost, cashAnnual } = rec.params
  const cash = cashAnnual / 252
  // 仓位：触发日 t（日历位置 j），半仓覆盖收益日 j+2 … j+hold+1（20 个交易日），再触发顺延
  const e = cal.map(() => 1)
  for (const t of trigDays) { const j = cal.indexOf(t); if (j >= 0) for (let s = j + 2; s <= j + 1 + hold && s < cal.length; s++) e[s] = cut }
  const nav = [1], holdNav = [1], dailyChk = []
  for (let s = 1; s < cal.length; s++) {
    const r = e[s] * R[s] + (1 - e[s]) * cash - cost * Math.abs(e[s] - e[s - 1])
    nav.push(nav[s - 1] * (1 + r)); holdNav.push(holdNav[s - 1] * (1 + R[s]))
    dailyChk.push([cal[s], e[s], r, R[s]])
  }
  const dMax = Math.max(0, ...dailyChk.map((x, k) => { const d = rec.daily[k]; return !d || d[0] !== x[0] ? 1 : Math.max(Math.abs(d[1] - x[1]), Math.abs(d[2] - x[2]), Math.abs(d[3] - x[3])) }))
  const totalDiff = Math.abs((nav.at(-1) - 1) - rec.summary.strategyTotal)
  const asOf = rec.asOf, last = readings.at(-1)
  const observedZero = readings.filter(r => r[4] === 0).length
  const hsId = seriesIdOf({ code: 'h00300', venue: 'csindex', adjust: 'tr', part: 'forward-l087', sha: fwdSha })
  const bars = buildBarSeries({
    seriesId: hsId, code: 'H00300', name: '沪深 300 全收益（H00300，前推记录）', currency: 'CNY', adjust: 'tr', freq: 'D', rows: closeRows(closes), dp: 2,
    source: `public/data/limitdown-forward/l087.json 记录的 H00300 收盘（中证官网，全收益指数，无开高低）。截至记录日 ${asOf}，需随前推追加重跑导出。`,
    frozen: { file: FORWARD, sha: fwdSha },
  }).series
  // 收盘后的实际仓位 = 下一收益日的仓位：取源 state.exposureNext（最新读数触发后，次日收盘才降仓，也要在当日体现）
  const exposureNow = rec.state.exposureNext
  const n = cal.length
  const eNextOwn = trigDays.some(t => { const j = cal.indexOf(t); return j >= 0 && n >= j + 2 && n <= j + 1 + hold }) ? cut : 1
  const cutNow = rec.state.lastTrigger
  const missTxt = missing.length ? `缺测 ${missing.length} 个交易日（${missing.join('、')}，未取到读数，按「未触发」处理、不补录）` : '无缺测'
  const readTxt = `已读 ${readings.length} 个交易日读数，其中 ${observedZero} 个明确为未触发（占比 < 5%）${trigDays.length ? `，${trigDays.length} 个触发` : ''}`
  const posPts = changes([...cal.map((d, j) => [j === 0 ? d : cal[j - 1], e[j]]), [cal.at(-1), exposureNow]])
  const fwdTrades = posPts.slice(1).map(([d, w], i) => {
    const j = cal.indexOf(d), cutting = w < posPts[i][1]
    return {
      signal: cutting && j > 0 ? cal[j - 1] : d, exec: d, execAt: 'close', effective: cal[j + 1] ?? null, side: 'adjust', targetWeight: w,
      legs: [{ code: 'H00300', weight: w }], price: closes[j][1], rawPrice: null, status: 'filled', segment: 'forward',
      reason: cutting ? `${cal[j - 1]} 跌停占比读数触发（≥ 5%），${d} 收盘把仓位降到 50%，半仓从下一交易日的收益起（窗口 20 个交易日，再触发顺延）。` : `半仓窗口已满 20 个交易日、无新触发，${d} 收盘恢复满仓。`,
    }
  })
  const track = {
    entryId: 'l087-forward', rankId: 'l087', view: 'timing',
    identity: {
      study: 'L-087 前推（2026-12-01 起）', researchDir: 'docs/research/limitdown-forward-2026-11-30',
      engine: 'scripts/lib/limitdown-forward.mjs（记录脚本 scripts/limitdown-forward-record.mjs）',
      candidate: 'C1 跌停潮半仓（前推，H00300 全收益）', benchmark: '持有 H00300 全收益（不计成本）',
    },
    summary: {
      ruleText: rec.rule,
      windowLabel: `${rec.since} 至 ${closes.at(-1)[0]}（前推，H00300 收盘 ${closes.length} 个，读数 ${readings.length} 个；基期 ${cal[0]}）`,
      tradeCount: fwdTrades.filter(t => t.targetWeight < 1).length, winCount: null,
      current: `前推（${asOf}）：${exposureNow === 1 ? '满仓' : '半仓'}；${readTxt}；${missTxt}${cutNow ? `；最近一次触发 ${cutNow}` : ''}；最新读数 ${last[0]} 跌停占比 ${pctTxt(last[1], 2)}（${last[2]}／${last[3]} 家）`,
      currentAsOf: asOf,
      strategy: { cagr: null, mdd: null },
      benchmark: { label: '持有 H00300 全收益', cagr: null, mdd: null },
      caveat: `前推区间太短，不给年化与回撤（累计：策略 ${signed(nav.at(-1) - 1)}、持有 ${signed(holdNav.at(-1) - 1)}，只是读数）。前推用 H00300 全收益与固定费率，历史锚点用 510300 场内价与现实成本，口径不同，不拼接。「缺测」与「零触发」不同：缺测是没取到那天的读数（照规则按未触发处理），零触发是读到了、占比低于 5%。`,
    },
    segments: [
      { kind: 'gap', from: '2023-11-01', to: '2026-11-30', label: '留白：2023-11 至前推起点的历史在 L-047 锁箱里，前推起点按满仓、不读历史' },
      { kind: 'forward', from: rec.since, to: null, label: `正式前推（基期 ${cal[0]} 收盘 = 1）` },
    ],
    series: [{ seriesId: hsId, code: 'H00300', name: '沪深 300 全收益（H00300，前推记录）', role: 'traded' }],
    trades: fwdTrades,
    positions: posPts,
    nav: { freq: 'D', strategy: cal.map((d, j) => [d, sig8(nav[j])]), benchmark: cal.map((d, j) => [d, sig8(holdNav[j])]) },
    overlays: [
      { id: 'ld-ratio', label: '全市场跌停占比（有读数的交易日）', type: 'line', pane: 'sub', points: readings.map(r => [r[0], r[1]]) },
      { id: 'ld-threshold', label: '触发线 5%', type: 'step', pane: 'sub', points: [[cal[0], threshold], [cal.at(-1), threshold]] },
    ],
    reconcile: reconcileReadings({
      ref: `${FORWARD} → readings, missing, closes, daily, summary`,
      firstDay: rec.since, lastDay: closes.at(-1)[0],
      basis: '前推只有短区间读数，不报年化与回撤；核对读数、缺测、触发与逐日账',
      checks: [
        { name: '逐日账：由读数与收盘独立重算的仓位、策略日收益、持有日收益与记录 daily 相差 ≤ 1e-9', ok: dMax <= 1e-9 && dailyChk.length === rec.daily.length, detail: `最大差 ${dMax.toExponential(2)}，${dailyChk.length} 个收益日` },
        { name: '收盘后仓位 = 源 state.exposureNext，且与由读数独立推出的下一收益日仓位相同', ok: exposureNow === eNextOwn, detail: `源 ${exposureNow}，重算 ${eNextOwn}` },
        { name: '累计收益与记录 summary.strategyTotal 相差 ≤ 1e-6', ok: totalDiff <= 1e-6, detail: `差 ${totalDiff.toExponential(2)}` },
        { name: '缺测日 = 有收盘但没有读数的交易日（缺测与已观察零触发分开）', ok: JSON.stringify(cal.filter(d => !readings.some(r => r[0] === d))) === JSON.stringify(missing), detail: `缺测 ${missing.length} 个` },
        { name: '读数日期严格升序、都不早于 since；末条 = latest；末日 = asOf', ok: readings.every((r, i) => r[0] >= rec.since && (i === 0 || r[0] > readings[i - 1][0])) && JSON.stringify(last) === JSON.stringify(rec.latest) && closes.at(-1)[0] === asOf },
        { name: '触发读数的占比都 ≥ 5%、未触发的都 < 5%', ok: readings.every(r => (r[4] === 1) === (r[1] >= threshold)) },
      ],
    }),
    notes: [
      '前推文件只有 H00300 收盘（全收益指数，无开高低）与跌停占比读数，所以主图是一条折线；成交价为空。',
      '「缺测」：漏记的交易日（没取到那天的全市场快照），规则规定按「未触发」处理、不补录，页面上逐日列出；「零触发」：读到了、占比低于 5%。导出分开标记，前者在 summary.current 与 notes 里点名。',
      `读数的来源：东财全市场快照，当天取不到时改用新浪全市场快照（口径不变，见前推 SPEC 的 CLARIFY-4）；${Object.keys(rec.readingSources ?? {}).length} 天用了新浪。`,
      '本条是静态快照，随前推追加需重跑导出；半仓窗口、逐次事件在出现触发后由本脚本从读数重新推出，不会因新读数抛错。',
    ],
  }
  return { track, bars: [bars] }
}

export function buildL087({ eng = runEngine(), root = ROOT } = {}) {
  const hist = buildHistory(eng, root)
  const raw = fs.readFileSync(path.join(root, FORWARD))
  const fw = buildForward(JSON.parse(raw), sha256(raw).slice(0, 12))
  return { tracks: [hist.track, fw.track], bars: [...hist.bars, ...fw.bars], stats: hist.stats }
}

export function run({ dir = KLINE_DIR } = {}) {
  const out = buildL087()
  const sources = [
    source('l108-etf-510300', `${RESEARCH}/inputs.json.gz`, null), source('l087-forward-record', FORWARD, null),
    source('l087-research', RESEARCH, null), source('strategy-kline-export', 'scripts/strategy-kline/export-l087.mjs', null),
  ]
  const barsDir = path.join(dir, 'bars')
  const items = [
    ...out.bars.map(b => ({ rel: `bars/${b.seriesId}.json`, payload: b, opts: { asOf: b.bars.at(-1)[0], sources } })),
    ...out.tracks.map(t => ({ rel: `${t.entryId}.json`, payload: t, opts: { sources, ...(t.entryId.endsWith('forward') ? { asOf: t.summary.currentAsOf } : {}) } })),
  ]
  // 前推分片 id 带记录摘要，重跑会换名：超限检查通过之后才清旧分片
  const results = stageAndWrite(items, {
    dir,
    beforeWrite: () => { if (fs.existsSync(barsDir)) for (const f of fs.readdirSync(barsDir)) if (/^h00300-csindex-tr-forward-l087-/.test(f)) fs.rmSync(path.join(barsDir, f)) },
  })
  return { ...out, results }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run()
  const [h, f] = r.tracks
  console.log(reconcileLine('l087-s1', h.reconcile))
  const x = r.stats
  console.log(`对照满仓: expected ${x.exp.s1.ctrlAnn}%／${x.exp.s1.ctrlMdd}%  recomputed ${(x.sHold.cagr * 100).toFixed(6)}%／${(x.sHold.mdd * 100).toFixed(6)}%`)
  console.log(`降仓窗口 ${x.nCut}，窗口内跑赢满仓 ${x.helped}，触发日 ${x.triggers}，与引擎日收益最大差 ${x.dR.toExponential(2)}；与 L-095 东财开收最大相对差 ${x.cross.maxRel.toExponential(2)}`)
  for (const c of h.reconcile.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name} ${c.detail ?? ''}`)
  console.log('forward:', f.summary.current)
  for (const c of f.reconcile.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name} ${c.detail ?? ''}`)
  for (const q of r.results) console.log(sizeLine(q))
}
