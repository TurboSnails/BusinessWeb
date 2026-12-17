// 美股三项月度冻结净值：防守倾斜（L-026）、板块轮动（L-037）、风格轮动（L-042）。
// 只读影子文件里已冻结的 rows，不读 current / upcoming / radar 这类预估，也不读研究回测。
// 判定写法与费用取自 L-107 判定规则（docs/research/forward-review-2026-11-30/SPEC.md 第 5 至 7 节）。
import type { Forward } from './forward'
import type { PathPoint } from './paths'

const SINCE = '2026-12'
const UNTIL = '2031-11'
/** 与生成脚本一致：超过这么多个月仍缺项就带缺项冻结，所以更久还没有行就是异常。 */
const OVERDUE_MONTHS = 3
const TOL = 2e-6

type Obj = Record<string, unknown>
type Weights = Record<string, number>
type Leg = { strat: number; bench: number; wS: Weights; wB: Weights; r: Weights }
type Spec = {
  basis: string
  benchmark: string
  cost: number
  /** 首月从现金建仓的换手：防守与板块免首月交易成本，风格按预注册计 1。 */
  startTurnover: number
  marker: (d: Obj) => boolean
  note: string
  parse: (row: Obj, month: string) => Leg | string
  extras?: Extra[]
}
type Extra = { label: string; benchmark: string; parse: (row: Obj, month: string) => Leg | string }

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function isMonth(x: unknown): x is string {
  return typeof x === 'string' && MONTH_RE.test(x)
}

