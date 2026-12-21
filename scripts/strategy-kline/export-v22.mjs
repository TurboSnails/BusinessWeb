#!/usr/bin/env node
// v2.2 宏观五档 → 策略 K 线数据（view=tiers：进攻 / 偏进攻 / 中性 / 偏防守 / 防守，标普 500 日收盘折线）。
// 用法：node scripts/strategy-kline/export-v22.mjs
// 引擎：docs/research/daily-execution-2026-11-25/run.mjs 的正式基线 M（heldPath('M') 与 simulate）。
// 该入口在顶层会写 results.json，所以这里读取它的源码、在 `const train =` 之前截断后以 data: 模块执行（只读，不写任何文件）。
// 月度信号（644 个月，1973-01 至 2026-08）→ 次月第三个交易日收盘定仓 → 下一个收盘起承担收益。
// 对账 results.json full.M：10.318273%／−32.975122%（日度回撤）、644 个收益期、1973-02-05 至 2026-10-05。
// 前推：public/data/macro-posture.json backtest.live 的正式月档（没有收益，readings-only）。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { emit } from './export-l069-l117-io.mjs'
import { closeConsistency, navStats, ReconcileError, reconcileReadings, roundtripCheck, sigNav, pct } from './lib/reconcile.mjs'
import { buildBarSeries, seriesIdOf, shardRows } from './lib/ohlc.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const RES = 'docs/research/daily-execution-2026-11-25'
const RUN = path.join(ROOT, RES, 'run.mjs')
const INPUTS = {
  results: path.join(ROOT, RES, 'results.json'),
  snapshot: path.join(ROOT, RES, 'inputs-daily.json'),
  spx: path.join(ROOT, 'data-raw/macro-posture-daily/spx-daily.json'),
  daily: path.join(ROOT, 'public/data/macro-posture-daily.json'),
  forward: path.join(ROOT, 'public/data/macro-posture.json'),
}
const TOL = 1e-9
const GZIP_LIMIT = 100 * 1024
const PIN_COMMIT = 'd94c8cf987d9'
const PIN_PATH = 'data-raw/macro-posture-daily/spx-daily.json'
const BARS_FROM = '1973-01-02'
const BARS_TO = '2026-10-30'
const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n
const TIER_ID = { 1: 'offense', 0.85: 'lean-offense', 0.7: 'neutral', 0.5: 'lean-defense', 0.3: 'defense' }

/** 只读载入原引擎：截到 `const train =` 之前（此前不写文件；快照文件缺失时会写，所以先确认存在） */
export async function loadEngine() {
  if (!fs.existsSync(INPUTS.snapshot)) throw new Error('inputs-daily.json 缺失：run.mjs 会写入它，这里不触发')
  const src = fs.readFileSync(RUN, 'utf8')
  const cut = src.indexOf('const train = Object.fromEntries')
  if (cut < 0) throw new Error('run.mjs 结构变了：找不到截断点')
  const body = src.slice(0, cut).replaceAll('import.meta.url', JSON.stringify(pathToFileURL(RUN).href))
    + '\nexport { dates, closes, periods, paths, simulate, full, EQUITY, execDay, firstIdx, lastIdx, byMonth, dayIndex, tierRows, official, code, signals, COST }\n'
  return import(`data:text/javascript;base64,${Buffer.from(body).toString('base64')}`)
}

import { assertGzipBefore } from './export-calendar-cn-common.mjs'
const gz = async o => (await import('node:zlib')).gzipSync(JSON.stringify(o)).length

