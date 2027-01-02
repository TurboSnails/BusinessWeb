import type { Forward } from './forward'

// 中港因子前推（L-038 / L-043 / L-045）与 A 股 ERP 三档（L-057）的读取。
// 两类原始记录都不足以还原配对净值：因子记账只写判定口径的月超额，ERP 只写档位。
// 所以本模块从不输出 ready，只做三件事：校验原件、给出等待条件、给出原记录里可独立核对的描述。

type Obj = Record<string, unknown>
type Mode = Forward['mode']

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function validDate(x: unknown): x is string {
  if (typeof x !== 'string') return false
  const m = DATE_RE.exec(x)
  if (!m) return false
  const d = new Date(0)
  d.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}

const obj = (x: unknown): Obj | null => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const pct = (x: number, digits = 3) => `${(x * 100).toFixed(digits)}%`

function monthAdd(m: string, k: number): string {
  const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + k
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

type Meta = { cadence: Forward['cadence']; basis: string; benchmark: string }

function out(meta: Meta, mode: Mode, note: string, error: string): Forward {
  return { points: [], benchmark: meta.benchmark, note, error, cadence: meta.cadence, basis: meta.basis, mode, ...(mode === 'waiting' ? { waiting: true } : {}) }
}

// ---------------------------------------------------------------- 因子前推

type Frozen = { id: string; metric: string; source: string; params: string; config: string; prereg?: string }
type Spec = {
  market: 'cn' | 'hk'
  prereg: string
  lockboxEnd: string
  meta: Meta
  firstDue: string
  candidates: Record<string, Frozen>
}

// 冻结值取自 PREREG / PREREG-L043 / PREREG-L045-hk 与 factorlab/forward.py，原件哈希与此不符即视为被改动。
const CN: Spec = {
  market: 'cn',
  prereg: '001087bd',
  lockboxEnd: '2026-11-30',
  firstDue: '2026-12',
  meta: {
    cadence: 'monthly',
    basis: 'A 股因子前推：前 20% 对股票池的月超额，K1 K2 市值加权，K3 K4 等权',
    benchmark: '同期入池股票池',
  },
  candidates: {
    cn_sue: { id: 'K1', metric: 'tmu_cap', source: '5e60044b630a', params: '2f0d6888b739', config: 'efc06e526d76' },
    cn_sur: { id: 'K2', metric: 'tmu_cap', source: 'e4013d23f458', params: '8f32cce74a31', config: 'efc06e526d76' },
    turnover_vol_20d: { id: 'K3', metric: 'tmu_ew', source: '864ea3375908', params: 'ba71e90221ca', config: '97643c4fdcb6' },
    cn_multi4: { id: 'K4', metric: 'tmu_ew', source: '005c85c7cbcc', params: '8181f7de3f67', config: 'efc06e526d76', prereg: '24ce2039' },
  },
}
const HK: Spec = {
  market: 'hk',
  prereg: '6dc801f9',
  lockboxEnd: '2026-11-30',
  firstDue: '2026-12',
  meta: {
    cadence: 'monthly',
    basis: '港股因子前推：hk_vqs52 前 20% 对股票池的等权月超额',
    benchmark: '同期入池股票池',
  },
  candidates: {
    hk_vqs52: { id: 'H1', metric: 'tmu_ew', source: '7663e476652b', params: '7a42a11f2fa5', config: '14a984b84f02', prereg: '6dc801f9' },
  },
}

/** 默认净值和候选切换沿用预注册顺序，不另维护一份候选名单。 */
export function factorOrder(key: string) {
  const spec = key === 'factorlab-cn' ? CN : key === 'factorlab-hk' ? HK : null
  return spec && Object.entries(spec.candidates).map(([name, { id, metric }]) => ({ name, id, metric }))
}

const RESTRICTED_FACTOR =
  '原冻结记账只写判定口径的月超额（前 20% 减股票池），没有写前 20% 组合与股票池各自的月收益，无法还原配对净值。不能另设组合或基准，也不能用回测代替'

type Row = { month: string; ret: number; n_periods: number; nw_t: number | null }

/** 校验一个候选的冻结行，返回行列表或错误。 */
function readRows(name: string, rows: unknown, spec: Spec, today: string): { rows: Row[] } | { error: string } {
  if (!Array.isArray(rows)) return { error: `${name} 缺 rows 数组` }
  const read: Row[] = []
  let sum = 0
  for (let i = 0; i < rows.length; i++) {
    const r = obj(rows[i])
    const at = `${name} 第 ${i + 1} 行`
    if (!r) return { error: `${at}不是对象` }
    const month = r.month
    const end = r.period_end
    if (typeof month !== 'string' || !MONTH_RE.test(month)) return { error: `${at}月份非法：${String(month)}` }
    if (!validDate(end)) return { error: `${at}期末日非法：${String(end)}` }
    if (end.slice(0, 7) !== month) return { error: `${at}月份 ${month} 与期末日 ${end} 不在同一月` }
    if (end > today) return { error: `${at}含未来期末日：${end}` }
    if (month >= today.slice(0, 7)) return { error: `${at}月份 ${month} 尚未结束` }
    if (end <= spec.lockboxEnd) return { error: `${at}期末日 ${end} 不晚于锁箱结束 ${spec.lockboxEnd}` }
    if (i === 0 && month !== spec.firstDue) return { error: `${name} 缺行：首月应为 ${spec.firstDue}` }
    if (i > 0 && month !== monthAdd(read[i - 1].month, 1)) {
      return { error: `${name} 缺行：${read[i - 1].month} 之后应为 ${monthAdd(read[i - 1].month, 1)}，实际 ${month}` }
    }
    const ret = num(r.ret)
    if (ret == null) return { error: `${at}缺月超额 ret` }
    if (r.n_periods !== i + 1) return { error: `${at}累计期数应为 ${i + 1}，实际 ${String(r.n_periods)}` }
    sum += ret
    const cum = num(r.cum_mean)
    if (cum == null || Math.abs(cum - sum / (i + 1)) > 1e-9) return { error: `${at}累计均值与逐月超额不符` }
    const t = num(r.nw_t)
    if (r.nw_t !== null && t == null) return { error: `${at}NW t 非法` }
    if (typeof r.withdraw_trigger !== 'boolean') return { error: `${at}缺撤下标记` }
    if (r.withdraw_trigger !== (i + 1 >= 24 && t !== null && t < -1)) return { error: `${at}撤下标记与规则不符` }
    read.push({ month, ret, n_periods: i + 1, nw_t: t })
  }
  return { rows: read }
}

type FactorRead = { name: string; error: string } | {
  name: string; id: string; metric: string; withdrawn: boolean; rows: Row[]
}

function readCandidate(name: string, want: Frozen, raw: unknown, spec: Spec, today: string): FactorRead {
  const fail = (error: string) => ({ name, error })
  const c = obj(raw)
  if (!c) return fail(`缺候选 ${name}`)
  if (c.id !== want.id) return fail(`${name} 编号不符：期望 ${want.id}，实际 ${String(c.id)}`)
  if (c.metric !== want.metric) return fail(`${name} 判定口径不符：期望 ${want.metric}，实际 ${String(c.metric)}`)
  if (c.source_hash !== want.source || c.params_hash !== want.params || c.config_hash !== want.config) {
    return fail(`${name} 源码或参数哈希与冻结值不一致`)
  }
  // 首版 A 股前三个候选共用文件头的提交，追加的四合一与港股必须逐项注明。
  const prereg = want.prereg ? c.prereg : c.prereg ?? spec.prereg
  if (prereg !== (want.prereg ?? spec.prereg)) return fail(`${name} 预注册提交不符：期望 ${want.prereg ?? spec.prereg}，实际 ${String(c.prereg)}`)
  if (typeof c.withdrawn !== 'boolean') return fail(`${name} 缺撤下状态`)
  const res = readRows(name, c.rows, spec, today)
  if ('error' in res) return fail(res.error)
  const rows = res.rows
  const last = (c.rows as Obj[])[rows.length - 1]
  if (c.withdrawn !== (rows.length > 0 && last.withdraw_trigger === true)) return fail(`${name} 撤下状态与末行标记不一致`)
  // 前推程序会保留上次成功的行。错误原文可能含本机路径，不能直接展示。
  if (c.last_error && !(rows.length === 0 && c.last_error === '前推区尚无已完成调仓期')) {
    return fail(`${name} 最近一次记账失败，请核对前推记录`)
  }
  return { name, id: want.id, metric: want.metric, withdrawn: c.withdrawn, rows }
}

/** 监控和净值展示使用同一份冻结清单。整份原件的错误与单一候选的错误分开返回。 */
export function inspectFactorLedger(market: Spec['market'], raw: unknown, today: string):
  { error: string } | { firstDue: string; candidates: FactorRead[] } {
  const spec = market === 'cn' ? CN : HK
  const fail = (error: string) => ({ error })
  const doc = obj(raw)
  if (!doc) return fail('原件不是对象')
  if (doc.market !== spec.market) return fail(`市场不符：期望 ${spec.market}，实际 ${String(doc.market)}`)
  if (doc.prereg !== spec.prereg) return fail(`预注册不符：期望 ${spec.prereg}，实际 ${String(doc.prereg)}`)
  if (doc.lockbox_end !== spec.lockboxEnd) return fail(`锁箱结束日不符：期望 ${spec.lockboxEnd}，实际 ${String(doc.lockbox_end)}`)
  const gen = typeof doc.generated_at === 'string' ? doc.generated_at.slice(0, 10) : ''
  if (!validDate(gen)) return fail('缺合法 generated_at')
  if (gen > today) return fail(`generated_at 晚于今日：${gen}`)
  const cands = obj(doc.candidates)
  if (!cands) return fail('缺 candidates')
  for (const k of Object.keys(cands)) if (!Object.hasOwn(spec.candidates, k)) return fail(`出现未冻结的候选：${k}`)

  const candidates = Object.entries(spec.candidates).map(([name, want]) =>
    readCandidate(name, want, cands[name], spec, today))
  return { firstDue: spec.firstDue, candidates }
}

function readFactor(spec: Spec, raw: unknown, today: string): Forward {
  const { meta } = spec
  const fail = (error: string) => out(meta, 'invalid', RESTRICTED_FACTOR, error)
  const ledger = inspectFactorLedger(spec.market, raw, today)
  if ('error' in ledger) return fail(ledger.error)
  const parts: string[] = []
  let total = 0
  for (const candidate of ledger.candidates) {
    if ('error' in candidate) return fail(candidate.error)
    const { name, id, metric, withdrawn, rows } = candidate
    const last = rows.at(-1)
    if (last) {
      const mean = rows.reduce((s, r) => s + r.ret, 0) / rows.length
      const t = last.nw_t
      const tText = t != null ? t.toFixed(2) : rows.length < 3 ? '暂缺（不足 3 期）' : '暂缺'
      const decision = rows.length < 24 ? '未满 24 期' : t == null ? '无法判定' : withdrawn ? '已触发撤下' : '未触发前推撤下条件'
      parts.push(
        `${id} ${name}（${metric}）已记 ${rows.length} 期，末期 ${last.month} 月末，` +
          `逐月复算累计均值 ${pct(mean)}，记账文件 NW t ${tText}，${decision}`,
      )
    } else {
      parts.push(`${id} ${name} 尚无记账行`)
    }
    total += rows.length
  }

  const rule = `撤下规则是累计满 24 期且累计 NW t 小于 −1，前推只作记录${spec.market === 'cn' ? '。A 股三条方向对、证据不够的规则 2027 年底再判一次' : ''}`
  if (total === 0) {
    const late = today.slice(0, 7) > monthAdd(spec.firstDue, 1)
    return out(
      meta,
      'waiting',
      `锁箱结束于 ${spec.lockboxEnd}，前推只记结束后已完成的调仓期，月份按月末标签记账。${RESTRICTED_FACTOR}。有记账行后也只能给出原记录的描述。${rule}`,
      late
        ? `尚无前推月份记账，已晚于预计首次记账月 ${spec.firstDue}，请核对记账脚本是否已运行`
        : `尚无前推月份：需补齐 ${spec.firstDue} 月末之后首个交易日的行情，才能冻结首期`,
    )
  }
  return out(
    meta,
    'restricted',
    `以下取自原记账文件：${parts.join('，')}。${rule}。月份只含已结束的月份`,
    `${RESTRICTED_FACTOR}。独立可核的只有上述按原行复算的累计均值`,
  )
}

// ---------------------------------------------------------------- ERP 三档（L-057）

const ERP_META: Meta = {
  cadence: 'monthly',
  basis: 'A 股 ERP 三档仓位（60 个月 z：≥ +1 满仓、≤ −1 半仓、其余 75%）',
  benchmark: '同平均仓位恒定持有沪深 300 全收益（H00300）',
}
const ERP_START = '2026-12'
const ZERO = '0'.repeat(64)
const TIERS = [0.5, 0.75, 1]

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

/** 纯同步 SHA-256（UTF-8），校验 L-057 记录的哈希链用。 */
export function sha256(text: string): string {
  const data = new TextEncoder().encode(text)
  const bits = data.length * 8
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6)
  padded.set(data)
  padded[data.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(bits / 2 ** 32))
  view.setUint32(padded.length - 4, bits >>> 0)
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh
  }
  return Array.from(h, x => x.toString(16).padStart(8, '0')).join('')
}

