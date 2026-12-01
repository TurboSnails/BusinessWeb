// 美银临界压力信号（CSS）复刻：L-119 研究口径的 Node 实现（只作提示，不进任何评分、档位或综合策略）。
// 逐项对照 docs/research/bofa-css-2026-12-01/run.py（参考实现）与 SPEC.md：
// - 23 个免费日线分项，方向统一为「越大压力越大」；已实现波动在各自交易日上算 21 日对数收益标准差（年化 %）；
// - 以 MSCI ACWI（Yahoo ^892400-USD-STRD）交易日为主轴，缺值沿用最近读数，最多 5 个主轴交易日；
// - 每个分项按截至当天的扩张窗口标准化（至少 504 个有效读数，样本标准差），Δ10 = z_t − z_{t−10}（主轴行）；
// - share = Δ10 > 0.5 的分项数 ÷ 当天有读数的分项数（至少 8 个），share ≥ 40% 为触发，过去 10 个主轴交易日内触发过算「开启」；
// - 对照：OFR 金融压力指数 10 日变化 ÷ 其扩张标准差（至少 504 个），超过 1.5 倍算触发。
// 只用 Node 内置模块：数据工作流不跑 npm ci（见 scripts/no-deps-imports.test.mjs）。
// 本地核对：docs/research/bofa-css-2026-12-01/parity.mjs（与 signals.csv 逐日比对）。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const THRESHOLD = 0.4
export const Z_MIN = 504
export const DELTA = 0.5
export const LOOKBACK = 10
export const ON_WINDOW = 10
export const MIN_COMPONENTS = 8
export const FFILL_LIMIT = 5
export const OFR_K = 1.5
export const AXIS_START = '1988-01-04'
export const TED_END = '2022-01-21'
/** 前推记录起点：此日及以后开始的信号才记入 forward */
export const SINCE = '2026-12-01'
/** 输出里保留的近期读数条数（约一年） */
export const RECENT_DAYS = 260
/** 历史信号列表起点（也是周度长历史 history 的起点） */
export const EPISODES_FROM = '1990-01-01'
export const FORWARD_HORIZONS = [21, 63]

/** Yahoo 品种：键 → 代码（原始文件名 yahoo_<代码去掉 ^ 与 =>.json） */
export const YAHOO = {
  acwi: '^892400-USD-STRD', n225: '^N225', hsi: '^HSI', ftse: '^FTSE', gdaxi: '^GDAXI',
  gold: 'GC=F', copper: 'HG=F', eem: 'EEM', vwehx: 'VWEHX', vfitx: 'VFITX', vix: '^VIX', vix3m: '^VIX3M',
}
/** 用复权收盘（adjclose）的品种 */
export const YAHOO_ADJ = new Set(['eem', 'vwehx', 'vfitx'])
export const FRED = ['DGS10', 'DEXJPUS', 'DEXUSEU', 'DEXUSUK', 'DCOILWTICO', 'BAA10Y', 'AAA10Y', 'TEDRATE', 'DTB3', 'DCPF3M', 'DFF', 'DEXUSAL', 'WRMFNS']
/** CBOE 指数历史：键 → [文件代码, 取值列] */
export const CBOE = { VIX: ['VIX', 'CLOSE'], SKEW: ['SKEW', 'SKEW'] }

export const yahooFileName = symbol => `yahoo_${symbol.replace(/[\^=]/g, '')}.json`

// ---------------------------------------------------------------- 序列小工具（{ d: YYYY-MM-DD[], v: number[] }，日期升序、不重复）

const isWeekend = d => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay()
  return w === 0 || w === 6
}

/** Map(date → value) → 升序序列；丢掉非有限值 */
function fromMap(map) {
  const d = [...map.keys()].filter(k => Number.isFinite(map.get(k))).sort()
  return { d, v: d.map(k => map.get(k)) }
}

