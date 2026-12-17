import { currencies, kindLabels } from './types'
import type { ExternalFlow, Cash, Currency, Entry, Kind, Ledger, Mark, Position, Report, Totals } from './types'

/** 定点：金额为分（bigint），份额为万分之一股，汇率为一亿分之一。 */
const RATE_SCALE = 100000000n
const SHARE_SCALE = 10000n
const MAX_CENTS = 99999999999999n

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const AMOUNT_RE = /^(0|[1-9]\d{0,11})\.(\d{2})$/
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/
const MAX_INT_DIGITS = 16
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.-]{0,23}$/
const kinds = Object.keys(kindLabels) as Kind[]
const feeKinds: Kind[] = ['buy', 'sell', 'dividend', 'exchange']
const symbolKinds: Kind[] = ['buy', 'sell', 'opening', 'dividend']
const sharesKinds: Kind[] = ['buy', 'sell', 'opening']

const isCurrency = (v: unknown): v is Currency => typeof v === 'string' && (currencies as readonly string[]).includes(v)

const validDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const parseScaled = (s: unknown, decimals: number): bigint | null => {
  if (typeof s !== 'string') return null
  const m = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(s)
  if (!m) return null
  if (m[1].length > MAX_INT_DIGITS) return null
  const frac = m[2] ?? ''
  if (frac.length > decimals) return null
  return BigInt(m[1] + frac.padEnd(decimals, '0'))
}
const parseAmount = (s: unknown): bigint | null => {
  if (typeof s !== 'string' || !AMOUNT_RE.test(s)) return null
  const v = BigInt(s.replace('.', ''))
  return v <= MAX_CENTS ? v : null
}
const parseRate = (s: unknown): bigint | null => {
  const v = parseScaled(s, 8)
  return v !== null && v > 0n ? v : null
}
const parseShares = (s: unknown): bigint | null => {
  const v = parseScaled(s, 4)
  return v !== null && v > 0n ? v : null
}

const fmtShares = (v: bigint): string => {
  const int = v / SHARE_SCALE
  const frac = (v % SHARE_SCALE).toString().padStart(4, '0').replace(/0+$/, '')
  return frac ? `${int}.${frac}` : `${int}`
}

/** 四舍五入（远离零）整数除法。 */
const roundDiv = (n: bigint, d: bigint): bigint => {
  const neg = (n < 0n) !== (d < 0n)
  const an = n < 0n ? -n : n
  const ad = d < 0n ? -d : d
  const q = (2n * an + ad) / (2n * ad)
  return neg ? -q : q
}
const toCny = (cents: bigint, rate: bigint): bigint => roundDiv(cents * rate, RATE_SCALE)

interface Lot { shares: bigint; cost: bigint; hist: bigint }
interface PosState {
  currency: Currency
  symbol: string
  lots: Lot[]
  realized: bigint
  realizedFx: bigint
  dividends: bigint
  fees: bigint
  taxes: bigint
}
interface CashState { balance: bigint; cum: bigint; touched: boolean }

const posKey = (c: string, s: string) => `${c}|${s}`

/** 逐条校验字段，返回解析后的数值；有错误时记入 errors。 */
interface Parsed {
  entry: Entry
  amount: bigint
  rate: bigint
  fee: bigint
  tax: bigint
  shares: bigint
  toAmount: bigint
  toRate: bigint
}

