#!/usr/bin/env node
// L-093 转债双低 C1 → 策略 K 线数据（view=rotation）：历史 107 期 + 前推单列。
// 用法：node scripts/strategy-kline/export-l093.mjs
// 引擎：docs/research/cbond-double-low-2026-11-30/run.py 的 selections_for(rule_c1)、PTS_M、backtest（经只读 export-l093-data.py 导入，
// 不触发 results.json 写入）。年化、回撤由本脚本从落盘净值独立重算，与 results.json 的冻结值对账（超差不写文件）。
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { writeKlineFile, sizeLine, ROOT as KROOT } from './lib/envelope.mjs'
import { reconcileNav, reconcileReadings, reconcileLine, roundtripCheck, sigNav, sig8, navStats } from './lib/reconcile.mjs'
import { buildBarSeries, seriesIdOf } from './lib/ohlc.mjs'
import { ROOT, runPython, sha12, rel, pct, spct, round, near } from './export-e-common.mjs'

const RES = path.join(ROOT, 'docs/research/cbond-double-low-2026-11-30')
export const INPUTS = {
  py: path.join(ROOT, 'scripts/strategy-kline/export-l093-data.py'),
  results: path.join(RES, 'results.json'),
  snapshot: path.join(RES, 'inputs.json.gz'),
  forward: path.join(ROOT, 'public/data/cbond-forward/l093.json'),
}
const TOL = 1e-6

function whyOf(p, eligible) {
  return `${p.rank === 1 ? `第1名/${eligible}只可选` : `第${p.rank}名`}；双低${p.score.toFixed(2)}＝${p.close.toFixed(2)}＋${p.prem.toFixed(2)}；买${p.entryClose.toFixed(2)}${p.exitClose == null ? '，期内退出转现金' : ''}`
}

