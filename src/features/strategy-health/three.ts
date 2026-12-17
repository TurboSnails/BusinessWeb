// 策略健康度：L-117 三地分仓位的配对净值。
// 读 data-raw/strategy-health/three.json（由 scripts/strategy-three-returns.mjs 只追加写入）：每月存原始月末点位、冻结目标权重与净收益。
// 这里用 SPEC §2 的公式与 L-106 引擎从原始点位完整重算一遍，对不上判 invalid；不碰原账本，不虚构缺月。
import type { Forward } from './forward'
import { empty } from './forward'

type Obj = Record<string, unknown>
type W = { us: number; a: number; h: number; cash: number }

const BASIS = 'L-117 A 股港股四票定仓位的三地组合（人民币全收益）'
const BENCH = '固定 43/36/21 三地组合'
const NOTE =
  '横轴日期是日历月末，起点是首个收益月前一个月月末，候选与固定 43/36/21 同记为 1。' +
  '每点是 SPEC 第 2 节口径的月净收益复利：美股、A 股、港股扣年费，现金用上月中国 3 个月银行间利率，' +
  '调仓成本 0.15% 乘非现金资产的权重变动，首月不计。目标权重取自冻结账本，不回改；缺月不虚构、不沿用旧值。'
const LEDGER = 'L-117'
const SINCE = '2026-12'
const FIRST_RETURN = '2027-01'
const FEES = { us: 0.01, a: 0.002, h: 0.006 }
const KAPPA = 0.0015
const FIXED: W = { us: 0.43, a: 0.36, h: 0.21, cash: 0 }
const KEYS = ['us', 'a', 'h', 'cash'] as const
const RET_TOL = 1e-9
const WAIT_MONTHS = 3
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const obj = (x: unknown): Obj | null => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const pos = (x: unknown): number | null => {
  const n = num(x)
  return n !== null && n > 0 ? n : null
}

