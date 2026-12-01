// Cboe 每日看跌 / 看涨比长历史（public/data/cboe-putcall-daily.json）的纯函数：存档 CSV 解析、NYSE 交易日、
// 多来源拼接与重叠核对、逐日追加。取数与写盘在 scripts/cboe-putcall-daily.mjs；日页面解析复用
// server/usDataCenter.mjs 的 parseCboeDaily（页面接口 usdc-putcall 用的同一个解析器）。
//
// 一行（rows[]）：[日期, 总量比, 股票比, 指数比, 总量看跌, 总量看涨, 股票看跌, 股票看涨, 指数看跌, 指数看涨]，
// 不知道的写 null，行尾连续的 null 省掉（1995–2003 早期存档只有总量比，所以那段只有两列）。

export const ARCHIVE_BASE = 'https://cdn.cboe.com/resources/options/volume_and_call_put_ratios/'
export const DAILY_PAGE_START = '2019-10-07'
export const COLUMNS = ['date', 'total', 'equity', 'index', 'totalPut', 'totalCall', 'equityPut', 'equityCall', 'indexPut', 'indexCall']
export const SERIES = ['total', 'equity', 'index']

/**
 * 来源段（新的在后，同一天后者覆盖前者）：
 * - pcratioarchive：1995-09 起，只有比率（股票 / 指数两列 2003-10 才有，且与下一份重叠，只取总量）；
 * - *pcarchive：2003-10 至 2012-06，比率 + 成交量；
 * - *pc：2006-11 至 2019-10-04，Cboe 现行旧下载表，比率 + 成交量；
 * - 日页面：2019-10-07 起（页面 minDate），比率 + 成交量。
 */
export const ARCHIVE_SOURCES = [
  { id: 'pcratioarchive', files: { total: 'pcratioarchive.csv' }, ratioOnly: true },
  { id: 'pcarchive-2003', files: { total: 'totalpcarchive.csv', equity: 'equitypcarchive.csv', index: 'indexpcarchive.csv' } },
  { id: 'pc-2006', files: { total: 'totalpc.csv', equity: 'equitypc.csv', index: 'indexpc.csv' } },
]

const round2 = value => Math.round(value * 100) / 100