const formatters = new Map()
function localParts(ms, timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }))
  }
  const p = Object.fromEntries(formatters.get(timeZone).formatToParts(ms).map(x => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}

/**
 * Yahoo chart v8 响应 → 日收盘序列。与 run.py yahoo() 相同：交易所时区（缺省纽约）取日期，跳过 null 与周末，同日取后者。
 * now 给定时丢掉「交易所当地今天、17 点前」的未收盘 K 线（收盘后跑的工作流不受影响）；核对历史文件时不传。
 */
export function parseYahooChart(body, { adj = false, now = null } = {}) {
  const r = body?.chart?.result?.[0]
  if (!r || !Array.isArray(r.timestamp)) throw new Error('Yahoo 返回结构异常')
  const tz = r.meta?.exchangeTimezoneName || 'America/New_York'
  const values = adj ? r.indicators?.adjclose?.[0]?.adjclose : r.indicators?.quote?.[0]?.close
  if (!Array.isArray(values)) throw new Error(`Yahoo 缺${adj ? '复权' : ''}收盘价`)
  const today = now ? localParts(now.getTime(), tz) : null
  const map = new Map()
  r.timestamp.forEach((t, i) => {
    const v = values[i]
    if (v === null || v === undefined) return
    const { date } = localParts(t * 1000, tz)
    if (isWeekend(date)) return
    if (today && (date > today.date || (date === today.date && today.hour < 17))) return
    map.set(date, Number(v))
  })
  return fromMap(map)
}

/** FRED fredgraph.csv → 序列（跳过空值与 "."） */
export function parseFredCsv(text) {
  const lines = String(text).trim().split(/\r?\n/)
  if (!/^(observation_date|DATE),/.test(lines[0] ?? '')) throw new Error(`FRED 表头异常：${(lines[0] ?? '').slice(0, 60)}`)
  const map = new Map()
  for (const line of lines.slice(1)) {
    const [d, raw] = line.split(',')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || raw === undefined || raw.trim() === '' || raw.trim() === '.') continue
    map.set(d, Number(raw))
  }
  return fromMap(map)
}

/** CBOE 指数历史 CSV（DATE 为 MM/DD/YYYY）→ 序列；col 不存在时取最后一列（与 run.py cboe() 相同） */
export function parseCboeCsv(text, col = 'CLOSE') {
  const lines = String(text).trim().split(/\r?\n/)
  const header = (lines[0] ?? '').split(',').map(h => h.trim())
  if (header[0] !== 'DATE') throw new Error(`CBOE 表头异常：${(lines[0] ?? '').slice(0, 60)}`)
  const idx = header.includes(col) ? header.indexOf(col) : header.length - 1
  const map = new Map()
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0]?.trim() ?? '')
    const raw = cells[idx]?.trim()
    if (!m || !raw) continue
    map.set(`${m[3]}-${m[1]}-${m[2]}`, Number(raw))
  }
  return fromMap(map)
}

/** OFR fsi.csv → 总指数序列（列名 "OFR FSI"） */
export function parseOfrCsv(text) {
  const lines = String(text).trim().split(/\r?\n/)
  const header = (lines[0] ?? '').split(',').map(h => h.trim())
  const idx = header.indexOf('OFR FSI')
  if (header[0] !== 'Date' || idx < 0) throw new Error(`OFR 表头异常：${(lines[0] ?? '').slice(0, 60)}`)
  const map = new Map()
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    const d = cells[0]?.trim()
    const raw = cells[idx]?.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') || !raw) continue
    map.set(d, Number(raw))
  }
  return fromMap(map)
}

/** 两个序列按共同日期运算（pandas 对齐后 dropna） */
function combine(a, b, op) {
  const bm = new Map(b.d.map((d, i) => [d, b.v[i]]))
  const map = new Map()
  a.d.forEach((d, i) => {
    if (!bm.has(d)) return
    map.set(d, op(a.v[i], bm.get(d)))
  })
  return fromMap(map)
}