function isDate(x: unknown): x is string {
  if (typeof x !== 'string') return false
  const m = DATE_RE.exec(x)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const back = new Date(0)
  back.setUTCFullYear(y, mo - 1, d)
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
}
function addMonth(m: string, k: number): string {
  const [y, mo] = m.split('-').map(Number)
  const i = y * 12 + (mo - 1) + k
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}
function monthEnd(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`
}

const pair = (x: unknown): [number, number] | null => {
  if (!Array.isArray(x) || x.length !== 2) return null
  const a = pos(x[0]), b = pos(x[1])
  return a === null || b === null ? null : [a, b]
}

/** SPEC §2 四个资产月收益，从原始月末点位重算。 */
function assets(i: Obj): W | string {
  const sp = pair(i.sp), usd = pair(i.usd), hkd = pair(i.hkd), h300 = pair(i.h300), hsi = pair(i.hsi)
  const c = pos(i.c2800), div = num(i.div), ir = num(i.ir)
  if (!sp || !usd || !hkd || !h300 || !hsi || c === null || div === null || div < 0 || ir === null) return '原始点位缺项或非法'
  const z = usd[1] / hkd[1] / (usd[0] / hkd[0])
  return {
    us: (sp[1] * usd[1]) / (sp[0] * usd[0]) - 1 - FEES.us / 12,
    a: h300[1] / h300[0] - 1 - FEES.a / 12,
    h: (hsi[1] / hsi[0] + div / c) * z - 1 - FEES.h / 12,
    cash: ir / 1200,
  }
}

function weights(x: unknown): W | null {
  const o = obj(x)
  if (!o) return null
  const w = {} as W
  for (const k of KEYS) {
    const v = num(o[k])
    if (v === null || v < -1e-9) return null
    w[k] = v
  }
  if (Math.abs(KEYS.reduce((s, k) => s + w[k], 0) - 1) > 1e-6) return null
  if (Math.abs(w.us - FIXED.us) > 1e-9 || w.a > FIXED.a + 1e-9 || w.h > FIXED.h + 1e-9) return null
  return w
}

/** L-106 引擎：月初目标权重，月内漂移，成本 κ×Σ非现金|目标−漂移|，首月不计。 */
function engine(items: { w: W; r: W }[]): number[] {
  const out: number[] = []
  let drift: W | null = null
  for (const { w, r } of items) {
    const g = KEYS.reduce((s, k) => s + w[k] * r[k], 0)
    const cost = drift ? KAPPA * (['us', 'a', 'h'] as const).reduce((s, k) => s + Math.abs(w[k] - drift![k]), 0) : 0
    out.push(g - cost)
    drift = { us: 0, a: 0, h: 0, cash: 0 }
    for (const k of KEYS) drift[k] = (w[k] * (1 + r[k])) / (1 + g)
  }
  return out
}

function isFile(x: Obj): string | null {
  if (x.ledger !== LEDGER) return `身份不符：期望 ${LEDGER}，实际 ${String(x.ledger)}`
  if (x.since !== SINCE) return `前推起点错期：期望 ${SINCE}，实际 ${String(x.since)}`
  if (x.firstReturn !== FIRST_RETURN || x.base !== SINCE) return '首个收益月或起点月错期'
  if (!Array.isArray(x.fixed) || x.fixed.join() !== '43,36,21') return '固定配比不是 43/36/21'
  if (x.kappa !== KAPPA) return '调仓成本不是 0.15%'
  const f = obj(x.fees)
  if (!f || f.us !== FEES.us || f.a !== FEES.a || f.h !== FEES.h) return '年费口径不符'
  return null
}

export function three(raw: unknown, today: string): Forward {
  const bad = (error: string) => empty('invalid', BASIS, BENCH, error, NOTE)
  if (!isDate(today)) return bad(`今天日期非法：${String(today)}`)
  const data = obj(raw)
  if (!data) return bad('收益文件不是对象')
  const head = isFile(data)
  if (head) return bad(head)
  if (!Array.isArray(data.months)) return bad('缺 months 数组')
  const rows = data.months
  if (!rows.length) {
    if (monthEnd(addMonth(FIRST_RETURN, WAIT_MONTHS)) < today) {
      return bad(`首个收益月 ${FIRST_RETURN} 已结束超过 ${WAIT_MONTHS} 个月仍无配对收益`)
    }
    return empty('waiting', BASIS, BENCH, '尚无已冻结且已结束的收益月，等待首个样本', NOTE)
  }

  const items: { w: W; r: W }[] = []
  const stored: { s: number; b: number }[] = []
  let prevEnd: Obj | null = null
  for (let i = 0; i < rows.length; i++) {
    const row = obj(rows[i])
    const want = addMonth(FIRST_RETURN, i)
    if (!row) return bad(`第 ${i + 1} 个收益月不是对象`)
    if (typeof row.t !== 'string' || !MONTH_RE.test(row.t)) return bad(`收益月非法：${String(row.t)}`)
    if (row.t !== want) return bad(`收益月缺行或错序：期望 ${want}，实际 ${row.t}`)
    if (monthEnd(row.t) >= today) return bad(`含未结束或未来的月份：${row.t}`)
    const w = weights(row.w)
    if (!w) return bad(`${row.t} 的冻结目标权重缺项、和不为 1 或超出 43/36/21 上限`)
    const inp = obj(row.in)
    if (!inp) return bad(`${row.t} 缺原始点位 in`)
    const r = assets(inp)
    if (typeof r === 'string') return bad(`${row.t} ${r}`)
    const rr = obj(row.r)
    if (!rr) return bad(`${row.t} 缺资产月收益 r`)
    for (const k of KEYS) {
      const v = num(rr[k])
      if (v === null || Math.abs(v - r[k]) > RET_TOL) return bad(`${row.t} 的 ${k} 月收益与原始点位重算不符`)
      if (!(r[k] > -1)) return bad(`${row.t} 的 ${k} 月收益不大于 -100%`)
    }
    if (prevEnd) {
      for (const k of ['sp', 'usd', 'hkd', 'h300', 'hsi'] as const) {
        const a = pair(inp[k]), b = pair(prevEnd[k])
        if (!a || !b || a[0] !== b[1]) return bad(`${row.t} 的 ${k} 起点与上月终点不连续`)
      }
    }
    prevEnd = inp
    const net = obj(row.net)
    const s = net ? num(net.s) : null
    const b = net ? num(net.b) : null
    if (s === null || b === null) return bad(`${row.t} 缺净收益 net`)
    items.push({ w, r })
    stored.push({ s, b })
  }
  const s = engine(items)
  const b = engine(items.map(it => ({ w: FIXED, r: it.r })))
  const points: Forward['points'] = [{ date: monthEnd(SINCE), nav: 1, benchmark: 1 }]
  let nav = 1
  let bench = 1
  for (let i = 0; i < items.length; i++) {
    if (Math.abs(s[i] - stored[i].s) > RET_TOL || Math.abs(b[i] - stored[i].b) > RET_TOL) {
      return bad(`${String((rows[i] as Obj).t)} 的净收益与权重、资产收益、调仓成本不能互相核对`)
    }
    nav *= 1 + s[i]
    bench *= 1 + b[i]
    points.push({ date: monthEnd(addMonth(FIRST_RETURN, i)), nav, benchmark: bench })
  }
  return { points, cadence: 'monthly', mode: 'ready', basis: BASIS, benchmark: BENCH, note: NOTE }
}
