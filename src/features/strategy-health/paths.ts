// 策略健康度：把前推原始 JSON 读成与 measure() 对齐的净值路径。不做交易决策；陈旧由外层处理。

import { addDays, isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { monthCutoff } from '../../../scripts/lib/cbond-forward.mjs'

export type PathPoint = { date: string; nav: number; benchmark: number }

export type PathResult = {
  points: PathPoint[]
  benchmark: string
  note: string
  waiting?: boolean
  error?: string
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

const CBOND_SINCE = '2026-11-30'
const CBOND_BSDL_SINCE = '2026-12-31'
const LV_SINCE = '2026-12-01'
const LV_BASE = '2026-11-30'
const ERP_SINCE = '2026-12-07'
const ERP_BASE = '2026-12-07'
const LIMITDOWN_SINCE = '2026-12-01'
const CBOND_INDEX = '000832'
const CBOND_COST = 0.0015

const BENCH = {
  cbond: '中证转债（000832）',
  cbondBsdl: '中证转债（000832）',
  lvTiming: '持有沪深300全收益（HOLD300）',
  erpRsrs: '持有沪深300全收益（HOLD）',
  limitdown: '沪深300全收益（H00300）满仓',
} as const

type Obj = Record<string, unknown>

function dayNumber(date: string): number | null {
  const m = DATE_RE.exec(date)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const back = new Date(0)
  back.setUTCFullYear(y, mo - 1, d)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return Math.round(back.getTime() / DAY_MS)
}

function isDate(x: unknown): x is string {
  return typeof x === 'string' && dayNumber(x) !== null
}

function obj(x: unknown): Obj | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null
}

function num(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

function str(x: unknown): string | null {
  return typeof x === 'string' ? x : null
}

function arr(x: unknown): unknown[] {
  return Array.isArray(x) ? x : []
}

function fail(benchmark: string, note: string, error: string): PathResult {
  return { points: [], benchmark, note, error }
}

function finish(
  points: PathPoint[],
  benchmark: string,
  note: string,
  todayN: number,
): PathResult {
  if (points.length < 2) return fail(benchmark, note, '样本不足，无法核算路径')
  for (const p of points) {
    const d = dayNumber(p.date)
    if (d === null) return fail(benchmark, note, `日期非法：${p.date}`)
    if (d > todayN) return fail(benchmark, note, `含未来日期：${p.date}`)
    if (!isTradingDay('cn', p.date)) return fail(benchmark, note, `含非交易日净值：${p.date}`)
    if (!(p.nav > 0) || !(p.benchmark > 0)) return fail(benchmark, note, `净值非正：${p.date}`)
  }
  for (let i = 1; i < points.length; i++) {
    const a = dayNumber(points[i - 1].date)!
    const b = dayNumber(points[i].date)!
    if (b <= a) return fail(benchmark, note, `日期未严格升序：${points[i - 1].date} → ${points[i].date}`)
  }
  return { points, benchmark, note }
}

/** asOf / summary.through 须覆盖到路径末日，否则视为中途截断。 */
function truncationError(data: Obj, lastDate: string): string | null {
  const through = str(obj(data.summary)?.through)
  if (through != null) {
    if (!isDate(through)) return `summary.through 非法：${through}`
    if (through !== lastDate) return `路径末日 ${lastDate} 与 summary.through ${through} 不一致，疑似截断`
  }
  const asOf = str(data.asOf)
  if (asOf != null) {
    if (!isDate(asOf)) return `asOf 非法：${asOf}`
    if (asOf !== lastDate) return `路径末日 ${lastDate} 与 asOf ${asOf} 不一致，疑似截断`
  }
  return null
}

function identityMismatch(got: string | null, want: string, label: string): string | null {
  if (got == null) return `缺身份字段 ${label}`
  if (got !== want) return `身份不符：期望 ${want}，实际 ${got}`
  return null
}

function sinceMismatch(got: string | null, want: string): string | null {
  if (got == null) return '缺前推起点 since'
  if (got !== want) return `前推起点错期：期望 ${want}，实际 ${got}`
  return null
}

/** 读 [date, strategyNav, holdNav] 日净值行；成交日净值原样保留（含入场费）。 */
function readDailyNavPairs(
  rows: unknown[],
  todayN: number,
): { points: PathPoint[]; error?: string } {
  const points: PathPoint[] = []
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3) return { points: [], error: '日净值行格式错误' }
    const date = row[0]
    const nav = num(row[1])
    const benchmark = num(row[2])
    if (!isDate(date)) return { points: [], error: `日净值日期非法：${String(date)}` }
    if (nav == null || benchmark == null) return { points: [], error: `日净值缺数：${date}` }
    if (!(nav > 0) || !(benchmark > 0)) return { points: [], error: `日净值非正：${date}` }
    const d = dayNumber(date)!
    if (d > todayN) return { points: [], error: `含未来日期：${date}` }
    if (points.length && dayNumber(points[points.length - 1].date)! >= d) {
      return { points: [], error: `日期未严格升序：${points[points.length - 1].date} → ${date}` }
    }
    points.push({ date, nav, benchmark })
  }
  return { points }
}