const RESTRICTED_ERP =
  '记录文件只写月末档位与信号，不含沪深 300 全收益日收益。判定用的对照是同平均仓位恒定持有，其均仓要到评估期末才确定，月末净值点会随新增月份回改，不能另设组合或基准，也不能用回测代替'

function readErp(raw: unknown, today: string): Forward {
  const fail = (error: string) => out(ERP_META, 'invalid', RESTRICTED_ERP, error)
  if (typeof raw !== 'string') return fail('原件不是文本')
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean)
  const decide = `判定要等贵档新进入累计 3 次且前推满 60 个月，最早 2031-12 月末，门槛是波动比不高于 0.99 且回撤不深于对照，此前只作展示`

  if (!lines.length) {
    const late = today > '2027-01-15'
    return out(
      ERP_META,
      late ? 'invalid' : 'waiting',
      `首行是 ${ERP_START} 月末交易日收盘后写入的 2026-12 档位，之后每月追加一行。${RESTRICTED_ERP}。有记录后只给档位与新进入次数的描述。${decide}`,
      late
        ? `记录文件仍为空，已晚于首行应写入的 2027-01 上旬，请核对写入任务`
        : `尚无前推记录：首行在 ${ERP_START} 月末交易日收盘后写入`,
    )
  }

  let prevSha = ZERO
  let prevMonth = ''
  let prevTier: number | null = null
  let entries = 0
  let missing = 0
  const count = new Map<number, number>()
  let lastDate = ''
  let lastTier: number | null = null
  for (let i = 0; i < lines.length; i++) {
    const at = `第 ${i + 1} 行`
    let row: Obj | null
    try {
      row = obj(JSON.parse(lines[i]))
    } catch {
      return fail(`${at}不是合法 JSON`)
    }
    if (!row) return fail(`${at}不是对象`)
    if (row.prev_sha256 !== prevSha) return fail(`${at}哈希链断裂`)
    prevSha = sha256(lines[i])
    const date = row.decision_date
    if (!validDate(date)) return fail(`${at}决策日非法：${String(date)}`)
    if (date > today) return fail(`${at}含未来决策日：${date}`)
    const month = date.slice(0, 7)
    if (month < ERP_START) return fail(`${at}决策日 ${date} 早于 ${ERP_START}`)
    if (i > 0 && month !== monthAdd(prevMonth, 1)) return fail(`缺行：${prevMonth} 之后应为 ${monthAdd(prevMonth, 1)}，实际 ${month}`)
    if (i === 0 && month !== ERP_START) return fail(`首行应为 ${ERP_START}，实际 ${month}`)
    if (i === 0) {
      if (!('prev_tier' in row)) return fail('首行缺 prev_tier')
      const p = row.prev_tier
      if (p !== null && !TIERS.includes(p as number)) return fail(`首行 prev_tier 非法：${String(p)}`)
      prevTier = p as number | null
    }
    const tier = row.tier
    if (row.missing === true) {
      if (tier !== null && !TIERS.includes(tier as number)) return fail(`${at}漏写行档位非法`)
      if (tier !== prevTier) return fail(`${at}漏写行档位应沿用上月 ${String(prevTier)}`)
      missing++
    } else {
      if (typeof tier !== 'number' || !TIERS.includes(tier)) return fail(`${at}档位非法：${String(tier)}`)
      if (num(row.z) == null || num(row.erp) == null) return fail(`${at}缺 z 或 erp`)
      if (tier === 0.5 && prevTier !== 0.5) entries++
    }
    if (typeof tier === 'number') count.set(tier, (count.get(tier) ?? 0) + 1)
    prevTier = tier as number | null
    prevMonth = month
    lastDate = date
    lastTier = tier as number | null
  }
  const dist = TIERS.map(t => `${t * 100}% 档 ${count.get(t) ?? 0} 个月`).join('，')
  return out(
    ERP_META,
    'restricted',
    `以下取自原记录并校验过哈希链：已记 ${lines.length} 个月，末行决策日 ${lastDate} 档位 ${lastTier == null ? '无' : lastTier * 100 + '%'}，` +
      `${dist}，漏写 ${missing} 个月，贵档新进入 ${entries} 次。${decide}`,
    `${RESTRICTED_ERP}。独立可核的只有档位序列与新进入次数`,
  )
}

// ---------------------------------------------------------------- 入口

/**
 * 读中港因子前推与 ERP 前推记录。key：factorlab-cn、factorlab-hk、erp。
 * 这三类记录都不能还原配对净值，所以只返回 waiting、restricted 或 invalid，points 恒为空。
 */
export function factors(key: string, raw: unknown, today: string): Forward {
  if (!validDate(today)) {
    return out({ cadence: 'monthly', basis: '', benchmark: '' }, 'invalid', '今日须为合法日历日 YYYY-MM-DD', `今日非法：${String(today)}`)
  }
  switch (key) {
    case 'factorlab-cn':
      return readFactor(CN, raw, today)
    case 'factorlab-hk':
      return readFactor(HK, raw, today)
    case 'erp':
      return readErp(raw, today)
    default:
      return out({ cadence: 'monthly', basis: '', benchmark: '' }, 'invalid', '只支持 factorlab-cn、factorlab-hk、erp', `未知来源：${key}`)
  }
}
