// L-062 前推并行记录：A 股 ETF 影子运行旁边的一条「空仓时改持红利低波 ETF 512890」记录（SPEC 第六节）。
// 同一批 ETF、同一套信号（shadow.mjs 的 hs 口径：510300 ÷ 510880 比值 + 只认金叉，strategies.mjs 的 timingGold，不改写）。
// 只记录、不判定、不输出买卖指令；只追加、不回改；第一条记录不早于 2026-12-01，此前只报「未开始」。
// 存档：data-raw/etf-timing-shadow/lowvol/<YYYY-MM-DD>.json（每个交易日一份，由 etf-timing-shadow.yml 里的 shadow.mjs 写入并随快照一起提交）；
// 汇总：public/data/etf-timing.json 新增的 lowvolParallel 字段（publish.mjs 写入；原有字段不变）。
// 口径见 docs/research/etf-timing-lowvol-2026-11-29/SPEC.md 与 CLARIFY-1.md 第 21–27 条。历史统计，不构成投资建议。
import fs from 'node:fs'
import { frozenTimingGold as timingGold, COST } from './strategies.mjs'

export const LOWVOL_CODE = '512890'
export const PARALLEL_START = '2026-12-01'
export const PARALLEL_DIR = 'data-raw/etf-timing-shadow/lowvol'
/** 只补最近这么多个交易日里缺的记录 / 缺的 ETF；更早的缺口不再回头补（避免很久以后用新取的行情改旧文件） */
export const BACKFILL_DAYS = 20
const NOTE = '并行记录存档：同一套信号下「空仓时持 512890」与原版（空仓持现金）的逐日净值倍数；只记录、不判定，不是买卖指令。'
const r10 = (x) => Math.round(x * 1e10) / 1e10

/**
 * 一只 ETF 在 date 这一天的条目：三条路径当日的净值倍数（今日收盘净值 ÷ 上一交易日收盘净值）。
 *   r0   原版：不持有标的时持现金；
 *   rlv  并行：不持有标的时持 512890，每次切换两侧各扣单边成本；
 *   hold 一直持有标的。
 * 成交时刻与原版相同：金叉次日开盘买（512890 在同一个开盘卖出）；死叉当日收盘卖（512890 在同一个收盘买入）；
 * 买入当日即死叉的，次日开盘卖。first = 这是并行记录的第一天：上一交易日收盘若不持有标的，先建仓 512890 并扣一次单边成本。
 * 行情不够（这一天没有日线、没有上一交易日的 512890 收盘等）返回 null。
 */
export function dayEntry({ code, bars, lowvolBars, bull, date, first = false, cost = COST }) {
  const b = bars.filter((x) => x.date <= date)
  if (b.length < 3 || b.at(-1).date !== date) return null
  const prev = b.at(-2), cur = b.at(-1)
  const lvCur = lowvolBars.find((x) => x.date === date), lvPrev = lowvolBars.find((x) => x.date === prev.date)
  if (!lvCur || !lvPrev) return null
  const gPrev = timingGold(b.slice(0, -1), bull), g = timingGold(b, bull)
  const heldPrev = gPrev.pos.at(-1) === 1, held = g.pos.at(-1) === 1, pend = gPrev.pending
  const C = cur.close, O = cur.open, Cp = prev.close, L = lvCur.close, LO = lvCur.open, Lp = lvPrev.close
  let r0, rlv, fill = null
  if (!heldPrev && pend === 'buy') { fill = 'buy-open'; r0 = (1 - cost) * C / O; rlv = (LO / Lp) * (1 - cost) ** 2 * C / O }
  else if (heldPrev && pend === 'sell') { fill = 'sell-open'; r0 = (O / Cp) * (1 - cost); rlv = (O / Cp) * (1 - cost) ** 2 * L / LO }
  else if (heldPrev && !held) { fill = 'sell-close'; r0 = (C / Cp) * (1 - cost); rlv = (C / Cp) * (1 - cost) ** 2 }
  else if (heldPrev) { r0 = C / Cp; rlv = C / Cp }
  else { r0 = 1; rlv = L / Lp }
  // 自检：按成交类型算出的原版倍数必须等于引擎净值的当日倍数，否则说明成交类型判断与引擎不一致
  const engine = g.eq.at(-1) / g.eq.at(-2)
  if (!(Math.abs(r0 / engine - 1) < 1e-9)) throw new Error(`${code} ${date} 原版当日倍数与引擎不一致：${r0} / ${engine}`)
  const hold = C / Cp
  // 标的本身就是 512890：「空仓时持 512890」等于一直持有它，没有切换
  if (code === LOWVOL_CODE) rlv = hold
  else if (first && !heldPrev) rlv *= 1 - cost
  return { code, prevDate: prev.date, heldPrev, held, fill, prevClose: Cp, open: O, close: C, r0: r10(r0), rlv: r10(rlv), hold: r10(hold) }
}

/**
 * 生成（或补全）date 这一天的记录。prev = 这一天已有的记录（没有则 null）。
 * 只追加：已有条目原样保留，只给还没有条目的 ETF 加条目；没有新增时返回 null（不写文件）。
 * kept：Map(code → { bars, src })，本次运行取到的日线（已截到 runAsOf）。
 */
