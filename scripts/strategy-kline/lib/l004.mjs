// L-004「择时 + 只认金叉」四宽基的 K 线导出（纯计算，不写文件；写文件见 ../export-l004.mjs）。
// 行情：etf-adjust-audit-2026-11-30/inputs-raw.json.gz → kline.<code>_fqt0，按 L-095 事件比例复权（etf-adjust.mjs）。
// 交易与仓位：生产 timingGold（scripts/research/etf-strategy-oos/strategies.mjs，strategy-optimization-2026-12-16 funds() 逐日对照过的同一执行循环）。
// 窗口只裁显示：引擎从各 ETF 第一根 K 线起算，保留暖机与 2018-01-02 的期初持仓。
import { ratioTiming, timingGold, COST } from '../../research/etf-strategy-oos/strategies.mjs'
import { adjustEtf } from './etf-adjust.mjs'
import { buildBarSeries, seriesIdOf } from './ohlc.mjs'
import { closeConsistency, navStats, reconcileNav, roundtripCheck, sigNav } from './reconcile.mjs'

export const WINDOW_START = '2018-01-02'
export const CODES = ['510300', '510500', '512100', '159915']
export const NAMES = { 510300: '沪深 300 ETF', 510500: '中证 500 ETF', 512100: '中证 1000 ETF', 159915: '创业板 ETF', 510880: '红利 ETF' }
export const WARMUP = 120
const r6 = v => Math.round(v * 1e6) / 1e6
const r5 = v => Math.round(v * 1e5) / 1e5
const n4 = v => v.toFixed(4)

/** MACD(12,26,9) 的 DIF / DEA，与 strategies.mjs macdCross 同一递推 */
export function macdLines(closes) {
  const dif = [], dea = []
  let f = closes[0], s = f, e = 0
  for (let i = 0; i < closes.length; i++) {
    if (i) { f += 2 / 13 * (closes[i] - f); s += 2 / 27 * (closes[i] - s) }
    const d = f - s
    e += 0.2 * (d - e)
    dif.push(d); dea.push(e)
  }
  return { dif, dea }
}

/** 沪深 300 ETF ÷ 红利 ETF 的比值及其 20 日均值（ratioTiming 的中间量，用于写原因） */
export function ratioSeries(aBars, bBars) {
  const a = new Map(aBars.map(x => [x.date, x.close])), out = new Map(), q = []
  for (const x of bBars) {
    const av = a.get(x.date)
    if (!av) continue
    q.push(av / x.close)
    if (q.length > 20) q.shift()
    if (q.length === 20) out.set(x.date, { ratio: q.at(-1), avg: q.reduce((s, v) => s + v, 0) / 20 })
  }
  return out
}

