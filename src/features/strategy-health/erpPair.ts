import { factors } from './factors'
import type { Forward } from './forward'

// L-057 C1（A 股 ERP 三档）与同仓固定 Bc 的日净值观察配对。
// 规则取自 docs/research/erp-timing-cn-2026-11-28/PREREG.md 第三节「日度净值机制」与第九节，
// 口径澄清取自 CLARIFY-1 第 1、14 条。身份、哈希链与档位校验全部复用 factors('erp')。
// 对照是同平均仓位恒定持有，其均仓按整个观察窗取平均，窗口每延长一天就会重估，所以只作参考。

type Obj = Record<string, unknown>

const FIRST_DECISION = '2026-12-31'
const FIRST_MONTH = '2026-12'
const RF = 0.015 / 252
const FEE = 0.002 / 252
const COST = 0.001
const GRACE = 5 // PREREG 第九节 (b)：月末后 5 个交易日内补写
const OPEN_UTC_MS = (1 * 60 + 30) * 60_000 // 次一交易日 09:30（北京时间）= 01:30 UTC

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const obj = (x: unknown): Obj | null => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null)
function validDate(x: unknown): x is string {
  if (typeof x !== 'string') return false
  const m = DATE_RE.exec(x)
  if (!m) return false
  const d = new Date(0)
  d.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}