function isDate(x: unknown): x is string {
  if (typeof x !== 'string') return false
  const m = DATE_RE.exec(x)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(0)
  t.setUTCFullYear(y, mo - 1, d)
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

function monthAfter(m: string, k: number): string {
  const [y, mo] = m.split('-').map(Number)
  const i = y * 12 + (mo - 1) + k
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

/** 归属月末的日历日，周末也照标，对应上月月末基点与下月月初之间的分界。 */
function monthEnd(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(0)
  d.setUTCFullYear(y, mo, 0)
  return `${m}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function obj(x: unknown): Obj | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null
}

function num(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

function strs(x: unknown): string[] | null {
  return Array.isArray(x) && x.every(v => typeof v === 'string') ? (x as string[]) : null
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

/** 取一组腿的月收益：缺数、非数或跌破 -100% 都算坏数据。 */
function legReturns(src: Obj | null, keys: string[], where: string): Weights | string {
  if (!src) return `${where} 缺逐腿收益`
  const out: Weights = {}
  for (const k of keys) {
    const v = num(src[k])
    if (v == null) return `${where} 缺 ${k} 月收益`
    if (!(1 + v > 0)) return `${where} ${k} 月收益不合理：${v}`
    out[k] = v
  }
  return out
}

function checkStored(label: string, stored: unknown, expect: number, where: string): string | null {
  const v = num(stored)
  if (v == null) return `${where} 缺 ${label}`
  if (!(1 + v > 0)) return `${where} ${label} 不合理：${v}`
  if (Math.abs(v - expect) > TOL) return `${where} ${label} 与逐腿收益不符：记录 ${v}，重算 ${expect.toFixed(6)}`
  return null
}

const SECTORS = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']
const LEGS = ['V+', 'V-', 'M+', 'P+', 'S+', 'MKT']

function parseDefensive(row: Obj, month: string): Leg | string {
  const where = `${month} 行`
  const etf = legReturns(obj(row.etf), ['SPY', 'USMV'], where)
  if (typeof etf === 'string') return etf
  const gross = 0.7 * etf.SPY + 0.3 * etf.USMV
  const bad = checkStored('S2', row.S2, gross, where)
  if (bad) return bad
  return {
    strat: row.S2 as number,
    bench: etf.SPY,
    wS: { SPY: 0.7, USMV: 0.3 },
    wB: { SPY: 1 },
    r: etf,
  }
}

function parseSector(row: Obj, month: string): Leg | string {
  const where = `${month} 行`
  const etf = legReturns(obj(row.etf), SECTORS, where)
  if (typeof etf === 'string') return etf
  const picks = strs(obj(row.picks)?.S1)
  if (!picks || picks.length !== 3 || new Set(picks).size !== 3 || picks.some(p => !SECTORS.includes(p))) {
    return `${where} 入选名单不是 3 只不同的板块 ETF`
  }
  const ret = obj(row.ret)
  const s1 = checkStored('S1', ret?.S1, mean(picks.map(p => etf[p])), where)
  if (s1) return s1
  const ew = checkStored('EW9', ret?.EW9, mean(SECTORS.map(s => etf[s])), where)
  if (ew) return ew
  return {
    strat: ret!.S1 as number,
    bench: ret!.EW9 as number,
    wS: Object.fromEntries(picks.map(p => [p, 1 / 3])),
    wB: Object.fromEntries(SECTORS.map(s => [s, 1 / 9])),
    r: etf,
  }
}

const STATIC_LEGS = ['V+', 'M+', 'P+', 'S+']

/** 风格一组的 R2 路径。bench 选 EW6（6 腿等权）或 STATIC（价值、动量、高盈利、小盘各 25%）。 */
function parseStyleGroup(row: Obj, month: string, group: 'us' | 'intl', bench: 'EW6' | 'STATIC'): Leg | string {
  const gname = group === 'us' ? '美国组' : '国际组'
  const where = `${month} 行${gname}`
  const g = obj(obj(row.groups)?.[group])
  if (!g) return `${month} 行缺${gname}`
  const etf = legReturns(obj(g.etf), LEGS, where)
  if (typeof etf === 'string') return etf
  const r2 = obj(obj(g.reading)?.r2)
  if (!r2) return `${where} 缺 R2 权重`
  const w: Weights = {}
  let sum = 0
  for (const l of LEGS) {
    const v = num(r2[l])
    if (v == null || v < 0 || v > 1) return `${where} R2 权重 ${l} 不合理`
    w[l] = v
    sum += v
  }
  if (Math.abs(sum - 1) > 1e-9) return `${where} R2 权重合计 ${sum}，不是 1`
  const ret = obj(g.ret)
  const r2Ret = checkStored('R2', ret?.R2, LEGS.reduce((s, l) => s + w[l] * etf[l], 0), where)
  if (r2Ret) return r2Ret
  const legsB = bench === 'EW6' ? LEGS : STATIC_LEGS
  const ew = checkStored(bench, ret?.[bench], mean(legsB.map(l => etf[l])), where)
  if (ew) return ew
  return {
    strat: ret!.R2 as number,
    bench: ret![bench] as number,
    wS: w,
    wB: Object.fromEntries(legsB.map(l => [l, 1 / legsB.length])),
    r: etf,
  }
}

const parseStyle = (row: Obj, month: string) => parseStyleGroup(row, month, 'us', 'EW6')

/** 板块写法一对 SPY：策略腿同主路径，对照改为 SPY 月收益，要求冻结行里 etf.SPY 存在，若 ret.SPY 也在则须一致。 */
function parseSectorSpy(row: Obj, month: string): Leg | string {
  const leg = parseSector(row, month)
  if (typeof leg === 'string') return leg
  const where = `${month} 行`
  const spy = legReturns(obj(row.etf), ['SPY'], where)
  if (typeof spy === 'string') return spy
  const stored = obj(row.ret)?.SPY
  if (stored !== undefined && stored !== null) {
    const bad = checkStored('SPY', stored, spy.SPY, where)
    if (bad) return bad
  }
  return { ...leg, bench: spy.SPY, wB: { SPY: 1 }, r: { ...leg.r, SPY: spy.SPY } }
}

const SPECS: Record<string, Spec> = {
  defensive: {
    basis: '70% SPY 加 30% USMV，月初再平衡',
    benchmark: '持有 SPY',
    cost: 0.0005,
    startTurnover: 0,
    marker: d => typeof d.rule === 'string' && d.rule.includes('USMV'),
    parse: parseDefensive,
    note:
      '取 L-107 判定的写法，即 L-026 低波一侧的 ETF 版本，股票部分 70% SPY 加 30% USMV，对照持有 SPY。' +
      '每月只读已冻结行里的 ETF 月收益，月份已结束且已写入冻结时间，当月预估与研究口径篮子都不读。' +
      '按 L-107 扣 0.05% 乘以换手，换手由上月漂移后权重回到 70 比 30 算出，首月建仓免交易成本，对照持有不产生换手。' +
      '月收益标到归属月末，起点是上月月末的双 1 基点，之后逐月复利。' +
      '局限是 ETF 月收益含分红但不含税，基金费率已在复权价里，防守三行业与 SPLV 两种写法只在原文件里报告，不在本路径。',
  },
  sector: {
    basis: '9 只板块 ETF 按 12 减 1 月动量取前 3 等权',
    benchmark: '9 只板块 ETF 等权',
    cost: 0.0005,
    startTurnover: 0,
    marker: d => typeof d.rule === 'string' && d.rule.includes('XLB'),
    parse: parseSector,
    extras: [{ label: '板块写法一对 SPY', benchmark: '持有 SPY', parse: parseSectorSpy }],
    note:
      '取 L-107 判定的写法一，即 12 个月动量跳过最近一个月，每月等权持有前 3 只板块 ETF，对照 9 只板块 ETF 等权。' +
      '对照 SPY 作为次要对照单独给出，写法二只在原文件里报告，不在本路径。' +
      '只读已冻结行，当月入选与预估不读，入选名单与逐只收益还原出组合收益并与记录核对。' +
      '按 L-107 扣 0.05% 乘以换手，换手由上月漂移后权重回到新名单算出，等权对照同样扣，首月建仓免交易成本。' +
      '月收益标到归属月末，起点是上月月末的双 1 基点，之后逐月复利。' +
      '判定要求对等权与对 SPY 夏普差都为正，两条路径分开给，各自按月复利。',
  },
  style: {
    basis: '美国风格 ETF 按多空差选边，五份各 20%',
    benchmark: '美国 6 只风格 ETF 等权',
    cost: 0.001,
    startTurnover: 1,
    marker: d => obj(obj(obj(d.groups)?.us)?.legs)?.['V+'] === 'IVE',
    parse: parseStyle,
    extras: [
      { label: '美国组 R2 对 STATIC', benchmark: '美国价值、动量、高盈利、小盘各 25%', parse: (r, m) => parseStyleGroup(r, m, 'us', 'STATIC') },
      { label: '国际组 R2 对 EW6', benchmark: '国际 6 只风格 ETF 等权', parse: (r, m) => parseStyleGroup(r, m, 'intl', 'EW6') },
      { label: '国际组 R2 对 STATIC', benchmark: '国际价值、动量、高盈利、小盘各 25%', parse: (r, m) => parseStyleGroup(r, m, 'intl', 'STATIC') },
    ],
    note:
      '取 L-107 判定的选边写法 R2，对照 6 只风格 ETF 等权。' +
      '主路径取已冻结行里美国一组，国际组 R2 对 EW6、对 STATIC 与美国组对 STATIC 作次要对照单独给出。' +
      '判定本身取两组夏普差的平均，单条净值路径无法承载这个平均，所以主路径只是美国一组的参考。' +
      '按 L-042 主口径扣 0.1% 乘以换手，首月从现金建仓换手记 1，之后由上月漂移后权重回到新权重算出，等权对照同样扣。' +
      '只读已冻结行，当月读数与雷达不读。' +
      '月收益标到归属月末，起点是上月月末的双 1 基点，之后逐月复利。',
  },
}

function result(
  spec: Spec | null,
  mode: Forward['mode'],
  error: string,
  note?: string,
): Forward {
  return {
    points: [],
    benchmark: spec?.benchmark ?? '',
    note: note ?? spec?.note ?? '',
    basis: spec?.basis ?? '',
    cadence: 'monthly',
    mode,
    error,
    ...(mode === 'waiting' ? { waiting: true } : {}),
  }
}

/** 漂移后权重：每条腿 w(1+r) / (1+组合收益)。 */
function drift(w: Weights, r: Weights): Weights {
  const g = Object.keys(w).reduce((s, k) => s + w[k] * r[k], 0)
  return Object.fromEntries(Object.keys(w).map(k => [k, (w[k] * (1 + r[k])) / (1 + g)]))
}

function turnover(target: Weights, held: Weights): number {
  const keys = new Set([...Object.keys(target), ...Object.keys(held)])
  let t = 0
  for (const k of keys) t += Math.abs((target[k] ?? 0) - (held[k] ?? 0))
  return t
}

type Track = { prev: Leg | null; navS: number; navB: number; points: PathPoint[] }

const newTrack = (date: string): Track => ({ prev: null, navS: 1, navB: 1, points: [{ date, nav: 1, benchmark: 1 }] })

/** 推进一个月：换手由上月漂移后权重算出，首月按 startTurnover。净值非正返回 false。 */
function step(t: Track, leg: Leg, spec: Spec, date: string): boolean {
  const turnS = t.prev ? turnover(leg.wS, drift(t.prev.wS, t.prev.r)) : spec.startTurnover
  const turnB = t.prev ? turnover(leg.wB, drift(t.prev.wB, t.prev.r)) : spec.startTurnover
  const s = t.navS * (1 + leg.strat) * (1 - spec.cost * turnS)
  const b = t.navB * (1 + leg.bench) * (1 - spec.cost * turnB)
  if (!(s > 0) || !(b > 0)) return false
  t.navS = s
  t.navB = b
  t.points.push({ date, nav: s, benchmark: b })
  t.prev = leg
  return true
}

/**
 * 把防守、板块、风格三份影子文件读成月度冻结净值。
 * key 为 defensive、sector、style。today 须为合法日历日，只用已结束且已写入冻结时间的月份。
 */
export function rotations(key: string, raw: unknown, today: string): Forward {
  const spec = Object.prototype.hasOwnProperty.call(SPECS, key) ? SPECS[key] : null
  if (!spec) return result(null, 'restricted', `不支持的来源 ${key}，原规则无法还原`, '本函数只处理防守倾斜、板块轮动、风格轮动三项美股影子')
  if (!isDate(today)) return result(spec, 'invalid', `today 非法：${String(today)}`)
  const data = obj(raw)
  if (!data) return result(spec, 'invalid', '数据不是对象')
  if (!spec.marker(data)) return result(spec, 'invalid', `身份不符：这份数据不是 ${key} 的影子文件`)
  if (data.since !== SINCE) return result(spec, 'invalid', `起点错期：期望 ${SINCE}，实际 ${String(data.since)}`)
  if (data.asOf != null && (!isDate(data.asOf) || data.asOf > today)) {
    return result(spec, 'invalid', `asOf 非法或晚于今天：${String(data.asOf)}`)
  }
  if (!Array.isArray(data.rows)) return result(spec, 'invalid', '缺 rows 数组')

  const todayMonth = today.slice(0, 7)
  const rows = data.rows
  const base = monthEnd(monthAfter(SINCE, -1))
  const main = newTrack(base)
  const extras = (spec.extras ?? []).map(e => ({ e, t: newTrack(base), why: '' }))
  let last = ''

  for (let i = 0; i < rows.length; i++) {
    const row = obj(rows[i])
    if (!row) return result(spec, 'invalid', `第 ${i + 1} 行不是对象`)
    const month = row.month
    const want = monthAfter(SINCE, i)
    if (!isMonth(month)) return result(spec, 'invalid', `第 ${i + 1} 行月份非法：${String(month)}`)
    if (month !== want) return result(spec, 'invalid', `缺行或乱序：第 ${i + 1} 行应为 ${want}，实际 ${month}`)
    if (month > UNTIL) return result(spec, 'invalid', `${month} 超出影子期 ${UNTIL}`)
    if (month >= todayMonth) return result(spec, 'invalid', `${month} 月份尚未结束却已冻结`)
    if (row.estimate === true) return result(spec, 'invalid', `${month} 行是预估，不是冻结行`)
    const frozenAt = row.frozenAt
    if (!isDate(frozenAt)) return result(spec, 'invalid', `${month} 行缺冻结日 frozenAt`)
    if (frozenAt > today) return result(spec, 'invalid', `${month} 行冻结日 ${frozenAt} 晚于今天`)
    if (frozenAt <= monthEnd(month)) return result(spec, 'invalid', `${month} 行冻结日 ${frozenAt} 不晚于月末`)

    const leg = spec.parse(row, month)
    if (typeof leg === 'string') return result(spec, 'invalid', leg)

    const date = monthEnd(month)
    if (!step(main, leg, spec, date)) return result(spec, 'invalid', `${month} 复利净值非正`)
    last = month
    // 次要对照缺数或不一致只丢这一项，主对照不受影响。
    for (const x of extras) {
      if (x.why) continue
      const l = x.e.parse(row, month)
      if (typeof l === 'string') x.why = l
      else if (!step(x.t, l, spec, date)) x.why = `${month} 复利净值非正`
    }
  }
  const points = main.points

  const through = obj(data.summary)?.through
  if (through != null && through !== (last || null)) {
    return result(spec, 'invalid', `最后冻结月 ${last || '无'} 与 summary.through ${String(through)} 不一致，疑似截断`)
  }

  // 已结束的月份按生成脚本要求，最迟再过 3 个月必须冻结，否则是漏写。
  const lastEnded = monthAfter(todayMonth, -1)
  const cap = lastEnded < UNTIL ? lastEnded : UNTIL
  const next = monthAfter(last || monthAfter(SINCE, -1), 1)
  for (let m = next; m <= cap; m = monthAfter(m, 1)) {
    if (monthAfter(m, OVERDUE_MONTHS) <= todayMonth) {
      return result(spec, 'invalid', `${m} 已结束超过 ${OVERDUE_MONTHS} 个月仍未冻结，疑似漏写`)
    }
  }

  if (points.length < 2) {
    const reason = todayMonth <= SINCE
      ? `影子期 ${SINCE} 尚未结束，还没有可核算的冻结月`
      : '已结束的月份还在等行情与研究数据齐全后冻结，暂无冻结月'
    return result(spec, 'waiting', reason)
  }

  const choices = extras.filter(x => !x.why).map(x => ({ label: x.e.label, benchmark: x.e.benchmark, points: x.t.points }))
  const lost = extras.filter(x => x.why).map(x => `${x.e.label}（${x.why}）`)
  const note = lost.length ? `${spec.note}次要对照缺项未列入：${lost.join('，')}。主对照不受影响。` : spec.note
  return {
    points,
    benchmark: spec.benchmark,
    note,
    basis: spec.basis,
    cadence: 'monthly',
    mode: 'ready',
    ...(choices.length ? { choices } : {}),
  }
}

// 月中试算只给文字快照，不参与任何复利、回撤或落后判断。
export function rotationEstimate(key:string, raw:unknown, today:string) {
  const data=obj(raw), current=obj(data?.current)
  const spec=Object.hasOwn(SPECS,key) ? SPECS[key] : null
  const month=today.slice(0,7)
  if (!data || !spec || !spec.marker(data) || data.since!==SINCE || !current || current.estimate!==true ||
      current.month!==month || month<SINCE || month>UNTIL || !Array.isArray(data.rows) ||
      data.rows.some(r=>obj(r)?.month===month)) return
  let period=month+'（无精确截止日）'
  if (key!=='style') {
    const dates=current.period
    if (!Array.isArray(dates) || dates.length!==2 || !isDate(dates[0]) || !isDate(dates[1]) ||
        dates[0].slice(0,7)!==monthAfter(month,-1) || dates[1].slice(0,7)!==month ||
        dates[1]!==data.asOf || dates[1]>today) return
    period=dates.join(' 至 ')
  } else {
    const day=typeof data.generatedAt==='string' ? data.generatedAt.slice(0,10) : ''
    if (!isDate(day) || day>today || day.slice(0,7)!==month) return
  }
  const main=spec.parse(current,month)
  if (typeof main==='string') return
  const pairs=[{label:spec.basis,benchmark:spec.benchmark,nav:main.strat,hold:main.bench}]
  for (const e of spec.extras??[]) {
    const pair=e.parse(current,month)
    if (typeof pair!=='string') pairs.push({label:e.label,benchmark:e.benchmark,nav:pair.strat,hold:pair.bench})
  }
  return {period,pairs}
}