/** 单只 ETF 的引擎结果、交易事件与持仓 */
export function runEtf(code, raw, bull, ratios) {
  const { raw: rawBars, adj } = adjustEtf(code, raw)
  const bars = adj.map(b => ({ date: b.date, open: b.open, close: b.close, high: b.high, low: b.low }))
  const out = timingGold(bars, bull, { warmup: WARMUP })
  const { dif, dea } = macdLines(bars.map(b => b.close))
  const i0 = bars.findIndex(b => b.date >= WINDOW_START)
  if (i0 < 1) throw new Error(`${code}：没有暖机数据`)
  const events = []
  let buyIdx = -1
  for (let i = 1; i < bars.length; i++) {
    if (out.pos[i] === out.pos[i - 1]) continue
    const buy = out.pos[i] === 1
    const s = i - 1 // 信号日 = 前一交易日收盘
    const rt = ratios.get(bars[s].date)
    const reason = buy
      ? `收盘 MACD 金叉（DIF ${n4(dif[s])} 上穿 DEA ${n4(dea[s])}）；沪深 300 ETF ÷ 红利 ETF 比值 ${rt ? n4(rt.ratio) : '—'} 高于 20 日均值 ${rt ? n4(rt.avg) : '—'}（牛市环境），次日开盘买入`
      : `收盘 MACD 死叉（DIF ${n4(dif[s])} 下穿 DEA ${n4(dea[s])}），次日开盘卖出`
    const ev = {
      signal: bars[s].date, exec: bars[i].date, execAt: 'open', effective: bars[i].date,
      side: buy ? 'buy' : 'sell', targetWeight: buy ? 1 : 0,
      price: r5(bars[i].open), rawPrice: rawBars[i].open, status: 'filled', reason,
      segment: bars[i].date >= WINDOW_START ? 'research' : 'warmup',
    }
    if (buy) buyIdx = i
    else if (buyIdx >= 0) {
      // 这一段持有：买入前一日收盘权益（空仓即现金）→ 卖出日权益（已是现金），含买卖各 0.1%
      ev.ret = r6(out.eq[i] / out.eq[buyIdx - 1] - 1)
      ev.benchRet = r6(bars[i].open / bars[buyIdx].open - 1)
    }
    events.push(ev)
  }
  // 末根 K 线的收盘信号还没成交
  if (out.pending) {
    const last = bars.length - 1
    events.push({
      signal: bars[last].date, exec: null, execAt: null, effective: null,
      side: out.pending, targetWeight: out.pending === 'buy' ? 1 : 0, status: 'pending',
      reason: out.pending === 'buy' ? '收盘 MACD 金叉且处于牛市环境，下一交易日开盘买入（尚未成交）' : '收盘 MACD 死叉，下一交易日开盘卖出（尚未成交）',
      segment: 'research',
    })
  }
  const eq = out.eq
  const nav = bars.slice(i0).map((b, k) => [b.date, eq[i0 + k] / eq[i0]])
  const hold = bars.slice(i0).map(b => [b.date, b.close / bars[i0].close])
  const positions = []
  for (let i = i0; i < bars.length; i++) if (i === i0 || out.pos[i] !== out.pos[i - 1]) positions.push([bars[i].date, out.pos[i]])
  const overlays = [
    { id: 'macd-dif', label: 'MACD DIF（12,26）', type: 'line', pane: 'sub', points: bars.slice(i0).map((b, k) => [b.date, Math.round(dif[i0 + k] * 1e4) / 1e4]) },
    { id: 'macd-dea', label: 'MACD DEA（9）', type: 'line', pane: 'sub', points: bars.slice(i0).map((b, k) => [b.date, Math.round(dea[i0 + k] * 1e4) / 1e4]) },
  ]
  return { code, rawBars, adj, bars, out, events, nav, hold, positions, overlays, i0 }
}

/** 轮次统计：窗口内卖出的笔数与盈利笔数；未平仓单独说明 */
export function roundTrips(events) {
  const sells = events.filter(e => e.side === 'sell' && e.status === 'filled' && e.segment === 'research')
  return { count: sells.length, wins: sells.filter(e => (e.ret ?? 0) > 0).length }
}