const filter = (s, keep) => {
  const d = []
  const v = []
  s.d.forEach((x, i) => { if (keep(x, s.v[i])) { d.push(x); v.push(s.v[i]) } })
  return { d, v }
}

/** 样本标准差（ddof = 1），两遍法 */
function sampleStd(arr, from, to) {
  const n = to - from
  let sum = 0
  for (let i = from; i < to; i += 1) sum += arr[i]
  const mean = sum / n
  let ss = 0
  for (let i = from; i < to; i += 1) ss += (arr[i] - mean) ** 2
  return Math.sqrt(ss / (n - 1))
}

/** 滚动样本标准差：窗口 w 行内全为有限值才给值（rolling(w, min_periods=w).std()） */
export function rollingStd(values, w) {
  const out = new Array(values.length).fill(NaN)
  let run = 0
  for (let i = 0; i < values.length; i += 1) {
    run = Number.isFinite(values[i]) ? run + 1 : 0
    if (run >= w) out[i] = sampleStd(values, i - w + 1, i + 1)
  }
  return out
}

const withValues = (s, v) => fromMap(new Map(s.d.map((d, i) => [d, v[i]])))

/** 21 日已实现波动（年化 %），在序列自身交易日上算：log(px).diff().rolling(21).std() * sqrt(252) * 100 */
export function realizedVol(px) {
  const logs = px.v.map(Math.log)
  const r = logs.map((x, i) => (i === 0 ? NaN : x - logs[i - 1]))
  return withValues(px, rollingStd(r, 21).map(s => s * Math.sqrt(252) * 100))
}

const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

// ---------------------------------------------------------------- 23 个分项

/**
 * 分项定义：key 与 run.py 的列名一致（核对用），name 为页面显示名；needs 列出依赖的来源（缺任一来源则该分项缺失）。
 * src：{ yahoo: {键: 序列}, fred: {代码: 序列}, cboe: {代码: 序列} }
 */
