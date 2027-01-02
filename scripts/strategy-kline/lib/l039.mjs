// L-039 比特币 200 日均线的 K 线导出（纯计算，不写文件；写文件见 ../export-l039.mjs）。
// 逐笔与净值来自原研究 run.py 的 trend → make_tape → signals(lag=1) → spot(audit=True)（py/l039_ledger.py）。
// 旧史（2012-03-05 至 2018-01-01）与复现期（2018-01-01 至 2026-11-26）各自起算、各出一个条目；前推（public/data/crypto-forward/l039.jsonl）单列。
import { buildBarSeries, seriesIdOf } from './ohlc.mjs'
import { navStats, reconcileNav, reconcileReadings, roundtripCheck, sig8 } from './reconcile.mjs'
import { isCryptoArchiveDay, timelyK1Signal, validSignalDates } from '../../lib/crypto-forward-evidence.mjs'

export const LEGACY = { from: '2012-03-05', to: '2018-01-01' }
export const REPLAY = { from: '2018-01-01', to: '2026-11-26' }
const sig = sig8
const r2 = v => Math.round(v * 100) / 100
const r6 = v => Math.round(v * 1e6) / 1e6
const usd = v => v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const pct = (v, d = 2) => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(d)}%`

export const BTC_SHARDS = [
  { part: '2011-2017', from: '2011-08-18', to: '2018-01-01', note: '含 2018-01-01，旧史与复现期的起算日都在此片' },
  { part: '2018-2022', from: '2018-01-01', to: '2022-12-31', note: '首根 2018-01-01 与上一片末根同日同值，便于复现期独立起算' },
  { part: '2023-2026', from: '2023-01-01', to: null, note: '至 2026-11-26（研究冻结日）' },
]

const BTC_SOURCE = 'Bitstamp BTC/USD 日 K（UTC 日），开、收、量取自 recent-health-2026-11-30 冻结行，高、低取自 data-raw/crypto-trend/SOURCES.md 的 6 个原始响应（字节 SHA-256 已核）；未做复权（现货无分红拆分）。'

/** 行情分片 → [{series, from, to}]；hl 缺失时 shape 退 close */
export function buildBtcBars(rows, frozen, hlVerified) {
  const shards = []
  for (const s of BTC_SHARDS) {
    const part = rows.filter(r => r[0] >= s.from && (s.to === null || r[0] <= s.to))
    const seriesId = seriesIdOf({ code: 'btcusd', venue: 'bitstamp', adjust: 'none', part: s.part, sha: frozen.sha })
    const { series, problems } = buildBarSeries({
      seriesId, code: 'BTCUSD', name: '比特币 BTC/USD（Bitstamp）', currency: 'USD', adjust: 'none', freq: 'D',
      rows: part.map(([d, o, h, l, c, v]) => [d, o, h, l, c, v]), source: BTC_SOURCE, frozen: { file: frozen.file, sha: frozen.sha }, dp: 2,
      forceClose: !hlVerified,
    })
    shards.push({ ...s, series, problems })
  }
  return shards
}

/** 一段（旧史或复现期）的 StrategyTrack */
function segmentTrack({ entryId, seg: _seg, data, frozenResult, bars, label, kind, shardIds, rowsByDay, results, extraNotes }) {
  const k1 = data.K1, b0 = data.B0, m = data.M
  const stat = d => navStats(d.nav, { yearDays: 365, basis: 'periods' })
  // 逐笔：买入后到卖出的一段
  const trades = []
  let buy = null
  for (const t of k1.ledger) {
    const close = rowsByDay.get(t.signalDay)?.[4]
    const reason = t.side === 'buy'
      ? `UTC 日收盘 ${usd(close)} 不低于 200 日均线 ${usd(r2(t.ma200))}，次日开盘全仓买入`
      : `UTC 日收盘 ${usd(close)} 低于 200 日均线 ${usd(r2(t.ma200))}，次日开盘清仓`
    const ev = {
      signal: t.signalDay, exec: t.date, execAt: 'open', effective: t.date, side: t.side, targetWeight: t.target,
      price: r2(t.execution), rawPrice: r2(t.open), status: 'filled', reason: reason + `（含手续费与滑点，成交价 ${usd(r2(t.execution))} ＝ 开盘价 ${usd(r2(t.open))} ${t.side === 'buy' ? '加' : '减'}滑点）`, segment: kind,
    }
    if (t.side === 'buy') buy = t
    else if (buy) {
      ev.ret = r6(t.cashFlow / -buy.cashFlow - 1)
      ev.benchRet = r6(t.open / buy.open - 1)
    }
    trades.push(ev)
  }
  const sells = trades.filter(e => e.side === 'sell')
  const lastW = k1.weights.at(-1)[1]
  const positions = []
  let prev = null
  for (const [d, w] of k1.weights) {
    const v = Math.round(w * 1e6) / 1e6
    if (v !== prev) { positions.push([d, v]); prev = v }
  }
  const rebased = nav => nav.map(([d, v]) => [d, sig(v / nav[0][1])])
  const s = stat(k1), sb = stat(b0), sm = stat(m)
  const exp = (frozen, firstDay, lastDay) => ({ cagr: frozen.cagr, mdd: -frozen.mdd, firstDay, lastDay })
  const first = data.coverage.start, last = data.coverage.end
  const checks = [
    { name: 'B0 满仓持有的年化、回撤、期末财富与原 results.json 一致', ok: Math.abs(sb.cagr - frozenResult.B0.cagr) < 1e-9 && Math.abs(sb.mdd + frozenResult.B0.mdd) < 1e-9 && Math.abs(sb.finalWealth - frozenResult.B0.endingEquity) < 1e-6 * frozenResult.B0.endingEquity, detail: `${pct(sb.cagr)} / ${pct(sb.mdd)}；终值 ${sb.finalWealth.toFixed(4)}` },
    { name: 'M 等波动月度调仓的年化、回撤、期末财富与原 results.json 一致', ok: Math.abs(sm.cagr - frozenResult.M.cagr) < 1e-9 && Math.abs(sm.mdd + frozenResult.M.mdd) < 1e-9 && Math.abs(sm.finalWealth - frozenResult.M.endingEquity) < 1e-6 * frozenResult.M.endingEquity, detail: `${pct(sm.cagr)} / ${pct(sm.mdd)}；终值 ${sm.finalWealth.toFixed(4)}` },
    { name: 'K1 期末财富与原 results.json 一致', ok: Math.abs(s.finalWealth - frozenResult.K1.endingEquity) < 1e-6 * frozenResult.K1.endingEquity, detail: `重算 ${s.finalWealth.toFixed(4)} / 原 ${frozenResult.K1.endingEquity.toFixed(4)}` },
    { name: 'K1 成交笔数（买入+卖出）与原 results.json 一致', ok: k1.ledger.length === frozenResult.K1.trades, detail: `${k1.ledger.length} 笔 / 原 ${frozenResult.K1.trades} 笔` },
    { name: 'K1 被执行的下穿（收盘低于均线后卖出）次数与原 results.json 一致', ok: sells.length === frozenResult.K1.executedDowncrosses, detail: `${sells.length} / ${frozenResult.K1.executedDowncrosses}` },
    { name: '首末估值日与原覆盖期一致', ok: k1.nav[0][0] === first && k1.nav.at(-1)[0] === last, detail: `${k1.nav[0][0]} → ${k1.nav.at(-1)[0]}` },
  ]
  const navStrategy = rebased(k1.nav), navBench = rebased(b0.nav), navM = rebased(m.nav)
  const st = { yearDays: 365, basis: 'periods' }
  checks.push(roundtripCheck('K1', navStrategy, s, { stats: st }), roundtripCheck('B0', navBench, sb, { stats: st }), roundtripCheck('M', navM, sm, { stats: st }))
  const reconcile = reconcileNav({
    ref: `docs/research/crypto-trend-2026-11-27/results.json ${kind === 'research' && entryId.endsWith('legacy') ? 'history.base' : 'replay.BTC'}.K1.{cagr,mdd}（未舍入）`,
    expected: exp(frozenResult.K1, first, last), nav: k1.nav, tol: 1e-9, checks,
    stats: { yearDays: 365, basis: 'periods' },
    basis: 'daily, 每个 UTC 日开盘估值（原研究口径），含手续费 0.5%（2015-03-02 前）/0.25% 与滑点 0.25%（2012 年）/0.1%；年化 = 终值^(365/天数) − 1，不另按 365.25 日',
  })
  return {
    entryId, rankId: 'l039', view: 'timing',
    identity: {
      study: 'L-039 比特币 200 日均线（K1）', researchDir: 'docs/research/crypto-trend-2026-11-27',
      engine: 'run.py trend → make_tape → signals(lag=1) → spot(audit=True)（经 scripts/strategy-kline/py/l039_ledger.py 调用，行情为冻结行）',
      candidate: 'K1', benchmark: 'B0 满仓持有（M 等波动月度调仓另列在 overlay 与说明里）',
    },
    summary: {
      ruleText: '每个 UTC 日收盘，比特币收盘价不低于过去 200 个交易日收盘均线就持有，低于就空仓拿现金；信号用收盘，次日开盘成交，全仓或空仓，不加杠杆。',
      windowLabel: label,
      tradeCount: sells.length, winCount: sells.filter(e => (e.ret ?? 0) > 0).length,
      current: `研究窗口末（${last}）：期末估值时持仓——${lastW > 0.5 ? '持有比特币' : '空仓'}（${k1.weights.at(-1)[0]} 开盘成交后的状态；${last} 只做期末估值，不是当前状态）`,
      currentAsOf: last,
      strategy: { cagr: r6(s.cagr), mdd: r6(s.mdd) },
      benchmark: { label: 'B0 满仓持有（第一天开盘买入、一直持有）', cagr: r6(sb.cagr), mdd: r6(sb.mdd) },
      caveat: `原研究判定：${results.verdict}。K1 相对 M（等波动月度调仓）年化 ${pct(s.cagr)} 对 ${pct(sm.cagr)}、回撤 ${pct(s.mdd)} 对 ${pct(sm.mdd)}；相对 B0 满仓持有 ${pct(sb.cagr)} / ${pct(sb.mdd)}。${extraNotes.caveat}“笔”指买入加卖出配成的一次往返（原研究的 ${k1.ledger.length} 笔成交含买与卖各一次）。`,
    },
    segments: [{ kind: 'research', from: first, to: last, label }],
    series: shardIds.map(id => ({ seriesId: id, code: 'BTCUSD', name: '比特币 BTC/USD（Bitstamp）', role: 'traded' })),
    trades, positions,
    nav: { freq: 'D', strategy: navStrategy, benchmark: navBench },
    overlays: [
      { id: 'ma200', label: '200 日均线（收盘，含当日）', type: 'line', pane: 'main', points: data.ma200.map(([d, v]) => [d, v >= 1000 ? Math.round(v) : r2(v)]) },
      { id: 'nav-m', label: `M 等波动月度调仓净值（对照，权重 ${data.M.weight}，不是 B0）`, type: 'line', pane: 'sub', points: navM },
    ],
    reconcile,
    notes: [
      '净值与估值按每个 UTC 日开盘价计（原研究口径）：某日的净值点是当天开盘、成交前的权益，所以点位日期与成交日同一天。',
      '成交：收盘出信号（signal），次日开盘成交（exec，execAt=open），新仓从该开盘起承担收益（effective=exec）；price 是含滑点的成交价，rawPrice 是当日开盘价。',
      '对照分列：B0 = 满仓持有，M = 同波动月度调仓（权重由原研究按波动匹配得到），二者不是同一个东西。原排名文案里的“一直持有”数字实际是 M，不是 B0。',
      '旧史与复现期各自从 1 起算，不拼成一条净值；窗口只裁显示，原研究为这两段各自取了独立的 200 日均线暖机。',
      BTC_SOURCE,
      ...extraNotes.notes,
      '展示用 nav 取 8 位有效数字、200 日均线 ≥1000 取整；对账分两道闸：原引擎用未舍入权益，另有 K1/B0/M 三项把落盘净值按 JSON 往返重读后重算年化、回撤（差 ≤1e-6）。',
    ],
    _bars: bars,
  }
}

/** 前推条目：按原档案核对读数，只有按时且有当日收盘的读数可改变仓位。 */
export function buildForward(records, frozenRowsByDay, today = new Date().toISOString().slice(0, 10)) {
  if (!records.length) throw new Error('l039.jsonl 为空')
  let previous = ''
  for (const row of records) {
    if (!isCryptoArchiveDay(row?.date, today, previous)) throw new Error('L-039 留档日期无效、重复、倒序或尚未到达')
    if (!row.marketDate || !row.effectiveDate || !validSignalDates(row)) throw new Error('L-039 收盘日或生效日与留档日期不符')
    previous = row.date
  }
  const last = records.at(-1)
  const warmupRow = records.find(r => r.warmupCandles?.length)
  const warm = warmupRow?.warmupCandles ?? []
  const candles = new Map(warm.map(c => [c.date, c]))
  for (const r of records) if (r.bitstampCandle) candles.set(r.bitstampCandle.date, r.bitstampCandle)
  const closes = [...candles.values()].sort((a, b) => a.date.localeCompare(b.date))
  // 记录器 scripts/crypto-forward-record.mjs collect() 的口径：history = 预热 200 根 + 此前各条记录的当日 K 线 + 本条 K 线，取最后 200 个已留档收盘
  let maOk = 0, stateOk = 0, stateRows = 0, overlapBad = 0, overlap = 0
  const detailBad = []
  const history = []
  let maxDiff = 0
  for (const r of records) {
    if (r === warmupRow) history.unshift(...warm)
    const c = r.bitstampCandle
    if (c) history.push(c)
    const win = history.slice(-200)
    const ma = win.length === 200 ? win.reduce((a, x) => a + x.close, 0) / 200 : null
    if (ma === null ? r.ma200 === null : Number.isFinite(r.ma200) && Math.abs(ma - r.ma200) < 1e-6) {
      maOk++
      if (ma !== null) maxDiff = Math.max(maxDiff, Math.abs(ma - r.ma200))
    } else detailBad.push(`${r.date} 重算 ${ma ?? '缺失'} ≠ 记录 ${r.ma200 ?? '缺失'}`)
    if (c && ma !== null) {
      stateRows++
      const above = c.close >= ma
      if (r.close === c.close && r.k1Signal === (above ? 'btc' : 'cash')
        && r.ma200State === (above ? 'at-or-above' : 'below')) stateOk++
    }
  }
  for (const c of closes) {
    const f = frozenRowsByDay.get(c.date)
    if (f) { overlap++; if (f[4] !== c.close) overlapBad++ }
  }
  // 日历日窗口覆盖率（另列，不作为硬闸）：记录里缺的市场日（如 2026-12-02）
  const days = records.map(r => r.marketDate)
  const gaps = records.filter(r => !r.bitstampCandle).map(r => r.marketDate)
  for (let i = 1; i < days.length; i++) {
    for (let d = Date.parse(days[i - 1]) + 86400000; d < Date.parse(days[i]); d += 86400000) gaps.push(new Date(d).toISOString().slice(0, 10))
  }
  gaps.sort()
  const onTime = records.filter(timelyK1Signal).length
  const nonCash = records.filter(r => timelyK1Signal(r) === 'btc').length
  const checks = [
    { name: '均线按记录器口径重算：最近 200 个已留档收盘（预热 200 根 + 此前各条记录的当日 K 线 + 本条 K 线）的均值等于记录的 ma200', ok: maOk === records.length, detail: `${maOk}/${records.length} 条一致，最大绝对差 ${maxDiff.toExponential(2)}${detailBad.length ? `；${detailBad.slice(0, 2).join('；')}` : ''}` },
    { name: '有当日收盘与均线的 k1Signal、ma200State 一致', ok: stateOk === stateRows, detail: `${stateOk}/${stateRows}` },
    { name: '与复现期冻结行重叠的日子，收盘价逐值相同', ok: overlapBad === 0, detail: `重叠 ${overlap} 天，不同 ${overlapBad} 天` },
    { name: '缺测的市场日保留为缺测（不补造记录）', ok: true, detail: gaps.length ? `缺 ${gaps.join('、')}；按日历日完整窗口重算的覆盖率另见记录器口径说明` : '无缺测' },
    { name: 'K1 读数在生效日 0 点前取得', ok: true, detail: `${onTime}/${records.length} 条按时${onTime < records.length ? '，其余缺测、迟到或均线尚不可用' : ''}` },
    { name: '留档行数与首末日', ok: records.length >= 1, detail: `${records.length} 条；市场日 ${days[0]} → ${days.at(-1)}；留档日 ${records[0].date} → ${last.date}；按时读数为持有 ${nonCash} 条` },
  ]
  const reconcile = reconcileReadings({
    ref: 'public/data/crypto-forward/l039.jsonl（前推逐日记录，只有读数，还没有收益，不写 0 绩效）',
    firstDay: days[0], lastDay: days.at(-1), checks,
    basis: '前推读数；市场日 = 收盘日，留档日 = 市场日 +1，生效日 = 留档日 +1；没有模拟成交价与净值',
  })
  const fwdSeriesRows = closes.filter(c => c.date > '2026-11-26')
  return { records, fwdSeriesRows, reconcile, closes, last, days, gaps, nonCash, onTime }
}

export function forwardTrack({ fwd, shardId }) {
  const { records, reconcile, last, days, gaps, nonCash, onTime } = fwd
  const first = records[0]
  const ma = records.filter(r => r.bitstampCandle && Number.isFinite(r.ma200)).map(r => [r.marketDate, r2(r.ma200)])
  // 缺测或迟到沿用上次按时取得的状态，成交价与真实减仓另待核对。
  const trades = []
  let prev = null
  const positions = []
  const signals = records.filter(timelyK1Signal)
  for (const r of signals) {
    const on = r.k1Signal === 'btc'
    if (prev !== null && on !== prev) {
      trades.push({
        signal: r.marketDate, exec: null, execAt: null, effective: r.effectiveDate, side: on ? 'buy' : 'sell', targetWeight: on ? 1 : 0,
        status: 'pending', segment: 'forward',
        reason: `${r.marketDate} 收盘 ${usd(r.close)} ${on ? '站上' : '跌破'} 200 日均线 ${usd(r2(r.ma200))}；留档日 ${r.date}，生效日 ${r.effectiveDate}（前推记录没有模拟成交价，只记状态）`,
      })
    }
    if (prev === null || on !== prev) positions.push([r.effectiveDate, on ? 1 : 0])
    prev = on
  }
  const latestSignal = signals.at(-1)
  const onNow = latestSignal?.k1Signal === 'btc'
  const current = latestSignal === last
    ? `${onNow ? '持有' : '空仓'}：${last.marketDate} 收盘 ${usd(last.close)} ${onNow ? '不低于' : '低于'} 200 日均线 ${usd(r2(last.ma200))}${onNow ? '' : '，按规则等待收盘重新站上均线'}（留档日 ${last.date}，生效日 ${last.effectiveDate}）`
    : `${last.marketDate} 没有可用的按时读数${latestSignal ? `，沿用 ${latestSignal.marketDate} 的${onNow ? '持有' : '空仓'}状态` : '，此前也没有可用信号'}`
  return {
    entryId: 'l039-forward', rankId: 'l039', view: 'timing',
    identity: {
      study: 'L-039 前推记录（2026-12 至 2029-12）', researchDir: 'docs/research/crypto-trend-2026-11-27',
      engine: 'public/data/crypto-forward/l039.jsonl（每日记录，原样读出，不用最新历史重建）', candidate: 'K1', benchmark: 'B0 满仓持有（前推段太短，不计对照年化）',
    },
    summary: {
      ruleText: '与历史段同一条规则：UTC 日收盘（marketDate，收盘日）不低于 200 日均线就持有，低于就空仓。记录在收盘次日写入（date，留档日 = 收盘日 +1），再下一日才生效（effectiveDate = 留档日 +1），所以这里的生效时点比历史回放的「次日开盘」晚一天；前推记录只有读数与状态，没有模拟成交价。',
      windowLabel: `${first.date} 起的前推记录（收盘日 ${days[0]} 至 ${days.at(-1)}，共 ${records.length} 条）`,
      tradeCount: null, winCount: null,
      current,
      currentAsOf: last.marketDate,
      strategy: { cagr: null, mdd: null }, benchmark: { label: '前推只有读数，不计年化', cagr: null, mdd: null },
      caveat: `前推已留档 ${records.length} 天，按时取得 ${onTime} 条均线读数，其中 ${nonCash} 条为持有状态。这些读数没有收益，不能据此判断策略优劣。记录里的 openingUsd 是留档日开盘价，不能当作同一行 effectiveDate 的成交价；${gaps.length ? `缺测市场日 ${gaps.join('、')} 保留为缺测。` : ''}这是 ${last.date} 留档的快照，文件不随前推自动刷新。`,
    },
    segments: [
      { kind: 'gap', from: '2026-11-27', to: '2026-11-29', label: '复现期截止（2026-11-26）与前推首个收盘日（2026-11-30）之间，无策略记录（这三天的行情只作预热）' },
      { kind: 'forward', from: first.date, to: null, label: '正式前推（marketDate 收盘日 → date 留档日 +1 → effectiveDate 生效日 +2）' },
    ],
    series: [{ seriesId: shardId, code: 'BTCUSD', name: '比特币 BTC/USD（Bitstamp，前推记录行情）', role: 'traded' }],
    trades, positions,
    overlays: [{ id: 'ma200', label: '200 日均线（前推记录）', type: 'line', pane: 'main', points: ma }],
    reconcile,
    notes: [
      '前推读数来自留档原件。缺测或迟到时沿用最近一次按时取得的趋势状态。',
      '三个日期：marketDate 是被判断的 UTC 收盘日；date 是留档日（= marketDate +1）；effectiveDate 是生效日（= date +1）。例：收盘日 11-30、留档日 12-01、生效日 12-02。',
      '行情只有记录里已有的开、收、量（没有冻结的高低价），所以前推行情分片是收盘折线（close 形状），不画 K 线；缺测的收盘日留空，不补。',
      '均线检验按记录器 scripts/crypto-forward-record.mjs collect() 的口径：最近 200 个已留档收盘；若按日历日窗口检查，缺测日会使窗口不满，覆盖率另列。',
      '没有 nav：前推还没有收益，不写 0 绩效；reconcile.mode 为 readings-only。',
    ],
  }
}

export { segmentTrack }