function monthAdd(m: string, k: number): string {
  const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + k
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

const BASIS = '沪深 300 ERP 三档仓位'
const METHOD =
  'L-057 C1 观察配对：ERP 60 个月 z 三档（≥ +1 满仓、≤ −1 半仓、其余 75%），月末决策，次一交易日收盘成交，再下一日起生效，' +
  '沪深 300 全收益（H00300）日收益，年费 0.20% 与现金 1.5% 按 252 日摊，换仓成本 0.1% 乘仓位变化记在成交日，首笔建仓不计费'
const BENCH = '同平均仓位恒定持有沪深 300 全收益（H00300，均仓取整个观察窗，会随窗口延长重估）'
const REF = METHOD + '。' +
  '参考观察配对，不作判定。判定要等贵档新进入累计 3 次且前推满 60 个月（最早 2031-12 月末），门槛是波动比不高于 0.99 且回撤不深于对照。' +
  '对照的均仓随观察窗延长而变，所以对照净值的历史点会回改，C1 净值的历史点不会'

function bad(error: string, note = ''): Forward {
  return { points: [], benchmark: BENCH, note: note || REF, error, cadence: 'daily', basis: BASIS, mode: 'invalid', reference: true }
}
function wait(error: string, note = ''): Forward {
  return { points: [], benchmark: BENCH, note: note || REF, error, cadence: 'daily', basis: BASIS, mode: 'waiting', waiting: true, reference: true }
}

type Close = { date: string; px: number }
type Calendar = { closes: Close[]; error?: string }

/** 读 l087.json 的 H00300 收盘。交易日历取收盘、读数、缺读数三处日期并集，收盘必须覆盖这个并集。 */
function readCloses(limitdown: unknown, today: string): Calendar {
  const fail = (error: string): Calendar => ({ closes: [], error })
  const doc = obj(limitdown)
  if (!doc) return fail('跌停原件不是对象')
  if (doc.ledger !== 'L-087') return fail(`收盘来源身份不符：期望 L-087，实际 ${String(doc.ledger)}`)
  const params = obj(doc.params)
  if (!params || params.index !== 'H00300') return fail('收盘来源标的不是 H00300')
  const units = obj(doc.units)
  if (!units || typeof units['closes[][1]'] !== 'string' || !(units['closes[][1]'] as string).includes('H00300')) {
    return fail('收盘列口径不是沪深 300 全收益 H00300')
  }
  if (!validDate(doc.asOf)) return fail('缺合法 asOf')
  if (doc.asOf > today) return fail(`收盘来源 asOf 晚于今日：${doc.asOf}`)
  if (!Array.isArray(doc.closes)) return fail('缺 closes 数组')
  const closes: Close[] = []
  for (let i = 0; i < doc.closes.length; i++) {
    const c = doc.closes[i]
    if (!Array.isArray(c) || c.length < 2) return fail(`收盘第 ${i + 1} 行格式非法`)
    const [date, px] = c as unknown[]
    if (!validDate(date)) return fail(`收盘第 ${i + 1} 行日期非法：${String(date)}`)
    if (date > today) return fail(`含未来收盘日：${date}`)
    if (typeof px !== 'number' || !Number.isFinite(px) || px <= 0) return fail(`${date} 收盘价非法`)
    if (i > 0 && date <= closes[i - 1].date) return fail(`收盘日期未严格升序：${closes[i - 1].date} → ${date}`)
    closes.push({ date, px })
  }
  if (!closes.length) return { closes }
  const have = new Set(closes.map(c => c.date))
  const days = new Set<string>()
  const add = (xs: unknown, label: string): string | null => {
    if (!Array.isArray(xs)) return `缺 ${label}`
    for (const x of xs) {
      const d = Array.isArray(x) ? x[0] : x
      if (!validDate(d)) return `${label} 含非法日期：${String(d)}`
      days.add(d)
    }
    return null
  }
  const e1 = add(doc.readings, 'readings')
  if (e1) return fail(e1)
  const e2 = add(doc.missing, 'missing')
  if (e2) return fail(e2)
  const last = closes[closes.length - 1].date
  for (const d of days) {
    if (d > last) return fail(`收盘落后于读数：${d} 有读数但最新收盘到 ${last}`)
    if (!have.has(d)) return fail(`每日价格缺口：${d} 是交易日但没有 H00300 收盘`)
  }
  for (const c of closes) if (!days.has(c.date)) return fail(`收盘日 ${c.date} 不在交易日历里，无法确认没有缺口`)
  return { closes }
}

type Row = { date: string; tier: number; missing: boolean; prev: unknown }

export function erpPair(raw: unknown, limitdown: unknown, today: string): Forward {
  const base = factors('erp', raw, today)
  if (base.mode === 'waiting' || base.mode === 'invalid') return { ...base, cadence: 'daily', note: REF, reference: true, basis: BASIS, benchmark: BENCH }

  // factors 已校验哈希链、月份连续与档位取值，这里只重读需要的字段
  const lines = (raw as string).split('\n').map(l => l.trim()).filter(Boolean)
  const rows: Row[] = []
  const stamps: { written: unknown; late: unknown }[] = []
  for (const line of lines) {
    const r = JSON.parse(line) as Obj
    rows.push({ date: r.decision_date as string, tier: r.tier as number, missing: r.missing === true, prev: r.prev_tier })
    stamps.push({ written: r.written_at, late: r.late })
  }
  if (rows[0].date !== FIRST_DECISION) return bad(`首个决策日应为 ${FIRST_DECISION}，实际 ${rows[0].date}`)
  for (const r of rows) if (typeof r.tier !== 'number') return bad(`${r.date} 档位缺失，无法确定仓位`)

  const cal = readCloses(limitdown, today)
  if (cal.error) return bad(cal.error)
  const closes = cal.closes
  if (!closes.length) return wait('收盘文件还没有数据')
  const lastIdx = closes.length - 1
  const idxOf = new Map(closes.map((c, i) => [c.date, i]))

  // 每个决策日必须是所在月最后一个交易日；已有收盘覆盖到的决策日要核对披露时点
  const at: number[] = []
  for (let k = 0; k < rows.length; k++) {
    const d = rows[k]
    const i = idxOf.get(d.date)
    if (i === undefined) {
      if (d.date <= closes[lastIdx].date) return bad(`${d.date} 不是交易日，决策日应为月末最后一个交易日`)
      break // 决策日晚于最新收盘，尚未生效
    }
    if (i < lastIdx && closes[i + 1].date.slice(0, 7) === d.date.slice(0, 7)) {
      return bad(`${d.date} 不是当月最后一个交易日（之后还有 ${closes[i + 1].date}）`)
    }
    const s = stamps[k]
    if (s.late === true) return bad(`${d.date} 为补写行（late），按未及时披露拒接，不得用事后才知道的档位还原成交`)
    if (!d.missing) {
      const w = typeof s.written === 'string' ? Date.parse(s.written) : NaN
      if (!Number.isFinite(w)) return bad(`${d.date} 缺合法 written_at，无法确认披露时点`)
      if (i < lastIdx) {
        const due = Date.parse(`${closes[i + 1].date}T00:00:00Z`) + OPEN_UTC_MS
        if (w > due) return bad(`${d.date} 写入时间晚于次一交易日开盘，未及时披露`)
      }
      if (w < Date.parse(`${d.date}T00:00:00Z`)) return bad(`${d.date} 写入时间早于决策日`)
    }
    at.push(i)
  }

  // 已到期却没写的档位不得沿用：宽限内把路径截在决策日，超过宽限拒接
  let limit = lastIdx
  let cut = ''
  const nextMonth = monthAdd(rows[rows.length - 1].date.slice(0, 7), 1)
  if (at.length === rows.length) {
    const inMonth = closes.map((c, i) => [c, i] as const).filter(([c]) => c.date.slice(0, 7) === nextMonth)
    const laterExists = closes.some(c => c.date.slice(0, 7) > nextMonth)
    if (inMonth.length && laterExists) {
      const dIdx = inMonth[inMonth.length - 1][1]
      if (lastIdx - dIdx > GRACE) return bad(`${nextMonth} 的决策行超过 ${GRACE} 个交易日仍未写入，未及时披露`)
      limit = dIdx
      cut = `${nextMonth} 月末决策（${closes[dIdx].date}）尚未写入，路径截到决策日收盘，不沿用旧档位到新生效日。`
    }
  }
  if (rows[0].date.slice(0, 7) !== FIRST_MONTH) return bad('首行月份不符')

  const i0 = at[0]
  if (i0 === undefined) return wait(`首个决策日 ${FIRST_DECISION} 的收盘还没取到`)
  const start = i0 + 2 // 首个承担收益的日子
  if (limit < start) {
    return wait(`首个决策 ${FIRST_DECISION} 已记，要等到次一交易日成交、再下一个交易日收盘才有第一个收益日`)
  }

  // 日仓位与成交日成本
  const w: number[] = []
  const fill: number[] = []
  let k = 0
  for (let j = start; j <= limit; j++) {
    while (k + 1 < at.length && at[k + 1] + 2 <= j) k++
    w.push(rows[k].tier)
    let cost = 0
    for (let m = 1; m < at.length; m++) if (at[m] + 1 === j) cost = COST * Math.abs(rows[m].tier - rows[m - 1].tier)
    fill.push(cost)
  }
  const nDays = w.length
  const wbar = w.reduce((a, b) => a + b, 0) / nDays

  const points = [{ date: closes[i0 + 1].date, nav: 1, benchmark: 1 }]
  let nav = 1
  let bm = 1
  for (let t = 0; t < nDays; t++) {
    const j = start + t
    const r = closes[j].px / closes[j - 1].px - 1
    nav *= 1 + w[t] * r + (1 - w[t]) * RF - w[t] * FEE - fill[t]
    bm *= 1 + wbar * r + (1 - wbar) * RF - wbar * FEE
    points.push({ date: closes[j].date, nav, benchmark: bm })
  }

  const entries = rows.reduce((c, r, i) => c + (!r.missing && r.tier === 0.5 && (i === 0 ? r.prev !== 0.5 : rows[i - 1].tier !== 0.5) ? 1 : 0), 0)
  const missing = rows.filter(r => r.missing).length
  return {
    points,
    benchmark: BENCH,
    note:
      `${REF}。已记 ${rows.length} 个月决策，起点 ${points[0].date} 收盘建仓（不计费），首个收益日 ${points[1].date}，` +
      `现在对照均仓 ${(wbar * 100).toFixed(2)}%，漏写 ${missing} 个月，贵档新进入 ${entries} 次。${cut}` +
      `收盘取自 L-087 文件，只用到 ${points[points.length - 1].date}`,
    cadence: 'daily',
    basis: BASIS,
    mode: 'ready',
    reference: true,
  }
}
