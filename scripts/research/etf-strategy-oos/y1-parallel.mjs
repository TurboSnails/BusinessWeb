// L-123 前推并行记录：A 股 ETF 影子运行旁边，逐日记录朋友 Train 提醒创业板组规则 Y1（创业板 ÷ 红利择时 + B+KD10）
// 在同一份冻结名单、同一次运行取到的同一份日线上的状态、信号与净值倍数（docs/research/y1-forward-2026-12-01/SPEC.md）。
// 规则：kd10.mjs（Train kd10-signals.ts 的逐字移植，测试证明逐笔一致）× bullLookup(159915 ÷ 510880，影子运行的 tCyb)；
// 记账：L-122 统一记账（满仓进出，单边 0.1%）。同一条目里同时记 L（strategies.mjs timingGold × tHs，影子运行原样），保证同 ETF、同日期对比。
// 只记录、不判定、不是买卖指令；只追加、已完整的不改；2026-11-30 为基线（只记状态），收益 2026-12-01 起。
// 存档：data-raw/etf-timing-shadow/y1/<YYYY-MM-DD>.json（shadow.mjs 写入，工作流随快照一起提交）；
// 汇总：public/data/etf-timing.json 的 y1Parallel 字段（publish.mjs 写入；原有字段不变）。历史统计，不构成投资建议。
import fs from 'node:fs'
import { frozenTimingGold as timingGold, COST } from './strategies.mjs'
import { bullFromTiming, equityFromSignals, kd10Signals } from './kd10.mjs'

export const Y1_START = '2026-11-30'
export const Y1_FORWARD_FROM = '2026-12-01'
export const Y1_DIR = 'data-raw/etf-timing-shadow/y1'
const SHADOW_DIR = 'data-raw/etf-timing-shadow'
/** 只补最近这么多个交易日里缺的记录 / 缺的 ETF；更早的缺口不再回头补 */
export const Y1_BACKFILL_DAYS = 20
export const Y1_NOTE = 'L-123 并行记录：朋友规则 Y1（创业板÷红利择时 + KD10）在影子运行同一名单、同一份日线上的逐日状态与净值倍数；只记录、不判定，不作买卖依据。'
const r10 = (x) => Math.round(x * 1e10) / 1e10

/**
 * 一只 ETF 在 date 这一天的条目。bullCyb：bullLookup 函数（Y1 择时）；timingHs：ratioTiming 的 Map（L 择时）。
 * baseline = 记录起点：只记状态与信号，不记净值倍数。行情不够或这一天没有日线返回 null。
 *   y1.fill：今天发生的成交（buy-open 前一天的买入信号今天开盘成交；sell-open 买入当天触发的卖出今天开盘成交；sell-close 今天收盘卖出）
 *   y1.signal：今天收盘后出现的新信号（买入 / T+1 顺延的卖出在下一交易日开盘成交；死叉或熊市破 10 日线的卖出就是今天收盘）
 */
export function y1Entry({ code, bars, bullCyb, timingHs, date, baseline = false, cost = COST }) {
  const b = bars.filter((x) => x.date <= date)
  if (b.length < 3 || b.at(-1).date !== date) return null
  const prev = b.at(-2), cur = b.at(-1)
  const kPrev = kd10Signals(b.slice(0, -1), bullCyb), k = kd10Signals(b, bullCyb)
  // 自检：今天之前的信号必须与只用到昨天的日线算出的完全一致（规则只看过去），否则说明数据或移植有问题
  const before = k.signals.filter((s) => s.date < date)
  if (before.length !== kPrev.signals.length || before.some((s, i) => s.date !== kPrev.signals[i].date || s.side !== kPrev.signals[i].side)) throw new Error(`${code} ${date} Y1 信号与前一日不连续`)
  const today = k.signals.filter((s) => s.date === date)
  let fill = null, fillReason = null
  for (const s of today) {
    fill = s.side === 'buy' ? 'buy-open' : s.signalDate < date ? 'sell-open' : 'sell-close'
    fillReason = s.reason
  }
  let signal = null
  if (today.some((s) => s.side === 'sell' && s.signalDate === date)) signal = { side: 'sell', reason: today.find((s) => s.side === 'sell' && s.signalDate === date).reason, at: 'close' }
  else if (k.pendingBuy) signal = { side: 'buy', reason: k.pendingBuy.reason, at: 'next-open' }
  else if (k.pendingSell) signal = { side: 'sell', reason: k.pendingSell.reason, at: 'next-open' }
  const g = timingGold(b, timingHs)
  const lSignal = g.lastSignal?.date === date ? { side: g.lastSignal.side, at: g.lastSignal.side === 'buy' || g.pending === 'sell' ? 'next-open' : 'close' } : null
  const y1 = { heldPrev: kPrev.holding, held: k.holding, fill, fillReason, signal, r: null }
  const l = { held: g.pos.at(-1) === 1, signal: lSignal, r: null }
  let hold = null
  if (!baseline) {
    const eq = equityFromSignals(b, k.signals, cost).eq
    y1.r = r10(eq.at(-1) / eq.at(-2)); l.r = r10(g.eq.at(-1) / g.eq.at(-2)); hold = r10(cur.close / prev.close)
  }
  return { code, prevDate: prev.date, prevClose: prev.close, open: cur.open, close: cur.close, y1, l, hold }
}