export function buildHistory() {
  const d = runPython(INPUTS.py)
  const res = JSON.parse(fs.readFileSync(INPUTS.results, 'utf8'))
  const exp = { C1: res.main.C1, H: res.main.H }
  const frozenSha = sha12(INPUTS.snapshot)

  // ---- 净值：引擎未舍入值对账 → 8 位有效数字落盘 → 重读再对账 ----
  const dates = d.nav.dates
  const navS = dates.map((x, i) => [x, d.nav.strategy[i]])
  const navB = dates.map((x, i) => [x, d.nav.bench[i]])
  const expC = { cagr: exp.C1.cagr / 100, mdd: exp.C1.mdd / 100, firstDay: d.start, lastDay: d.end }
  const expH = { cagr: exp.H.cagr / 100, mdd: exp.H.mdd / 100, firstDay: d.start, lastDay: d.end }
  const engS = navStats(navS), engB = navStats(navB)
  const pubS = sigNav(navS), pubB = sigNav(navB)

  const periods = d.periods.map((p, i) => ({
    decided: p.decided, from: p.exec, to: p.to,
    picks: p.picks.map(k => ({ code: k.code, name: k.name, weight: round(1 / p.k, 6), ret: round(k.ret, 5), why: whyOf(k, p.eligible) })),
    // 首期的研究净值以 2018-01-02 成交收盘、扣完首次建仓成本后记 1，首期 ret 同口径（不含建仓成本）；其余各期含期初调仓成本
    ret: round(i === 0 ? p.retPostCost : p.retNet, 6), benchRet: round(p.benchRet, 6), turnover: round(p.turnover, 6),
  }))
  // 逐期复合 = 落盘净值总增长（排序日 ret 链与净值同一口径）；基准同理
  const chainS = d.periods.reduce((a, p, i) => a * (1 + (i === 0 ? p.retPostCost : p.retNet)), 1)
  const chainB = d.periods.reduce((a, p) => a * (1 + p.benchRet), 1)
  const finalS = navS.at(-1)[1] / navS[0][1], finalB = navB.at(-1)[1] / navB[0][1]
  const chainPub = periods.reduce((a, p) => a * (1 + p.ret), 1)
  const checks = [
    { name: '调仓 107 期，首期排序 2017-12-29 成交 2018-01-02，末期排序 2026-10-30 成交 2026-11-02、止于 2026-11-27', ok: d.periods.length === 107 && d.periods[0].decided === '2017-12-29' && d.periods[0].exec === '2018-01-02' && d.periods.at(-1).decided === '2026-10-30' && d.periods.at(-1).exec === '2026-11-02' && d.periods.at(-1).to === '2026-11-27' },
    { name: '每期 20 只、期初等权 5%', ok: d.periods.every(p => p.k === 20 && p.picks.length === 20) },
    { name: '引擎 backtest 与逐期重放的日净值最大差 0（脚本内断言）', ok: d.replayMaxAbs < 1e-12, detail: `最大绝对差 ${d.replayMaxAbs}` },
    { name: '中证转债 000832 对照年化/回撤对 results.json main.H', ok: near(engB.cagr, expH.cagr, TOL) && near(engB.mdd, expH.mdd, TOL), detail: `重算 ${pct(engB.cagr, 5)}／${pct(engB.mdd, 5)}，冻结 ${pct(expH.cagr, 5)}／${pct(expH.mdd, 5)}` },
    { name: '回撤峰谷 2022-02-10 → 2024-06-24', ok: engS.peakDay === exp.C1.ddPeak && engS.troughDay === exp.C1.ddTrough, detail: `${engS.peakDay} → ${engS.troughDay}` },
    { name: '单边年换手对 results.json main.C1.turnover（463.48%）', ok: near(d.turnYear * 100, exp.C1.turnover, 1e-6), detail: `${(d.turnYear * 100).toFixed(4)}%` },
    { name: '逐期净收益复合 = 研究净值总增长（策略）', ok: near(chainS, finalS, 1e-9), detail: `${chainS} vs ${finalS}` },
    { name: '逐期基准涨跌复合 = 000832 对照净值总增长', ok: near(chainB, finalB, 1e-9), detail: `${chainB} vs ${finalB}` },
    { name: '落盘（6 位小数）逐期净收益复合与净值总增长相对差不超过 1e-5', ok: near(chainPub / finalS, 1, 1e-5), detail: `${chainPub} vs ${finalS}` },
    roundtripCheck('策略净值', pubS, engS, { tol: 1e-6 }),
    roundtripCheck('中证转债 000832 对照净值', pubB, engB, { tol: 1e-6 }),
  ]
  const reconcile = reconcileNav({
    ref: 'docs/research/cbond-double-low-2026-11-30/results.json → main.C1、main.H；run.py selections_for(rule_c1)/PTS_M/backtest 重放',
    expected: expC, nav: navS, tol: TOL, checks,
    basis: 'daily（交易日历 2018-01-02 至 2026-11-27）；个券财富指数含票息、摘牌/强赎/到期后转现金；扣单边 0.15% × 期初换手（Σ|Δ权重|）；研究净值以 2018-01-02 成交收盘、扣完首次建仓成本后记 1，回撤按日',
  })
  console.log(reconcileLine('l093 C1', reconcile))

  // ---- 行情：中证转债 000832（官网 + 东财补缺日，研究使用的 h832），close 形状 ----
  const { series: bars } = buildBarSeries({
    seriesId: seriesIdOf({ code: '000832', venue: 'csindex', adjust: 'none', sha: frozenSha }),
    code: '000832', name: '中证转债指数 000832（点位）', currency: 'CNY', adjust: 'none', freq: 'D', dp: 2,
    rows: d.bars.dates.map((x, i) => [x, null, null, null, d.bars.close[i]]),
    source: '研究冻结输入 cbond-double-low-2026-11-30/inputs.json.gz：中证官网 index-perf 收盘为主，缺日用东财 K 线补（与研究 h832 同一序列）。官网 index-perf 另有开高低，但 2023-11-02 的开高低为空（2018-06-18 是休市日的空行），不满足完整 OHLC，按规则整条退收盘折线。',
    frozen: { file: rel(INPUTS.snapshot), sha: frozenSha },
  })
  if (bars.shape !== 'close') throw new Error('000832 应为 close 形状')
  if (bars.bars.length !== dates.length) throw new Error(`000832 行情 ${bars.bars.length} 点与净值日 ${dates.length} 不一致`)

  const last = periods.at(-1), lastRaw = d.periods.at(-1)
  const track = {
    entryId: 'l093-c1', rankId: 'l093', view: 'rotation',
    identity: {
      study: 'L-093 可转债双低轮动（预注册 a27ba49e）', researchDir: 'docs/research/cbond-double-low-2026-11-30',
      engine: 'run.py selections_for(rule_c1)、PTS_M、backtest', candidate: 'C1 双低原样（20 只等权，月度）', benchmark: '中证转债指数 000832（持有，未扣成本）',
    },
    summary: {
      ruleText: '每月最后一个交易日收盘后，在可入选的可转债里取「收盘价＋转股溢价率（%）」最低的 20 只；下一个交易日收盘等权买入，持有到下次调仓。单边成本 0.15%。',
      windowLabel: '2018-01-02 至 2026-11-27（研究主窗口，107 期月度调仓）',
      tradeCount: null,
      current: `研究窗口末（${d.end}）：最后一期持有 20 只转债（${last.decided} 收盘排序、${last.from} 收盘等权买入，持有至 ${last.to}）`,
      currentAsOf: d.end,
      strategy: { cagr: round(reconcile.recomputed.cagr, 8), mdd: round(reconcile.recomputed.mdd, 8) },
      benchmark: { label: '中证转债指数 000832', cagr: round(engB.cagr, 8), mdd: round(engB.mdd, 8) },
      caveat: '研究判定「部分成立（历史）」，不是通过：只差 R1（前半 2018-01 至 2022-06 年化多 10.71 个百分点但回撤更深，后半多 4.75 个百分点）。回撤浅主要来自转债的债底，全市场等权转债同样浅。单边年换手 463.48%。名单有两层口径：退市覆盖——保留已退出的转债（107 期共出现 399 只，其中 349 只在样本末已非活跃）；资格时点——「可入选」用全段价格反推的最后交易日、要求排序日距最后交易日至少 10 个交易日，这是代理，原 SPEC 假设能提前由公告得知，快照没有逐笔验证公告可知日。仅放开这一条限制，约 50/107 期的名单会变，所以不能据此量化回测收益的偏差。另有一个「实盘口径 12.76%」属于别的执行模拟，不是本条。',
    },
    segments: [{ kind: 'research', from: d.start, to: d.end, label: `原研究主窗口（${d.rebalances} 期）` }],
    series: [{ seriesId: bars.seriesId, code: bars.code, name: bars.name, role: 'benchmark' }],
    periods,
    nav: { freq: 'D', strategy: pubS, benchmark: pubB },
    reconcile,
    notes: [
      '轮动视图：每期一行持仓，不画买卖点。picks[].why 句式：「第 N 名（仅第 1 名附可选只数）；双低值＝排序日收盘价＋转股溢价率（%）；买＝次一交易日收盘成交价；期末价不另列，该只当期收益见 picks[].ret，期内到期/强赎/退市的注明转现金」，升序取前 20 只，等权。',
      'periods[].ret 是该期组合净收益（含期初调仓成本与持有期漂移）；picks[].ret 是该只在该期的收益（取 5 位小数，含票息；期内到期、强赎、退市则余值转现金，退债按终值计）；weight 是期初等权，期内按个券涨跌漂移，换手 turnover 为 Σ|目标权重 − 漂移后权重|（买卖合计，单边为一半），首期 1 为建仓。',
      '首期的研究净值以 2018-01-02 成交收盘、扣完首次建仓成本后记 1，所以首期 ret 不含建仓成本；其余各期含期初调仓成本。逐期 ret 复合等于净值总增长（已对账）。',
      'benchRet 是中证转债 000832 在同一区间的涨跌，未扣成本。背景行情是 000832 收盘折线（官网开高低在 2023-11-02 为空，不画 K 线）。',
      '名单口径分两层：①退市覆盖——东财保留摘牌历史，名单含已摘牌、强赎、到期的转债（107 期共 399 只代码，349 只在样本末已非活跃）；②资格时点——研究的 eligible 用全段价格反推的「最后交易日」，要求排序日距它至少 10 个交易日，这是用事后信息做的代理（原 SPEC 假设公告可提前获知，快照没有逐笔验证公告可知日），仅放开这一条，约 50/107 期名单至少一只受限券的双低分低于原第 20 名，名单会受影响；这只是资格代理会影响名单的证据，不能据此量化收益偏差。前推用实际的摘牌/到期/公告字段，口径不同。停牌条件是「连续 6 个相同收盘（即 5 个零变动）不入选」。',
      '单边年换手 463.48%（逐期换手合计 ÷ 2 ÷ 日历年数，results.json main.C1.turnover）。',
      `净值为日频，取 8 位有效数字；年化与回撤由落盘净值读回重算（calendar 365.25 日/年），与 results.json 冻结值相差不超过 ${TOL}。`,
    ],
  }
  return { track, bars, asOf: d.end, lastRaw }
}

