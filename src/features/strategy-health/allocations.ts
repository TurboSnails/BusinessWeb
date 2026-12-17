// 策略健康度：多资产与三地前推账本读成月度配对净值。
// 只复利已冻结的 months[].net 月净收益，不用 readings、信号或目标权重冒充收益，缺什么就明确报错。
import type { Forward } from './forward'

type Obj = Record<string, unknown>
type Mode = Forward['mode']

type MonthlySpec = {
  ledger: string
  since: string
  startReading: string
  line: string
  bench: string
  basis: string
  benchmark: string
  note: string
}

const COST = 0.0005
const GROSS_TOL = 5e-6
const MONTH_RE = /^(\d{4})-(\d{2})$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const METHOD =
  '横轴日期是日历月末，起点是上一期月末，策略与基准净值同记为 1，不计收益。' +
  '之后每点是该月已结束且已结算的冻结月净收益逐月复利，不含信号读数与目标权重。' +
  '策略已扣套间成本 0.05% 乘换手，前推首月不扣。'

const MONTHLY: Record<string, MonthlySpec> = {
  refill: {
    ledger: 'L-086',
    since: '2026-12',
    startReading: '2026-11',
    line: 'R2',
    bench: 'B',
    basis: 'L-086 谷底回补加管理期货补位（R2）',
    benchmark: '现行 v2.2 档位（B）',
    note:
      METHOD +
      '对照是预注册的现行 v2.2 组合，股票按档位比例、其余放现金、不借钱。' +
      '回补段内的 R2 对 E1 财富比，以及管理期货补位的 E1 对 B 判定，由原账本汇总给出，这里不重复。' +
      '回补不触发时 R2 与 E1 相同。历史数据只作参考，前推样本很短，不能当成结论。',
  },
  turbMf: {
    ledger: 'L-138',
    since: '2027-01',
    startReading: '2026-12',
    line: 'X4',
    bench: 'B',
    basis: 'L-138 金融湍流减半股票并放管理期货（X4）',
    benchmark: '现行 v2.2 档位（B）',
    note:
      METHOD +
      '对照是预注册的现行 v2.2 组合，股票按档位比例、其余放现金。' +
      '判定看回撤、年化与同平均仓位的缩小对照，满 36 个月才第一次判定，这里只显示净值路径。' +
      '期内很少湍流时 X4 与现行几乎相同，前推样本很短，不能当成结论。',
  },
  l077k2: {
    ledger: 'L-141',
    since: '2027-01',
    startReading: '2026-12',
    line: 'K2',
    bench: 'H',
    basis: 'L-141 板块 12-1 动量前三名加管理期货（K2）',
    benchmark: '持有 SPY（H）',
    note:
      METHOD +
      '对照是预注册的主对照持有 SPY，不扣套间成本。次对照现行 v2.2 与 K1 只在原账本报告。' +
      '判定看年化多出的百分点是否大于回撤多出的百分点，满 36 个月才第一次判定，这里只显示净值路径。' +
      '前推样本很短，不能当成结论。',
  },
}