export const COMPONENTS = [
  { id: 'R1', key: 'R1 VIX', name: 'VIX', needs: ['cboe:VIX'], build: s => s.cboe.VIX },
  { id: 'R2', key: 'R2 日经已实现波动', name: '日经已实现波动', needs: ['yahoo:n225'], build: s => realizedVol(s.yahoo.n225) },
  { id: 'R3', key: 'R3 恒指已实现波动', name: '恒指已实现波动', needs: ['yahoo:hsi'], build: s => realizedVol(s.yahoo.hsi) },
  { id: 'R4', key: 'R4 富时已实现波动', name: '富时已实现波动', needs: ['yahoo:ftse'], build: s => realizedVol(s.yahoo.ftse) },
  { id: 'R5', key: 'R5 DAX已实现波动', name: 'DAX 已实现波动', needs: ['yahoo:gdaxi'], build: s => realizedVol(s.yahoo.gdaxi) },
  {
    id: 'R6', key: 'R6 美债10年利率波动', name: '美债 10 年利率波动', needs: ['fred:DGS10'],
    build: s => {
      const x = s.fred.DGS10
      const diff = x.v.map((v, i) => (i === 0 ? NaN : (v - x.v[i - 1]) * 100))
      return withValues(x, rollingStd(diff, 21))
    },
  },
  { id: 'R7', key: 'R7 美元日元波动', name: '美元兑日元波动', needs: ['fred:DEXJPUS'], build: s => realizedVol(s.fred.DEXJPUS) },
  { id: 'R8', key: 'R8 欧元美元波动', name: '欧元兑美元波动', needs: ['fred:DEXUSEU'], build: s => realizedVol(s.fred.DEXUSEU) },
  { id: 'R9', key: 'R9 英镑美元波动', name: '英镑兑美元波动', needs: ['fred:DEXUSUK'], build: s => realizedVol(s.fred.DEXUSUK) },
  { id: 'R10', key: 'R10 原油波动', name: '原油波动', needs: ['fred:DCOILWTICO'], build: s => realizedVol(filter(s.fred.DCOILWTICO, (_, v) => v > 0)) },
  { id: 'R11', key: 'R11 黄金波动', name: '黄金波动', needs: ['yahoo:gold'], build: s => realizedVol(s.yahoo.gold) },
  { id: 'R12', key: 'R12 铜波动', name: '铜波动', needs: ['yahoo:copper'], build: s => realizedVol(s.yahoo.copper) },
  { id: 'R13', key: 'R13 新兴市场股票波动', name: '新兴市场股票波动', needs: ['yahoo:eem'], build: s => realizedVol(s.yahoo.eem) },
  { id: 'C1', key: 'C1 Baa-国债', name: 'Baa 与国债利差', needs: ['fred:BAA10Y'], build: s => s.fred.BAA10Y },
  { id: 'C2', key: 'C2 Baa-Aaa', name: 'Baa 与 Aaa 利差', needs: ['fred:BAA10Y', 'fred:AAA10Y'], build: s => combine(s.fred.BAA10Y, s.fred.AAA10Y, (a, b) => a - b) },
  {
    id: 'C3', key: 'C3 高收益债相对回撤', name: '高收益债相对回撤', needs: ['yahoo:vwehx', 'yahoo:vfitx'],
    build: s => {
      const hy = combine(s.yahoo.vwehx, s.yahoo.vfitx, (a, b) => a / b)
      const out = hy.v.map((v, i) => {
        if (i < 251) return NaN
        let max = -Infinity
        for (let j = i - 251; j <= i; j += 1) if (hy.v[j] > max) max = hy.v[j]
        return -(v / max - 1) * 100
      })
      return withValues(hy, out)
    },
  },
  { id: 'F1', key: 'F1 TED利差', name: 'TED 利差', needs: ['fred:TEDRATE'], build: s => filter(s.fred.TEDRATE, d => d <= TED_END) },
  { id: 'F2', key: 'F2 商业票据-国债', name: '商业票据与国债利差', needs: ['fred:DCPF3M', 'fred:DTB3'], build: s => combine(s.fred.DCPF3M, s.fred.DTB3, (a, b) => a - b) },
  { id: 'F3', key: 'F3 联邦基金-国债', name: '联邦基金与国债利差', needs: ['fred:DFF', 'fred:DTB3'], build: s => combine(s.fred.DFF, s.fred.DTB3, (a, b) => a - b) },
  { id: 'S1', key: 'S1 SKEW', name: 'SKEW', needs: ['cboe:SKEW'], build: s => s.cboe.SKEW },
  { id: 'S2', key: 'S2 VIX/VIX3M', name: 'VIX / VIX3M', needs: ['yahoo:vix', 'yahoo:vix3m'], build: s => combine(s.yahoo.vix, s.yahoo.vix3m, (a, b) => a / b) },
  {
    id: 'S3', key: 'S3 澳元日元下跌', name: '澳元兑日元下跌', needs: ['fred:DEXUSAL', 'fred:DEXJPUS'],
    build: s => {
      const a = combine(s.fred.DEXUSAL, s.fred.DEXJPUS, (x, y) => x * y)
      return withValues(a, a.v.map((v, i) => (i < 21 ? NaN : -Math.log(v / a.v[i - 21]) * 100)))
    },
  },
  {
    id: 'W1', key: 'W1 货币基金流入', name: '货币基金流入', needs: ['fred:WRMFNS'],
    build: s => {
      const m = s.fred.WRMFNS
      // 周度规模的 4 周变化率；晚 7 天才算已知
      return fromMap(new Map(m.d.map((d, i) => [addDays(d, 7), i < 4 ? NaN : (m.v[i] / m.v[i - 4] - 1) * 100])))
    },
  },
]

// ---------------------------------------------------------------- 对齐、标准化、计数

