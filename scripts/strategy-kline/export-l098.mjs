#!/usr/bin/env node
// L-098 港股高股息 C2（3110 对 2800，含息月度净值）→ 策略 K 线数据（view=rotation，无买卖，按年一行的持有表）。
// 用法：node scripts/strategy-kline/export-l098.mjs
// 引擎：docs/research/hk-dividend-2026-11-30/run.py 同一次 C2 计算（月收益 (P_t + D_t)/P_{t−1} − 1）。run.py 顶层会写 results.json，
// 所以经只读 export-l098-data.py 截断导入。本脚本另从原价日收盘与分红独立重算月收益，并从落盘净值重算年化、回撤对账。
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { writeKlineFile, sizeLine } from './lib/envelope.mjs'
import { reconcileNav, reconcileLine, roundtripCheck, sigNav, navStats } from './lib/reconcile.mjs'
import { buildBarSeries, seriesIdOf } from './lib/ohlc.mjs'
import { ROOT, runPython, sha12, rel, pct, spct, round, near, prevMonth } from './export-e-common.mjs'

const RES = path.join(ROOT, 'docs/research/hk-dividend-2026-11-30')
export const INPUTS = {
  py: path.join(ROOT, 'scripts/strategy-kline/export-l098-data.py'),
  results: path.join(RES, 'results.json'),
  snapshot: path.join(RES, 'inputs.json.gz'),
}
const TOL = 1e-6
const dayNo = d => Date.parse(`${d}T00:00:00Z`) / 86_400_000

/** 月末收盘（该月最后一个有数据的交易日）与每月除息合计，独立重算 (P_t + D_t)/P_{t−1} − 1 */
export function monthlyReturns(raw, divs, months) {
  const lastClose = new Map()
  for (const [d, v] of raw) lastClose.set(d.slice(0, 7), v)
  const divByMonth = new Map()
  for (const [d, v] of divs) divByMonth.set(d.slice(0, 7), (divByMonth.get(d.slice(0, 7)) ?? 0) + v)
  return months.map(m => (lastClose.get(m) + (divByMonth.get(m) ?? 0)) / lastClose.get(prevMonth(m)) - 1)
}

const compoundNav = r => r.reduce((nav, x) => [...nav, nav.at(-1) * (1 + x)], [1])
const monthNav = (months, nav) => [[prevMonth(months[0]), nav[0]], ...months.map((m, i) => [m, nav[i + 1]])]