function indexCloseOn(index: unknown[], date: string): number | null {
  for (const row of index) {
    if (!Array.isArray(row) || row.length < 2) continue
    if (row[0] === date) return num(row[1])
  }
  return null
}

// 首月错过名单时按登记顺延，起算前每个月必须有唯一的月末漏记。
function validRankStart(since: string, first: string, missed: unknown[]): boolean {
  if (first < since || !isTradingDay('cn', first)) return false
  const prior = missed.filter(d => isDate(d) && d <= first)
  let month = since
  for (const date of prior) {
    if (!isDate(date) || date !== month || month >= first) return false
    month = monthCutoff(month, 1)
    while (!isTradingDay('cn', month)) month = addDays(month, -1)
  }
  return first === month
}

function readCbondLike(
  data: Obj,
  opts: { ledger: string; since: string; benchmark: string; note: string },
  todayN: number,
): PathResult {
  const idErr = identityMismatch(str(data.ledger), opts.ledger, 'ledger')
  if (idErr) return fail(opts.benchmark, opts.note, idErr)
  const sinceErr = sinceMismatch(str(data.since), opts.since)
  if (sinceErr) return fail(opts.benchmark, opts.note, sinceErr)

  const params = obj(data.params)
  const indexCode = str(params?.index)
  if (indexCode == null) return fail(opts.benchmark, opts.note, '缺 params.index')
  if (indexCode !== CBOND_INDEX) {
    return fail(opts.benchmark, opts.note, `对照指数错期：期望 ${CBOND_INDEX}，实际 ${indexCode}`)
  }
  const cost = num(params?.cost)
  if (cost == null) return fail(opts.benchmark, opts.note, '缺 params.cost')
  if (Math.abs(cost - CBOND_COST) > 1e-12) {
    return fail(opts.benchmark, opts.note, `入场费率不符：期望 ${CBOND_COST}，实际 ${cost}`)
  }

  const daily = arr(data.daily)
  if (!daily.length) return { ...fail(opts.benchmark, opts.note, '无前推样本'), waiting: true }

  const { points: ledger, error } = readDailyNavPairs(daily, todayN)
  if (error) return fail(opts.benchmark, opts.note, error)
  const exec = ledger[0]
  if (exec.date <= opts.since) {
    return fail(opts.benchmark, opts.note, `成交日起点不晚于排序日 since=${opts.since}`)
  }
  // 成交日对照净值须为 1（账本以成交日归一），策略净值须已扣首次入场费
  if (Math.abs(exec.benchmark - 1) > 1e-12) {
    return fail(opts.benchmark, opts.note, `成交日对照净值不是 1：${exec.date}`)
  }
  if (!(exec.nav < 1)) {
    return fail(opts.benchmark, opts.note, `成交日未见入场费扣减：${exec.date} nav=${exec.nav}`)
  }

  const rankings = arr(data.rankings).map(obj).filter((r): r is Obj => !!r)
  if (!rankings.length) return fail(opts.benchmark, opts.note, '缺排名名单，无法核对首笔')
  const firstRank = str(rankings[0].rankDate)
  if (!isDate(firstRank) || firstRank >= exec.date || !validRankStart(opts.since, firstRank, arr(data.missedRankings))) {
    return fail(opts.benchmark, opts.note, `首份名单日 ${firstRank ?? '缺'} 与 since ${opts.since} 不符`)
  }
  const firstPeriod = obj(arr(data.periods)[0])
  if (firstPeriod?.rankDate !== firstRank || firstPeriod.execDate !== exec.date) {
    return fail(opts.benchmark, opts.note, '首期排序日或成交日与日净值不符')
  }
  const turnover = num(firstPeriod.turnover)
  if (turnover == null || turnover <= 0 || Math.abs(exec.nav - (1 - cost * turnover)) > 1e-6) {
    return fail(opts.benchmark, opts.note, '无法按首期换手与费率核对入场费')
  }

  const index = arr(data.index)
  const ixSince = indexCloseOn(index, firstRank)
  const ixExec = indexCloseOn(index, exec.date)
  if (ixSince == null || !(ixSince > 0)) {
    return fail(opts.benchmark, opts.note, `指数缺首份名单日收盘：${firstRank}`)
  }
  if (ixExec == null || !(ixExec > 0)) {
    return fail(opts.benchmark, opts.note, `指数缺成交日收盘：${exec.date}`)
  }

  // 日净值按六位小数归档，逐日核对同一指数，避免中途错位仍显示成绩。
  const closes = index.filter(row => Array.isArray(row) && row[0] >= exec.date && row[0] <= ledger[ledger.length-1].date)
  if (closes.length !== ledger.length || ledger.some((p,i) => {
    const row = closes[i]
    if (!Array.isArray(row) || row[0] !== p.date) return true
    const close = num(row[1])
    return close == null || close <= 0 || Math.abs(close / ixExec - p.benchmark) > 1e-6
  })) return fail(opts.benchmark, opts.note, '基准净值与指数逐日收盘不一致')

  // 首份按时写下的名单日插入未扣费双 1 资金基点（入场前资金，不代表该日有交易）
  const points: PathPoint[] = [{ date: firstRank, nav: 1, benchmark: 1 }, ...ledger]
  const last = points[points.length - 1].date
  const cut = truncationError(data, last)
  if (cut) return fail(opts.benchmark, opts.note, cut)
  return finish(points, opts.benchmark, opts.note.replace(opts.since, firstRank), todayN)
}