/** 记录里的 L 持有状态与当天影子快照逐只核对（SPEC 第 3 节执行核对） */
export function lCheck(items, snap) {
  if (!snap?.items) return { compared: 0, mismatched: [], snapshot: false }
  const hs = new Map(snap.items.map((x) => [x.code, x.hs?.holding]))
  const both = items.filter((x) => hs.has(x.code))
  return { compared: both.length, mismatched: both.filter((x) => hs.get(x.code) !== x.l.held).map((x) => x.code), snapshot: true }
}

/**
 * 生成（或补全）date 这一天的记录。prev = 这一天已有的记录（没有则 null）。只追加：已有条目原样保留。
 * tradingDates：升序交易日（取 Y1 择时比值有读数的日子）；kept：Map(code → { bars, src })，已截到 runAsOf。没有新增返回 null。
 */
export function buildY1Record({ date, runAsOf, universe, kept, timingCyb, timingHs, tradingDates, prev = null, snap = null, start = Y1_START, now = new Date().toISOString() }) {
  const i = tradingDates.indexOf(date)
  if (i < 1) return null
  const baseline = date === start
  const bullCyb = bullFromTiming(timingCyb)
  const have = new Set((prev?.items ?? []).map((x) => x.code))
  const run = prev?.runs?.length ?? 0
  const added = []
  for (const { code, name } of universe) {
    if (have.has(code)) continue
    const kp = kept.get(code); if (!kp) continue
    let e = null
    try { e = y1Entry({ code, bars: kp.bars, bullCyb, timingHs, date, baseline }) } catch (err) { console.log(`::warning::Y1 并行记录 ${code} ${date}：${String(err.message).slice(0, 120)}`) }
    if (e) added.push({ ...e, name, src: kp.src, run })
  }
  if (!added.length) return null
  const order = new Map(universe.map((u, j) => [u.code, j]))
  const items = [...(prev?.items ?? []), ...added].sort((a, b) => order.get(a.code) - order.get(b.code))
  const got = new Set(items.map((x) => x.code))
  const tb = (m) => { const v = m.get(date); return typeof v === 'boolean' ? v : null }
  return {
    version: 1, rule: 'Y1', asOf: date, prevDate: tradingDates[i - 1], baseline, start, forwardFrom: Y1_FORWARD_FROM, cost: COST,
    timing: prev?.timing ?? { cybBull: bullCyb(date) ?? null, cybRatioBull: tb(timingCyb), hsBull: tb(timingHs) },
    generatedAt: prev?.generatedAt ?? now,
    runs: [...(prev?.runs ?? []), { at: now, runAsOf, added: added.length }],
    items, missing: universe.map((u) => u.code).filter((c) => !got.has(c)),
    lCheck: lCheck(items, snap),
    note: Y1_NOTE,
  }
}

/** 本次运行要写哪几天：start 至 asOf、最近 lookback 个交易日内，还没有记录或记录缺 ETF 的日子 */
export function y1DatesToRecord({ tradingDates, asOf, existing, start = Y1_START, lookback = Y1_BACKFILL_DAYS }) {
  return tradingDates.filter((d) => d <= asOf).slice(-lookback)
    .filter((d) => d >= start && !(existing.get(d) && existing.get(d).missing?.length === 0))
}

export function readY1Records(dir = Y1_DIR) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8')))
}

const readSnap = (dir, date) => { try { return JSON.parse(fs.readFileSync(`${dir}/${date}.json`, 'utf8')) } catch { return null } }