/** 对齐到主轴：沿用最近读数，按主轴交易日计陈旧天数，超过 limit 记缺失（run.py align()） */
export function alignToAxis(series, axis, limit = FFILL_LIMIT) {
  const out = new Float64Array(axis.length).fill(NaN)
  let j = -1 // 序列里最后一个日期 ≤ 当前主轴日的下标
  let k = 0 // 主轴里第一个 ≥ 源日期的下标（searchsorted left）
  for (let i = 0; i < axis.length; i += 1) {
    while (j + 1 < series.d.length && series.d[j + 1] <= axis[i]) j += 1
    if (j < 0) continue
    const src = series.d[j]
    while (k < axis.length && axis[k] < src) k += 1
    if (i - k <= limit) out[i] = series.v[j]
  }
  return out
}

/** 扩张窗口 z 分数：均值与样本标准差用截至当天的全部有效读数，满 minObs 个才给值 */
export function expandingZ(col, minObs = Z_MIN) {
  const out = new Float64Array(col.length).fill(NaN)
  let n = 0
  let sum = 0
  let comp = 0
  let mean = 0
  let m2 = 0
  for (let i = 0; i < col.length; i += 1) {
    const x = col[i]
    if (!Number.isFinite(x)) continue
    n += 1
    // 均值：Kahan 求和 ÷ n；方差：Welford
    const y = x - comp
    const t = sum + y
    comp = (t - sum) - y
    sum = t
    const delta = x - mean
    mean += delta / n
    m2 += delta * (x - mean)
    if (n >= minObs) out[i] = (x - sum / n) / Math.sqrt(m2 / (n - 1))
  }
  return out
}

/** 扩张窗口样本标准差（满 minObs 个有效读数） */
export function expandingStd(col, minObs = Z_MIN) {
  const out = new Float64Array(col.length).fill(NaN)
  let n = 0
  let mean = 0
  let m2 = 0
  for (let i = 0; i < col.length; i += 1) {
    const x = col[i]
    if (Number.isFinite(x)) {
      n += 1
      const delta = x - mean
      mean += delta / n
      m2 += delta * (x - mean)
    }
    if (n >= minObs) out[i] = Math.sqrt(m2 / (n - 1))
  }
  return out
}

/** z 矩阵（每列一个分项）→ 每日 share、n、命中位 */
export function shareSeries(zCols, { lookback = LOOKBACK, delta = DELTA, minComponents = MIN_COMPONENTS } = {}) {
  const len = zCols[0]?.length ?? 0
  const share = new Float64Array(len).fill(NaN)
  const n = new Int32Array(len)
  const hit = zCols.map(() => new Uint8Array(len))
  for (let i = lookback; i < len; i += 1) {
    let avail = 0
    let hits = 0
    zCols.forEach((z, k) => {
      const d10 = z[i] - z[i - lookback]
      if (!Number.isFinite(d10)) return
      avail += 1
      if (d10 > delta) { hits += 1; hit[k][i] = 1 }
    })
    n[i] = avail
    if (avail >= minComponents) share[i] = hits / avail
  }
  return { share, n, hit }
}

/** 触发序列 → 开启（过去 window 天内触发过）、开始日下标、区间 [开始, 结束|null]（下标） */
export function episodesOf(trig, window = ON_WINDOW) {
  const on = new Uint8Array(trig.length)
  let last = -Infinity
  for (let i = 0; i < trig.length; i += 1) {
    if (trig[i]) last = i
    on[i] = i - last < window ? 1 : 0
  }
  const eps = []
  let cur = null
  for (let i = 0; i < on.length; i += 1) {
    if (on[i] && cur === null) cur = i
    if (!on[i] && cur !== null) { eps.push([cur, i - 1]); cur = null }
  }
  if (cur !== null) eps.push([cur, null])
  return { on, eps }
}

/** 来源键（yahoo:acwi、fred:DGS10、cboe:VIX、ofr）是否可用 */
const has = (src, key) => {
  const [kind, id] = key.split(':')
  const s = kind === 'ofr' ? src.ofr : src[kind]?.[id]
  return Boolean(s && s.d.length)
}

