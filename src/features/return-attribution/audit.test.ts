/** 独立验收：数值均为手算（分为单位），不复用 engine.test.ts 的样例。 */
import { describe, expect, it } from 'vitest'
import { calculate } from './engine'
import { parseBackup, readLedger, serializeBackup, STORAGE_KEY, writeLedger } from './storage'
import type { Entry, Ledger, Mark } from './types'

let seq = 0
const e = (p: Partial<Entry> & Pick<Entry, 'kind' | 'currency' | 'amount'>): Entry => ({
  id: `a${++seq}`, date: '2026-01-02', rate: p.currency === 'CNY' ? '1' : '7', fee: '0.00', tax: '0.00', ...p,
})
const L = (entries: Entry[], marks: Mark[] = [], rates: Ledger['rates'] = {}, asOf = '2026-06-30'): Ledger =>
  ({ version: 1, asOf, entries, marks, rates })
const msgs = (l: Ledger) => calculate(l).errors.map(x => x.message).join('|')

describe('同币种 FIFO 分批买卖与清仓', () => {
  const base = [
    e({ kind: 'deposit', currency: 'CNY', amount: '50000.00' }),
    e({ kind: 'buy', currency: 'CNY', amount: '10000.00', symbol: 'A', shares: '1000', fee: '5.00' }),
    e({ kind: 'buy', currency: 'CNY', amount: '6000.00', symbol: 'A', shares: '500' }),
    e({ kind: 'sell', currency: 'CNY', amount: '18000.00', symbol: 'A', shares: '1200', fee: '10.00', tax: '18.00' }),
  ]
  it('部分卖出：成本取 1000×10000/1000 + 200 股×6000/500=12400，已实现 5600', () => {
    const r = calculate(L(base, [{ currency: 'CNY', symbol: 'A', shares: '300', amount: '4500.00' }]))
    expect(r.errors).toEqual([])
    expect(r.totals).toMatchObject({
      realized: 560000n, unrealized: 90000n, fees: 1500n, taxes: 1800n, dividends: 0n,
      securityFx: 0n, cashFx: 0n, exchangeFx: 0n,
      cash: 5196700n, securities: 450000n, ending: 5646700n, profit: 646700n, residual: 0n,
    })
    expect(r.positions[0]).toMatchObject({ shares: '300', cost: 360000n, value: 450000n, profit: 646700n })
  })
  it('清仓后不再需要估值，持仓归零', () => {
    const l = L([...base, e({ kind: 'sell', currency: 'CNY', amount: '5000.00', symbol: 'A', shares: '300' })])
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.missing).toEqual([])
    expect(r.positions[0]).toMatchObject({
      shares: '0', cost: 0n, value: 0n, valueCny: 0n, realized: 700000n, unrealized: 0n, fx: 0n, profit: 696700n,
    })
    expect(r.totals).toMatchObject({ realized: 700000n, unrealized: 0n, cash: 5696700n, securities: 0n, profit: 696700n, residual: 0n })
  })
  it('清仓后遗留的无关 marks 被忽略而不报错（边界提示）', () => {
    const l = L([...base, e({ kind: 'sell', currency: 'CNY', amount: '5000.00', symbol: 'A', shares: '300' })],
      [{ currency: 'CNY', symbol: 'A', shares: '300', amount: '1.00' }, { currency: 'CNY', symbol: 'ZZZ', shares: '1', amount: '1.00' }])
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals?.profit).toBe(696700n)
  })
  it('同日按数组顺序：先卖后买即超卖', () => {
    const l = L([
      e({ kind: 'deposit', currency: 'CNY', amount: '1000.00' }),
      e({ kind: 'sell', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '1' }),
      e({ kind: 'buy', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '1' }),
    ])
    expect(msgs(l)).toMatch(/超卖/)
    const ok = L([l.entries[0], l.entries[2], l.entries[1]])
    expect(calculate(ok).errors).toEqual([])
  })
  it('小数份额 0.0001 与零成本分红', () => {
    const l = L([
      e({ kind: 'deposit', currency: 'CNY', amount: '10.00' }),
      e({ kind: 'buy', currency: 'CNY', amount: '1.00', symbol: 'F', shares: '0.0001' }),
      e({ kind: 'dividend', currency: 'CNY', amount: '0.01', symbol: 'F' }),
    ], [{ currency: 'CNY', symbol: 'F', shares: '0.0001', amount: '0.00' }])
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals).toMatchObject({ unrealized: -100n, dividends: 1n, ending: 901n, profit: -99n, residual: 0n })
    expect(r.positions[0].shares).toBe('0.0001')
  })
})