const checkEntry = (e: Entry, asOf: string, errors: Report['errors']): Parsed | null => {
  const before = errors.length
  const id = typeof e?.id === 'string' ? e.id : undefined
  const err = (message: string) => errors.push({ message, entryId: id })
  if (typeof e !== 'object' || e === null) { errors.push({ message: '流水不是对象' }); return null }
  if (typeof e.id !== 'string' || !ID_RE.test(e.id)) err('流水 id 必须是 1 至 80 位字母、数字、下划线或横线')
  if (!validDate(e.date)) err(`日期无效：${String(e.date)}`)
  else if (e.date > asOf) err(`流水日期 ${e.date} 晚于估值日 ${asOf}`)
  if (!kinds.includes(e.kind)) { err(`类型无效：${String(e.kind)}`); return null }
  if (!isCurrency(e.currency)) { err(`币种无效：${String(e.currency)}`); return null }
  const kind = e.kind
  const amount = parseAmount(e.amount)
  if (amount === null || amount <= 0n) err(`金额必须是大于 0 的两位小数：${String(e.amount)}`)
  const rate = parseRate(e.rate)
  if (rate === null) err(`汇率必须是最多 8 位小数的正数：${String(e.rate)}`)
  else if (e.currency === 'CNY' && e.rate !== '1') err('人民币汇率必须为 1')
  const fee = parseAmount(e.fee)
  const tax = parseAmount(e.tax)
  if (fee === null) err(`手续费格式无效：${String(e.fee)}`)
  if (tax === null) err(`税费格式无效：${String(e.tax)}`)
  if (!feeKinds.includes(kind)) {
    if (fee !== null && fee !== 0n) err(`${kindLabels[kind]}不能附手续费`)
    if (tax !== null && tax !== 0n) err(`${kindLabels[kind]}不能附税费`)
  }
  if (symbolKinds.includes(kind)) {
    if (typeof e.symbol !== 'string' || !SYMBOL_RE.test(e.symbol)) err(`证券代码无效：${String(e.symbol)}`)
  } else if (e.symbol !== undefined) err(`${kindLabels[kind]}不应有证券代码`)
  let shares = 0n
  if (sharesKinds.includes(kind)) {
    const s = parseShares(e.shares)
    if (s === null) err(`份额必须是最多 4 位小数的正数：${String(e.shares)}`)
    else shares = s
  } else if (e.shares !== undefined) err(`${kindLabels[kind]}不应有份额`)
  let toAmount = 0n
  let toRate = 0n
  if (kind === 'exchange') {
    if (!isCurrency(e.toCurrency)) err(`转入币种无效：${String(e.toCurrency)}`)
    else if (e.toCurrency === e.currency) err('换汇转入与转出币种不能相同')
    const ta = parseAmount(e.toAmount)
    if (ta === null || ta <= 0n) err(`转入金额必须是大于 0 的两位小数：${String(e.toAmount)}`)
    else toAmount = ta
    const tr = parseRate(e.toRate)
    if (tr === null) err(`转入汇率必须是最多 8 位小数的正数：${String(e.toRate)}`)
    else {
      toRate = tr
      if (e.toCurrency === 'CNY' && e.toRate !== '1') err('人民币汇率必须为 1')
    }
  } else if (e.toCurrency !== undefined || e.toAmount !== undefined || e.toRate !== undefined) {
    err('只有换汇可以有转入币种、金额和汇率')
  }
  if (e.note !== undefined && (typeof e.note !== 'string' || e.note.length > 100)) err('备注必须是不超过 100 字的文本')
  if (errors.length > before) return null
  return { entry: e, amount: amount!, rate: rate!, fee: fee!, tax: tax!, shares, toAmount, toRate }
}

const emptyReport = (errors: Report['errors'], missing: string[] = []): Report =>
  ({ errors, missing, positions: [], cash: [], totals: null })