export function buildRecord({ date, runAsOf, universe, kept, bull, prev = null, start = PARALLEL_START, now = new Date().toISOString() }) {
  const lv = kept.get(LOWVOL_CODE)
  if (!lv) return null
  const lvBars = lv.bars.filter((x) => x.date <= date)
  if (lvBars.length < 2 || lvBars.at(-1).date !== date) return null
  const lvPrev = lvBars.at(-2), lvCur = lvBars.at(-1)
  const first = lvPrev.date < start
  const have = new Set((prev?.items ?? []).map((x) => x.code))
  const run = prev?.runs?.length ?? 0
  const added = []
  for (const { code } of universe) {
    if (have.has(code)) continue
    const k = kept.get(code); if (!k) continue
    let e = null
    try { e = dayEntry({ code, bars: k.bars, lowvolBars: lvBars, bull, date, first }) } catch (err) { e = null; console.log(`::warning::并行记录 ${code} ${date}：${String(err.message).slice(0, 120)}`) }
    if (e) added.push({ ...e, src: k.src, run })
  }
  if (!added.length) return null
  const items = [...(prev?.items ?? []), ...added]
  const got = new Set(items.map((x) => x.code))
  return {
    version: 1, asOf: date, prevDate: prev?.prevDate ?? lvPrev.date, first: prev?.first ?? first,
    lowvolCode: LOWVOL_CODE, cost: COST, generatedAt: prev?.generatedAt ?? now,
    lowvol: prev?.lowvol ?? { prevClose: lvPrev.close, open: lvCur.open, close: lvCur.close, src: lv.src },
    runs: [...(prev?.runs ?? []), { at: now, runAsOf, added: added.length }],
    items, missing: universe.map((u) => u.code).filter((c) => !got.has(c)),
    note: NOTE,
  }
}

/** 本次运行要写哪几天：512890 自己的交易日里，start 至 asOf、最近 BACKFILL_DAYS 个交易日内，还没有记录或记录缺 ETF 的日子 */
export function datesToRecord({ lowvolBars, asOf, existing, start = PARALLEL_START, lookback = BACKFILL_DAYS }) {
  return lowvolBars.map((b) => b.date).filter((d) => d <= asOf).slice(-lookback)
    .filter((d) => d >= start && !(existing.get(d) && existing.get(d).missing?.length === 0))
}

export function readRecords(dir = PARALLEL_DIR) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8')))
}

/** shadow.mjs 调用：asOf 早于起始日只报「未开始」、不写任何文件；否则写当天（及近期缺口）的记录。 */
export function recordParallel({ asOf, universe, kept, bull, dir = PARALLEL_DIR, start = PARALLEL_START, now = new Date().toISOString() }) {
  if (asOf < start) return { status: 'not-started', startsOn: start, wrote: [] }
  const lv = kept.get(LOWVOL_CODE)
  if (!lv) return { status: 'running', startsOn: start, wrote: [], error: `${LOWVOL_CODE} 行情缺失，本次不写并行记录（下一次运行补）` }
  const existing = new Map(readRecords(dir).map((r) => [r.asOf, r]))
  const wrote = []
  for (const date of datesToRecord({ lowvolBars: lv.bars, asOf, existing, start })) {
    const rec = buildRecord({ date, runAsOf: asOf, universe, kept, bull, prev: existing.get(date) ?? null, start, now })
    if (!rec) continue
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(`${dir}/${date}.json`, JSON.stringify(rec, null, 1))
    wrote.push({ asOf: date, items: rec.items.length, missing: rec.missing.length, backfilled: date < asOf })
  }
  return { status: 'running', startsOn: start, wrote }
}

/** 把逐日倍数连乘成「累计收益 %、最大回撤 %」（起点净值 1 也算一个高点） */
function chain(factors) {
  let v = 1, pk = 1, dd = 0
  for (const f of factors) { v *= f; if (v > pk) pk = v; if (v / pk - 1 < dd) dd = v / pk - 1 }
  return { ret: (v - 1) * 100, dd: dd * 100 }
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null }

/**
 * 网站读取的汇总（publish.mjs 写进 etf-timing.json 的 lowvolParallel）。只作描述，不含任何判定。
 * 某只 ETF 某天没有条目（行情缺失且未补上）时，它的累计只连乘有条目的日子，gaps 记缺的天数。
 */
export function parallelStatus(records, { start = PARALLEL_START } = {}) {
  const base = { startsOn: start, lowvolCode: LOWVOL_CODE, note: NOTE }
  if (!records.length) return { status: 'not-started', ...base, days: 0 }
  const by = new Map()
  for (const r of records) for (const it of r.items) { if (!by.has(it.code)) by.set(it.code, []); by.get(it.code).push(it) }
  const perEtf = [...by.entries()].map(([code, list]) => ({
    code, days: list.length, gaps: records.length - list.length,
    r0: chain(list.map((x) => x.r0)), rlv: chain(list.map((x) => x.rlv)), hold: chain(list.map((x) => x.hold)),
  }))
  const med = (k) => ({ ret: median(perEtf.map((x) => x[k].ret)), dd: median(perEtf.map((x) => x[k].dd)) })
  return {
    status: 'running', ...base, days: records.length, firstAsOf: records[0].asOf, lastAsOf: records.at(-1).asOf,
    incompleteDays: records.filter((r) => r.missing?.length).length,
    median: { r0: med('r0'), rlv: med('rlv'), hold: med('hold') },
    perEtf,
  }
}