describe('外币：换汇汇差、证券汇兑、现金汇兑', () => {
  it('换汇 + 美股买入 + 期末汇率上升', () => {
    // 换汇 7100.00 CNY → 1010.00 USD (7.03)：入账 7100.30，汇差 +0.30。买入 1000 USD @7.0 费 1.00。
    // 未实现 9000-7500=1500；证券汇兑 7500-7000=500；USD 现金 9.00 → 67.50，基数 93.30，汇兑 -25.80
    const l = L([
      e({ kind: 'deposit', currency: 'CNY', amount: '10000.00' }),
      e({ kind: 'exchange', currency: 'CNY', amount: '7100.00', toCurrency: 'USD', toAmount: '1010.00', toRate: '7.03' }),
      e({ kind: 'buy', currency: 'USD', amount: '1000.00', symbol: 'Q', shares: '10', rate: '7', fee: '1.00' }),
    ], [{ currency: 'USD', symbol: 'Q', shares: '10', amount: '1200.00' }], { USD: '7.5' })
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals).toEqual({
      deposits: 1000000n, withdrawals: 0n, netCapital: 1000000n, realized: 0n, unrealized: 150000n, dividends: 0n,
      fees: 700n, taxes: 0n, securityFx: 50000n, cashFx: -2580n, exchangeFx: 30n,
      cash: 296750n, securities: 900000n, ending: 1196750n, profit: 196750n, residual: 0n,
    })
    expect(r.cash.map(c => [c.currency, c.balance, c.valueCny, c.fx])).toEqual([
      ['CNY', 290000n, 290000n, 0n], ['USD', 900n, 6750n, -2580n],
    ])
  })
  it('现金换出后换回：USD 余额归零，汇兑整笔落入 cashFx', () => {
    const l = L([
      e({ kind: 'deposit', currency: 'CNY', amount: '10000.00' }),
      e({ kind: 'exchange', currency: 'CNY', amount: '7000.00', toCurrency: 'USD', toAmount: '1000.00', toRate: '7' }),
      e({ kind: 'exchange', currency: 'USD', amount: '1000.00', rate: '7.1', toCurrency: 'CNY', toAmount: '7100.00', toRate: '1' }),
    ])
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals).toMatchObject({ cashFx: 10000n, exchangeFx: 0n, ending: 1010000n, profit: 10000n, residual: 0n })
    expect(r.cash.find(c => c.currency === 'USD')).toEqual({ currency: 'USD', balance: 0n, valueCny: 0n, fx: 10000n })
  })
  it('港股期初持仓 + 分红扣税 + 独立费用', () => {
    // 期初 100 股成本 40000 HKD @0.9 → 入本金 36000.00，不动现金
    // 分红 500 HKD @0.92 税 50：现金 +450；分红 460.00，税 46.00。费用 10 HKD @0.92=9.20
    // 期末 0.95：市值 42000→39900.00；未实现 39900-38000=1900；证券汇兑 38000-36000=2000
    // 现金 440 HKD → 418.00，基数 414.00-9.20=404.80，汇兑 13.20
    const l = L([
      e({ kind: 'opening', currency: 'HKD', amount: '40000.00', symbol: '00700', shares: '100', rate: '0.9' }),
      e({ kind: 'dividend', currency: 'HKD', amount: '500.00', symbol: '00700', rate: '0.92', tax: '50.00' }),
      e({ kind: 'fee', currency: 'HKD', amount: '10.00', rate: '0.92' }),
    ], [{ currency: 'HKD', symbol: '00700', shares: '100', amount: '42000.00' }], { HKD: '0.95' })
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals).toEqual({
      deposits: 3600000n, withdrawals: 0n, netCapital: 3600000n, realized: 0n, unrealized: 190000n, dividends: 46000n,
      fees: 920n, taxes: 4600n, securityFx: 200000n, cashFx: 1320n, exchangeFx: 0n,
      cash: 41800n, securities: 3990000n, ending: 4031800n, profit: 431800n, residual: 0n,
    })
    expect(r.positions[0]).toMatchObject({ fees: 0n, taxes: 4600n, dividends: 46000n, fx: 200000n, profit: 431400n })
  })
  it('出金与独立税费：本金与盈亏分开', () => {
    const l = L([
      e({ kind: 'deposit', currency: 'CNY', amount: '1000.00' }),
      e({ kind: 'tax', currency: 'CNY', amount: '1.50' }),
      e({ kind: 'fee', currency: 'CNY', amount: '2.50' }),
      e({ kind: 'withdraw', currency: 'CNY', amount: '300.00' }),
    ])
    expect(calculate(l).totals).toMatchObject({
      deposits: 100000n, withdrawals: 30000n, netCapital: 70000n, fees: 250n, taxes: 150n,
      cash: 69600n, ending: 69600n, profit: -400n, residual: 0n,
    })
  })
})