function readAlignedNav(
  data: Obj,
  opts: {
    study: string
    since: string
    base: string
    strategyKey: string
    benchKey: string
    benchmark: string
    note: string
  },
  todayN: number,
): PathResult {
  const idErr = identityMismatch(str(data.study), opts.study, 'study')
  if (idErr) return fail(opts.benchmark, opts.note, idErr)
  const sinceErr = sinceMismatch(str(data.since), opts.since)
  if (sinceErr) return fail(opts.benchmark, opts.note, sinceErr)
  const baseGot = str(data.basePoint)
  if (baseGot == null) return fail(opts.benchmark, opts.note, '缺基点 basePoint')
  if (baseGot !== opts.base) {
    return fail(opts.benchmark, opts.note, `基点错期：期望 ${opts.base}，实际 ${baseGot}`)
  }

  const nav = obj(data.nav)
  if (!nav) return fail(opts.benchmark, opts.note, '缺 nav')
  const dates = arr(nav.dates)
  const strat = arr(nav[opts.strategyKey])
  const bench = arr(nav[opts.benchKey])
  if (!dates.length) return { ...fail(opts.benchmark, opts.note, '无前推样本'), waiting: true }
  if (dates.length !== strat.length || dates.length !== bench.length) {
    return fail(opts.benchmark, opts.note, '净值序列长度不一致')
  }

  const points: PathPoint[] = []
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i]
    if (!isDate(date)) return fail(opts.benchmark, opts.note, `净值日期非法：${String(date)}`)
    const n = num(strat[i])
    const b = num(bench[i])
    if (n == null || b == null) return fail(opts.benchmark, opts.note, `净值序列有缺失：${date}`)
    if (!(n > 0) || !(b > 0)) return fail(opts.benchmark, opts.note, `净值非正：${date}`)
    points.push({ date, nav: n, benchmark: b })
  }
  if (points[0].nav !== 1 || points[0].benchmark !== 1) return fail(opts.benchmark, opts.note, '初始净值未对齐')
  const days = arr(data.days)
  if (days.length !== dates.length || days.some((row,i) => !Array.isArray(row) || row[0] !== dates[i])) {
    return fail(opts.benchmark, opts.note, '净值与逐日账本日期不一致')
  }
  if (points[0].date !== opts.base) {
    return fail(opts.benchmark, opts.note, `净值未从基点 ${opts.base} 起算`)
  }
  const cut = truncationError(data, points[points.length - 1].date)
  if (cut) return fail(opts.benchmark, opts.note, cut)
  return finish(points, opts.benchmark, opts.note, todayN)
}