export async function buildV22() {
  const E = await loadEngine()
  const res = JSON.parse(fs.readFileSync(INPUTS.results))
  const postureRaw = JSON.parse(fs.readFileSync(INPUTS.forward))
  const labelOf = Object.fromEntries(postureRaw.tiers.map(t => [t.id, t.label]))
  const tierName = share => labelOf[TIER_ID[share]]
  const dailyRaw = JSON.parse(fs.readFileSync(INPUTS.daily))
  // 历史行情固定到研究提交的原料（git show 只读）；工作区的 spx-daily.json 仍在追加新日期，只用于前推日历
  const pinRaw = execFileSync('git', ['show', `${PIN_COMMIT}:${PIN_PATH}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })
  const pinRows = JSON.parse(pinRaw).rows
  const liveRows = JSON.parse(fs.readFileSync(INPUTS.spx)).rows
  const pinSha = createHash('sha256').update(pinRaw).digest('hex')

  const sim = E.full.M
  const exp = res.full.M
  // 一直满仓标普 500：同一引擎口径（同样的分摊股息与现金息、无调仓），无冻结值，只作对照
  const ones = new Array(E.dates.length).fill(null)
  for (let k = E.firstIdx; k <= E.lastIdx; k++) ones[k] = 1
  const bench = E.simulate(ones)

  // ---- 净值：日度（引擎）与期末采样（644 期 + 起点）----
  const periodEnds = new Set(E.periods.map(p => E.dates[p.i1]))
  const sample = s => s.navDates.map((d, i) => [d, s.nav[i]]).filter(([d], i) => i === 0 || periodEnds.has(d))
  const dailyS = sim.navDates.map((d, i) => [d, sim.nav[i]])
  const dailyB = bench.navDates.map((d, i) => [d, bench.nav[i]])
  const monS = sample(sim), monB = sample(bench)
  const yearsOpt = { basis: 'periods', yearDays: 12 } // 年化 = 期末财富^(12/收益期数) − 1（引擎口径）
  const cagrS = navStats(monS, yearsOpt), cagrB = navStats(monB, yearsOpt)
  const ddS = navStats(dailyS), ddB = navStats(dailyB)
  const monDdS = navStats(monS, yearsOpt)
  const valAt = (arr, d) => arr.find(([x]) => x === d)[1]
  const v4 = x => x.toFixed(4)
  const peakText = `引擎按日回撤 ${pct(ddS.mdd, 3)}（${ddS.peakDay} ${v4(valAt(dailyS, ddS.peakDay))} → ${ddS.troughDay} ${v4(valAt(dailyS, ddS.troughDay))}）；公开采样曲线的峰谷 ${pct(monDdS.mdd, 2)}（${monDdS.peakDay} → ${monDdS.troughDay}）；一直满仓标普的按日回撤 ${pct(ddB.mdd, 2)}（${ddB.peakDay} → ${ddB.troughDay}）`

  // ---- 档位：月信号 → 次月第三个交易日收盘定仓 ----
  const heldM = E.paths.M
  const changes = []
  let prev = null
  for (const p of E.periods) {
    const share = heldM[p.i0]
    if (share !== E.EQUITY[p.tier]) throw new Error(`${p.d}：heldPath('M') ${share} ≠ 月信号档位 ${p.tier}`)
    if (share === prev) continue
    changes.push({ p, from: prev, share })
    prev = share
  }
  // 日度文件里能匹配正式决策的变更原因：只取「当日是该月正式定档日、层级 final、新档位 = 该月月度档位」的
  const officialDay = new Map() // 信号月 → 日度文件的正式定档日与档位编码
  for (let k = 0; k < E.dates.length; k++) if (E.official[k]) officialDay.set(E.dates[k].slice(0, 7), { day: E.dates[k], code: E.code[k] })
  const EQ = [1, 0.85, 0.7, 0.5, 0.3]
  let mismatch = 0, missingOfficial = 0
  for (const p of E.periods) {
    const o = officialDay.get(p.d)
    if (!o) { missingOfficial++; continue }
    if (EQ[o.code] !== E.EQUITY[p.tier]) mismatch++
  }
  const dailyChange = new Map(dailyRaw.changes.filter(c => c.layer === 'final').map(c => [`${c.d}|${c.to}`, c.reason]))
  let reasonMatched = 0
  const sharePct = s => `${Math.round(s * 100)}%`
  const tierRow = ({ p, from, share }) => {
    const date = E.dates[p.i0], first = E.dates[p.i0 + 1]
    const o = officialDay.get(p.d)
    const why = o && dailyChange.get(`${o.day}|${E.code[E.dates.indexOf(o.day)]}`)
    if (why) reasonMatched++
    return {
      date, from: from === null ? null : tierName(from), to: tierName(share), equityShare: share,
      reason: `${p.d} 月末正式定档「${tierName(share)}」（月度信号，股票上限 ${sharePct(share)}）；次月第三个交易日 ${date} 收盘定仓，${first} 起承担收益${why ? `。日度文件当日变化原因：${why}` : ''}。`,
    }
  }
  const tiers = changes.map(tierRow)
  const trades = changes.map(({ p, share }, i) => ({
    signal: officialDay.get(p.d)?.day ?? E.byMonth.get(p.d).at(-1), exec: E.dates[p.i0], execAt: 'close', effective: E.dates[p.i0 + 1],
    side: i === 0 ? 'buy' : 'adjust', targetWeight: share, price: round(E.closes[p.i0], 2), rawPrice: null, status: 'filled', segment: 'research',
    reason: tiers[i].reason,
  }))
  const engineTrades = Math.round(exp.tradesPerYear * sim.weights.length / 252)

  // ---- 行情：标普 500 日收盘（价格指数）、1973-01-02 至 2026-10-30，两片 ----
  const rows = pinRows.filter(([d]) => d >= BARS_FROM && d <= BARS_TO)
  const liveMap = new Map(liveRows)
  const pinDiff = rows.filter(([d, c]) => liveMap.get(d) !== c).length
  const dailyRows = dailyRaw.rows.filter(([d]) => d >= BARS_FROM && d <= BARS_TO).map(r => [r[0], r[1]])
  const cons = closeConsistency(rows.map(r => [r[0], r[1]]), dailyRows, 1e-6)
  const dailyMap = new Map(dailyRows)
  const diffDays = rows.filter(([d, c]) => Math.abs(c / dailyMap.get(d) - 1) > 1e-6).map(([d, c]) => `${d}（${c} / ${dailyMap.get(d)}）`)
  const spxSha = pinSha.slice(0, 12)
  const frozen = { file: `${PIN_COMMIT}:${PIN_PATH}`, sha: spxSha }
  const shards = shardRows(rows.map(([d, c]) => [d, null, null, null, c]), ['2000-01-01']).map(s => buildBarSeries({
    seriesId: seriesIdOf({ code: 'spx', venue: 'close', adjust: 'none', part: `${s.from.slice(0, 4)}-${s.to.slice(0, 4)}`, sha: spxSha }),
    code: 'SPX', name: '标普 500（价格指数，日收盘）', currency: 'USD', adjust: 'none', freq: 'D', dp: 2, rows: s.rows,
    source: '标普 500 价格指数日收盘（站内 Yahoo Finance 优先、FRED 补充，来源见 data-raw/macro-posture-daily/spx-daily.json）；只有收盘，无开高低，退折线。价格指数不含股息；研究净值另按月分摊股息与现金息。',
    frozen,
  }).series)

  // ---- 对账 ----
  const eng = { cagr: cagrS.cagr, mdd: ddS.mdd }
  const checks = [
    { name: '收益期 644、窗口 1973-02-05 至 2026-10-05', ok: E.periods.length === 644 && exp.periods === 644 && dailyS[0][0] === '1973-02-05' && dailyS.at(-1)[0] === '2026-10-05' && res.window.navStart === '1973-02-05' && res.window.navEnd === '2026-10-05', detail: `${E.periods.length} 期、${dailyS[0][0]} 至 ${dailyS.at(-1)[0]}、${dailyS.length - 1} 个收益日` },
    { name: '引擎 stats 与 results.json full.M 逐项一致（年化、日度回撤、月度回撤、平均仓位）', ok: ['cagr', 'dailyMaxDd', 'monthlyMaxDd', 'avgEquity'].every(k => Math.abs(sim.stats[k] - exp[k]) < 1e-12), detail: `年化 ${sim.stats.cagr}、日度回撤 ${sim.stats.dailyMaxDd}` },
    { name: '期末采样净值（645 点）的月度最大回撤 = results.json monthlyMaxDd −24.36149%', ok: monS.length === 645 && Math.abs(monDdS.mdd - exp.monthlyMaxDd) < 1e-12, detail: `重算 ${pct(monDdS.mdd, 5)}` },
    { name: '每月定仓与月信号一致：heldPath(M) 在 644 个定仓日 = 五档股票比例', ok: true, detail: '644/644' },
    { name: `调仓次数 = 引擎换手次数（${engineTrades}）`, ok: changes.length - 1 === engineTrades, detail: `档位变化 ${changes.length} 个（含首次建仓），其后 ${changes.length - 1} 次调仓` },
    { name: '日度文件月末正式定档与月度信号一致（M′ = M）', ok: mismatch === 0, detail: `不一致 ${mismatch} 个月；日度文件无正式定档日的信号月 ${missingOfficial} 个` },
    { name: `行情固定到研究提交 ${PIN_COMMIT} 的 spx-daily.json（sha256 = results.json inputs.daily）`, ok: pinSha === res.inputs.daily.sha256, detail: pinSha.slice(0, 12) },
    { name: '固定原料与原引擎读入的 spx-daily.json 在分片窗口逐日逐收盘相同', ok: pinDiff === 0 && rows.length === 13572, detail: `${rows.length} 日，差异 ${pinDiff}` },
    { name: `与 public/data/macro-posture-daily.json 的收盘只在个别日不同（≤ 10 日、相对差 < 0.2%）：${diffDays.length} 日`, ok: cons.bad <= 10 && cons.maxRel < 0.002 && cons.common > 13000, detail: `共有 ${cons.common} 日，最大相对差 ${cons.maxRel.toExponential(2)}；行情与净值以固定原料为准。不同的日子（固定原料 / 日档文件）：${diffDays.join('；')}` },
    { name: '定仓日都落在 SPX 日 K 上', ok: changes.every(c => rows.some(r => r[0] === E.dates[c.p.i0])) },
    { name: `一直满仓标普的年化／回撤（无冻结值，仅同引擎口径复算）`, ok: Number.isFinite(cagrB.cagr) && ddB.mdd < 0, detail: `${pct(cagrB.cagr, 4)}／${pct(ddB.mdd, 4)}` },
  ]
  // 净值展示：日度 8 位有效数字的体积；超 100 KB gzip 时退成期末采样（点数 645），对账仍用日度引擎净值
  const dailyPubS = sigNav(dailyS), dailyPubB = sigNav(dailyB), monPubS = sigNav(monS), monPubB = sigNav(monB)
  const trial = { nav: { freq: 'D', strategy: dailyPubS, benchmark: dailyPubB } }
  const useDaily = (await gz(trial)) < 60 * 1024 // 余量给 tiers/trades（约 40 KB gzip）
  const nav = useDaily ? { freq: 'D', strategy: dailyPubS, benchmark: dailyPubB } : { freq: 'M', strategy: monPubS, benchmark: monPubB }
  const navCheck = useDaily
    ? roundtripCheck('策略', dailyPubS, { cagr: sim.stats.cagr, mdd: ddS.mdd }, { tol: 1e-6, stats: { basis: 'periods', yearDays: (dailyS.length - 1) * 12 / 644 } })
    : (() => {
        const back = navStats(JSON.parse(JSON.stringify(monPubS)), yearsOpt)
        return {
          name: '落盘净值（期末采样 645 点）重读：年化与引擎未舍入值相差不超过 1e-6，月度回撤与 results.json monthlyMaxDd 相差不超过 1e-6',
          ok: Math.abs(back.cagr - sim.stats.cagr) <= 1e-6 && Math.abs(back.mdd - exp.monthlyMaxDd) <= 1e-6,
          detail: `年化差 ${(back.cagr - sim.stats.cagr).toExponential(2)}、月度回撤差 ${(back.mdd - exp.monthlyMaxDd).toExponential(2)}；净值取 8 位有效数字。日度回撤 −32.975% 见 reconcile，不能从期末采样净值重读`,
        }
      })()
  checks.push(navCheck)
  const problems = []
  if (!(Math.abs(cagrS.cagr - exp.cagr) <= TOL)) problems.push(`年化 ${pct(cagrS.cagr, 6)} ≠ ${pct(exp.cagr, 6)}`)
  if (!(Math.abs(ddS.mdd - exp.dailyMaxDd) <= TOL)) problems.push(`日度回撤 ${pct(ddS.mdd, 6)} ≠ ${pct(exp.dailyMaxDd, 6)}`)
  for (const c of checks) if (!c.ok) problems.push(`核对失败：${c.name}${c.detail ? `（${c.detail}）` : ''}`)
  if (problems.length) throw new ReconcileError(`对账失败 [v22 full.M]：${problems.join('；')}`, { checks })
  const reconcile = {
    mode: 'performance',
    ref: `${RES}/results.json → full.M {cagr, dailyMaxDd, periods}；window`,
    expected: { cagr: exp.cagr, mdd: exp.dailyMaxDd, firstDay: res.window.navStart, lastDay: res.window.navEnd },
    recomputed: { cagr: cagrS.cagr, mdd: ddS.mdd, firstDay: dailyS[0][0], lastDay: dailyS.at(-1)[0] },
    tol: TOL, checks,
    basis: 'daily 回撤（每日净值峰谷）；年化 = 期末财富^(12/644) − 1（644 个收益期）；净值为毛路径，含分摊股息与现金息、不扣调仓成本（单边 0.1% 只进净收益统计如净夏普）',
  }

  const last = E.dates[E.lastIdx]
  const endShare = heldM[E.lastIdx]
  const track = {
    entryId: 'v22-monthly', rankId: 'v22', view: 'tiers',
    identity: {
      study: '宏观五档 v2.2 · 按日执行研究的正式月度基线 M（1973-02 至 2026-10）', researchDir: RES, engine: `${RES}/run.mjs heldPath('M') / simulate`,
      candidate: 'M 月度基线（现行）', benchmark: '一直满仓标普 500（同样的分摊股息与现金息，无调仓）',
    },
    summary: {
      ruleText: '每月月末按宏观信号定五档（进攻 100%、偏进攻 85%、中性 70%、偏防守 50%、防守 30% 的股票上限），次月第三个交易日收盘按新档位定仓，下一个收盘起承担收益；其余放现金。',
      windowLabel: `${dailyS[0][0]} 至 ${last}（研究窗口，644 个收益期，月度信号；公开曲线为收益期末采样，每月第三个交易日）`,
      tradeCount: changes.length - 1, winCount: null,
      current: `研究窗口末（${last}）：${tierName(endShare)}，股票上限 ${sharePct(endShare)}（信号月 ${E.periods.at(-1).d} 定档）`,
      currentAsOf: last,
      strategy: { cagr: round(sim.stats.cagr, 8), mdd: round(ddS.mdd, 8) },
      benchmark: { label: '一直满仓标普 500（含股息）', cagr: round(cagrB.cagr, 8), mdd: round(ddB.mdd, 8) },
      caveat: `档位规则在 1973–2026 的全部历史上调过、看过，属样本内表现。图上曲线是「收益期末采样」（每月第三个交易日一点），不是日度：${peakText}。按日执行（D1）能把按日回撤降到 −25.9%，但主要靠 2020 年一次，扣成本后夏普不如按月，研究结论是维持按月。研究窗口不含信号月 2026-09 与 2026-10。`,
    },
    segments: [
      { kind: 'research', from: dailyS[0][0], to: last, label: '原研究窗口（1973-02-05 至 2026-10-05，644 个收益期）' },
      { kind: 'gap', from: '2026-10-06', to: '2026-11-22', label: '研究窗口末至前推起点之间，没有策略记录（信号月 2026-09、2026-10 的档位不在研究窗口内）' },
      { kind: 'forward', from: '2026-11-23', to: null, label: '正式前推（只记录月档，另见 v22-forward）' },
    ],
    series: shards.map(s => ({ seriesId: s.seriesId, code: 'SPX', name: '标普 500（价格指数）', role: 'traded' })),
    trades, tiers, nav, reconcile,
    notes: [
      '月信号取原研究冻结的 644 个月末档位（1973-01 至 2026-08）；定仓日是信号月之后次月的第三个交易日收盘（原引擎 EXEC_DAY = 3），下一个收盘的收益才用新仓，所以 tiers.date 是定仓日、首个按新仓计收益的日子写在原因里。',
      '档位的 equityShare 是五档的股票上限比例，不是满配仓位的占比；引擎每日按目标比例计收益（日度再平衡），不是漂移后的实际暴露，所以不写 positions。',
      '行情是标普 500 价格指数日收盘（折线，无开高低）；研究净值另含按月分摊的股息和现金息，所以净值不能由价格折线直接复算。成交价为定仓日的指数收盘，指数不可直接成交。',
      `日度档位（macro-posture-daily.json）只作日度预估：它的 changes 含 regime 与 final 两个层级且只保留尾部 200 条，不用于成交；只有「正式定档日、final 层、新档位等于月度档位」的变更原因才并入 reason（本次匹配 ${reasonMatched} 个）。按日执行的 D1–D3 是另一组研究候选，没有进综合策略。`,
      nav.freq === 'D'
        ? `净值为日度（${dailyS.length} 点，起点 1973-02-05 记 1），8 位有效数字，并做落盘重读对账。`
        : '净值为收益期末采样（每个收益期末＝每月第三个交易日一点，不是自然月末，645 点，起点 1973-02-05 记 1）：全日度净值两条线合计超过单文件 100 KB gzip。年化与按月回撤可由公开净值重读；−32.98% 的日度回撤只在 reconcile（引擎日度净值）里对账，不能从公开净值重读。',
      `两组峰谷：${peakText}。采样曲线只能重算后者；日度回撤只能由引擎日度净值证明。`,
      `行情固定到研究提交 ${PIN_COMMIT} 的 ${PIN_PATH}（sha256 前 12 位 ${spxSha}，即 results.json 登记的摘要；窗口内与引擎读入的版本逐日相同）；与 public/data/macro-posture-daily.json 的收盘在 ${cons.bad} 个日子有差异（最大相对差 ${(cons.maxRel * 100).toFixed(3)}%），日子列表见 reconcile.checks。`,
      '对照净值是同一引擎口径下一直满仓标普 500（同样的分摊股息与现金息、不调仓）；研究没有冻结它的数字，复算值只作参考。',
    ],
  }

  // ---- 前推：宏观档位正式月档（只记录，没有收益）----
  const live = postureRaw.backtest.live
  const offRows = live.rows.filter(r => r.status === 'official')
  const estRow = live.rows.filter(r => r.status === 'estimate').at(-1)
  const nextMonth = m => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}` }
  const execOf = m => {
    const days = liveRows.filter(([d]) => d.startsWith(nextMonth(m)))
    return days.length >= 3 ? days[2][0] : null
  }
  const fwdTiers = []
  const fwdTrades = []
  let fprev = null
  for (const r of offRows) {
    const exec = execOf(r.d)
    const why = `${r.d} 月末正式定档「${tierName(r.equityShare)}」（登记于 ${r.recordedAt}，规则 ${r.ruleVersion}，驱动：${r.driver === 'macro' ? '宏观' : r.driver}）`
    // 已登记、但次月还没有第三根行情：保留「已登记、待定仓」，不把登记日写成定仓日
    fwdTrades.push({
      signal: r.recordedAt, exec, execAt: exec ? 'close' : null, effective: exec ? (liveRows.find(([d]) => d > exec)?.[0] ?? null) : null,
      side: fprev === null ? 'buy' : 'adjust', targetWeight: r.equityShare, price: null, rawPrice: null, status: exec ? 'filled' : 'pending', segment: 'forward',
      reason: exec ? `${why}；${nextMonth(r.d)} 第三个交易日 ${exec} 收盘定仓。前推只记档位，没有收益。` : `${why}；${nextMonth(r.d)} 还没有第三个交易日的行情，待定仓。`,
    })
    if (r.equityShare !== fprev && exec) {
      fwdTiers.push({ date: exec, from: fprev === null ? null : tierName(fprev), to: tierName(r.equityShare), equityShare: r.equityShare, reason: fwdTrades.at(-1).reason })
    }
    fprev = r.equityShare
  }
  const pendingRows = fwdTrades.filter(t => t.status === 'pending').length
  const asOf = postureRaw.asOf
  const fwdChecks = [
    { name: `已登记待定仓 ${pendingRows} 条：没有次月第三根行情时 exec/effective 为 null，不用登记日代替`, ok: fwdTrades.every(t => t.status === 'pending' ? t.exec === null && t.effective === null : t.exec > t.signal) },
    { name: `正式月档 ${offRows.length} 条，规则版本 v2.2`, ok: offRows.every(r => r.ruleVersion === 'v2.2' && r.equityShare === { offense: 1, 'lean-offense': 0.85, neutral: 0.7, 'lean-defense': 0.5, defense: 0.3 }[r.final]) },
    { name: '正式月档的月份严格升序，且不早于 since 所在月', ok: offRows.every((r, i) => r.d >= live.since.slice(0, 7) && (i === 0 || r.d > offRows[i - 1].d)) },
    { name: '当月估计行（status=estimate）不计入正式档位', ok: !estRow || !offRows.some(r => r.d === estRow.d) },
    { name: '末条记录月不晚于源文件 asOf 所在月', ok: live.rows.every(r => r.d <= asOf.slice(0, 7)) },
    { name: '源文件 current.asOf = 外壳 asOf', ok: postureRaw.current.asOf === asOf },
  ]
  const forward = {
    entryId: 'v22-forward', rankId: 'v22', view: 'tiers',
    identity: { ...track.identity, study: '宏观五档 v2.2 前推（2026-11-23 起）', researchDir: 'public/data/macro-posture.json', engine: 'scripts/ 宏观档位更新任务（macro-posture.json backtest.live）', candidate: '正式月档（只记录）' },
    summary: {
      ruleText: track.summary.ruleText,
      windowLabel: `${live.since} 起（前推，${offRows.length} 个正式月档）`,
      tradeCount: null, winCount: null, currentAsOf: asOf,
      current: `${postureRaw.current.final.tier === 'lean-offense' ? '偏进攻' : tierName(postureRaw.current.final.equityShare)} ${sharePct(postureRaw.current.final.equityShare)}（${asOf} 日度估计，${estRow ? `${estRow.d} 月末才正式定档` : '未正式'}）；最近正式月档：${offRows.length ? `${offRows.at(-1).d} ${tierName(offRows.at(-1).equityShare)} ${sharePct(offRows.at(-1).equityShare)}${pendingRows ? '（已登记，待定仓）' : ''}` : '尚无'}`,
      strategy: { cagr: null, mdd: null },
      benchmark: { label: '一直满仓标普 500', cagr: null, mdd: null },
      caveat: '前推只有正式月档与当月估计，没有收益，不能给年化与回撤；与研究窗口各自独立，不拼接净值。日度估计会随数据修订变动，只有月末正式定档才算数。',
    },
    segments: [
      { kind: 'gap', from: '2026-10-06', to: '2026-11-22', label: '研究窗口末至前推起点之间，没有策略记录' },
      { kind: 'forward', from: live.since, to: null, label: '正式前推（只记录月档）' },
    ],
    series: [],
    trades: fwdTrades,
    tiers: fwdTiers,
    reconcile: reconcileReadings({
      ref: 'public/data/macro-posture.json → backtest.live.rows（status=official）',
      firstDay: offRows[0]?.recordedAt ?? live.since, lastDay: asOf, checks: fwdChecks,
      basis: '前推只记录月档与估计，无净值、无收益；只核对正式月档条数、规则版本与日期，不报年化与回撤',
    }),
    notes: [
      '正式月档来自 macro-posture.json 的 backtest.live.rows 中 status=official 的行（月末定档、登记日 recordedAt）；status=estimate 的当月估计不是正式档位，只写进 summary.current。',
      '定仓日按研究同一规则（次月第三个交易日收盘）由标普日历推出；前推没有收益，所以没有净值和行情。',
      '源文件随每日更新任务刷新，本文件是导出时的静态快照，不随之自动更新。',
    ],
  }
  return { track, forward, bars: shards, stats: { eng, cagrB, ddB, monDdS, nav: nav.freq, changes: changes.length, reasonMatched, engineTrades, cons, mismatch, missingOfficial } }
}

export async function main() {
  const { track, forward, bars, stats } = await buildV22()
  assertGzipBefore([[track.entryId, track], [forward.entryId, forward], ...bars.map(b => [b.seriesId, b])])
  const out = []
  for (const b of bars) out.push(emit(`strategy-kline/bars/${b.seriesId}.json`, b))
  out.push(emit('strategy-kline/v22-monthly.json', track))
  out.push(emit('strategy-kline/v22-forward.json', forward))
  for (const o of out) console.log(`${o.file}  ${o.bytes} B  gzip ${o.gzip} B`)
  for (const o of out) if (o.gzip > GZIP_LIMIT) throw new Error(`${o.file} gzip ${o.gzip} B 超过 ${GZIP_LIMIT} B`)
  const c = track.reconcile
  console.log(`v22 M: 年化 expected ${pct(c.expected.cagr, 6)} / recomputed ${pct(c.recomputed.cagr, 6)}；日度回撤 expected ${pct(c.expected.mdd, 6)} / recomputed ${pct(c.recomputed.mdd, 6)}；${c.recomputed.firstDay}→${c.recomputed.lastDay}；tol ${c.tol}`)
  console.log(`nav ${stats.nav}；档位变化 ${stats.changes}；日度原因匹配 ${stats.reasonMatched}；满仓标普 ${pct(stats.cagrB.cagr, 4)}／${pct(stats.ddB.mdd, 4)}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