/** shadow.mjs 调用：asOf 早于起点只报「未开始」、不写文件；否则写当天（及近期缺口）的记录。 */
export function recordY1({ asOf, universe, kept, timingCyb, timingHs, dir = Y1_DIR, shadowDir = SHADOW_DIR, start = Y1_START, now = new Date().toISOString() }) {
  if (asOf < start) return { status: 'not-started', startsOn: start, wrote: [] }
  const tradingDates = [...timingCyb.keys()].filter((d) => d <= asOf).sort()
  const existing = new Map(readY1Records(dir).map((r) => [r.asOf, r]))
  const wrote = []
  for (const date of y1DatesToRecord({ tradingDates, asOf, existing, start })) {
    const rec = buildY1Record({ date, runAsOf: asOf, universe, kept, timingCyb, timingHs, tradingDates, prev: existing.get(date) ?? null, snap: readSnap(shadowDir, date), start, now })
    if (!rec) continue
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(`${dir}/${date}.json`, JSON.stringify(rec, null, 1))
    wrote.push({ asOf: date, items: rec.items.length, missing: rec.missing.length, baseline: rec.baseline, lMismatch: rec.lCheck.mismatched.length, backfilled: date < asOf })
  }
  return { status: 'running', startsOn: start, wrote }
}

/** 逐日倍数连乘成「累计收益 %、最大回撤 %」（起点净值 1 也算一个高点） */
function chain(factors) {
  let v = 1, pk = 1, dd = 0
  for (const f of factors) { v *= f; if (v > pk) pk = v; if (v / pk - 1 < dd) dd = v / pk - 1 }
  return { ret: r10((v - 1) * 100), dd: r10(dd * 100) }
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null }

/**
 * 网站与择时观察消息读取的汇总（publish.mjs 写进 etf-timing.json 的 y1Parallel）。只作描述，不含任何判定。
 * latest：最新一条记录的 Y1 择时、持有只数（对比 L）、当日 Y1 新信号（标出 L 是否同日同向）与 L 有而 Y1 没有的新信号。
 * forward：基线之后的累计收益 / 回撤中位数（同 ETF、同日期的 Y1、L、持有），只描述。
 */
export function y1Status(records, { start = Y1_START } = {}) {
  const base = { startsOn: start, forwardFrom: Y1_FORWARD_FROM, note: Y1_NOTE, spec: 'docs/research/y1-forward-2026-12-01/SPEC.md' }
  if (!records.length) return { status: 'not-started', ...base, days: 0 }
  const last = records.at(-1)
  const items = last.items
  const signals = items.filter((x) => x.y1.signal).map((x) => ({
    code: x.code, name: x.name, side: x.y1.signal.side, reason: x.y1.signal.reason, at: x.y1.signal.at, lSame: x.l.signal?.side === x.y1.signal.side,
  }))
  const lOnly = items.filter((x) => x.l.signal && x.y1.signal?.side !== x.l.signal.side).map((x) => ({ code: x.code, name: x.name, side: x.l.signal.side, at: x.l.signal.at }))
  const latest = {
    asOf: last.asOf, baseline: !!last.baseline, timing: last.timing, n: items.length, missing: last.missing?.length ?? 0,
    y1Holding: items.filter((x) => x.y1.held).length, lHolding: items.filter((x) => x.l.held).length,
    both: items.filter((x) => x.y1.held && x.l.held).length, onlyY1: items.filter((x) => x.y1.held && !x.l.held).length, onlyL: items.filter((x) => !x.y1.held && x.l.held).length,
    signals, lOnly, lCheck: last.lCheck ?? null,
  }
  const fwd = records.filter((r) => !r.baseline && r.asOf >= Y1_FORWARD_FROM)
  let forward = null
  if (fwd.length) {
    const by = new Map()
    for (const r of fwd) for (const it of r.items) if (it.y1.r != null && it.l.r != null && it.hold != null) { if (!by.has(it.code)) by.set(it.code, []); by.get(it.code).push(it) }
    const per = [...by.values()].map((list) => ({ y1: chain(list.map((x) => x.y1.r)), l: chain(list.map((x) => x.l.r)), hold: chain(list.map((x) => x.hold)) }))
    const med = (k) => ({ ret: median(per.map((x) => x[k].ret)), dd: median(per.map((x) => x[k].dd)) })
    forward = {
      firstAsOf: fwd[0].asOf, lastAsOf: fwd.at(-1).asOf, etfs: per.length,
      median: { y1: med('y1'), l: med('l'), hold: med('hold') },
      diffMedian: { ret: median(per.map((x) => x.y1.ret - x.l.ret)), dd: median(per.map((x) => x.y1.dd - x.l.dd)) },
      y1Higher: per.filter((x) => x.y1.ret > x.l.ret).length,
    }
  }
  return {
    status: 'running', ...base, days: fwd.length, firstAsOf: records[0].asOf, lastAsOf: last.asOf,
    incompleteDays: records.filter((r) => r.missing?.length).length, latest, forward,
  }
}
