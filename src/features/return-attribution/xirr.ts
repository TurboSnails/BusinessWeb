/**
 * 不规则现金流年化收益率（XIRR）。投资者视角：投入为负，取出与终值为正。
 * 按 ACT/365 折现，同一天的流水先合并。数值不可靠时返回 null 并给出中文原因。
 *
 * 唯一性（令 x=ln(1+r)，f(x)=Σ aᵢe^{-tᵢx}，Bₖ(x)=Σ_{i≤k} aᵢe^{(tₖ-tᵢ)x} 为第 k 笔后的账户余额）：
 * 1. 合并后的流水只有一次符号变化：由指数和的 Descartes 规则最多一个实根，在展示范围两端异号即二分取根。
 * 2. 多次符号变化：先在宽范围网格上找变号区间。找到 ≥2 个直接判多根；恰 1 个时必须再证明唯一。
 *    定理：若根 x₁ 处 B₀..B_{n-2}（不含末笔）都与首笔 a₀ 同号，则 x₁ 是唯一实根。
 *    证明：设 a₀>0，B₀=a₀。对 x₂>x₁ 归纳得 Bₖ(x₂)>Bₖ(x₁)（因 Bₖ=Bₖ₋₁e^{Δx}+aₖ，且 Bₖ₋₁(x₁)>0），
 *    故 Bₙ₋₁(x₂)>Bₙ₋₁(x₁)=0 推出 f(x₂)≠0。对 x₂<x₁，前一余额为正时乘数和余额均较小，
 *    前一余额非正时乘积也非正，均小于 x₁ 处的正乘积。故从 k=1 起 Bₖ(x₂)<Bₖ(x₁)，同理非根。
 *    不满足该条件（含数值余量不足）就不声称唯一，返回“无法确认唯一解”。
 * 展示范围：年化 -99% ~ +1000%，之外一律视为极端不展示。
 */
export interface XirrFlow { date: string; amount: bigint }
export interface XirrResult { rate: number | null; reason: string }

/** 可展示的年化范围：-99% ~ +1000%。范围外视为极端，不展示。 */
const MIN_RATE = -0.99
const MAX_RATE = 10
// 在对数域给二分终止误差留余量，避免恰好位于端点的根因浮点舍入落在区间外。
const LOW_X = Math.log1p(MIN_RATE)
const HIGH_X = Math.log1p(MAX_RATE)
const X_TOLERANCE = 1e-13
/** 扫描根的范围更宽，使范围外的第二个根也能被发现。 */
const SCAN_LOW = Math.log(1e-4)
const SCAN_HIGH = Math.log(1e6)
const GRID = 1200
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

const fail = (reason: string): XirrResult => ({ rate: null, reason })

const dayNumber = (date: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const ms = Date.UTC(y, mo - 1, d)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return ms / 86400000
}