describe('缺估值暂存与错误', () => {
  const entries = [
    e({ kind: 'deposit', currency: 'USD', amount: '1000.00' }),
    e({ kind: 'buy', currency: 'USD', amount: '500.00', symbol: 'Q', shares: '5' }),
  ]
  it('缺 marks / 缺汇率 / 份额不符：不出总计，列缺项，非错误', () => {
    const a = calculate(L(entries, [], { USD: '7' }))
    expect(a.errors).toEqual([])
    expect(a.totals).toBeNull()
    expect(a.missing.join('|')).toMatch(/USD Q/)
    const b = calculate(L(entries, [{ currency: 'USD', symbol: 'Q', shares: '5', amount: '600.00' }]))
    expect(b.totals).toBeNull()
    expect(b.missing.join('|')).toMatch(/USD/)
    const c = calculate(L(entries, [{ currency: 'USD', symbol: 'Q', shares: '4', amount: '600.00' }], { USD: '7' }))
    expect(c.totals).toBeNull()
    expect(c.missing.join('|')).toMatch(/不符/)
  })
  it('市值 0 允许：全亏', () => {
    const r = calculate(L(entries, [{ currency: 'USD', symbol: 'Q', shares: '5', amount: '0.00' }], { USD: '7' }))
    expect(r.totals).toMatchObject({ unrealized: -350000n, residual: 0n })
  })
  it('缺其它币种汇率不影响已清零币种', () => {
    const l = L([
      ...entries,
      e({ kind: 'sell', currency: 'USD', amount: '500.00', symbol: 'Q', shares: '5' }),
      e({ kind: 'exchange', currency: 'USD', amount: '1000.00', toCurrency: 'CNY', toAmount: '7000.00', toRate: '1' }),
    ])
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.missing).toEqual([])
    expect(r.totals).not.toBeNull()
  })
  const bad: [string, Entry[], RegExp][] = [
    ['超卖', [e({ kind: 'deposit', currency: 'CNY', amount: '10.00' }), e({ kind: 'sell', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '1' })], /超卖/],
    ['现金不足', [e({ kind: 'withdraw', currency: 'CNY', amount: '0.01' })], /现金不足/],
    ['买入含费用时现金不足', [e({ kind: 'deposit', currency: 'CNY', amount: '100.00' }), e({ kind: 'buy', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '1', fee: '0.01' })], /现金不足/],
    ['同币种换汇', [e({ kind: 'deposit', currency: 'USD', amount: '10.00' }), e({ kind: 'exchange', currency: 'USD', amount: '1.00', toCurrency: 'USD', toAmount: '1.00', toRate: '7' })], /不能相同/],
    ['金额 0', [e({ kind: 'deposit', currency: 'CNY', amount: '0.00' })], /金额/],
    ['金额三位小数', [e({ kind: 'deposit', currency: 'CNY', amount: '1.001' })], /金额/],
    ['金额超上限', [e({ kind: 'deposit', currency: 'CNY', amount: '1000000000000.00' })], /金额/],
    ['人民币汇率非 1', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', rate: '1.01' })], /人民币/],
    ['汇率 0', [e({ kind: 'deposit', currency: 'USD', amount: '1.00', rate: '0' })], /汇率/],
    ['汇率 9 位小数', [e({ kind: 'deposit', currency: 'USD', amount: '1.00', rate: '7.123456789' })], /汇率/],
    ['份额 5 位小数', [e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '1.00001' })], /份额/],
    ['份额 0', [e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '0' })], /份额/],
    ['小写代码', [e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'abc', shares: '1' })], /代码/],
    ['首位横线', [e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: '-A', shares: '1' })], /代码/],
    ['代码 25 位', [e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A'.repeat(25), shares: '1' })], /代码/],
    ['存款带代码', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', symbol: 'A' })], /证券代码/],
    ['存款带费用', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', fee: '0.01' })], /手续费/],
    ['期初带税', [e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '1', tax: '0.01' })], /税费/],
    ['分红缺代码', [e({ kind: 'dividend', currency: 'CNY', amount: '1.00' })], /代码/],
    ['买入带转入字段', [e({ kind: 'buy', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '1', toAmount: '1.00' })], /换汇/],
    ['日期不存在', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', date: '2026-02-30' })], /日期/],
    ['晚于估值日', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', date: '2026-07-01' })], /晚于/],
    ['日期降序', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', date: '2026-02-02' }), e({ kind: 'deposit', currency: 'CNY', amount: '1.00', date: '2026-02-01' })], /升序/],
    ['备注 101 字', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', note: 'x'.repeat(101) })], /备注/],
    ['id 重复', [e({ kind: 'deposit', currency: 'CNY', amount: '1.00', id: 'dup' }), e({ kind: 'deposit', currency: 'CNY', amount: '1.00', id: 'dup' })], /重复/],
  ]
  it.each(bad)('错误：%s', (_n, entries2, re) => {
    const r = calculate(L(entries2))
    expect(r.errors.map(x => x.message).join('|')).toMatch(re)
    expect(r.totals).toBeNull()
    expect(r.positions).toEqual([])
  })
  it('错误携带 entryId，且合法边界通过', () => {
    const r = calculate(L([e({ kind: 'withdraw', currency: 'CNY', amount: '1.00', id: 'w1' })]))
    expect(r.errors[0].entryId).toBe('w1')
    const ok = L([
      e({ kind: 'deposit', currency: 'CNY', amount: '999999999999.99' }),
      e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A'.repeat(24), shares: '0.0001' }),
      e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: '0.A-1', shares: '1' }),
      e({ kind: 'deposit', currency: 'CNY', amount: '1.00', note: '字'.repeat(100) }),
    ], [{ currency: 'CNY', symbol: 'A'.repeat(24), shares: '0.0001', amount: '1.00' }, { currency: 'CNY', symbol: '0.A-1', shares: '1', amount: '1.00' }])
    expect(calculate(ok).errors).toEqual([])
  })
  it('估值日/marks/rates 非法', () => {
    expect(msgs(L([], [], {}, '2026-13-01'))).toMatch(/估值日/)
    expect(msgs(L([], [{ currency: 'CNY', symbol: 'A', shares: '1', amount: '1.0' }]))).toMatch(/金额/)
    const dup: Mark = { currency: 'CNY', symbol: 'A', shares: '1', amount: '1.00' }
    expect(msgs(L([], [dup, dup]))).toMatch(/重复/)
    expect(msgs(L([], [], { USD: '0' }))).toMatch(/汇率/)
    expect(msgs(L([], [], { CNY: '2' }))).toMatch(/人民币/)
  })
  it('空账本：全零总计', () => {
    expect(calculate(L([])).totals).toMatchObject({ ending: 0n, profit: 0n, residual: 0n })
  })
})

describe('边界：大数与取整', () => {
  it('上限金额 × 8 位汇率不溢出且恒等', () => {
    const l = L([
      e({ kind: 'deposit', currency: 'USD', amount: '999999999999.99', rate: '99999999.99999999' }),
      e({ kind: 'opening', currency: 'USD', amount: '0.01', symbol: 'B', shares: '0.0001', rate: '99999999.99999999' }),
    ], [{ currency: 'USD', symbol: 'B', shares: '0.0001', amount: '999999999999.99' }], { USD: '99999999.99999999' })
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals?.residual).toBe(0n)
    expect(r.totals?.ending).toBe(r.totals!.cash + r.totals!.securities)
  })
  it('分红/买卖同币种乘汇率的半分取整远离零，不出现残差', () => {
    const l = L([
      e({ kind: 'deposit', currency: 'USD', amount: '100.00', rate: '7.12345678' }),
      e({ kind: 'buy', currency: 'USD', amount: '33.33', symbol: 'R', shares: '3', rate: '7.12345679', fee: '0.07', tax: '0.03' }),
      e({ kind: 'sell', currency: 'USD', amount: '11.11', symbol: 'R', shares: '1', rate: '7.2', fee: '0.01' }),
      e({ kind: 'sell', currency: 'USD', amount: '11.11', symbol: 'R', shares: '1', rate: '7.3' }),
    ], [{ currency: 'USD', symbol: 'R', shares: '1', amount: '12.34' }], { USD: '7.4' })
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.totals?.residual).toBe(0n)
  })
})

