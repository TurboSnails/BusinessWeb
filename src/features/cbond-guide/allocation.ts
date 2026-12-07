export const FEES = {
  w1min1: { label: '万 1，最低 1 元', rate: 1, minimum: 100 },
  w2min5: { label: '万 2，最低 5 元', rate: 2, minimum: 500 },
}
export type Fee = keyof typeof FEES

export const MAX_FUNDS = 1e8
export const LOT = 10

export const toCents = (yuan: number): number => Math.round(yuan * 100)
const lotPrice = (price: number | null): number => price !== null && Number.isFinite(price) && price > 0
  ? toCents(price * LOT) : 0

export function commission(amount: number, fee: Fee): number {
  return amount > 0 ? Math.max(FEES[fee].minimum, Math.ceil(amount * FEES[fee].rate / 10_000)) : 0
}

/** blocked：不买入（有风险或待核实）；exit：已公告强赎 / 到期等，持有的全部卖出 */
export type Candidate = { code: string; price: number | null; blocked?: boolean; exit?: boolean }
type Target = { code: string; shares: number; amount: number; fee: number }
type Allocation = {
  targets: Target[]
  cash: number
  minimum: number
  oneLotTotal: number
  reason: 'short' | 'no-price' | 'no-candidates' | null
}

export function allocate(candidates: Candidate[], cents: number, fee: Fee): Allocation {
  const budget = Number.isSafeInteger(cents) && cents > 0 ? cents : 0
  const buyable = candidates.filter(c => !c.blocked)
  // Reserve blocked names' original slots as cash and divide the deployable amount equally.
  const perBond = Math.floor(budget / (candidates.length || 1))
  const oneLotCosts = buyable.map(c => lotPrice(c.price)).map(amount => amount + commission(amount, fee))
  const minimum = Math.max(0, ...oneLotCosts) * candidates.length
  const oneLotTotal = oneLotCosts.reduce((a, b) => a + b, 0)
  const reason = buyable.length === 0 ? 'no-candidates'
    : oneLotCosts.includes(0) ? 'no-price' : budget < minimum ? 'short' : null
  if (reason) return { targets: [], cash: budget, minimum, oneLotTotal, reason }

  const targets = buyable.map(c => {
    const price = lotPrice(c.price)
    const { minimum, rate } = FEES[fee]
    const maxAmount = Math.min(perBond - minimum, perBond / (1 + rate / 10_000))
    let lots = Math.floor(maxAmount / price)
    const nextAmount = (lots + 1) * price
    if (nextAmount + commission(nextAmount, fee) <= perBond) lots += 1
    if (lots * price + commission(lots * price, fee) > perBond) lots -= 1
    const amount = lots * price
    return { code: c.code, shares: lots * LOT, amount, fee: commission(amount, fee) }
  })
  const cash = budget - targets.reduce((spent, t) => spent + t.amount + t.fee, 0)
  return { targets, cash, minimum, oneLotTotal, reason }
}

export function memberChanges(previous: string[], next: string[]) {
  const before = new Set(previous)
  const after = new Set(next)
  return {
    exit: previous.filter(code => !after.has(code)),
    enter: next.filter(code => !before.has(code)),
    keep: next.filter(code => before.has(code)),
  }
}

export function rebalance(
  candidates: Candidate[], prices: Candidate[], positions: Record<string, number>, cash: number, fee: Fee,
) {
  const availableCash = Number.isSafeInteger(cash) && cash >= 0 ? cash : 0
  const holdingValue = prices.reduce((value, bond) => value + Math.round(lotPrice(bond.price) * (positions[bond.code] ?? 0) / LOT), 0)
  const portfolio = holdingValue + availableCash
  const plan = allocate(candidates, portfolio, fee)
  const byCode = new Map(plan.targets.map(row => [row.code, row]))
  const targetCodes = new Set(candidates.map(bond => bond.code))
  const rows = prices.map(bond => {
    const current = positions[bond.code] ?? 0
    const target = byCode.get(bond.code)
    const desired = bond.exit ? 0 : target?.shares ?? (targetCodes.has(bond.code) ? current : 0)
    const diff = desired - current
    // Round the trade toward zero if an existing position contains an odd lot.
    const shares = Math.abs(Math.trunc(diff / LOT)) * LOT
    const amount = shares / LOT * lotPrice(bond.price)
    const action = diff < 0 ? 'sell' : 'buy'
    // 卖出不受 blocked 限制（卖掉有风险的券总是安全的）；blocked 只拦买入
    const tradable = action === 'sell' ? bond.exit || !plan.reason : !plan.reason && !bond.blocked
    return tradable && shares && amount ? [{
      code: bond.code, action, shares, amount, fee: commission(amount, fee),
    }] : []
  }).flat()
  const sells = rows.filter(row => row.action === 'sell')
  const buys = rows.filter(row => row.action === 'buy')
  const buyCost = buys.reduce((total, row) => total + row.amount + row.fee, 0)
  const cashShortfall = Math.max(0, buyCost - availableCash)
  return {
    ...plan, portfolio, sells, buys: cashShortfall ? [] : buys, cashShortfall,
    cash: cashShortfall ? availableCash : availableCash - buyCost,
  }
}
