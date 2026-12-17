/** 精确时间加权收益（True TWR）：按外部资金变动前估值分段，几何链接。 */

export type TwrFlow = {
  id: string
  date: string
  /** 投入为正、出金为负（人民币分）。 */
  amount: bigint
  /** 本笔变动前账户总资产；首笔／零本金再投可为 0 或 null。 */
  before: bigint | null
}

export type TwrSegment = {
  from: string
  to: string
  start: bigint
  end: bigint
  rate: number
}

export type TwrResult = {
  rate: number | null
  reason: string
  segments: TwrSegment[]
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
/** 引擎金额上限同量级；超过 Number 安全整数则拒绝换算。 */
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

const validDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const fail = (reason: string): TwrResult => ({ rate: null, reason, segments: [] })

/** start>0 → end/start−1；亏光为 −1。越界或不安全返回 null。 */
const segmentRate = (start: bigint, end: bigint): number | null => {
  if (start <= 0n || end < 0n) return null
  if (start > MAX_SAFE || end > MAX_SAFE) return null
  if (end === 0n) return -1
  // (end-start)/start 比 end/start−1 更少浮点噪声（如 110/100−1）
  const r = Number(end - start) / Number(start)
  return Number.isFinite(r) ? r : null
}

/**
 * 精确时间加权收益率。
 * 每段：上笔变动后总资产 → 本笔变动前 before（或期末 ending），几何链接 ∏(1+r)−1。
 */
export function twr(
  flows: readonly TwrFlow[],
  asOf: string,
  ending: bigint | null,
): TwrResult {
  if (!validDate(asOf)) return fail('估值日无效')
  if (ending === null) return fail('缺期末估值')
  if (typeof ending !== 'bigint' || ending < 0n) return fail('期末估值无效')
  if (ending > MAX_SAFE) return fail('期末估值越界')
  if (!Array.isArray(flows)) return fail('现金流无效')

  const segments: TwrSegment[] = []
  let growth = 1
  /** 上一笔外部资金变动后的账户总资产。 */
  let capital = 0n
  let lastDate = ''
  let prevDate = ''
  const seen = new Set<string>()

  const pushSegment = (from: string, to: string, start: bigint, end: bigint): string | null => {
    const rate = segmentRate(start, end)
    if (rate === null) return '分段收益无法计算'
    const next = growth * (1 + rate)
    if (!Number.isFinite(next)) return '数值溢出'
    growth = next
    segments.push({ from, to, start, end, rate })
    return null
  }

  for (let i = 0; i < flows.length; i++) {
    const f = flows[i]
    if (!f || typeof f !== 'object') return fail('现金流无效')
    if (typeof f.id !== 'string' || f.id.length === 0) return fail('现金流 id 无效')
    if (seen.has(f.id)) return fail(`现金流 id 重复：${f.id}`)
    seen.add(f.id)
    if (!validDate(f.date)) return fail(`日期无效：${String(f.date)}`)
    if (f.date > asOf) return fail(`现金流日期 ${f.date} 晚于估值日 ${asOf}`)
    if (prevDate && f.date < prevDate) return fail('现金流日期必须升序')
    prevDate = f.date
    if (typeof f.amount !== 'bigint' || f.amount === 0n) return fail('现金流金额无效')
    if (f.amount > MAX_SAFE || f.amount < -MAX_SAFE) return fail('现金流金额越界')
    if (f.before !== null && typeof f.before !== 'bigint') return fail('现金流前估值无效')
    if (f.before !== null && f.before < 0n) return fail('现金流前估值无效')
    if (f.before !== null && f.before > MAX_SAFE) return fail('现金流前估值越界')

    let before: bigint
    if (capital === 0n) {
      // 零本金：只允许 before 为 0 或 null（视为 0）；正余额无来源则拒绝。
      if (f.before === null || f.before === 0n) {
        before = 0n
      } else {
        return fail('零本金期间出现无来源余额')
      }
      if (f.amount < 0n) return fail('零本金不能出金')
    } else {
      if (f.before === null) return fail('未知现金流前估值')
      before = f.before
      const err = pushSegment(lastDate, f.date, capital, before)
      if (err) return fail(err)
    }

    const after = before + f.amount
    if (after < 0n) return fail('出金超过资产')
    if (after > MAX_SAFE) return fail('现金流后资产越界')
    capital = after
    lastDate = f.date
  }

  if (capital > 0n) {
    const err = pushSegment(lastDate || asOf, asOf, capital, ending)
    if (err) return fail(err)
  } else if (ending !== 0n) {
    // 已取空：期末仍有余额 ⇒ 无来源。
    return fail('零本金期间出现无来源余额')
  }

  if (segments.length === 0) {
    // 无分段：无流水且期末为 0，或流水未能形成可测区间。
    if (flows.length === 0 && ending === 0n) return fail('无现金流')
    return fail('无有效收益区间')
  }

  const rate = growth - 1
  if (!Number.isFinite(rate)) return fail('数值溢出')
  return { rate, reason: '', segments }
}