/**
 * 主计算。src = { yahoo, fred, cboe, ofr }（缺失来源为 null / 不存在）。ACWI 缺失直接抛错。
 * 返回主轴、每日 share / n / 命中、开启、信号区间、OFR 对照读数，以及每个分项的状态。
 */
export function computeStressSignal(src) {
  if (!has(src, 'yahoo:acwi')) throw new Error('缺 MSCI ACWI，无法建立主轴')
  const acwi = filter(src.yahoo.acwi, d => d >= AXIS_START)
  const axis = acwi.d
  const components = COMPONENTS.map(c => {
    const missingSources = c.needs.filter(k => !has(src, k))
    if (missingSources.length) return { ...c, series: null, missingSources }
    return { ...c, series: c.build(src), missingSources: [] }
  })
  const cols = components.map(c => (c.series ? alignToAxis(c.series, axis) : new Float64Array(axis.length).fill(NaN)))
  const z = cols.map(col => expandingZ(col))
  const { share, n, hit } = shareSeries(z)
  const trig = Array.from(share, s => s >= THRESHOLD)
  const { on, eps } = episodesOf(trig)
  let ofr = null
  if (has(src, 'ofr')) {
    const x = alignToAxis(src.ofr, axis)
    const d10 = x.map((v, i) => (i < LOOKBACK ? NaN : v - x[i - LOOKBACK]))
    const sd = expandingStd(d10)
    const ratio = d10.map((v, i) => v / sd[i])
    const ofrTrig = Array.from(d10, (v, i) => v > OFR_K * sd[i])
    ofr = { ratio, ...episodesOf(ofrTrig), trig: ofrTrig }
  }
  return { axis, acwi: acwi.v, components, cols, z, share, n, hit, trig, on, eps, ofr }
}

// ---------------------------------------------------------------- 输出（public/data/stress-signal.json 载荷）

const round = (x, digits) => (Number.isFinite(x) ? Number(x.toFixed(digits)) : null)

/** 主轴下标 i 当天命中的分项名 */
const hitsAt = (res, i) => res.components.filter((_, k) => res.hit[k][i]).map(c => c.name)

/** 前推：信号开始日下标 i，t+1 收盘买入后持有 h 个主轴交易日的 ACWI 收益（未满期为 null） */
export function forwardReturn(acwi, i, h) {
  const e = i + 1
  return e + h < acwi.length ? acwi[e + h] / acwi[e] - 1 : null
}

/**
 * L-121 V2「趋势没坏才买」：开始日所在月的上一个完整月 ACWI 月均价 ≥ 最近 10 个完整月月均价的平均。
 * 不足 10 个完整月返回 null。只作前推并行记录，不改读数。
 */
export function tenMonthTrendOk(axis, acwi, i) {
  const month = axis[i].slice(0, 7)
  const sums = new Map()
  for (let k = 0; k <= i; k++) {
    const m = axis[k].slice(0, 7)
    if (m >= month) break
    const cur = sums.get(m) ?? [0, 0]
    cur[0] += acwi[k]; cur[1] += 1
    sums.set(m, cur)
  }
  const avgs = [...sums.values()].map(([t, c]) => t / c)
  if (avgs.length < 10) return null
  const last10 = avgs.slice(-10)
  return avgs[avgs.length - 1] >= last10.reduce((a, b) => a + b, 0) / 10
}

/**
 * 前推记录：起点（SINCE）及以后开始的信号，按首次看到时写一行并冻结；满 21 / 63 个交易日后补收益，补上后不再改。
 * 本次计算里的某个区间若已有记录（记录的开始日落在「区间开始前 10 个交易日 ～ 区间结束」内）就不重复记。
 */