export function buildForward() {
  const f = JSON.parse(fs.readFileSync(INPUTS.forward, 'utf8'))
  const srcSha = sha12(INPUTS.forward)
  const rankings = [...f.rankings].sort((a, b) => (a.rankDate < b.rankDate ? -1 : 1))
  const periodsSrc = [...f.periods].sort((a, b) => (a.execDate < b.execDate ? -1 : 1))
  const daily = f.daily
  const latest = f.latestRanking
  const through = f.summary.through
  const holdByCode = new Map((f.holdings ?? []).map(h => [h.code, h]))
  const prByRank = new Map(periodsSrc.map(p => [p.rankDate, p]))
  const dailyBy = new Map(daily.map(r => [r[0], r]))
  const mkPick = (rk, k, i, ret, tail) => ({
    code: k[0], name: k[1], weight: round(1 / rk.picks.length, 6), ret,
    why: `第 ${i + 1} 名（${rk.eligible} 只可选）；双低值 ${k[4].toFixed(2)}＝收盘 ${k[2].toFixed(2)}＋溢价率 ${k[3].toFixed(2)}%${tail}`,
  })
  // 每次排序一期：有对应 period 的按其成交日；排序了但还没成交的（待成交）单列，ret 为 null
  const periods = rankings.map(rk => {
    const pr = prByRank.get(rk.rankDate)
    if (!pr) {
      return {
        decided: rk.rankDate, from: rk.rankDate, to: null,
        picks: rk.picks.map((k, i) => mkPick(rk, k, i, null, '；已排序，待下一个交易日收盘成交')),
        ret: null, benchRet: null, turnover: null,
      }
    }
    const isLatest = latest && rk.rankDate === latest.rankDate
    return {
      decided: pr.rankDate, from: pr.execDate, to: pr.closed ? pr.until : null,
      picks: rk.picks.map((k, i) => {
        const h = isLatest ? holdByCode.get(k[0]) : null
        return mkPick(rk, k, i, h && h.ret != null ? round(h.ret, 6) : null, h ? `；至 ${through} 收盘 ${h.last}${h.ended ? '（已到期/退市）' : ''}` : '')
      }),
      ret: pr.strategyReturn, benchRet: pr.holdReturn, turnover: pr.turnover,
    }
  })
  const first = rankings[0].rankDate
  const firstExec = periodsSrc[0]?.execDate ?? null
  const cur = periodsSrc.at(-1) // 最新一个已成交的期
  const dLast = daily.at(-1)
  const base = cur ? dailyBy.get(cur.execDate) : null // 该期起点日值（不是整段记录的 daily[0]）
  const nOpen = cur ? daily.filter(r => r[0] >= cur.execDate).length - 1 : 0
  const pending = rankings.filter(r => !prByRank.has(r.rankDate))
  const checks = [
    { name: `排序 ${rankings.length} 次，每次 ${rankings.map(r => r.picks.length).join('/')} 只；已成交 ${periodsSrc.length} 期、待成交 ${pending.length} 期`, ok: rankings.length >= 1 && rankings.every(r => r.picks.length === f.params.n) && periodsSrc.every(p => byRankHas(rankings, p.rankDate)) },
    { name: '最新一次排序的持仓与 holdings 代码一致', ok: !latest || !prByRank.has(latest.rankDate) || (f.holdings.length === latest.picks.length && latest.picks.every(k => holdByCode.has(k[0]))) },
    { name: `日值 ${daily.length} 条，日期升序，末条 = summary.through（${through}）= asOf`, ok: daily.every((r, i) => i === 0 || r[0] > daily[i - 1][0]) && dLast[0] === through && through === f.asOf },
    { name: `每期成交日都在日值里；首期成交日 ${firstExec} 的日值策略 = 1 − 0.15%（建仓成本），对照 = 1`, ok: periodsSrc.every(p => dailyBy.has(p.execDate)) && (!firstExec || (near(dailyBy.get(firstExec)[1], 1 - f.params.cost, 1e-6) && dailyBy.get(firstExec)[2] === 1)) },
    { name: `最新一期（成交 ${cur?.execDate}）strategyReturn = 末日值 ÷ 该期起点日值 − 1（不含建仓成本）；holdReturn 同法`, ok: !cur || (base && near(cur.strategyReturn, dLast[1] / base[1] - 1, 2e-6) && near(cur.holdReturn, dLast[2] / base[2] - 1, 2e-6)), detail: base ? `${dLast[1] / base[1] - 1} / ${dLast[2] / base[2] - 1}` : '' },
    { name: '指数点位末条 = through', ok: f.index.at(-1)[0] === through },
    { name: '前推没有已平仓期，不产生买卖事件（trades 0）', ok: periodsSrc.every(p => !p.closed) },
  ]
  const reconcile = reconcileReadings({
    ref: 'public/data/cbond-forward/l093.json → rankings、periods、daily、holdings、index',
    firstDay: first, lastDay: through, checks,
    basis: `前推读数：${rankings.length} 次排序、各 ${f.params.n} 只，成交收盘等权；日值含 0.15% 建仓成本；尚无满月收益，不给年化与回撤`,
  })
  const bars = buildBarSeries({
    seriesId: seriesIdOf({ code: '000832', venue: 'csindex', adjust: 'none', part: 'forward', sha: srcSha }),
    code: '000832', name: '中证转债指数 000832（点位，前推段）', currency: 'CNY', adjust: 'none', freq: 'D', dp: 2,
    rows: f.index.map(([x, v]) => [x, null, null, null, v]),
    source: '前推记录 public/data/cbond-forward/l093.json 的 index（中证官网 index-perf 收盘，只有收盘）。与历史段 000832 是同一指数的不同分片，前推段另起。',
    frozen: { file: rel(INPUTS.forward), sha: srcSha },
  }).series
  const curText = cur
    ? `${cur.rankDate} 排序、${cur.execDate} 成交的 ${cur.picks} 只，持有至 ${through}（${nOpen} 个交易日）：策略 ${spct(cur.strategyReturn)}（不含建仓成本）、中证转债 ${spct(cur.holdReturn)}；只有读数，不是收益结论`
    : `${rankings.at(-1).rankDate} 已排序，尚未成交；没有收益读数`
  const pendTxt = pending.length ? `；另有 ${pending.length} 次排序待成交（${pending.map(r => r.rankDate).join('、')}）` : ''
  const track = {
    entryId: 'l093-forward', rankId: 'l093', view: 'rotation',
    identity: {
      study: 'L-093 转债双低前推（SPEC cbond-forward-2026-11-30）', researchDir: 'docs/research/cbond-forward-2026-11-30',
      engine: 'public/data/cbond-forward/l093.json（前推记录脚本逐月排序）', candidate: 'C1 双低原样（20 只等权，月度）', benchmark: '中证转债指数 000832（持有）',
    },
    summary: {
      ruleText: '与原研究相同：每月最后一个交易日收盘后取「收盘价＋转股溢价率（%）」最低的 20 只，下一个交易日收盘等权买入；单边成本 0.15%。',
      windowLabel: `${f.since} 起正式前推（首次排序 ${first}${firstExec ? `，成交 ${firstExec}` : ''}）；读数到 ${through}`,
      tradeCount: null,
      current: curText + pendTxt,
      currentAsOf: through,
      strategy: { cagr: null, mdd: null },
      benchmark: { label: '中证转债指数 000832', cagr: null, mdd: null },
      caveat: `前推目前 ${rankings.length} 次排序${cur ? `，最新一期 ${nOpen} 个交易日` : ''}，不满一个月，年化与回撤不报。成绩是读数，不是验证。`,
    },
    segments: [{ kind: 'forward', from: firstExec ?? first, to: null, label: `正式前推（只记录；自 ${first} 首次排序${firstExec ? `、${firstExec} 成交` : ''}；各期分别起算，不拼成一条净值）` }],
    series: [{ seriesId: bars.seriesId, code: bars.code, name: bars.name, role: 'benchmark' }],
    periods,
    reconcile,
    notes: [
      '前推只有读数：periods[].ret 是该期自成交收盘起至读数日的区间涨跌（策略不含 0.15% 建仓成本，对照不扣费），尚未结束的一期 to=null。多次排序时每次排序一期，各期分开起算。',
      'picks[].ret 是该只自成交收盘至读数日的涨跌（含票息；仅最新一期有读数，其余为 null）；weight 为期初等权，期内会随涨跌漂移。',
      '本条是静态快照，不随前推自动刷新：读数日见 summary.currentAsOf。前推记录随月度新增，这个文件需重新导出才会更新。',
      `源文件 ${rel(INPUTS.forward)} 的 sha256 前 12 位 ${srcSha}。`,
    ],
  }
  return { track, bars, asOf: through }
}