const THREE = {
  ledger: 'L-117',
  since: '2026-12',
  basis: 'L-117 A 股港股四票定仓位的三地组合',
  benchmark: '固定 43/36/21 三地组合',
  note:
    '账本只冻结每月目标权重与四票读数，不含任何收益。' +
    '原规则的损益要用人民币全收益、年费、现金利率与调仓成本统一计算，权重和票数都不是收益，所以这里不出净值。',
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

function isMonth(x: unknown): x is string {
  if (typeof x !== 'string') return false
  const m = MONTH_RE.exec(x)
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12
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
  const index = y * 12 + (mo - 1) + k
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** 日历月末，如 2026-12 → 2026-12-31。 */
function monthEnd(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return `${m}-${String(last).padStart(2, '0')}`
}

function result(
  mode: Mode,
  base: { basis: string; benchmark: string; note: string },
  points: Forward['points'] = [],
  error?: string,
): Forward {
  const out: Forward = { points, cadence: 'monthly', mode, ...base }
  if (error) out.error = error
  if (mode === 'waiting') out.waiting = true
  return out
}

/** 账本级别的固定身份与时间检查，返回错误文字。 */
function headerError(data: Obj, ledger: string, since: string, today: string): string | null {
  const got = str(data.ledger)
  if (got == null) return '缺身份字段 ledger'
  if (got !== ledger) return `身份不符：期望 ${ledger}，实际 ${got}`
  const gotSince = str(data.since)
  if (gotSince == null) return '缺前推起点 since'
  if (gotSince !== since) return `前推起点错期：期望 ${since}，实际 ${gotSince}`
  const asOf = str(data.asOf)
  if (asOf != null && (!isDate(asOf) || asOf > today)) return `asOf 非法或为未来：${asOf}`
  const gen = str(data.generatedAt)
  if (gen != null && gen.slice(0, 10) > today) return `generatedAt 为未来：${gen}`
  return null
}

function grossOf(weights: Obj, sleeve: Obj): number | null {
  let sum = 0, total = 0
  for (const [k, w] of Object.entries(weights)) {
    const wn = num(w)
    if (wn == null || wn < 0 || wn > 1) return null
    total += wn
    if (wn === 0) continue
    const r = num(sleeve[k])
    if (r == null || r <= -1) return null
    sum += wn * r
  }
  return Math.abs(total - 1) <= 1e-6 ? sum : null
}

function monthlyForward(spec: MonthlySpec, raw: unknown, today: string): Forward {
  const base = { basis: spec.basis, benchmark: spec.benchmark, note: spec.note }
  const bad = (error: string): Forward => result('invalid', base, [], error)

  const data = obj(raw)
  if (!data) return bad('账本不是对象')
  const head = headerError(data, spec.ledger, spec.since, today)
  if (head) return bad(head)
  const start = str(data.startReading)
  if (start == null) return bad('缺起点读数月 startReading')
  if (start !== spec.startReading) return bad(`起点读数月错期：期望 ${spec.startReading}，实际 ${start}`)
  if (!Array.isArray(data.months)) return bad('缺 months 数组')
  if (!Array.isArray(data.readings)) return bad('缺 readings 数组')
  const summary = obj(data.summary)
  if (!summary) return bad('缺 summary')
  const rows = data.months
  if (num(summary.months) !== rows.length) {
    return bad(`summary.months ${String(summary.months)} 与 months 行数 ${rows.length} 不一致，疑似缺行`)
  }
  if (!rows.length) return result('waiting', base, [], '尚无已结算的前推收益月，等待首个样本')

  const points: Forward['points'] = [{ date: monthEnd(spec.startReading), nav: 1, benchmark: 1 }]
  let nav = 1
  let bench = 1
  for (let i = 0; i < rows.length; i++) {
    const row = obj(rows[i])
    const want = addMonth(spec.since, i)
    if (!row) return bad(`第 ${i + 1} 个收益月不是对象`)
    const t = row.t
    if (!isMonth(t)) return bad(`收益月非法：${String(t)}`)
    if (t !== want) return bad(`收益月缺行或错序：期望 ${want}，实际 ${t}`)
    const end = monthEnd(t)
    if (end >= today) return bad(`含未结束或未来的月份：${t}`)
    if (row.from !== addMonth(t, -1)) return bad(`${t} 的读数月应为 ${addMonth(t, -1)}，实际 ${String(row.from)}`)

    const days = Array.isArray(row.days) ? row.days : []
    if (days.length !== 2 || !isDate(days[0]) || !isDate(days[1])) return bad(`${t} 缺成交日区间`)
    if (days[0].slice(0, 7) !== addMonth(t, -1) || days[1].slice(0, 7) !== t || days[0] >= days[1]) {
      return bad(`${t} 的成交日区间与月份不符：${days[0]} 至 ${days[1]}`)
    }

    const net = obj(row.net)
    const weights = obj(row.weights)
    const sleeve = obj(row.sleeve)
    const turnover = obj(row.turnover)
    if (!net || !weights || !sleeve || !turnover) return bad(`${t} 缺 net、weights、sleeve 或 turnover`)
    const rs = num(net[spec.line])
    const rb = num(net[spec.bench])
    if (rs == null || rb == null) return bad(`${t} 缺策略 ${spec.line} 或基准 ${spec.bench} 月收益`)
    if (!(rs > -1) || !(rb > -1)) return bad(`${t} 月收益不大于 -100%`)

    // 与生成器同一公式回算：毛收益 = 权重 乘 各腿月收益，净收益 = 毛收益 减 0.05% 乘换手
    const wLine = obj(weights[spec.line])
    const to = num(turnover[spec.line])
    if (!wLine || to == null || to < 0 || to > 2) return bad(`${t} 缺 ${spec.line} 的权重或换手`)
    const gross = grossOf(wLine, sleeve)
    if (gross == null) return bad(`${t} 的 ${spec.line} 权重或腿收益缺数`)
    if (Math.abs(gross - COST * to - rs) > GROSS_TOL) return bad(`${t} 的 ${spec.line} 净收益与权重、腿收益、换手不能互相核对`)
    if (i === 0 && to !== 0) return bad(`${t} 是前推首月，换手应为 0`)
    const wBench = obj(weights[spec.bench])
    if (wBench) {
      const tb = num(turnover[spec.bench])
      const gb = grossOf(wBench, sleeve)
      if (tb == null || tb < 0 || tb > 2 || (i === 0 && tb !== 0) || gb == null) return bad(`${t} 的基准 ${spec.bench} 权重、腿收益或换手缺数`)
      if (Math.abs(gb - COST * tb - rb) > GROSS_TOL) return bad(`${t} 的基准 ${spec.bench} 净收益不能互相核对`)
    } else {
      const eq = num(sleeve.eq)
      if (spec.bench !== 'H' || eq == null || Math.abs(eq - rb) > 1e-9) return bad(`${t} 的基准 ${spec.bench} 与持有 SPY 月收益不符`)
    }

    nav *= 1 + rs
    bench *= 1 + rb
    points.push({ date: end, nav, benchmark: bench })
  }
  return result('ready', base, points)
}

/** L-117 只冻结权重，不含收益。结构正确时给 restricted，结构坏时给 invalid。 */
function threeMarketForward(raw: unknown, today: string): Forward {
  const base = { basis: THREE.basis, benchmark: THREE.benchmark, note: THREE.note }
  const bad = (error: string): Forward => result('invalid', base, [], error)
  const data = obj(raw)
  if (!data) return bad('账本不是对象')
  const head = headerError(data, THREE.ledger, THREE.since, today)
  if (head) return bad(head)
  for (const key of ['rows', 'returns', 'missing'] as const) {
    if (!Array.isArray(data[key])) return bad(`缺 ${key} 数组`)
  }
  for (const r of data.rows as unknown[]) {
    const row = obj(r)
    if (!row || !isMonth(row.month)) return bad('rows 含非法月份')
    if (monthEnd(row.month) >= today) return bad(`rows 含未结束或未来的月份：${row.month}`)
  }
  for (const r of data.returns as unknown[]) {
    const row = obj(r)
    if (!row || !isMonth(row.month)) return bad('returns 含非法月份')
    if (!obj(row.weights)) return bad(`returns ${row.month} 缺目标权重`)
    if (row.month > today.slice(0, 7)) return bad(`returns 含未来月份：${row.month}`)
  }
  const frozen = (data.rows as unknown[]).length
  return result(
    'restricted',
    base,
    [],
    `L-117 账本只冻结目标权重，已冻结 ${frozen} 个信号月，没有收益字段。原规则的人民币全收益损益不能从本账本还原，不拿权重冒充收益`,
  )
}

export function allocations(key: string, raw: unknown, today: string): Forward {
  const empty = { basis: '未识别的多资产与三地来源', benchmark: '无', note: '来源或日期参数非法，未读取任何账本。' }
  if (!isDate(today)) return result('invalid', empty, [], `今天日期非法：${String(today)}`)
  if (key === 'threeMarket') return threeMarketForward(raw, today)
  const spec = Object.hasOwn(MONTHLY, key) ? MONTHLY[key] : undefined
  if (!spec) return result('invalid', empty, [], `未知来源：${key}`)
  return monthlyForward(spec, raw, today)
}