export function calculate(ledger: Ledger): Report {
  const errors: Report['errors'] = []
  if (!ledger || ledger.version !== 1) return emptyReport([{ message: '账本版本必须为 1' }])
  const asOf = ledger.asOf
  if (!validDate(asOf)) errors.push({ message: `估值日无效：${String(asOf)}` })
  const entries = Array.isArray(ledger.entries) ? ledger.entries : null
  if (!entries) errors.push({ message: '流水必须是数组' })

  // ---- 流水校验 ----
  const parsed: Parsed[] = []
  if (entries) {
    const seen = new Set<string>()
    let prevDate = ''
    for (const e of entries) {
      if (e && typeof e.id === 'string') {
        if (seen.has(e.id)) errors.push({ message: `流水 id 重复：${e.id}`, entryId: e.id })
        seen.add(e.id)
      }
      const p = checkEntry(e, validDate(asOf) ? asOf : '9999-12-31', errors)
      if (e && validDate(e.date)) {
        if (prevDate && e.date < prevDate) errors.push({ message: `日期 ${e.date} 早于上一条 ${prevDate}，流水必须按日期升序`, entryId: e.id })
        prevDate = e.date
      }
      if (p) parsed.push(p)
    }
  }

  // ---- 估值与汇率校验 ----
  const marks = new Map<string, { mark: Mark; shares: bigint; amount: bigint }>()
  if (!Array.isArray(ledger.marks)) errors.push({ message: '期末估值必须是数组' })
  else {
    for (const m of ledger.marks) {
      const label = `${String(m?.currency)} ${String(m?.symbol)}`
      if (!m || !isCurrency(m.currency) || typeof m.symbol !== 'string' || !SYMBOL_RE.test(m.symbol)) {
        errors.push({ message: `期末估值币种或代码无效：${label}` })
        continue
      }
      const shares = parseShares(m.shares)
      const amount = parseAmount(m.amount)
      if (shares === null) errors.push({ message: `期末估值份额无效：${label}` })
      if (amount === null) errors.push({ message: `期末估值金额无效：${label}` })
      const key = posKey(m.currency, m.symbol)
      if (marks.has(key)) errors.push({ message: `期末估值重复：${label}` })
      if (shares !== null && amount !== null && !marks.has(key)) marks.set(key, { mark: m, shares, amount })
    }
  }
  const endRates: Partial<Record<Currency, bigint>> = { CNY: RATE_SCALE }
  if (typeof ledger.rates !== 'object' || ledger.rates === null) errors.push({ message: '期末汇率必须是对象' })
  else {
    for (const c of currencies) {
      const raw = ledger.rates[c]
      if (raw === undefined) continue
      const r = parseRate(raw)
      if (r === null) errors.push({ message: `${c} 期末汇率无效：${String(raw)}` })
      else if (c === 'CNY') { if (r !== RATE_SCALE) errors.push({ message: '人民币汇率必须为 1' }) }
      else endRates[c] = r
    }
  }
  if (errors.length) return emptyReport(errors)

  // ---- 逐笔核算 ----
  const cash = new Map<Currency, CashState>()
  const cashOf = (c: Currency) => {
    let s = cash.get(c)
    if (!s) { s = { balance: 0n, cum: 0n, touched: false }; cash.set(c, s) }
    return s
  }
  const positions = new Map<string, PosState>()
  const posOf = (c: Currency, s: string) => {
    const k = posKey(c, s)
    let p = positions.get(k)
    if (!p) { p = { currency: c, symbol: s, lots: [], realized: 0n, realizedFx: 0n, dividends: 0n, fees: 0n, taxes: 0n }; positions.set(k, p) }
    return p
  }
  const flows: ExternalFlow[] = []
  const values = new Map(ledger.flowValues?.map(row => [row.id, parseAmount(row.amount)]))
  let heldShares = 0n
  let initial = true
  let deposits = 0n
  let withdrawals = 0n
  let fees = 0n
  let taxes = 0n
  let dividends = 0n
  let exchangeFx = 0n

  for (const p of parsed) {
    const { entry: e, amount, rate, fee, tax } = p
    const cur = e.currency
    const id = e.id
    const feeCny = toCny(fee, rate)
    const taxCny = toCny(tax, rate)
    const gross = toCny(amount, rate)
    // 在记账前取值。首日连续入金和期初持仓视为同一组起始本金。
    initial = initial && e.date === parsed[0].entry.date && (e.kind === 'opening' || e.kind === 'deposit')
    if (e.kind === 'deposit' || e.kind === 'opening' || e.kind === 'withdraw') {
      let cashValue = 0n
      let known = heldShares === 0n
      for (const [ccy, state] of cash) {
        if (!state.balance) continue
        if (ccy === 'CNY') cashValue += state.balance
        else if (ccy === cur) cashValue += toCny(state.balance, rate)
        else known = false
      }
      const manual = values.get(id)
      const source = initial ? 'initial' : known ? 'cash' : manual != null ? 'manual' : 'missing'
      const before = initial ? deposits : known ? cashValue : manual ?? null
      if (values.has(id) && (source !== 'manual' || before === null || before < cashValue)) {
        errors.push({ entryId: id, message: '出入金前估值与账本冲突或低于当时已知现金' })
      }
      flows.push({ id, date: e.date, kind: e.kind, before, source, minimum: cashValue,
        amount: e.kind === 'withdraw' ? -gross : gross })
    }
    const c = cashOf(cur)
    const apply = (delta: bigint, deltaCny: bigint): boolean => {
      if (c.balance + delta < 0n) {
        errors.push({ message: `${cur} 现金不足，余额将为负数`, entryId: id })
        return false
      }
      c.balance += delta
      c.cum += deltaCny
      c.touched = true
      return true
    }
    switch (e.kind) {
      case 'deposit':
        if (apply(amount, gross)) deposits += gross
        break
      case 'withdraw':
        if (apply(-amount, -gross)) withdrawals += gross
        break
      case 'opening': {
        const ps = posOf(cur, e.symbol!)
        heldShares += p.shares
        ps.lots.push({ shares: p.shares, cost: amount, hist: gross })
        deposits += gross
        break
      }
      case 'buy': {
        if (!apply(-(amount + fee + tax), -(gross + feeCny + taxCny))) break
        const ps = posOf(cur, e.symbol!)
        heldShares += p.shares
        ps.lots.push({ shares: p.shares, cost: amount, hist: gross })
        ps.fees += feeCny; ps.taxes += taxCny; fees += feeCny; taxes += taxCny
        break
      }
      case 'sell': {
        const ps = posOf(cur, e.symbol!)
        const held = ps.lots.reduce((a, l) => a + l.shares, 0n)
        if (p.shares > held) {
          errors.push({ message: `${e.symbol} 超卖：卖出 ${fmtShares(p.shares)}，持有 ${fmtShares(held)}`, entryId: id })
          break
        }
        if (!apply(amount - fee - tax, gross - feeCny - taxCny)) break
        heldShares -= p.shares
        // FIFO 取批次
        const taken: { shares: bigint; cost: bigint; hist: bigint }[] = []
        let need = p.shares
        while (need > 0n) {
          const lot = ps.lots[0]
          if (lot.shares <= need) {
            taken.push({ ...lot }); need -= lot.shares; ps.lots.shift()
          } else {
            const cost = roundDiv(lot.cost * need, lot.shares)
            const hist = roundDiv(lot.hist * need, lot.shares)
            taken.push({ shares: need, cost, hist })
            lot.shares -= need; lot.cost -= cost; lot.hist -= hist
            need = 0n
          }
        }
        ps.realized += gross
        for (const t of taken) {
          const costAtSell = toCny(t.cost, rate)
          ps.realized -= costAtSell
          ps.realizedFx += costAtSell - t.hist
        }
        ps.fees += feeCny; ps.taxes += taxCny; fees += feeCny; taxes += taxCny
        break
      }
      case 'dividend': {
        if (!apply(amount - fee - tax, gross - feeCny - taxCny)) break
        const ps = posOf(cur, e.symbol!)
        ps.dividends += gross; dividends += gross
        ps.fees += feeCny; ps.taxes += taxCny; fees += feeCny; taxes += taxCny
        break
      }
      case 'fee':
        if (apply(-amount, -gross)) fees += gross
        break
      case 'tax':
        if (apply(-amount, -gross)) taxes += gross
        break
      case 'exchange': {
        const toCur = e.toCurrency!
        if (!apply(-(amount + fee + tax), -(gross + feeCny + taxCny))) break
        const inCny = toCny(p.toAmount, p.toRate)
        const t = cashOf(toCur)
        t.balance += p.toAmount; t.cum += inCny; t.touched = true
        exchangeFx += inCny - gross
        fees += feeCny; taxes += taxCny
        break
      }
    }
  }
  if (errors.length) return emptyReport(errors)

  // ---- 期末估值 ----
  const missing: string[] = []
  const rateNeeded = new Set<Currency>()
  const posOut: Position[] = []
  let unrealizedSum = 0n
  let secFxSum = 0n
  let secValueCny = 0n
  let realizedSum = 0n
  let complete = true

  for (const ps of positions.values()) {
    const shares = ps.lots.reduce((a, l) => a + l.shares, 0n)
    const cost = ps.lots.reduce((a, l) => a + l.cost, 0n)
    const label = `${ps.currency} ${ps.symbol}`
    const base: Position = {
      currency: ps.currency, symbol: ps.symbol, shares: fmtShares(shares), cost,
      value: null, valueCny: null, realized: ps.realized, unrealized: null, fx: null,
      dividends: ps.dividends, fees: ps.fees, taxes: ps.taxes, profit: null,
    }
    realizedSum += ps.realized
    if (shares === 0n) {
      Object.assign(base, { value: 0n, valueCny: 0n, unrealized: 0n, fx: ps.realizedFx })
      base.profit = ps.realized + ps.realizedFx + ps.dividends - ps.fees - ps.taxes
      secFxSum += ps.realizedFx
      posOut.push(base)
      continue
    }
    const mk = marks.get(posKey(ps.currency, ps.symbol))
    let usable = false
    if (!mk) {
      missing.push(`${label} 缺少期末市值`)
    } else if (mk.shares !== shares) {
      missing.push(`${label} 估值份额 ${fmtShares(mk.shares)} 与流水持仓 ${fmtShares(shares)} 不符`)
    } else {
      usable = true
      base.value = mk.amount
    }
    const rate = endRates[ps.currency]
    if (rate === undefined) rateNeeded.add(ps.currency)
    if (!usable || rate === undefined) {
      complete = false
      posOut.push(base)
      continue
    }
    const total = toCny(base.value!, rate)
    let unreal = total
    let fxu = 0n
    for (const l of ps.lots) {
      const costEnd = toCny(l.cost, rate)
      unreal -= costEnd
      fxu += costEnd - l.hist
    }
    base.valueCny = total
    base.unrealized = unreal
    base.fx = ps.realizedFx + fxu
    base.profit = ps.realized + unreal + base.fx + ps.dividends - ps.fees - ps.taxes
    unrealizedSum += unreal
    secFxSum += base.fx
    secValueCny += total
    posOut.push(base)
  }

  const cashOut: Cash[] = []
  let cashFxSum = 0n
  let cashCnySum = 0n
  for (const cur of currencies) {
    const s = cash.get(cur)
    if (!s || (!s.touched && s.balance === 0n)) continue
    const rate = endRates[cur]
    if (s.balance === 0n) {
      cashOut.push({ currency: cur, balance: 0n, valueCny: 0n, fx: -s.cum })
      cashFxSum += -s.cum
    } else if (rate === undefined) {
      rateNeeded.add(cur)
      complete = false
      cashOut.push({ currency: cur, balance: s.balance, valueCny: null, fx: null })
    } else {
      const v = toCny(s.balance, rate)
      cashOut.push({ currency: cur, balance: s.balance, valueCny: v, fx: v - s.cum })
      cashFxSum += v - s.cum
      cashCnySum += v
    }
  }
  for (const c of currencies) if (rateNeeded.has(c)) missing.push(`缺少 ${c} 期末汇率`)

  if (!complete || missing.length) {
    return { flows, errors, missing, positions: posOut, cash: cashOut, totals: null }
  }

  const netCapital = deposits - withdrawals
  const ending = cashCnySum + secValueCny
  const profit = ending - netCapital
  const residual = profit - (realizedSum + unrealizedSum + dividends - fees - taxes + secFxSum + cashFxSum + exchangeFx)
  const totals: Totals = {
    deposits, withdrawals, netCapital,
    realized: realizedSum, unrealized: unrealizedSum, dividends, fees, taxes,
    securityFx: secFxSum, cashFx: cashFxSum, exchangeFx,
    cash: cashCnySum, securities: secValueCny, ending, profit, residual,
  }
  return { flows, errors, missing, positions: posOut, cash: cashOut, totals }
}