export function xirr(flows: readonly XirrFlow[]): XirrResult {
  const byDay = new Map<number, bigint>()
  for (const f of flows) {
    const day = dayNumber(f.date)
    if (day === null) return fail('日期格式无效')
    byDay.set(day, (byDay.get(day) ?? 0n) + f.amount)
  }
  const merged = [...byDay.entries()].filter(([, a]) => a !== 0n).sort((a, b) => a[0] - b[0])
  if (merged.length < 2) return fail('现金流不足两个不同日期，没有有效跨度')
  if (!merged.some(([, a]) => a > 0n) || !merged.some(([, a]) => a < 0n)) return fail('投入与回收必须同时存在')
  if (merged.some(([, a]) => a > MAX_SAFE || -a > MAX_SAFE)) return fail('金额过大，数值不可靠')

  const day0 = merged[0][0]
  const t = merged.map(([d]) => (d - day0) / 365)
  const tMax = t[t.length - 1]
  let scale = 0
  for (const [, a] of merged) scale = Math.max(scale, Math.abs(Number(a)))
  const a = merged.map(([, v]) => Number(v) / scale)
  const n = a.length

  /** x = ln(1+r)。x<0 时整体乘正数 e^{-tMax·x}，避免溢出且不改变符号。 */
  const evalAt = (x: number): { f: number; mag: number } => {
    let f = 0
    let mag = 0
    const shift = x < 0 ? tMax : 0
    for (let i = 0; i < n; i++) {
      const term = a[i] * Math.exp((shift - t[i]) * x)
      f += term
      mag += Math.abs(term)
    }
    return { f, mag }
  }
  const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0)
  const bisect = (lowX: number, highX: number, sLow: number): number => {
    let lo = lowX
    let hi = highX
    for (let it = 0; it < 200 && hi - lo > 1e-14; it++) {
      const mid = (lo + hi) / 2
      const sm = sign(evalAt(mid).f)
      if (sm === 0) return mid
      if (sm === sLow) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }
  const finish = (x: number): XirrResult => {
    const { f, mag } = evalAt(x)
    if (!Number.isFinite(x) || mag === 0 || Math.abs(f) / mag > 1e-9) return fail('数值收敛不可靠')
    if (Math.abs(x - LOW_X) <= X_TOLERANCE) return { rate: MIN_RATE, reason: '' }
    if (Math.abs(x - HIGH_X) <= X_TOLERANCE) return { rate: MAX_RATE, reason: '' }
    const rate = Math.expm1(x)
    if (!Number.isFinite(rate)) return fail('数值不可靠')
    if (rate < MIN_RATE || rate > MAX_RATE) return fail('年化收益率超出可展示范围（-99% ~ 1000%），视为极端')
    return { rate, reason: '' }
  }

  let changes = 0
  for (let i = 1; i < n; i++) if (sign(a[i]) !== sign(a[i - 1])) changes++

  if (changes === 1) {
    // 恰一次符号变化：至多一个根；x→+∞ 由首笔主导，x→-∞ 由末笔主导，二者异号故必有根。
    const lowX = LOW_X - X_TOLERANCE
    const highX = HIGH_X + X_TOLERANCE
    const sLow = sign(evalAt(lowX).f)
    const sHigh = sign(evalAt(highX).f)
    if (sLow === 0) return finish(lowX)
    if (sHigh === 0) return finish(highX)
    if (sLow === sHigh) return fail('年化收益率超出可展示范围（-99% ~ 1000%），视为极端')
    return finish(bisect(lowX, highX, sLow))
  }

  // 多次符号变化：宽范围网格找变号区间。
  const roots: number[] = []
  const step = (SCAN_HIGH - SCAN_LOW) / GRID
  let prevX = SCAN_LOW
  let prevSign = sign(evalAt(prevX).f)
  if (prevSign === 0) roots.push(prevX)
  for (let k = 1; k <= GRID; k++) {
    const x = SCAN_LOW + k * step
    const s = sign(evalAt(x).f)
    if (s === 0) roots.push(x)
    else if (prevSign !== 0 && s !== prevSign) roots.push(bisect(prevX, x, prevSign))
    prevX = x
    prevSign = s
  }
  // 相邻网格点都为 0 只算一个解。
  const found = roots.filter((r, i) => i === 0 || r - roots[i - 1] > step * 1.5)
  if (found.length === 0) return fail('没有找到满足条件的收益率（无根，或无法确认存在解）')
  if (found.length > 1) return fail('存在多个收益率解（多根），无法唯一确定')

  // 恰一个变号：必须证明唯一。余额 B_k（k<n-1）须与首笔严格同号且有数值余量。
  const x = found[0]
  const s0 = sign(a[0])
  let balance = a[0]
  let magnitude = Math.abs(a[0])
  let provable = true
  for (let k = 0; k < n - 1; k++) {
    if (k > 0) {
      const grow = Math.exp((t[k] - t[k - 1]) * x)
      balance = balance * grow + a[k]
      magnitude = magnitude * grow + Math.abs(a[k])
    }
    if (!Number.isFinite(balance) || !Number.isFinite(magnitude) || (s0 * balance) / magnitude <= 1e-9) {
      provable = false
      break
    }
  }
  if (!provable) return fail('无法确认唯一解：该收益率附近可能还有其他解')
  return finish(x)
}
