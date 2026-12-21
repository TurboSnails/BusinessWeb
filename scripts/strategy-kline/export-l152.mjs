#!/usr/bin/env node
// L-152 红利低波 + 四宽基 K 线导出：行情分片 1 个新增（512890，OHLC），四宽基复用第一批 bars；条目 1 个 l152-base（timing，多腿）。
// 引擎来自 docs/research/lowvol-broad-2026-12-16/run.py（corrected.json：2020-01-02 起、单边 0.1%、base），经 py/l152_export.py 只读导出；
// 这里独立重算净值与股票总暴露，对账 9.84467%／−12.38595%，不过就抛错、不写文件。
// 用法（仓库根目录）：node scripts/strategy-kline/export-l152.mjs
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { ROOT, KLINE_DIR, sizeLine, source } from './lib/envelope.mjs'
import { buildBarSeries, seriesIdOf } from './lib/ohlc.mjs'
import { navStats, reconcileNav, reconcileLine, roundtripCheck, sigNav, pct } from './lib/reconcile.mjs'
import { stageAndWrite } from './export-d-io.mjs'
import { CODES, NAMES, recompute, legEvents } from './lib/l152.mjs'

const RESEARCH = 'docs/research/lowvol-broad-2026-12-16'
const ETF_FILE = 'docs/research/trend-offense-cn-2026-11-30/inputs-etf.json.gz'
const LV_FILE = 'docs/research/execution-audit-cn-2026-11-30/inputs.json.gz'
const r6 = v => Math.round(v * 1e6) / 1e6
const pctTxt = (v, d = 2) => `${(v * 100).toFixed(d)}%`
const signed = v => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}%`
const sha256hex = buf => createHash('sha256').update(buf).digest('hex')
const maxAbs = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0)

/** 变更点序列（值变化才记）；暴露每天漂移，几乎每天一点 */
function changePoints(days, values, dp = 6) {
  const out = []
  let prev = null
  days.forEach((d, i) => { const v = Math.round(values[i] * 10 ** dp) / 10 ** dp; if (v !== prev) { out.push([d, v]); prev = v } })
  return out
}

export function runEngine(root = ROOT) {
  const out = execFileSync(path.join(root, 'research-py/.venv/bin/python'), ['-I', path.join(root, 'scripts/strategy-kline/py/l152_export.py')], { cwd: root, maxBuffer: 1 << 29, encoding: 'utf8' })
  return JSON.parse(out)
}

/** 第一批已发布的四宽基行情分片：{code → {seriesId, bars Map(date → [d,o,h,l,c]), sha}} */
export function loadBroadBars(dir = KLINE_DIR) {
  const folder = path.join(dir, 'bars')
  const res = {}
  for (const c of CODES) {
    const f = fs.readdirSync(folder).filter(x => x.startsWith(`${c}-eastmoney-ratio-dividend-`) && x.endsWith('.json'))
    if (f.length !== 1) throw new Error(`${c} 的第一批行情分片应唯一，实际 ${f.length} 个`)
    const payload = JSON.parse(fs.readFileSync(path.join(folder, f[0]))).data
    res[c] = { seriesId: payload.seriesId, name: payload.name, shape: payload.shape, bars: new Map(payload.bars.map(r => [r[0], r])), first: payload.bars[0][0], last: payload.bars.at(-1)[0] }
  }
  return res
}

export function buildL152({ eng = runEngine(), broad = loadBroadBars(), root = ROOT } = {}) {
  const corrected = JSON.parse(fs.readFileSync(path.join(root, RESEARCH, 'corrected.json')))
  const row = corrected.cases.find(c => c.start === eng.start && c.cost === eng.cost && c.role === 'main')
  if (!row) throw new Error('corrected.json 里找不到 2020-01-02、0.001、main 的行')
  if (corrected.etfSha256 !== eng.etfSha256) throw new Error('corrected.json 的 etfSha256 与引擎读到的输入不符')
  const frame = eng.frame
  const days = frame.dates
  const re = recompute(frame)
  const sNav = navStats(days.map((d, i) => [d, re.nav[i]]))
  const sLvHold = navStats(days.map((d, i) => [d, re.lvHold[i]]))
  const rowStat = (x, key) => ({ cagr: x[key].ann / 100, mdd: x[key].dd / 100 })
  const near = (a, b, tol) => Math.abs(a.cagr - b.cagr) <= tol && Math.abs(a.mdd - b.mdd) <= tol
  const refStat = { timing: navStats(days.map((d, i) => [d, re.timing[i]])), hold: navStats(days.map((d, i) => [d, re.hold[i]])), lv: navStats(days.map((d, i) => [d, re.lv[i]])) }
  const expoMin = Math.min(...re.expo), expoMax = Math.max(...re.expo)
  const expoAvg = re.expo.reduce((s, v) => s + v, 0) / re.expo.length

  // ---- 与引擎输出逐日一致 ----
  const dNav = maxAbs(re.nav, eng.engine.base), dExpo = maxAbs(re.expo, eng.engine.expo), dLvHold = maxAbs(re.lvHold, eng.engine.lvHold)

  // ---- 512890 行情分片 ----
  const lvAll = eng.lv512890
  const lvWin = lvAll.filter(r => r.date >= eng.start)
  const lvBySha = fs.readFileSync(path.join(root, LV_FILE))
  const lvSha = (sha256hex(lvBySha)).slice(0, 12)
  const lvId = seriesIdOf({ code: '512890', venue: 'sina', adjust: 'ratio-dividend', sha: lvSha })
  const lvBuilt = buildBarSeries({
    seriesId: lvId, code: '512890', name: NAMES[512890], currency: 'CNY', adjust: 'ratio-dividend', freq: 'D',
    rows: lvWin.map(r => [r.date, r.po, r.ph, r.pl, r.pc, r.vol]),
    source: '新浪不复权日 K（L-108 inputs.json.gz etf.512890：开高低收、成交量＝份），按 L-108 引擎的分红比例复权（run.py etf_events / build_P，四价同一变换）；坐标是复权价。研究只用它的复权收盘（引擎 Pc），开高低供显示。',
    frozen: { file: LV_FILE, sha: lvSha },
  })
  const lvDays = new Set(days)
  const lvCloseDiff = Math.max(...lvWin.map(r => Math.abs(r.pc / frame.lv[days.indexOf(r.date)] - 1)))

  // ---- 四宽基：复用第一批分片；窗口内逐日核对引擎复权开收与分片相同（分片只存 4 位小数） ----
  const priceGate = {}
  for (const c of CODES) {
    const L = eng.legs[c], b = broad[c]
    let miss = 0, mo = 0, mc = 0
    L.dates.forEach((d, i) => {
      if (d < eng.start) return
      const bar = b.bars.get(d)
      if (!bar) { miss++; return }
      mo = Math.max(mo, Math.abs(L.adjOpen[i] / bar[1] - 1)); mc = Math.max(mc, Math.abs(L.adjClose[i] / bar[4] - 1))
    })
    priceGate[c] = { miss, mo, mc, covers: b.first <= eng.start && b.last >= eng.end && b.shape === 'ohlc' }
  }

  // ---- 交易事件 ----
  const bullMap = new Map(Object.entries(eng.bull))
  const trades = [], legInfo = {}
  for (const c of CODES) {
    const L = eng.legs[c]
    const { events, pending, held } = legEvents(c, L, eng.start, bullMap, broad[c].bars)
    const i0 = L.dates.indexOf(eng.start)
    const opening = L.pos[i0] === 1 ? events.filter(e => e.side === 'buy' && e.status === 'filled' && e.segment === 'warmup').at(-1) : null
    if (L.pos[i0] === 1 && !opening) throw new Error(`${c}：窗口起点已持仓但找不到暖机买入`)
    trades.push(...(opening ? [opening] : []), ...events.filter(e => e.segment === 'research'))
    legInfo[c] = { held, pending, opening: opening?.exec ?? null }
  }
  trades.sort((a, b) => (a.exec ?? '9999') < (b.exec ?? '9999') ? -1 : (a.exec ?? '9999') > (b.exec ?? '9999') ? 1 : a.signal < b.signal ? -1 : 1)
  const sells = trades.filter(t => t.side === 'sell' && t.status === 'filled' && t.segment === 'research')
  const wins = sells.filter(t => (t.ret ?? 0) > 0).length
  // 逐账户换手次数与引擎持仓一致：窗口内持仓变化次数 = 窗口内成交笔数（含暖机一笔不计）
  const legChange = CODES.map(c => { const L = eng.legs[c]; const i0 = L.dates.indexOf(eng.start); let k = 0; for (let i = i0 + 1; i < L.dates.length; i++) if (L.pos[i] !== L.pos[i - 1]) k++; return k })
  const researchFilled = trades.filter(t => t.status === 'filled' && t.segment === 'research').length

  const positions = changePoints(days, re.expo)
  const lvSharePts = changePoints(days, re.lvShare, 4)
  const lastI = days.length - 1
  const heldNow = CODES.filter(c => legInfo[c].held)
  const pendNow = CODES.filter(c => legInfo[c].pending).map(c => `${c} ${legInfo[c].pending === 'buy' ? '买入' : '卖出'}`)

  // ---- 对账 ----
  const e = rowStat(row.rows, 'base')
  const expected = { cagr: e.cagr, mdd: e.mdd, firstDay: eng.start, lastDay: eng.end }
  const tol = 1e-7
  const navPub = sigNav(days.map((d, i) => [d, re.nav[i]])), lvHoldPub = sigNav(days.map((d, i) => [d, re.lvHold[i]]))
  const checks = [
    { name: '独立重算的净值、股票总暴露与引擎 simulate 逐日相同（≤ 1e-10）', ok: dNav <= 1e-10 && dExpo <= 1e-10, detail: `净值最大差 ${dNav.toExponential(2)}，暴露最大差 ${dExpo.toExponential(2)}` },
    { name: '对照（红利低波与四宽基各半一直持有）与引擎 lvHold 逐日相同，并与研究 lvHold 行相同（1e-7）', ok: dLvHold <= 1e-10 && near(sLvHold, rowStat(row.rows, 'lvHold'), tol), detail: `${pctTxt(sLvHold.cagr, 6)} / ${signed(sLvHold.mdd)}；研究 ${row.rows.lvHold.ann}% / ${row.rows.lvHold.dd}%` },
    { name: '四宽基择时合计（timing）、一直持有（hold）、红利低波（lv）三行与研究公布值相同（1e-7）', ok: near(refStat.timing, rowStat(row.rows, 'timing'), tol) && near(refStat.hold, rowStat(row.rows, 'hold'), tol) && near(refStat.lv, rowStat(row.rows, 'lv'), tol), detail: `timing ${pctTxt(refStat.timing.cagr, 6)}/${signed(refStat.timing.mdd)}，hold ${pctTxt(refStat.hold.cagr, 6)}，lv ${pctTxt(refStat.lv.cagr, 6)}` },
    { name: '股票总暴露区间 45.11%–100%（研究诊断：最低约 45.11%、最高 100%）', ok: Math.abs(expoMin - 0.4511) < 5e-5 && Math.abs(expoMax - 1) < 1e-12, detail: `最低 ${pctTxt(expoMin, 4)}（${days[re.expo.indexOf(expoMin)]}），最高 ${pctTxt(expoMax, 4)}` },
    { name: '平均暴露与 corrected.json diagnostics.baseAvgExposure 相同（4 位）', ok: Math.abs(expoAvg - corrected.diagnostics.baseAvgExposure) < 5e-5, detail: `重算 ${expoAvg.toFixed(4)}，研究 ${corrected.diagnostics.baseAvgExposure}` },
    { name: '红利低波 512890 分片：窗口内每一天都在引擎日历里，复权收盘与引擎 LV 序列相同（1e-12）', ok: lvWin.every(r => lvDays.has(r.date)) && lvCloseDiff < 1e-12, detail: `${lvWin.length} 根，最大相对差 ${lvCloseDiff.toExponential(2)}` },
    { name: '512890 的 OHLC 合法（high ≥ max(open,close)，low ≤ min(open,close)）', ok: lvBuilt.shape === 'ohlc' && lvBuilt.problems.length === 0, detail: `shape=${lvBuilt.shape}，不合法 ${lvBuilt.problems.length} 根` },
    ...CODES.map(c => ({ name: `${c} 复用第一批分片：覆盖窗口、OHLC，窗口内逐日有 K 线，引擎复权开收与分片相差 ≤ 5e-5（分片保留 4 位小数）`, ok: priceGate[c].covers && priceGate[c].miss === 0 && priceGate[c].mo <= 5e-5 && priceGate[c].mc <= 5e-5, detail: `缺 ${priceGate[c].miss} 天，开最大差 ${priceGate[c].mo.toExponential(2)}，收 ${priceGate[c].mc.toExponential(2)}` })),
    { name: '四个子账户窗口内换手次数 = 展示的成交笔数（已成交）', ok: legChange.reduce((a, b) => a + b, 0) === researchFilled, detail: `引擎 ${legChange.join('+')}，展示 ${researchFilled}` },
    roundtripCheck('策略', navPub, sNav),
    roundtripCheck('红利低波与四宽基各半一直持有', lvHoldPub, sLvHold),
  ]
  const reconcile = reconcileNav({
    ref: `${RESEARCH}/corrected.json → cases[start=2020-01-02, cost=0.001, role=main].rows.base {ann, dd}（run.py series()/simulate() 的 base；百分数保留 6 位）`,
    expected, nav: days.map((d, i) => [d, re.nav[i]]), tol, checks,
    basis: 'daily（交易日并集上的收盘净值），红利低波 512890 一腿 50% 持有不动，四个择时子账户各 12.5%，开盘成交、单边 0.1%，初始后各腿随涨跌漂移不再平衡；年化按日历日 365.25；回撤为逐日峰谷',
  })

  const lastDay = eng.end
  const track = {
    entryId: 'l152-base', rankId: 'l152', view: 'timing',
    identity: {
      study: 'L-152 红利低波 + 四宽基（corrected.json）', researchDir: RESEARCH,
      engine: `${RESEARCH}/run.py series() / simulate()（子账户 leg() = L-151 规则④；导出 scripts/strategy-kline/py/l152_export.py）`,
      candidate: 'base：红利低波 50% 不动 + 四个择时子账户各 12.5%（2020-01-02 起，单边 0.1%）',
      benchmark: '红利低波 50% + 四宽基各 12.5% 一直持有（不择时，不再平衡）',
    },
    summary: {
      ruleText: '一半资金买红利低波 ETF（512890）一直拿着；另一半平分给沪深 300、中证 500、中证 1000、创业板四只 ETF，各自按规则④择时：沪深 300 ÷ 红利 ETF 比值高于 20 日均值（牛市）且 MACD 金叉，次日开盘买入；MACD 死叉，次日开盘卖出，空仓拿现金。起始各半，之后各腿随涨跌漂移、不再平衡；单边 0.1%。',
      windowLabel: `${eng.start} 至 ${lastDay}（研究主窗口，corrected.json base）`,
      tradeCount: sells.length, winCount: wins,
      current: `研究窗口末（${lastDay}）：红利低波占 ${pctTxt(re.lvShare[lastI], 1)}；四宽基持有 ${heldNow.length ? heldNow.join('、') : '无（四个子账户都空仓）'}；股票总暴露 ${pctTxt(re.expo[lastI], 1)}${pendNow.length ? `；待成交信号：${pendNow.join('、')}` : ''}`,
      currentAsOf: lastDay,
      strategy: { cagr: r6(sNav.cagr), mdd: r6(sNav.mdd) },
      benchmark: { label: '红利低波 + 四宽基各半一直持有（不择时）', cagr: r6(sLvHold.cagr), mdd: r6(sLvHold.mdd) },
      caveat: `股票总暴露随两类资产涨跌每天漂移（区间 ${pctTxt(expoMin, 2)}–${pctTxt(expoMax, 0)}，平均 ${pctTxt(expoAvg, 1)}），不是固定 50%。窗口含 2021-02 至 2024-02 红利低波强势期；同口径一直持有 ${pctTxt(sLvHold.cagr)} / ${signed(sLvHold.mdd)}。L-151 的四腿 2018 年起等分再漂移是另一口径（约 10.00%／−12.49%），不能与本条比较。笔数是窗口内四个子账户已卖出的往返笔数，每笔收益是该子账户从买入到卖出的净值变化（含 0.1%×2）。`,
    },
    segments: [
      { kind: 'warmup', from: CODES.map(c => eng.legs[c].dates[0]).sort()[0], to: eng.legs['510300'].dates[eng.legs['510300'].dates.indexOf(eng.start) - 1], label: '暖机（各 ETF 引擎从上市首日起算；窗口起点的持仓保留，净值不计入）' },
      { kind: 'research', from: eng.start, to: lastDay, label: '研究主窗口（净值自 2020-01-02 起 = 1，红利低波 50% + 四子账户各 12.5%）' },
    ],
    series: [
      ...CODES.map(c => ({ seriesId: broad[c].seriesId, code: c, name: NAMES[c], role: 'traded' })),
      { seriesId: lvId, code: '512890', name: NAMES[512890], role: 'traded' },
    ],
    trades,
    positions,
    nav: { freq: 'D', strategy: navPub, benchmark: lvHoldPub },
    overlays: [{ id: 'lv-share', label: '红利低波占组合比例（漂移后）', type: 'line', pane: 'sub', points: lvSharePts }],
    reconcile,
    notes: [
      '四宽基的 K 线复用第一批行情分片（L-095 东财不复权日 K，按分红与份额折算事件比例复权；四价同一变换）。引擎用的是 L-154 prices() 的复权开收，与分片逐日相差 ≤ 5e-5（分片只存 4 位小数），已在对账里核对。',
      '红利低波 512890 来自 L-108 inputs.json.gz（新浪不复权日 K），按 L-108 引擎的比例复权；研究只用它的复权收盘，K 线的开高低仅作显示。512890 是一直持有的一腿，没有买卖标记。',
      '成交口径：每个子账户收盘出信号，次日开盘成交，信号日与成交日分开存；新仓当日即承担开盘到收盘的涨跌，所以 effective = exec。多腿合并在一个条目里，每笔事件的 legs[0].code 是成交的那只 ETF，必须按 legs 的 code 配对往返、按该 code 取行情（series 列出五只）；子账户的 1/0 只表示该腿满仓/空仓，不是组合权重。组合股票总暴露见 positions。',
      'positions 是股票总暴露：（红利低波腿 + 在场的子账户）÷ 组合总净值，按日给出，因为各腿每天漂移；它不是目标权重。副图给出红利低波占比。',
      '窗口只裁显示：引擎从各 ETF 第一根 K 线起算，窗口起点已持仓的子账户，其买入记录以 warmup 段保留。窗口前买入、窗口内卖出的一笔，其收益含窗口前的部分。',
      '展示用的 nav 取 8 位有效数字；对账分两道闸：原引擎用未舍入值，另有一项把落盘净值按 JSON 往返重读后重算年化、回撤（差 ≤ 1e-6）。',
    ],
  }
  void pct
  return { track, bars: [lvBuilt.series], stats: { sNav, sLvHold, refStat, expoMin, expoMax, expoAvg, dNav, dExpo, priceGate, lvCloseDiff, expected: row.rows, legChange, researchFilled, sells: sells.length, wins } }
}

export function run({ dir = KLINE_DIR } = {}) {
  const out = buildL152({ broad: loadBroadBars(dir) })
  const sources = [
    source('l088-etf-open-close', ETF_FILE, null), source('l108-etf-512890', LV_FILE, null),
    source('l152-research', RESEARCH, null), source('strategy-kline-export', 'scripts/strategy-kline/export-l152.mjs', null),
  ]
  const items = [
    ...out.bars.map(b => ({ rel: `bars/${b.seriesId}.json`, payload: b, opts: { asOf: b.bars.at(-1)[0], sources } })),
    { rel: 'l152-base.json', payload: out.track, opts: { sources } },
  ]
  const results = stageAndWrite(items, { dir })
  return { ...out, results }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run()
  console.log(reconcileLine('l152-base', r.track.reconcile))
  const x = r.stats
  console.log(`对照 lvHold: expected ${x.expected.lvHold.ann}%／${x.expected.lvHold.dd}%  recomputed ${(x.sLvHold.cagr * 100).toFixed(6)}%／${(x.sLvHold.mdd * 100).toFixed(6)}%`)
  for (const k of ['timing', 'hold', 'lv']) console.log(`${k}: expected ${x.expected[k].ann}%／${x.expected[k].dd}%  recomputed ${(x.refStat[k].cagr * 100).toFixed(6)}%／${(x.refStat[k].mdd * 100).toFixed(6)}%`)
  console.log(`股票总暴露 min ${(x.expoMin * 100).toFixed(4)}% max ${(x.expoMax * 100).toFixed(4)}% avg ${(x.expoAvg * 100).toFixed(2)}%；与引擎净值最大差 ${x.dNav.toExponential(2)}，暴露 ${x.dExpo.toExponential(2)}`)
  console.log('四宽基分片价差：', JSON.stringify(x.priceGate))
  console.log(`成交：已卖出 ${x.sells} 笔（盈 ${x.wins}），窗口内换手 ${x.legChange.join('+')}`)
  for (const c of r.track.reconcile.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name} ${c.detail ?? ''}`)
  for (const q of r.results) console.log(sizeLine(q))
}