export function buildForward(previous, res, asOf, since = SINCE) {
  const rows = (Array.isArray(previous) ? previous : []).map(r => ({ ...r }))
  const pos = new Map(res.axis.map((d, i) => [d, i]))
  for (const [s, e] of res.eps) {
    if (res.axis[s] < since) continue
    const lo = res.axis[Math.max(0, s - ON_WINDOW)]
    const hi = res.axis[e ?? res.axis.length - 1]
    if (rows.some(r => r.start >= lo && r.start <= hi)) continue
    rows.push({
      start: res.axis[s],
      seenOn: asOf,
      share: round(res.share[s], 4),
      n: res.n[s],
      hits: hitsAt(res, s),
      entry: res.axis[s + 1] ?? null,
      trendOk: tenMonthTrendOk(res.axis, res.acwi, s),
      r21: null,
      r63: null,
    })
  }
  for (const r of rows) {
    const i = pos.get(r.start)
    if (i === undefined) continue
    if (r.entry === null && res.axis[i + 1]) r.entry = res.axis[i + 1]
    for (const h of FORWARD_HORIZONS) {
      const key = `r${h}`
      if (r[key] === null || r[key] === undefined) r[key] = round(forwardReturn(res.acwi, i, h) ?? NaN, 6)
    }
  }
  return rows.sort((a, b) => a.start.localeCompare(b.start))
}

/** 已冻结内容被改写的地方（行被删、开始日 / 首见日 / 当日读数变了、已补的收益变了） */
export function forwardViolations(previous, next) {
  const out = []
  const byStart = new Map((next ?? []).map(r => [r.start, r]))
  for (const p of previous ?? []) {
    const r = byStart.get(p.start)
    if (!r) { out.push(`forward ${p.start} 被删除`); continue }
    for (const key of ['seenOn', 'share', 'n']) if (JSON.stringify(p[key]) !== JSON.stringify(r[key])) out.push(`forward ${p.start}.${key}`)
    if (JSON.stringify(p.hits) !== JSON.stringify(r.hits)) out.push(`forward ${p.start}.hits`)
    for (const h of FORWARD_HORIZONS) {
      const key = `r${h}`
      if (p[key] !== null && p[key] !== undefined && p[key] !== r[key]) out.push(`forward ${p.start}.${key}`)
    }
    if (p.entry && p.entry !== r.entry) out.push(`forward ${p.start}.entry`)
    if ('trendOk' in p && p.trendOk !== r.trendOk) out.push(`forward ${p.start}.trendOk`)
  }
  return out
}

/** 周一所在日期（UTC），用来把主轴交易日按自然周分组 */
const weekKey = d => {
  const t = Date.parse(`${d}T00:00:00Z`)
  const w = (new Date(t).getUTCDay() + 6) % 7
  return new Date(t - w * 86_400_000).toISOString().slice(0, 10)
}

/**
 * 周度长历史（EPISODES_FROM 起）：[该周最后一个交易日, 该周最高 share, 该周最后 ACWI 收盘, 该周是否开启过]。
 * share 取周内最高值，日线上一闪而过的触发不会被周度抽样漏掉；全周没有读数记 null。
 */
export function weeklyHistory(res, from = EPISODES_FROM) {
  const out = []
  let cur = null
  for (let i = 0; i < res.axis.length; i += 1) {
    const d = res.axis[i]
    if (d < from) continue
    const key = weekKey(d)
    if (!cur || cur.key !== key) {
      if (cur) out.push(cur.row)
      cur = { key, row: [d, null, null, 0] }
    }
    const row = cur.row
    row[0] = d
    const s = res.share[i]
    if (Number.isFinite(s) && (row[1] === null || s > row[1])) row[1] = s
    if (Number.isFinite(res.acwi[i])) row[2] = res.acwi[i]
    if (res.on[i]) row[3] = 1
  }
  if (cur) out.push(cur.row)
  return out.map(([d, s, a, o]) => [d, s === null ? null : round(s, 3), a === null ? null : round(a, 1), o])
}

/**
 * 组装载荷。sources：[{ id, label, ok, last?, error? }]（每个来源本次是否取到）。
 * previous：上一份文件（只取 forward 冻结行）。
 */