describe('随机账本不变式（种子固定）', () => {
  const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
  it('150 个账本：residual=0，各项加总一致，位置汇总吻合', () => {
    for (let s = 1; s <= 150; s++) {
      const rnd = rng(s)
      const int = (n: number) => Math.floor(rnd() * n)
      const cents = (lo: number, hi: number) => { const v = lo + int(hi - lo); return `${Math.floor(v / 100)}.${String(v % 100).padStart(2, '0')}` }
      const rate = (c: string) => c === 'CNY' ? '1' : `${1 + int(9)}.${String(int(100000000)).padStart(8, '0')}`.replace(/0+$/, '').replace(/\.$/, '')
      const curs = ['CNY', 'USD', 'HKD'] as const
      const entries: Entry[] = []
      const held = new Map<string, { c: typeof curs[number]; sh: number }>()
      let day = 1
      const dt = () => `2026-03-${String(day).padStart(2, '0')}`
      for (const c of curs) entries.push(e({ kind: 'deposit', currency: c, amount: '9000000.00', rate: rate(c), date: dt() }))
      for (let i = 0; i < 25; i++) {
        if (rnd() < 0.3 && day < 28) day++
        const c = curs[int(3)]
        const sym = `S${int(3)}${c[0]}`
        const k = int(5)
        const h = held.get(`${c}|${sym}`)
        if (k <= 1) {
          const sh = 1 + int(500)
          entries.push(e({ kind: 'buy', currency: c, amount: cents(100, 500000), symbol: sym, shares: String(sh), rate: rate(c), fee: cents(0, 300), tax: cents(0, 300), date: dt() }))
          held.set(`${c}|${sym}`, { c, sh: (h?.sh ?? 0) + sh })
        } else if (k === 2 && h && h.sh > 0) {
          const sh = 1 + int(h.sh)
          entries.push(e({ kind: 'sell', currency: c, amount: cents(100, 500000), symbol: sym, shares: String(sh), rate: rate(c), fee: cents(0, 300), tax: cents(0, 300), date: dt() }))
          h.sh -= sh
        } else if (k === 3) {
          entries.push(e({ kind: 'dividend', currency: c, amount: cents(100, 50000), symbol: sym, rate: rate(c), tax: cents(0, 99), date: dt() }))
        } else {
          const to = curs[(curs.indexOf(c) + 1 + int(2)) % 3]
          entries.push(e({ kind: 'exchange', currency: c, amount: cents(100, 100000), rate: rate(c), toCurrency: to, toAmount: cents(100, 100000), toRate: rate(to), fee: cents(0, 50), date: dt() }))
        }
      }
      const marks: Mark[] = []
      for (const [key, h] of held) if (h.sh > 0) { const [c, symbol] = key.split('|'); marks.push({ currency: c as typeof curs[number], symbol, shares: String(h.sh), amount: cents(0, 900000) }) }
      const rates = { USD: rate('USD'), HKD: rate('HKD') }
      const r = calculate(L(entries, marks, rates, '2026-03-31'))
      expect(r.errors, `seed ${s}`).toEqual([])
      const t = r.totals!
      expect(t, `seed ${s}`).not.toBeNull()
      expect(t.residual, `seed ${s}`).toBe(0n)
      expect(t.ending).toBe(r.cash.reduce((a, c) => a + (c.valueCny ?? 0n), 0n) + r.positions.reduce((a, p) => a + (p.valueCny ?? 0n), 0n))
      expect(t.realized).toBe(r.positions.reduce((a, p) => a + p.realized, 0n))
      expect(t.unrealized).toBe(r.positions.reduce((a, p) => a + (p.unrealized ?? 0n), 0n))
      expect(t.securityFx).toBe(r.positions.reduce((a, p) => a + (p.fx ?? 0n), 0n))
      expect(t.cashFx).toBe(r.cash.reduce((a, c) => a + (c.fx ?? 0n), 0n))
      expect(t.profit).toBe(t.ending - t.netCapital)
    }
  })
})