function usDate(m, d, y) {
  const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const t = Date.parse(`${date}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === date ? date : null
}

/**
 * 带成交量的存档 CSV（DATE,CALL(S),PUT(S),TOTAL,P/C Ratio，表头写法各文件不同）→ Map(日期 → { ratio, put, call })。
 * 合计 ≠ 看涨 + 看跌、或比率与 看跌 ÷ 看涨 相差超过 0.011 的行剔除并计数。
 */
export function parseVolumeCsv(text) {
  const rows = new Map()
  let rejected = 0
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*$/.exec(line)
    if (!m) continue
    const date = usDate(m[1], m[2], m[3])
    const call = Number(m[4]), put = Number(m[5]), total = Number(m[6]), ratio = Number(m[7])
    if (!date || call <= 0 || put < 0 || total !== call + put || !Number.isFinite(ratio) || Math.abs(ratio - put / call) > 0.011) { rejected++; continue }
    rows.set(date, { ratio: round2(ratio), put, call })
  }
  return { rows, rejected }
}

/** 早期比率存档（DATE,TOTAL VOLUME P/C RATIO,INDEX P/C RATIO,EQUITY P/C RATIO）→ Map(日期 → { total, index, equity })。 */
export function parseRatioArchiveCsv(text) {
  const rows = new Map()
  let rejected = 0
  const num = value => (value === undefined || value.trim() === '' ? null : Number(value))
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]*)\s*)?(?:,\s*([0-9.]*)\s*)?,?\s*$/.exec(line)
    if (!m) continue
    const date = usDate(m[1], m[2], m[3])
    const total = num(m[4]), index = num(m[5]), equity = num(m[6])
    const ok = v => v === null || (Number.isFinite(v) && v > 0 && v < 10)
    if (!date || total === null || !ok(total) || !ok(index) || !ok(equity)) { rejected++; continue }
    rows.set(date, { total: round2(total), index: index === null ? null : round2(index), equity: equity === null ? null : round2(equity) })
  }
  return { rows, rejected }
}

// ---------------------------------------------------------------- NYSE 交易日（1995 年起）

const iso = t => new Date(t).toISOString().slice(0, 10)
const nthWeekday = (year, month, weekday, n) => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay()
  return iso(Date.UTC(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7))
}
const lastWeekday = (year, month, weekday) => {
  const last = new Date(Date.UTC(year, month + 1, 0))
  return iso(Date.UTC(year, month, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7)))
}
/** 固定日期假日落在周六提前到周五、周日顺延到周一；元旦落在周六不补（NYSE 规则，跨年最后一天照常交易） */
const observed = (year, month, day, { skipSaturday = false } = {}) => {
  const t = Date.UTC(year, month, day)
  const wd = new Date(t).getUTCDay()
  if (wd === 6) return skipSaturday ? null : iso(t - 86_400_000)
  if (wd === 0) return iso(t + 86_400_000)
  return iso(t)
}
function easter(year) {
  // 匿名公历算法（Meeus/Jones/Butcher）
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return Date.UTC(year, month - 1, day)
}

/**
 * 不按规则的全日休市（https://www.nyse.com/markets/hours-calendars 及 NYSE 历史休市公告）：
 * 9·11（2001-09-11 至 14）、里根国葬（2004-06-11）、福特国葬（2007-01-02）、飓风桑迪（2012-10-29、30）、
 * 老布什国葬（2018-12-05）、卡特国葬（2025-01-09）。
 */
export const NYSE_SPECIAL_CLOSURES = ['2001-09-11', '2001-09-12', '2001-09-13', '2001-09-14', '2004-06-11', '2007-01-02', '2012-10-29', '2012-10-30', '2018-12-05', '2025-01-09']

const holidayCache = new Map()
/** 某年 NYSE 按规则的全日休市日（含特殊休市），YYYY-MM-DD 集合 */
export function nyseHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year)
  const days = [
    observed(year, 0, 1, { skipSaturday: true }),
    // 下一年元旦落在周六时不补休（如 2021-12-31 照常交易），所以这里不看下一年
    year >= 1998 ? nthWeekday(year, 0, 1, 3) : null, // 马丁·路德·金纪念日
    nthWeekday(year, 1, 1, 3), // 总统日
    iso(easter(year) - 2 * 86_400_000), // 耶稣受难日
    lastWeekday(year, 4, 1), // 阵亡将士纪念日
    year >= 2022 ? observed(year, 5, 19) : null, // 六月节
    observed(year, 6, 4),
    nthWeekday(year, 8, 1, 1), // 劳动节
    nthWeekday(year, 10, 4, 4), // 感恩节
    observed(year, 11, 25),
    ...NYSE_SPECIAL_CLOSURES.filter(d => d.startsWith(`${year}-`)),
  ].filter(Boolean)
  const set = new Set(days)
  holidayCache.set(year, set)
  return set
}

export function isNyseTradingDay(date) {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (wd === 0 || wd === 6) return false
  return !nyseHolidays(Number(date.slice(0, 4))).has(date)
}

/** [from, to] 内的 NYSE 交易日（含两端） */
export function nyseTradingDays(from, to) {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end; t += 86_400_000) {
    const d = iso(t)
    if (isNyseTradingDay(d)) out.push(d)
  }
  return out
}

// ---------------------------------------------------------------- 行的组装与拼接

/** 日页面解析结果（parseCboeDaily）→ 一行 */
export function rowFromDaily(parsed) {
  return trimRow([parsed.date, parsed.total.ratio, parsed.equity.ratio, parsed.index.ratio,
    parsed.total.putVolume, parsed.total.callVolume, parsed.equity.putVolume, parsed.equity.callVolume, parsed.index.putVolume, parsed.index.callVolume])
}

export function trimRow(row) {
  const out = row.map(v => (v === undefined ? null : v))
  while (out.length > 2 && out.at(-1) === null) out.pop()
  return out
}

/** 一份带成交量来源（三张表各自的 Map）→ Map(日期 → 行)；某张表缺这一天时那几列为 null */
export function rowsFromVolumeTables(tables) {
  const dates = new Set([...(tables.total?.keys() ?? []), ...(tables.equity?.keys() ?? []), ...(tables.index?.keys() ?? [])])
  const out = new Map()
  for (const date of dates) {
    const t = tables.total?.get(date), e = tables.equity?.get(date), i = tables.index?.get(date)
    out.set(date, trimRow([date, t?.ratio ?? null, e?.ratio ?? null, i?.ratio ?? null, t?.put ?? null, t?.call ?? null, e?.put ?? null, e?.call ?? null, i?.put ?? null, i?.call ?? null]))
  }
  return out
}

/**
 * 两份来源重叠日期的核对：逐列比较比率（差 > 0.005 记不一致）与成交量（不相等记不一致），附平均差与前几条样例。
 */
export function compareOverlap(a, b, { label, examples = 5 } = {}) {
  const both = [...a.keys()].filter(d => b.has(d)).sort()
  const result = { label, from: both[0] ?? null, to: both.at(-1) ?? null, days: both.length, onlyA: 0, onlyB: 0, ratioDiff: {}, volumeDiff: {}, examples: [] }
  if (both.length) {
    result.onlyA = [...a.keys()].filter(d => d >= both[0] && d <= both.at(-1) && !b.has(d)).length
    result.onlyB = [...b.keys()].filter(d => d >= both[0] && d <= both.at(-1) && !a.has(d)).length
  }
  const sums = {}
  for (const name of SERIES) { result.ratioDiff[name] = 0; result.volumeDiff[name] = 0; sums[name] = { n: 0, diff: 0, abs: 0 } }
  for (const date of both) {
    const ra = a.get(date), rb = b.get(date)
    for (const [k, name] of SERIES.entries()) {
      const x = ra[1 + k] ?? null, y = rb[1 + k] ?? null
      if (x === null || y === null) continue
      sums[name].n++; sums[name].diff += y - x; sums[name].abs += Math.abs(y - x)
      if (Math.abs(x - y) > 0.005) {
        result.ratioDiff[name]++
        if (result.examples.length < examples) result.examples.push({ date, series: name, a: x, b: y })
      }
      const va = [ra[4 + 2 * k], ra[5 + 2 * k]], vb = [rb[4 + 2 * k], rb[5 + 2 * k]]
      if (va.every(v => v != null) && vb.every(v => v != null) && (va[0] !== vb[0] || va[1] !== vb[1])) result.volumeDiff[name]++
    }
  }
  // 平均差（后者 − 前者）与平均绝对差，保留三位
  const r3 = v => Math.round(v * 1000) / 1000
  result.meanDiff = Object.fromEntries(SERIES.map(name => [name, sums[name].n ? r3(sums[name].diff / sums[name].n) : null]))
  result.meanAbsDiff = Object.fromEntries(SERIES.map(name => [name, sums[name].n ? r3(sums[name].abs / sums[name].n) : null]))
  return result
}

/**
 * 按段拼接：segments 依次为 { id, rows: Map }，新的在后、同一天后者覆盖；返回按日期排序的行与每段实际采用的日期范围。
 */
export function mergeSegments(segments) {
  const owner = new Map()
  const merged = new Map()
  for (const segment of segments) for (const [date, row] of segment.rows) { merged.set(date, row); owner.set(date, segment.id) }
  const rows = [...merged.values()].sort((a, b) => a[0].localeCompare(b[0]))
  const ranges = []
  for (const row of rows) {
    const id = owner.get(row[0])
    const last = ranges.at(-1)
    if (last && last.source === id) { last.to = row[0]; last.rows++ } else ranges.push({ source: id, from: row[0], to: row[0], rows: 1 })
  }
  return { rows, ranges }
}

/** 起止范围内缺总量比的 NYSE 交易日 */
export function missingTradingDays(rows, from, to) {
  const have = new Set(rows.filter(r => r[1] != null).map(r => r[0]))
  return nyseTradingDays(from, to).filter(d => !have.has(d))
}

/**
 * 逐日追加：把新取到的日页面行并入现有行（同一天新行覆盖），更新缺失登记。
 * empty：这次取到「当天没有数据」的交易日（登记为缺失）；pending：最近一个交易日当晚还没发布，不算缺失。
 */
export function appendRows(existing, fresh, { missing = [], empty = [], pending = [] } = {}) {
  const byDate = new Map(existing.map(r => [r[0], r]))
  for (const row of fresh) byDate.set(row[0], row)
  const rows = [...byDate.values()].sort((a, b) => a[0].localeCompare(b[0]))
  // 缺失按总量比算（2003-10-20 那种只有指数比的行仍算缺）
  const have = new Set(rows.filter(r => r[1] != null).map(r => r[0]))
  const pendingSet = new Set(pending)
  // 旧登记里补到数据的删掉；这次取到「当天没有数据」的交易日加上
  const next = new Set(missing.filter(d => !have.has(d)))
  for (const d of empty) if (!have.has(d) && !pendingSet.has(d)) next.add(d)
  for (const d of pendingSet) next.delete(d)
  return { rows, missing: [...next].sort() }
}

/** 每列（日期以外）有值的行数，以及每个系列的首末日期 */
export function coverage(rows) {
  const out = {}
  for (const [k, name] of SERIES.entries()) {
    const dated = rows.filter(r => r[1 + k] != null)
    const withVolume = dated.filter(r => r[4 + 2 * k] != null)
    out[name] = { rows: dated.length, from: dated[0]?.[0] ?? null, to: dated.at(-1)?.[0] ?? null, volumeFrom: withVolume[0]?.[0] ?? null, volumeRows: withVolume.length }
  }
  return out
}

/** 一段日期内各系列比率的中位数（衔接处的口径对照） */
export function medianRatios(rows) {
  const med = values => {
    const s = values.filter(v => v != null).sort((a, b) => a - b)
    if (!s.length) return null
    return round2(s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2)
  }
  return Object.fromEntries(SERIES.map((name, k) => [name, med(rows.map(r => r[1 + k] ?? null))]))
}

/** 逐行一行的紧凑排版：外壳与说明照常 JSON，rows 每行一条，便于逐日追加时 diff 只多一行 */
export function serializeDailyFile(envelope) {
  const { rows, ...rest } = envelope
  const head = JSON.stringify({ ...rest, rows: '__ROWS__' })
  const body = (rows ?? []).map(r => JSON.stringify(r)).join(',\n')
  return `${head.replace('"__ROWS__"', `[\n${body}\n]`)}\n`
}
