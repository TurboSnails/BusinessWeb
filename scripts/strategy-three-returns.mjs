// L-117 三地分仓位：给冻结的目标权重补齐人民币全收益配对净值（候选 vs 固定 43/36/21）。
// 口径严格取自 docs/research/three-market-sizing-2026-12-01/SPEC.md §2 与 L-106 engine。
// 只读 public/data/three-market-votes.json 的 returns[]（目标权重），不改它；只追加写 data-raw/strategy-health/three.json。
// 没有已冻结且已结束的待补月份时不取任何数据（目前首个收益月 2027-01 尚未冻结）。
import './lib/fred-user-agent.mjs'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { yahooBarDate } from './lib/yahoo-bar-date.mjs'
import { parseCsindex } from './lib/lv-timing-forward.mjs'

export const LEDGER = 'L-117'
export const FIXED = { us: 0.43, a: 0.36, h: 0.21, cash: 0 }
export const FEES = { us: 0.01, a: 0.002, h: 0.006 }
export const KAPPA = 0.0015
const KEYS = ['us', 'a', 'h', 'cash']
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const round = (x, n = 12) => +x.toFixed(n)

export const addMonth = (m, k) => {
  const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + k
  return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`
}
export const monthEnd = m => `${m}-${String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate()).padStart(2, '0')}`
/** 不晚于月末的最后一个工作日（不识别假日，假日只会让「已结算」判断更晚，不会更早）。 */
function lastWeekday(m) {
  const d = new Date(`${monthEnd(m)}T00:00:00Z`)
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

// ---------- 解析（纯函数，不取数）----------
/** FRED fredgraph.csv：第一列日期、第二列值；"." 为缺值，丢弃。 */
export function parseFred(csv, id) {
  const lines = String(csv).trim().split(/\r?\n/)
  const head = lines.shift()?.split(',') ?? []
  if (head.length !== 2 || head[1].trim() !== id) throw new Error(`FRED ${id}：表头不符 ${head}`)
  const out = new Map()
  for (const line of lines) {
    const [d, v] = line.split(',')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`FRED ${id}：日期非法 ${d}`)
    if (v === '.' || v === '' || v === undefined) continue
    const x = Number(v)
    if (!Number.isFinite(x) || x <= 0 && id !== 'IR3TIB01CNM156N') throw new Error(`FRED ${id}：数值非法 ${d} ${v}`)
    out.set(d, x)
  }
  return out
}
/** Yahoo v8 chart → { close:Map, div:Map }。close 不复权（quote.close），不用 adjclose。 */
export function parseYahoo(body, symbol) {
  const r = body?.chart?.result?.[0]
  if (r?.meta?.symbol !== symbol || !Array.isArray(r.timestamp)) throw new Error(`${symbol}：Yahoo 返回的品种不符`)
  const q = r.indicators?.quote?.[0]?.close
  if (!Array.isArray(q) || q.length !== r.timestamp.length) throw new Error(`${symbol}：缺日线收盘`)
  const close = new Map()
  r.timestamp.forEach((t, i) => {
    if (q[i] == null) return
    if (!(q[i] > 0)) throw new Error(`${symbol}：收盘非法`)
    close.set(yahooBarDate(t, r.meta), q[i])
  })
  const div = new Map()
  for (const e of Object.values(r.events?.dividends ?? {})) {
    if (!(e?.amount > 0)) throw new Error(`${symbol}：分红非法`)
    const d = yahooBarDate(e.date, r.meta)
    div.set(d, (div.get(d) ?? 0) + e.amount)
  }
  return { close, div }
}
export const parseH00300 = (body, from) => parseCsindex(body, 'H00300', from)

// ---------- 月末取值 ----------
/** 月 m 最后一个有值日的值；月内最后一个工作日之前没有数据、也没有更晚观测则视为未结算，返回 null。 */
export function monthEndValue(series, m) {
  let day = null
  let later = false
  for (const d of series.keys()) {
    if (d.slice(0, 7) === m) { if (day === null || d > day) day = d } else if (d.slice(0, 7) > m) later = true
  }
  // 下月已有数据也不能使孤立的月初点成为有效的月末价。兼顾长假休市。
  if (day === null || Date.parse(monthEnd(m)) - Date.parse(day) > 10 * 86400000) return null
  if (!later && day < lastWeekday(m)) return null
  return { day, value: series.get(day) }
}

/** 收益月 t 的全部原始输入；任何一项缺失或未结算返回 null（不虚构、不替代、不沿用旧值）。 */
export function monthInputs(data, t) {
  const p = addMonth(t, -1)
  const lv = series => {
    const a = monthEndValue(series, p), b = monthEndValue(series, t)
    return a && b ? [a.value, b.value] : null
  }
  const sp = lv(data.sp), usd = lv(data.usd), hkd = lv(data.hkd)
  const h300 = lv(data.h300), hsi = lv(data.hsi)
  const c0 = monthEndValue(data.px2800, p)
  const ir = data.ir.get(`${p}-01`)
  if (!sp || !usd || !hkd || !h300 || !hsi || !c0 || !monthEndValue(data.px2800, t) || ir === undefined) return null
  let div = 0
  for (const [d, v] of data.div2800) if (d.slice(0, 7) === t) div += v
  return { sp, usd, hkd, h300, hsi, c2800: c0.value, div: round(div, 8), ir }
}

/** SPEC §2 四个资产月收益。 */
export function assetReturns(i) {
  const z = (i.usd[1] / i.hkd[1]) / (i.usd[0] / i.hkd[0])
  return {
    us: (i.sp[1] * i.usd[1]) / (i.sp[0] * i.usd[0]) - 1 - FEES.us / 12,
    a: i.h300[1] / i.h300[0] - 1 - FEES.a / 12,
    h: (i.hsi[1] / i.hsi[0] + i.div / i.c2800) * z - 1 - FEES.h / 12,
    cash: i.ir / 1200,
  }
}

/** L-106 engine：月初目标权重，月内漂移，调仓成本 κ×Σ非现金|目标−漂移|，首月不计。 */
export function engine(items, kappa = KAPPA) {
  const out = []
  let drift = null
  for (const { w, r } of items) {
    const g = KEYS.reduce((s, k) => s + w[k] * r[k], 0)
    const cost = drift ? kappa * ['us', 'a', 'h'].reduce((s, k) => s + Math.abs(w[k] - drift[k]), 0) : 0
    out.push(g - cost)
    drift = Object.fromEntries(KEYS.map(k => [k, w[k] * (1 + r[k]) / (1 + g)]))
  }
  return out
}

export function checkWeights(w, t) {
  if (!w || KEYS.some(k => !Number.isFinite(w[k]) || w[k] < -1e-9)) throw new Error(`${t} 权重缺项或为负`)
  if (Math.abs(KEYS.reduce((s, k) => s + w[k], 0) - 1) > 1e-6) throw new Error(`${t} 权重和不为 1`)
  if (Math.abs(w.us - FIXED.us) > 1e-9 || w.a > FIXED.a + 1e-9 || w.h > FIXED.h + 1e-9) throw new Error(`${t} 权重超出 43/36/21 的上限`)
}

export function emptyFile(ledger) {
  const first = addMonth(ledger.since, 1)
  return { ledger: LEDGER, since: ledger.since, firstReturn: first, base: addMonth(first, -1), fixed: [43, 36, 21], kappa: KAPPA, fees: FEES, months: [] }
}

/** 待补月份：冻结 returns 里从首个收益月起连续、已结束的月份，且尚未写入。 */
export function pendingMonths(previous, ledger, today) {
  const frozen = new Map((ledger.returns ?? []).map(r => [r.month, r]))
  const out = []
  for (let t = addMonth(previous.base, 1 + previous.months.length); monthEnd(t) < today && frozen.has(t); t = addMonth(t, 1)) out.push(t)
  return out
}

/** 在已有文件上追加；已写入的月份不改，对不上就抛错。拿不到数据的月份停在那里（不跳过）。 */
export function extend(previous, ledger, data, today) {
  if (ledger?.ledger !== LEDGER || !MONTH.test(ledger.since ?? '')) throw new Error('冻结账本身份或起点不符')
  const prev = previous ?? emptyFile(ledger)
  if (prev.ledger !== LEDGER || prev.since !== ledger.since) throw new Error('原档身份或起点不符')
  const months = prev.months.slice()
  prev.months.forEach((m, i) => { if (m.t !== addMonth(prev.base, i + 1)) throw new Error('原档月份缺行或错序') })
  const frozen = new Map((ledger.returns ?? []).map(r => [r.month, r]))
  // 旧月份必须与原冻结账本逐月绑定：权重、信号月、状态任一不同即拒绝（不允许用另一份账本的权重续写）。
  for (const m of prev.months) {
    const f = frozen.get(m.t)
    if (!f) throw new Error(`${m.t} 已写入月份在冻结账本里找不到，疑似账本错配`)
    checkWeights(m.w, m.t)
    if (KEYS.some(k => Math.abs(m.w[k] - f.weights?.[k]) > 1e-9 || !Number.isFinite(f.weights?.[k])) || (m.signal ?? null) !== (f.signalMonth ?? null) || (m.signalStatus ?? null) !== (f.signalStatus ?? null)) {
      throw new Error(`${m.t} 已写入的权重或信号与冻结账本不符，疑似账本错配`)
    }
    const again = assetReturns(m.in)
    if (KEYS.some(k => Math.abs(m.r[k] - again[k]) > 1e-9)) throw new Error(`${m.t} 已写入的资产收益与原始点位重算不符`)
  }
  for (const t of pendingMonths({ ...prev, months }, ledger, today)) {
    const inp = monthInputs(data, t)
    if (!inp) break
    const f = frozen.get(t)
    checkWeights(f.weights, t)
    const last = months.at(-1)
    if (last && (last.in.sp[1] !== inp.sp[0] || last.in.h300[1] !== inp.h300[0] || last.in.hsi[1] !== inp.hsi[0] || last.in.usd[1] !== inp.usd[0] || last.in.hkd[1] !== inp.hkd[0])) {
      throw new Error(`${t} 起点与上月终点不符，疑似历史被修订`)
    }
    const r = Object.fromEntries(Object.entries(assetReturns(inp)).map(([k, v]) => [k, round(v)]))
    months.push({ t, signal: f.signalMonth ?? null, signalStatus: f.signalStatus ?? null, w: f.weights, r, in: inp })
  }
  const s = engine(months.map(m => ({ w: m.w, r: m.r })))
  const b = engine(months.map(m => ({ w: FIXED, r: m.r })))
  const done = months.map((m, i) => ({ ...m, net: { s: round(s[i]), b: round(b[i]) } }))
  prev.months.forEach((m, i) => {
    if (Math.abs(m.net.s - done[i].net.s) > 1e-12 || Math.abs(m.net.b - done[i].net.b) > 1e-12) throw new Error(`${m.t} 已写入的净收益与重算不符`)
  })
  return { ...prev, months: done }
}

// ---------- 取数（仅在有待补月份时调用）----------
const UA = 'Mozilla/5.0 (compatible; BusinessWeb-three-returns/1.0)'
async function get(url, headers = {}) {
  let last
  for (let n = 0; n < 3; n++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return res
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 2000 * (n + 1))) }
  }
  throw last
}
export async function fetchAll(from, today) {
  const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000) - 7 * 86400
  const p2 = Math.floor(Date.parse(`${today}T00:00:00Z`) / 1000) + 86400
  const yahoo = async s => parseYahoo(await (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=${p1}&period2=${p2}&interval=1d&events=div`)).json(), s)
  const fred = async id => parseFred(await (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`)).text(), id)
  const ymd = from.replaceAll('-', '')
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10)
  const csi = await (await get(`https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=H00300&startDate=${ymd}&endDate=${tomorrow.replaceAll('-', '')}`, { referer: 'https://www.csindex.com.cn/' })).json()
  return {
    sp: (await yahoo('^SP500TR')).close,
    hsi: (await yahoo('^HSI')).close,
    ...(await (async () => { const y = await yahoo('2800.HK'); return { px2800: y.close, div2800: y.div } })()),
    usd: await fred('DEXCHUS'), hkd: await fred('DEXHKUS'), ir: await fred('IR3TIB01CNM156N'),
    h300: parseH00300(csi, from),
  }
}

const LEDGER_FILE = new URL('../public/data/three-market-votes.json', import.meta.url)
const OUT = new URL('../data-raw/strategy-health/three.json', import.meta.url)
const beijing = (now = new Date()) => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const today = beijing()
  const ledger = JSON.parse(readFileSync(LEDGER_FILE, 'utf8'))
  const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  const base = previous ?? emptyFile(ledger)
  const todo = pendingMonths(base, ledger, today)
  if (!todo.length) {
    console.log('没有已冻结且已结束的待补收益月，不取数')
  } else {
    const data = await fetchAll(addMonth(todo[0], -1) + '-01', today)
    const next = extend(previous, ledger, data, today)
    if (next.months.length !== base.months.length) {
      const tmp = new URL('three.tmp', OUT)
      writeFileSync(tmp, JSON.stringify(next, null, 1) + '\n')
      renameSync(tmp, OUT)
    }
    console.log('已补收益月', next.months.length, next.months.at(-1)?.t ?? '无', next.months.length < base.months.length + todo.length ? '（部分月份数据未齐，已停在缺项处）' : '')
  }
}