/** L-087：daily 为日收益，须复利。基点为第一个有收盘的交易日净值 = 1。 */
function readLimitdown(data: Obj, todayN: number): PathResult {
  const benchmark = BENCH.limitdown
  const missing = arr(data.missing).filter(isDate)
  const note =
    `基点取有收盘的首个交易日，净值记为 1，之后按日收益复利，对照 ${benchmark}。` +
    (missing.length
      ? `漏记日按未触发处理且不补录，目前已漏记 ${missing.join('、')}。`
      : '漏记日按未触发处理且不补录。') +
    '部分交易日全市场快照改用新浪代理，规则与样本口径不变。'

  const idErr = identityMismatch(str(data.ledger), 'L-087', 'ledger')
  if (idErr) return fail(benchmark, note, idErr)
  const sinceErr = sinceMismatch(str(data.since), LIMITDOWN_SINCE)
  if (sinceErr) return fail(benchmark, note, sinceErr)

  const closes = arr(data.closes)
  const daily = arr(data.daily)
  if (!closes.length || !daily.length) return fail(benchmark, note, '无前推样本')

  const closeDates: string[] = []
  for (const row of closes) {
    if (!Array.isArray(row) || row.length < 2) return fail(benchmark, note, '收盘行格式错误')
    const date = row[0]
    const px = num(row[1])
    if (!isDate(date) || px == null || !(px > 0)) return fail(benchmark, note, `收盘缺数或非法：${String(date)}`)
    if (closeDates.length && dayNumber(closeDates[closeDates.length - 1])! >= dayNumber(date)!) {
      return fail(benchmark, note, `收盘日期未严格升序：${closeDates[closeDates.length - 1]} → ${date}`)
    }
    closeDates.push(date)
  }

  const base = closeDates[0]
  if (base < LIMITDOWN_SINCE) return fail(benchmark, note, `收盘起点早于前推 since=${LIMITDOWN_SINCE}`)

  let nav = 1
  let benchNav = 1
  const points: PathPoint[] = [{ date: base, nav: 1, benchmark: 1 }]

  for (const row of daily) {
    if (!Array.isArray(row) || row.length < 4) return fail(benchmark, note, '日收益行格式错误')
    const date = row[0]
    const rs = num(row[2])
    const R = num(row[3])
    if (!isDate(date)) return fail(benchmark, note, `日收益日期非法：${String(date)}`)
    if (rs == null || R == null) return fail(benchmark, note, `日收益缺数：${date}`)
    if (!(1 + rs > 0) || !(1 + R > 0)) return fail(benchmark, note, `日收益使净值非正：${date}`)
    if (date <= points[points.length - 1].date) {
      return fail(benchmark, note, `日收益日期未严格升序：${points[points.length - 1].date} → ${date}`)
    }
    nav *= 1 + rs
    benchNav *= 1 + R
    if (!(nav > 0) || !(benchNav > 0)) return fail(benchmark, note, `复利净值非正：${date}`)
    points.push({ date, nav, benchmark: benchNav })
  }

  if (points.length !== closeDates.length || points.some((p,i) => p.date !== closeDates[i])) {
    return fail(benchmark, note, '日收益与收盘记录日期不一致')
  }
  if (points[1]?.date <= base) return fail(benchmark, note, '日收益未晚于基点收盘日')
  const cut = truncationError(data, points[points.length - 1].date)
  if (cut) return fail(benchmark, note, cut)
  return finish(points, benchmark, note, todayN)
}