describe('本机存储与备份', () => {
  const mem = (): Storage & { data: Map<string, string> } => {
    const data = new Map<string, string>()
    return {
      data, get length() { return data.size }, clear: () => data.clear(), key: i => [...data.keys()][i] ?? null,
      getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) }, removeItem: k => { data.delete(k) },
    }
  }
  const good = L([
    e({ kind: 'deposit', currency: 'CNY', amount: '100.00', note: '入金' }),
    e({ kind: 'exchange', currency: 'CNY', amount: '70.00', toCurrency: 'USD', toAmount: '10.00', toRate: '7' }),
  ], [{ currency: 'USD', symbol: 'Q', shares: '1', amount: '0.00' }], { USD: '7.1' })
  it('往返、乐观并发、损坏原文', () => {
    const s = mem()
    expect(readLedger(s)).toEqual({ ledger: null, raw: null })
    const raw = writeLedger(s, good, null)
    expect(s.getItem(STORAGE_KEY)).toBe(raw)
    expect(readLedger(s).ledger).toEqual(good)
    expect(parseBackup(serializeBackup(good))).toEqual(good)
    expect(() => writeLedger(s, good, null)).toThrow(/冲突/)
    expect(s.getItem(STORAGE_KEY)).toBe(raw)
    s.setItem(STORAGE_KEY, '{坏')
    expect(readLedger(s)).toEqual({ ledger: null, raw: '{坏' })
    expect(() => writeLedger(s, good, null)).toThrow(/冲突/)
    expect(s.getItem(STORAGE_KEY)).toBe('{坏')
  })
  it('只写私有键；非法账本不落盘', () => {
    const s = mem()
    s.setItem('plan2026', 'keep')
    writeLedger(s, good, null)
    expect([...s.data.keys()].sort()).toEqual(['plan2026', STORAGE_KEY].sort())
    expect(s.getItem('plan2026')).toBe('keep')
    const s2 = mem()
    expect(() => writeLedger(s2, { ...good, asOf: '2025-01-01' }, null)).toThrow()
    expect(s2.data.size).toBe(0)
  })
  const mutate = (fn: (j: Record<string, any>) => void) => { const j = JSON.parse(serializeBackup(good)); fn(j); return JSON.stringify(j) }
  it.each<[string, (j: Record<string, any>) => void]>([
    ['未知字段', j => { j.extra = 1 }],
    ['原型污染键', j => { j.entries[0].constructor = 'x' }],
    ['金额一位小数', j => { j.entries[0].amount = '100.0' }],
    ['金额超上限', j => { j.entries[0].amount = '1000000000000.00' }],
    ['存款带费用', j => { j.entries[0].fee = '0.01' }],
    ['换汇同币种', j => { j.entries[1].toCurrency = 'CNY' }],
    ['换汇缺转入额', j => { delete j.entries[1].toAmount }],
    ['CNY 汇率 2', j => { j.entries[0].rate = '2' }],
    ['id 重复', j => { j.entries[1].id = j.entries[0].id }],
    ['日期乱序', j => { j.entries[0].date = '2026-02-02'; j.entries[1].date = '2026-02-01' }],
    ['marks 重复', j => { j.marks.push({ ...j.marks[0] }) }],
    ['rates 未知币种', j => { j.rates.EUR = '8' }],
    ['version 2', j => { j.version = 2 }],
  ])('备份拒绝：%s', (_n, fn) => {
    expect(() => parseBackup(mutate(fn))).toThrow()
  })
  it('金额上限恰好通过', () => {
    expect(() => parseBackup(mutate(j => { j.entries[0].amount = '999999999999.99' }))).not.toThrow()
  })
  it('超过 10000 行被拒', () => {
    const j = JSON.parse(serializeBackup(good))
    j.entries = Array.from({ length: 10001 }, (_v, i) => ({ ...j.entries[0], id: `x${i}` }))
    expect(() => parseBackup(JSON.stringify(j))).toThrow(/10000/)
  })
})