export function buildAll() {
  const d = runPython(INPUTS.py)
  const res = JSON.parse(fs.readFileSync(INPUTS.results, 'utf8'))
  const c2 = res.candidates.C2
  const months = d.months
  const frozenSha = sha12(INPUTS.snapshot)
  const stat = { basis: 'periods', yearDays: 12 }

  // 独立重算
  const my3110 = monthlyReturns(d.raw3110, d.div3110, months)
  const my2800 = monthlyReturns(d.raw2800, d.div2800, months)
  const diff3110 = Math.max(...my3110.map((x, i) => Math.abs(x - d.r3110[i])))
  const diff2800 = Math.max(...my2800.map((x, i) => Math.abs(x - d.r2800[i])))

  const navSv = compoundNav(d.r3110), navBv = compoundNav(d.r2800)
  const navS = monthNav(months, navSv), navB = monthNav(months, navBv)
  const engS = navStats(navS, stat), engB = navStats(navB, stat)
  const pubS = sigNav(navS), pubB = sigNav(navB)

  // 按年一行
  const years = [...new Set(months.map(m => m.slice(0, 4)))]
  const yearRows = years.map(y => {
    const idx = months.map((m, i) => (m.startsWith(y) ? i : -1)).filter(i => i >= 0)
    const prod = r => idx.reduce((a, i) => a * (1 + r[i]), 1) - 1
    return { y, from: months[idx[0]], to: months[idx.at(-1)], n: idx.length, c: prod(d.r3110), b: prod(d.r2800) }
  })
  const calOk = yearRows.every(r => near(r.c, res.report.calendar.C2[r.y].C, 1e-12) && near(r.b, res.report.calendar.C2[r.y].B, 1e-12) && r.n === res.report.calendar.C2[r.y].months)

  // 分红：与 Yahoo 分红逐条对（日期 ±5 天、金额 ±0.005）
  const matchY = (mine, yahoo, lo) => {
    const m = mine.filter(([x]) => x >= lo), y = yahoo.filter(([x]) => x >= lo)
    return m.length === y.length && m.every(([x, v]) => y.some(([x2, v2]) => Math.abs(dayNo(x) - dayNo(x2)) <= 5 && Math.abs(v - v2) <= 0.005))
  }
  const dividends = (rows, lo) => rows.filter(([x]) => x >= lo).map(([x, v]) => [x, round(v, 4)])
  const div3110 = dividends(d.div3110, '2014-04-11'), div2800 = dividends(d.div2800, '2014-04-11')
  const lastDay3110 = d.raw3110.at(-1)[0], lastDay2800 = d.raw2800.at(-1)[0]

  const expC = { cagr: c2.main.C.ann, mdd: c2.main.C.mdd, firstDay: prevMonth(months[0]), lastDay: months.at(-1) }
  const expB = { cagr: c2.main.B.ann, mdd: c2.main.B.mdd }
  const checks = [
    { name: '收益月 150 个，2014-05 至 2026-10', ok: months.length === 150 && months[0] === '2014-05' && months.at(-1) === '2026-10' },
    { name: '从原价日收盘与分红独立重算 3110 月收益，与研究 R_3110 逐月相等', ok: diff3110 < 1e-12, detail: `最大差 ${diff3110}` },
    { name: '同法重算 2800 月收益，与研究 R_2800 逐月相等', ok: diff2800 < 1e-12, detail: `最大差 ${diff2800}` },
    { name: `对照盈富 2800 含息年化/回撤对冻结 ${pct(expB.cagr, 5)}／${pct(expB.mdd, 5)}`, ok: near(engB.cagr, expB.cagr, TOL) && near(engB.mdd, expB.mdd, TOL), detail: `重算 ${pct(engB.cagr, 5)}／${pct(engB.mdd, 5)}` },
    { name: '回撤峰谷 2018-01 → 2022-10（3110 与 2800 相同，对 results.json report.mdd_dates）', ok: engS.peakDay === '2018-01' && engS.troughDay === '2022-10' && engB.peakDay === '2018-01' && engB.troughDay === '2022-10', detail: `3110 ${engS.peakDay} → ${engS.troughDay}；2800 ${engB.peakDay} → ${engB.troughDay}` },
    { name: `日历年收益 ${yearRows.length} 行（2014 起 8 个月，2026 到 10 月）对 results.json report.calendar.C2`, ok: calOk },
    { name: `3110 分红 ${div3110.length} 条与 Yahoo 分红逐条一致（日期 ±5 天、金额 ±0.005）`, ok: matchY(d.div3110, d.yahooDiv3110, '2014-04-11') },
    { name: `2800 分红 ${div2800.length} 条与 Yahoo 分红逐条一致`, ok: matchY(d.div2800, d.yahooDiv2800, '2014-04-11') },
    { name: '累计收益 3110 +177.38%、2800 +62.12%（引擎 stats.cum）', ok: near(navSv.at(-1) - 1, d.stats.C2.cum, 1e-12) && near(navBv.at(-1) - 1, d.stats.H2.cum, 1e-12), detail: `${pct(navSv.at(-1) - 1, 4)} / ${pct(navBv.at(-1) - 1, 4)}` },
    roundtripCheck('3110 含息净值', pubS, engS, { stats: stat, tol: 1e-6 }),
    roundtripCheck('2800 含息净值', pubB, engB, { stats: stat, tol: 1e-6 }),
  ]
  const reconcile = reconcileNav({
    ref: 'docs/research/hk-dividend-2026-11-30/results.json → candidates.C2.main.{C,B}；run.py R_3110、R_2800（月收益 (P_t + D_t)/P_{t−1} − 1）',
    expected: expC, nav: navS, tol: TOL, checks, stats: stat,
    basis: 'monthly 港元含息：月末不复权收盘 + 当月除息每份分红，除以上月末不复权收盘；不逐日再投资分红；静态持有不计换仓成本（3110、2800 的费用已含在价格里）；回撤按月末净值，起点 = 首个收益月的上月末（2014-04，记 1）',
  })
  console.log(reconcileLine('l098 C2', reconcile))

  // ---- 行情：两只 ETF 不复权日收盘（冻结输入只有 [日期, 收盘]，无开高低）----
  const mkBars = (code, name, rows, source) => buildBarSeries({
    seriesId: seriesIdOf({ code, venue: 'eastmoney', adjust: 'none', sha: frozenSha }),
    code, name, currency: 'HKD', adjust: 'none', freq: 'D', dp: 4, rows: rows.map(([x, v]) => [x, null, null, null, v]),
    source, frozen: { file: rel(INPUTS.snapshot), sha: frozenSha },
  }).series
  const bars3110 = mkBars('3110', 'Global X 恒生高股息率 ETF 3110（原价，未复权）', d.raw3110,
    '研究冻结输入 hk-dividend-2026-11-30/inputs.json.gz：em_3110_fqt0（东财不复权日收盘，2014-04-11 起）。冻结输入只有 [日期, 收盘]，没有开高低，按规则画收盘折线。价格不含分红，含息净值见 nav。')
  const bars2800 = mkBars('2800', '盈富基金 2800（原价，未复权）', d.raw2800,
    '研究冻结输入 hk-dividend-2026-11-30/inputs.json.gz：em_2800_fqt0（东财不复权日收盘，截取 2014-04-11 起，与 3110 同起点）。只有收盘，折线。价格不含分红。')

  const NAME3110 = '恒生高股息率 ETF（3110）'
  const periods = yearRows.map((r, i) => ({
    decided: r.from, from: r.from, to: r.to,
    picks: [{ code: '3110', name: NAME3110, weight: 1, ret: round(r.c, 6), why: `一直持有，不调仓；含息收益 ${spct(r.c, 1)}（${r.n} 个月）` }],
    ret: round(r.c, 6), benchRet: round(r.b, 6), turnover: i === 0 ? 1 : 0,
  }))
  const dAnn = engS.cagr - engB.cagr, dMdd = engS.mdd - engB.mdd
  const track = {
    entryId: 'l098-c2', rankId: 'l098', view: 'rotation',
    identity: {
      study: 'L-098 港股高股息代替恒指（预注册 a099c9ac）', researchDir: 'docs/research/hk-dividend-2026-11-30',
      engine: 'run.py R_3110、R_2800、stats（月度含息，候选 C2）', candidate: 'C2 恒生高股息率 ETF 3110 一直持有', benchmark: '盈富基金 2800 一直持有（同口径含息）',
    },
    summary: {
      ruleText: '一直持有恒生高股息率 ETF（3110），不调仓、不择时、没有买卖点；分红计入当月收益。对照是同样一直持有盈富基金（2800，同口径含息）。',
      windowLabel: '2014-05 至 2026-10（C2，150 个月，月度）',
      tradeCount: null,
      current: `研究窗口末（${months.at(-1)}）：持有 3110（${lastDay3110} 不复权收盘 ${d.raw3110.at(-1)[1]} 港元）；对照 2800 收盘 ${d.raw2800.at(-1)[1]} 港元`,
      currentAsOf: lastDay3110,
      strategy: { cagr: round(engS.cagr, 8), mdd: round(engS.mdd, 8) },
      benchmark: { label: '盈富基金 2800（含息）', cagr: round(engB.cagr, 8), mdd: round(engB.mdd, 8) },
      caveat: `研究判定「${c2.verdict}」（最高等级，不是「通过」）：年化比盈富高 ${(dAnn * 100).toFixed(2)} 个百分点，回撤浅 ${(dMdd * 100).toFixed(1)} 个百分点；但 2021–2025 年港股高股息跑赢恒指是公开常识，方向不是新发现。这是 ETF 对 ETF 的含息月度净值，不是指数 C1（H20914，2014-11 起每年扣 0.60%，另一个结果），也不是逐日分红再投资。`,
    },
    segments: [{ kind: 'research', from: months[0], to: months.at(-1), label: '原研究窗口（C2，150 个月）' }],
    series: [
      { seriesId: bars3110.seriesId, code: '3110', name: bars3110.name, role: 'traded' },
      { seriesId: bars2800.seriesId, code: '2800', name: bars2800.name, role: 'benchmark' },
    ],
    periods,
    nav: { freq: 'M', strategy: pubS, benchmark: pubB },
    overlays: [
      { id: 'div-3110', label: '3110 每份分红（港元，只在除息日有点）', type: 'step', pane: 'sub', points: div3110 },
      { id: 'div-2800', label: '2800 每份分红（港元，只在除息日有点）', type: 'step', pane: 'sub', points: div2800 },
    ],
    reconcile,
    notes: [
      '没有买卖：窗口开始买入一次，一直持有，不计换仓成本。periods 按自然年一行（2014 年从 5 月、2026 年到 10 月），ret 与 benchRet 是 3110 与 2800 当年含息收益，turnover 首年 1 表示建仓，其后 0。',
      '行情是两只 ETF 的不复权日收盘折线（冻结输入没有开高低）。价格 K 线不含分红，所以含息净值与价格涨跌不同；分红日在 overlays：点只出现在除息日，值是每份分红（港元），前端应画成离散标记，不要连线。',
      '分红每份金额来自东财后复权与不复权收盘之差在除息日的跳变（L-075 / L-083 同法），3110 的 20 条、2800 的 26 条（2014-04 起）与 Yahoo 分红逐条核对一致。',
      '月收益 = (月末收盘 + 当月除息金额) / 上月末收盘 − 1，月末取当月最后一个有数据的交易日；不逐日把分红再投资，逐日再投资会换一种结果。',
      `净值为月末，起点 2014-04 月末记 1；年化 = 期末净值^(12/月数) − 1，回撤按月末净值。行情窗口 ${d.raw3110[0][0]} 至 ${lastDay3110}（3110 上市初期的 2014-04 下旬已含在内）。`,
    ],
  }
  return { track, bars: [bars3110, bars2800], asOf: lastDay3110, lastDay2800 }
}

function main() {
  const h = buildAll()
  for (const [name, payload] of [['l098-c2', h.track], ...h.bars.map(b => [b.seriesId, b])]) {
    const g = gzipSync(JSON.stringify(payload)).length // 写出前先查
    if (g > 100 * 1024 - 2048) throw new Error(`${name} 预估 gzip ${g} 接近或超过 100 KB，未写任何文件`)
  }
  const out = []
  for (const b of h.bars) out.push(writeKlineFile(`bars/${b.seriesId}.json`, b, { asOf: h.asOf }))
  out.push(writeKlineFile('l098-c2.json', h.track, { asOf: h.asOf }))
  for (const r of out) console.log(sizeLine(r))
  for (const r of out) if (r.gzip > 100 * 1024) throw new Error(`${r.rel} gzip ${r.gzip} > 100 KB`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