const byRankHas = (rankings, d) => rankings.some(r => r.rankDate === d)

function main() {
  const h = buildHistory()
  const f = buildForward()
  for (const [name, payload] of [['l093-c1', h.track], ['l093-forward', f.track], [h.bars.seriesId, h.bars], [f.bars.seriesId, f.bars]]) {
    const g = gzipSync(JSON.stringify(payload)).length // 写出前先查（外壳另加几百字节）
    if (g > 100 * 1024 - 2048) throw new Error(`${name} 预估 gzip ${g} 接近或超过 100 KB，未写任何文件`)
  }
  const out = []
  out.push(writeKlineFile(`bars/${h.bars.seriesId}.json`, h.bars, { asOf: h.asOf }))
  out.push(writeKlineFile(`bars/${f.bars.seriesId}.json`, f.bars, { asOf: f.asOf }))
  out.push(writeKlineFile('l093-c1.json', h.track, { asOf: h.asOf }))
  out.push(writeKlineFile('l093-forward.json', f.track, { asOf: f.asOf }))
  for (const r of out) console.log(sizeLine(r))
  for (const r of out) if (r.gzip > 100 * 1024) throw new Error(`${r.rel} gzip ${r.gzip} > 100 KB`)
  void gzipSync; void sig8; void KROOT
}

if (import.meta.url === `file://${process.argv[1]}`) main()