/**
 * 把单个前推原始 JSON 读成净值路径。
 * key 为 monitor SourceKey。只支持 cbond / cbondBsdl / lvTiming / erpRsrs / limitdown。
 */
export function readPath(key: string, data: unknown, today: string): PathResult {
  if (!isDate(today)) {
    return fail('', 'today 须为合法日历日 YYYY-MM-DD', `today 非法：${String(today)}`)
  }
  const todayN = dayNumber(today)!
  const body = obj(data)
  if (!body) return fail('', 'data 须为原始 JSON 对象', 'data 不是对象')

  switch (key) {
    case 'cbond':
      return readCbondLike(
        body,
        {
          ledger: 'L-093',
          since: CBOND_SINCE,
          benchmark: BENCH.cbond,
          note:
            `在排序日 ${CBOND_SINCE} 先记一笔未扣费的资金基点（策略与对照都是 1），这只表示入场前资金，不代表当日有交易。` +
            `下一成交日净值保留已扣 0.15% 入场费后的原值，不再把首笔成交归一到 1，对照 ${BENCH.cbond}。` +
            '漏记的月末不调仓也不补录，对照指数不计成本。',
        },
        todayN,
      )
    case 'cbondBsdl':
      return readCbondLike(
        body,
        {
          ledger: 'L-139',
          since: CBOND_BSDL_SINCE,
          benchmark: BENCH.cbondBsdl,
          note:
            `在排序日 ${CBOND_BSDL_SINCE} 先记一笔未扣费的资金基点（策略与对照都是 1），这只表示入场前资金，不代表当日有交易。` +
            `下一成交日净值保留已扣入场费后的原值，不再归一，对照 ${BENCH.cbondBsdl}。` +
            '转股价按正股收盘还原（原字段缺测时的代理），漏记的月末不调仓也不补录。',
        },
        todayN,
      )
    case 'lvTiming':
      return readAlignedNav(
        body,
        {
          study: 'L-110',
          since: LV_SINCE,
          base: LV_BASE,
          strategyKey: 'LVF2',
          benchKey: 'HOLD300',
          benchmark: BENCH.lvTiming,
          note:
            `主线是 LV-F2，基点为 ${LV_BASE} 收盘建仓（净值 1），收益从 ${LV_SINCE} 起算，对照 ${BENCH.lvTiming}。` +
            '息差落后时沿用底仓，漏记日仓位沿用且不补录。这里不用次日成交的平行模拟分支。',
        },
        todayN,
      )
    case 'erpRsrs':
      return readAlignedNav(
        body,
        {
          study: 'L-140',
          since: ERP_SINCE,
          base: ERP_BASE,
          strategyKey: 'E9',
          benchKey: 'HOLD',
          benchmark: BENCH.erpRsrs,
          note:
            `主线是 E9，基点为 ${ERP_BASE}（净值 1），对照 ${BENCH.erpRsrs}。` +
            '月末股债性价比只用 L-057 按时写下的值，取不到当月就只听 RSRS，不补录。' +
            '迟于时限写入的行仍按规则计信号。',
        },
        todayN,
      )
    case 'limitdown':
      return readLimitdown(body, todayN)
    default:
      return fail('', '未知 SourceKey，本适配器不核算', `未知数据源：${key}`)
  }
}