describe('契约偏差修复后的回归', () => {
  const dep = (over: Partial<Entry>) => ({ ...L([e({ kind: 'deposit', currency: 'USD', amount: '1.00', ...over })]) })
  it('存储应拒绝汇率 0.0（契约：正数），实际放行', () => {
    expect(() => parseBackup(JSON.stringify(dep({ rate: '0.0' })))).toThrow()
  })
  it('存储应拒绝份额 0.0000（契约：正数），实际放行', () => {
    const l = L([e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '0.0000' })])
    expect(() => parseBackup(JSON.stringify(l))).toThrow()
  })
  it('存储应拒绝 marks 份额 0.0（契约：当前份额为正）', () => {
    const l = L([], [{ currency: 'CNY', symbol: 'A', shares: '0.0', amount: '0.00' }])
    expect(() => parseBackup(JSON.stringify(l))).toThrow()
  })
  it('备注 100 字按 UTF-16 长度（同表单 maxLength），引擎与存储一致', () => {
    const ok = L([e({ kind: 'deposit', currency: 'CNY', amount: '1.00', note: '😀'.repeat(50) })])
    expect(calculate(ok).errors).toEqual([])
    expect(() => parseBackup(JSON.stringify(ok))).not.toThrow()
    const bad = L([e({ kind: 'deposit', currency: 'CNY', amount: '1.00', note: '😀'.repeat(60) })])
    expect(calculate(bad).errors.map(x => x.message).join('|')).toMatch(/备注/)
    expect(() => parseBackup(JSON.stringify(bad))).toThrow()
  })
  it('id 字符集两层一致', () => {
    const l = L([e({ kind: 'deposit', currency: 'CNY', amount: '1.00', id: '带 空格' })])
    expect(calculate(l).errors.length).toBeGreaterThan(0)
    expect(() => parseBackup(JSON.stringify(l))).toThrow()
  })
  it('汇率与份额整数部分超 16 位两层都拒绝', () => {
    const r = L([e({ kind: 'deposit', currency: 'USD', amount: '1.00', rate: '12345678901234567' })])
    expect(calculate(r).errors.length).toBeGreaterThan(0)
    expect(() => parseBackup(JSON.stringify(r))).toThrow()
    const s = L([e({ kind: 'opening', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '12345678901234567' })])
    expect(calculate(s).errors.length).toBeGreaterThan(0)
    expect(() => parseBackup(JSON.stringify(s))).toThrow()
    const okr = L([e({ kind: 'deposit', currency: 'USD', amount: '1.00', rate: '1234567890123456.12345678' })])
    expect(calculate(okr).errors).toEqual([])
    expect(() => parseBackup(JSON.stringify(okr))).not.toThrow()
  })
})