export function buildPayload({ res, previous = null, sources = [], generatedAt }) {
  const last = res.axis.length - 1
  const asOf = res.axis[last]
  const dateOf = i => res.axis[i]
  let lastTrig = -1
  for (let i = last; i >= 0; i -= 1) if (res.trig[i]) { lastTrig = i; break }
  const lastEp = lastTrig >= 0 ? res.eps.find(([s, e]) => s <= lastTrig && (e === null || e >= lastTrig)) : null
  const latestHits = hitsAt(res, last)
  const components = res.components.map((c, k) => ({
    id: c.id,
    name: c.name,
    status: c.series === null ? 'failed' : Number.isFinite(res.z[k][last]) && Number.isFinite(res.z[k][last - LOOKBACK]) ? 'ok' : 'missing',
    lastObs: c.series?.d.at(-1) ?? null,
    hit: Boolean(res.hit[k][last]),
  }))
  const ofr = res.ofr
    ? {
      date: asOf,
      ratio: round(res.ofr.ratio[last], 2),
      triggered: Boolean(res.ofr.trig[last]),
      on: Boolean(res.ofr.on[last]),
      k: OFR_K,
    }
    : null
  const recent = []
  for (let i = Math.max(0, last - RECENT_DAYS + 1); i <= last; i += 1) recent.push([dateOf(i), round(res.share[i], 4), res.on[i], round(res.acwi[i], 1)])
  return {
    generatedAt,
    since: SINCE,
    rule: {
      threshold: THRESHOLD, delta: DELTA, lookback: LOOKBACK, onWindow: ON_WINDOW, zMinObs: Z_MIN,
      minComponents: MIN_COMPONENTS, ffillLimit: FFILL_LIMIT, ofrK: OFR_K, components: COMPONENTS.length,
    },
    latest: {
      date: asOf,
      share: round(res.share[last], 4),
      hits: latestHits.length,
      n: res.n[last],
      triggered: Boolean(res.trig[last]),
      on: Boolean(res.on[last]),
      hitNames: latestHits,
      missingNames: components.filter(c => c.status !== 'ok').map(c => c.name),
      acwi: round(res.acwi[last], 2),
    },
    lastTrigger: lastTrig >= 0 ? { date: dateOf(lastTrig), start: lastEp ? dateOf(lastEp[0]) : null, share: round(res.share[lastTrig], 4) } : null,
    ofr,
    recent,
    history: weeklyHistory(res),
    episodes: res.eps.filter(([s]) => dateOf(s) >= EPISODES_FROM).map(([s, e]) => [dateOf(s), e === null ? null : dateOf(e)]),
    forward: buildForward(previous?.forward, res, asOf),
    components,
    sources,
  }
}

// ---------------------------------------------------------------- 本机原始文件（研究下载，data-raw/bofa-css/raw/）

/** 读研究原始文件夹，返回 computeStressSignal 的输入（缺的文件记为缺失来源） */
export function loadRawInputs(dir) {
  const read = name => {
    const p = join(dir, name)
    return existsSync(p) ? readFileSync(p, 'utf8') : null
  }
  const yahoo = {}
  for (const [key, symbol] of Object.entries(YAHOO)) {
    const text = read(yahooFileName(symbol))
    yahoo[key] = text ? parseYahooChart(JSON.parse(text), { adj: YAHOO_ADJ.has(key) }) : null
  }
  const fred = {}
  for (const id of FRED) {
    const text = read(`fred_${id}.csv`)
    fred[id] = text ? parseFredCsv(text) : null
  }
  const cboe = {}
  for (const [id, [file, col]] of Object.entries(CBOE)) {
    const text = read(`cboe_${file.toLowerCase()}_history.csv`)
    cboe[id] = text ? parseCboeCsv(text, col) : null
  }
  const ofrText = read('ofr_fsi.csv')
  return { yahoo, fred, cboe, ofr: ofrText ? parseOfrCsv(ofrText) : null }
}