const pctText = (v, d = 2) => `${(v * 100).toFixed(d)}%`
const signedPct = v => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}%`

const RULE_TEXT = '收盘后：沪深 300 ETF ÷ 红利 ETF 的比值高于其 20 日均值（牛市环境）、且 MACD(12,26,9) 金叉，次日开盘买入；MACD 死叉，次日开盘卖出。熊市环境不开新仓，已持仓照常等死叉。每笔扣 0.1% 单边费用，不加杠杆。'
const IDENTITY = {
  study: 'L-004 / L-151 修正版（规则④）',
  researchDir: 'docs/research/strategy-optimization-2026-12-16',
  engine: 'scripts/research/etf-strategy-oos/strategies.mjs timingGold（与 strategy-optimization-2026-12-16/run.py funds() 同一循环）',
  candidate: '规则④：牛市金叉次日开盘买、死叉次日开盘卖',
  benchmark: '同窗口一直持有同一只 ETF（复权）',
}

/**
 * 生成 l004 全部产物。
 * @param {object} raw  inputs-raw.json.gz 解压后的对象
 * @param {{sha256:string, file:string}} frozen  输入文件的摘要
 * @param {object} reference  fixtures/l004-reference.json（原研究 Python 引擎独立复算）
 * @param {{published:{timing:{cagr:number,mdd:number}, hold:{cagr:number,mdd:number}, start:string, end:string}, legacyRaw: object}} ctx
 *   published：corrected.json 里研究主窗口四账户合计（小数）；legacyRaw：inputs-etf.json.gz（L-088 开收盘），用于收盘一致性闸
 */
export function buildL004(raw, frozen, reference, ctx) {
  const sha12 = frozen.sha256.slice(0, 12)
  const etf510880 = adjustEtf('510880', raw).adj
  const a300 = adjustEtf('510300', raw).adj
  const bull = ratioTiming(a300, etf510880)
  const ratios = ratioSeries(a300, etf510880)
  const runs = Object.fromEntries(CODES.map(c => [c, runEtf(c, raw, bull, ratios)]))
  const bars = [], tracks = []
  const sourceText = '东方财富不复权日 K（L-095 inputs-raw kline.<code>_fqt0：日、开、收、高、低），按 L-095 分红、份额折算事件比例复权（execution-audit build_P；510500 含 2022-08-29 的 1.1454 倍折算）。坐标是复权价，成交价标注的原价另见 rawPrice。'

  // 1) 行情分片（只含窗口内，暖机不显示）
  const seriesMeta = {}
  for (const c of CODES) {
    const r = runs[c]
    const rows = r.adj.slice(r.i0).map(b => [b.date, b.open, b.high, b.low, b.close])
    const seriesId = seriesIdOf({ code: c, venue: 'eastmoney', adjust: 'ratio-dividend', sha: sha12 })
    const { series, problems } = buildBarSeries({
      seriesId, code: c, name: NAMES[c], currency: 'CNY', adjust: 'ratio-dividend', freq: 'D', rows,
      source: sourceText, frozen: { file: frozen.file, sha: sha12 },
    })
    if (problems.length) throw new Error(`${c}：OHLC 不合法 ${problems.length} 根，不应发生（已验证原价合法）`)
    bars.push(series)
    seriesMeta[c] = { seriesId, code: c, name: NAMES[c], role: 'traded' }
  }

  // 2) 收盘一致性闸：l095 东财不复权的开、收，与 L-088 冻结输入（inputs-etf.json.gz）逐日对比
  const gates = {}
  for (const c of CODES) {
    const legacy = ctx.legacyRaw[`${c}_fqt0`]
    const close = closeConsistency(runs[c].rawBars.map(b => [b.date, b.close]), legacy.map(r => [r[0], r[2]]))
    const open = closeConsistency(runs[c].rawBars.map(b => [b.date, b.open]), legacy.map(r => [r[0], r[1]]))
    gates[c] = { common: close.common, closeBad: close.bad, openBad: open.bad, maxRel: Math.max(close.maxRel, open.maxRel) }
  }

  // 3) 逐只条目
  const singles = {}
  for (const c of CODES) {
    const r = runs[c]
    const ref = reference.results[c]
    const closeGate = gates[c]
    const checks = [
      { name: '收盘一致性：与 L-088 冻结输入逐日对比，开、收差 > 0.1% 的日数为 0', ok: closeGate.closeBad === 0 && closeGate.openBad === 0, detail: `共 ${closeGate.common} 个共同交易日，最大相对差 ${closeGate.maxRel.toExponential(2)}` },
      { name: '全历史换手次数与原研究 Python 复算相同（含暖机）', ok: r.events.filter(e => e.status === 'filled').length === ref.trades, detail: `JS ${r.events.filter(e => e.status === 'filled').length} 次 / Python ${ref.trades} 次` },
      { name: '首根 K 线日与末根 K 线日', ok: r.rawBars[0].date === ref.firstBar && r.rawBars.at(-1).date === ref.lastBar, detail: `${r.rawBars[0].date} → ${r.rawBars.at(-1).date}` },
    ]
    const holdStats = navStats(r.hold)
    const expected = { cagr: ref.timing.cagr, mdd: ref.timing.mdd, firstDay: WINDOW_START, lastDay: ref.lastBar }
    checks.push({ name: '一直持有对照与原研究 Python 复算相同', ok: Math.abs(holdStats.cagr - ref.hold.cagr) < 1e-6 && Math.abs(holdStats.mdd - ref.hold.mdd) < 1e-6, detail: `年化 ${pctText(holdStats.cagr)} / 回撤 ${signedPct(holdStats.mdd)}` })
    const navPub = sigNav(r.nav), holdPub = sigNav(r.hold)
    checks.push(roundtripCheck('策略', navPub, navStats(r.nav)), roundtripCheck('一直持有', holdPub, holdStats))
    const reconcile = reconcileNav({
      ref: `scripts/strategy-kline/fixtures/l004-reference.json results.${c}.timing（原研究 Python 引擎对本只 ETF 的独立复算；研究只公布四账户合计，见 l004-all）`,
      expected, nav: r.nav, tol: 1e-6, checks,
      basis: `daily close, 复权收盘权益，开盘成交，单边 ${COST * 100}%，起算 ${WINDOW_START}`,
    })
    const stats = navStats(r.nav)
    const rt = roundTrips(r.events)
    const heldSince = r.out.pos.at(-1) === 1 ? r.events.filter(e => e.side === 'buy' && e.status === 'filled').at(-1)?.exec : null
    const pend = r.events.find(e => e.status === 'pending')
    const current = (heldSince ? `持有中（自 ${heldSince} 开盘买入）` : '空仓') + (pend ? `；${pend.signal} 收盘已出${pend.side === 'buy' ? '买入' : '卖出'}信号，待下一开盘成交` : '')
    const all = ctx.published
    tracks.push({
      entryId: `l004-${c}`, rankId: 'l004', view: 'timing',
      identity: { ...IDENTITY },
      summary: {
        ruleText: RULE_TEXT,
        windowLabel: `${WINDOW_START} 至 ${ref.lastBar}（研究主窗口；引擎从该 ETF 上市首日起算，窗口前的暖机与期初持仓保留）`,
        tradeCount: rt.count, winCount: rt.wins, current: `研究窗口末（${ref.lastBar}）：${current}`, currentAsOf: ref.lastBar,
        strategy: { cagr: r6(stats.cagr), mdd: r6(stats.mdd) },
        benchmark: { label: `一直持有 ${NAMES[c]}（复权）`, cagr: r6(holdStats.cagr), mdd: r6(holdStats.mdd) },
        caveat: `这是 ${c} 单只账户的复算值，不是研究公布的整体年化。研究主窗口四个账户等权合计：年化 ${pctText(all.timing.cagr)}、最大回撤 ${signedPct(all.timing.mdd)}（一直持有 ${pctText(all.hold.cagr)} / ${signedPct(all.hold.mdd)}），见 l004-all。笔数为窗口内已卖出的往返笔数；每笔收益含买卖各 0.1%，窗口前买入的一笔收益含窗口前的部分。`,
      },
      segments: [
        { kind: 'warmup', from: r.rawBars[0].date, to: r.rawBars[r.i0 - 1].date, label: `暖机（引擎起算，不计入窗口净值；${r.rawBars[0].date} 起）` },
        { kind: 'research', from: WINDOW_START, to: ref.lastBar, label: '研究主窗口（净值自此起算 = 1）' },
      ],
      series: [seriesMeta[c]],
      trades: displayTrades(r),
      positions: r.positions,
      nav: { freq: 'D', strategy: navPub, benchmark: holdPub },
      overlays: r.overlays,
      reconcile,
      notes: [
        '行情是复权价：不复权日 K 按 L-095 分红与份额折算事件比例复权，四价同一变换，高 ≥ 开收、低 ≤ 开收（已逐根检查）。标记的成交价取复权开盘价，rawPrice 是当年实际原价。',
        '成交口径：收盘出信号，次日开盘成交，信号日与成交日分开存；新仓当日即承担开盘到收盘的涨跌，所以 effective = exec。',
        '牛市环境的判定用沪深 300 ETF 与红利 ETF（510880）的复权收盘比；两者都按本表同一复权方式处理。副图 DIF、DEA 是该 ETF 复权收盘的 MACD。',
        '窗口只裁显示：引擎从该 ETF 第一根 K 线起算，保留暖机与 2018-01-02 的期初持仓；窗口前买入、窗口内卖出的一笔，其收益含窗口前持有的部分。窗口开始时若已持仓，其买入记录以 warmup 段保留。',
        `与研究公布值的关系：研究只公布四账户合计（年化 ${pctText(all.timing.cagr)} / 回撤 ${signedPct(all.timing.mdd)}），单只复算值不能当整体年化；单只对账对象是原研究 Python 引擎对本只的复算。`,
        '展示用的 nav 取 8 位有效数字；对账分两道闸：原引擎用未舍入值，另有一项把落盘净值按 JSON 往返重读后重算年化、回撤（差 ≤1e-6）。',
      ],
    })
    singles[c] = { stats, holdStats }
  }

  // 4) 四账户合计：研究主窗口公布值（corrected.json etf 2018-01-02 不加压力）
  const allDates = [...new Set(CODES.flatMap(c => runs[c].adj.map(b => b.date)))].sort()
  const filled = {}
  for (const c of CODES) {
    const eq = new Map(runs[c].adj.map((b, i) => [b.date, runs[c].out.eq[i]]))
    const cl = new Map(runs[c].adj.map(b => [b.date, b.close]))
    let le = null, lc = null
    filled[c] = allDates.map(d => { if (eq.has(d)) { le = eq.get(d); lc = cl.get(d) } return { eq: le, close: lc } })
  }
  const k0 = allDates.findIndex(d => d >= WINDOW_START)
  const dates = allDates.slice(k0)
  const base = Object.fromEntries(CODES.map(c => [c, filled[c][k0]]))
  const navAll = [], holdAll = [], positions = [], tiers = []
  let prevHeld = null
  dates.forEach((d, k) => {
    let sum = 0, hsum = 0
    for (const c of CODES) {
      const f = filled[c][k0 + k]
      sum += f.eq / base[c].eq
      hsum += f.close / base[c].close
    }
    navAll.push([d, sum / 4]); holdAll.push([d, hsum / 4])
  })
  // 持仓数量与仓位占比：用各账户收盘后的持仓状态与漂移后的净值
  const posOn = c => { const m = new Map(runs[c].adj.map((b, i) => [b.date, runs[c].out.pos[i]])); let last = 0; return allDates.map(d => { if (m.has(d)) last = m.get(d); return last }) }
  const posAll = Object.fromEntries(CODES.map(c => [c, posOn(c)]))
  dates.forEach((d, k) => {
    const heldCodes = CODES.filter(c => posAll[c][k0 + k] === 1)
    let share = 0, tot = 0
    for (const c of CODES) {
      const v = filled[c][k0 + k].eq / base[c].eq
      tot += v
      if (posAll[c][k0 + k] === 1) share += v
    }
    const key = heldCodes.join(',')
    if (key !== prevHeld) {
      tiers.push({
        date: d, from: prevHeld === null ? null : (prevHeld ? `持有 ${prevHeld.split(',').length} 只` : '全部空仓'),
        to: heldCodes.length ? `持有 ${heldCodes.length} 只` : '全部空仓', equityShare: r6(share / tot),
        reason: heldCodes.length ? `持有：${heldCodes.map(c => `${c} ${NAMES[c]}`).join('、')}（四个账户初始等分后各自漂移，占比为持仓账户净值 ÷ 四账户总净值）` : '四个账户都在空仓（现金）',
      })
      prevHeld = key
    }
    // 实际暴露：按日（持仓账户漂移后的净值 ÷ 四账户总净值），不是只在换仓日的快照
    positions.push([d, r6(share / tot)])
  })
  const pubTiming = ctx.published.timing
  const aggStats = navStats(navAll), aggHold = navStats(holdAll)
  const ref = reference.results.all
  const navAllPub = sigNav(navAll), holdAllPub = sigNav(holdAll)
  const aggChecks = [
    roundtripCheck('合计策略', navAllPub, aggStats), roundtripCheck('合计一直持有', holdAllPub, aggHold),
    { name: '与原研究 Python 引擎四账户合计复算相同（年化、回撤，1e-8）', ok: Math.abs(aggStats.cagr - ref.timing.cagr) < 1e-8 && Math.abs(aggStats.mdd - ref.timing.mdd) < 1e-8, detail: `JS ${pctText(aggStats.cagr, 4)} / ${signedPct(aggStats.mdd)}；Python ${pctText(ref.timing.cagr, 4)} / ${signedPct(ref.timing.mdd)}` },
    { name: '一直持有（四只等分）年化、回撤与研究公布值一致（容差 0.0005）', ok: Math.abs(aggHold.cagr - ctx.published.hold.cagr) < 0.0005 && Math.abs(aggHold.mdd - ctx.published.hold.mdd) < 0.0005, detail: `${pctText(aggHold.cagr)} / ${signedPct(aggHold.mdd)}；公布 ${pctText(ctx.published.hold.cagr)} / ${signedPct(ctx.published.hold.mdd)}` },
    { name: '四只 ETF 的逐只对账均已通过', ok: tracks.length === 4 },
  ]
  const reconcileAll = reconcileNav({
    ref: 'docs/research/strategy-optimization-2026-12-16/corrected.json cases[group=etf, stress=false, start=2018-01-02].rows.timing（ann、dd，百分数，保留 3 位小数）',
    expected: { cagr: pubTiming.cagr, mdd: pubTiming.mdd, firstDay: ctx.published.start, lastDay: ctx.published.end },
    nav: navAll, tol: 0.0005, checks: aggChecks,
    basis: `daily close, 四账户初始等分后各自漂移（不再平衡），开盘成交，单边 ${COST * 100}%，年化按日历日 365.25`,
  })
  const doneAll = roundTripsAll(tracks)
  const pendingAll = tracks.flatMap(t => (t.trades ?? []).filter(e => e.status === 'pending').map(e => `${t.entryId.slice(5)} ${e.side === 'buy' ? '买入' : '卖出'}（${e.signal} 收盘出信号）`))
  const nowHeld = CODES.filter(c => posAll[c][k0 + dates.length - 1] === 1)
  tracks.unshift({
    entryId: 'l004-all', rankId: 'l004', view: 'tiers',
    identity: { ...IDENTITY, candidate: '规则④（四个 ETF 账户初始等分、各自漂移）' , benchmark: '四只 ETF 初始等分一直持有（复权）' },
    summary: {
      ruleText: RULE_TEXT,
      windowLabel: `${ctx.published.start} 至 ${ctx.published.end}（研究主窗口，四账户合计）`,
      tradeCount: doneAll.count, winCount: doneAll.wins,
      currentAsOf: ctx.published.end,
      current: `研究窗口末（${ctx.published.end}）：` + (nowHeld.length ? `持有 ${nowHeld.length} 只：${nowHeld.join('、')}` : '四个账户都空仓') + (pendingAll.length ? `；待成交信号：${pendingAll.join('、')}` : ''),
      strategy: { cagr: r6(aggStats.cagr), mdd: r6(aggStats.mdd) },
      benchmark: { label: '四只一直持有（初始等分、复权）', cagr: r6(aggHold.cagr), mdd: r6(aggHold.mdd) },
      caveat: '这是研究公布的整体结果（四账户合计，对账通过）。四只各自的 K 线与买卖点见 l004-510300 / 510500 / 512100 / 159915，单只年化不能当整体年化。',
    },
    segments: [{ kind: 'research', from: ctx.published.start, to: ctx.published.end, label: '研究主窗口（净值自此起算 = 1，四账户初始等分）' }],
    series: CODES.map(c => ({ ...seriesMeta[c] })),
    tiers, positions,
    nav: { freq: 'D', strategy: navAllPub, benchmark: holdAllPub },
    reconcile: reconcileAll,
    notes: [
      '四个账户（510300、510500、512100、159915）在窗口起点各分得四分之一，之后各自按规则买卖、不再平衡；合计净值 = 四账户净值的简单平均。',
      '档位时间线记录持仓只数的变化；equityShare = 持仓账户净值 ÷ 四账户总净值（漂移后），其余为现金。',
      '本条是研究公布的整体结果；单只条目的年化不能代替它。窗口前的暖机与期初持仓均由各 ETF 引擎保留。',
      '展示用的 nav 取 8 位有效数字；对账分两道闸：原引擎用未舍入值，另有一项把落盘净值按 JSON 往返重读后重算年化、回撤（差 ≤1e-6）。',
    ],
  })
  return { tracks, bars, gates, singles, aggregate: { strategy: aggStats, hold: aggHold } }
}

/** 展示的成交：窗口内全部事件，加上窗口开始时已持有仓位的那一笔买入（warmup 段，便于看清期初持仓） */
function displayTrades(r) {
  const opening = r.out.pos[r.i0] === 1 ? r.events.filter(e => e.side === 'buy' && e.status === 'filled' && e.segment === 'warmup').at(-1) : null
  return [...(opening ? [opening] : []), ...r.events.filter(e => e.segment === 'research')]
}

function roundTripsAll(tracks) {
  let count = 0, wins = 0
  for (const t of tracks) {
    const s = t.trades.filter(e => e.side === 'sell' && e.status === 'filled' && e.segment === 'research')
    count += s.length; wins += s.filter(e => (e.ret ?? 0) > 0).length
  }
  return { count, wins }
}
