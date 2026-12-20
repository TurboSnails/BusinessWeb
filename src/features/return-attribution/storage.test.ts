import { describe, expect, it } from 'vitest'
import { emptyLedger, type Entry, type Ledger } from './types'
import {
  STORAGE_KEY,
  parseBackup,
  readLedger,
  serializeBackup,
  writeLedger,
} from './storage'

function memoryStorage(initial: Record<string, string> = {}): Storage & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    get length() { return Object.keys(data).length },
    clear() { for (const k of Object.keys(data)) delete data[k] },
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null },
    setItem(k, v) { data[k] = String(v) },
    removeItem(k) { delete data[k] },
    key() { return null },
  }
}

const asOf = '2026-12-17'

function baseLedger(over: Partial<Ledger> = {}): Ledger {
  return {
    version: 1,
    asOf,
    entries: [],
    marks: [],
    rates: {},
    ...over,
  }
}

function entry(over: Partial<Entry> & Pick<Entry, 'id' | 'kind'>): Entry {
  return {
    date: '2026-12-01',
    currency: 'CNY',
    amount: '1000.00',
    rate: '1',
    fee: '0.00',
    tax: '0.00',
    ...over,
  }
}

describe('STORAGE_KEY', () => {
  it('使用私有新键，不碰旧持仓键名', () => {
    expect(STORAGE_KEY).toBe('businessweb:return-attribution:v1')
    expect(STORAGE_KEY).not.toMatch(/plan2026|candidates|owner|holdings/i)
  })
})

describe('parseBackup / serializeBackup', () => {
  it('空账本往返', () => {
    const ledger = emptyLedger(asOf)
    const text = serializeBackup(ledger)
    expect(parseBackup(text)).toEqual(ledger)
  })

  it('保留外汇和份额精度，人民币汇率统一为核算所需的 1', () => {
    const ledger = baseLedger({
      entries: [
        entry({
          id: 'e1',
          kind: 'buy',
          currency: 'USD',
          amount: '10.50',
          rate: '7.10000000',
          fee: '0.10',
          tax: '0.00',
          symbol: 'AAPL',
          shares: '1.5000',
        }),
        entry({
          id: 'e2',
          kind: 'deposit',
          currency: 'CNY',
          amount: '100.00',
          rate: '1.0',
          date: '2026-12-02',
        }),
      ],
      rates: { CNY: '1.00', USD: '7.10000000' },
      marks: [{ currency: 'USD', symbol: 'AAPL', shares: '1.5000', amount: '0.00' }],
    })
    expect(parseBackup(serializeBackup(ledger))).toEqual({
      ...ledger,
      entries: [ledger.entries[0], { ...ledger.entries[1], rate: '1' }],
      rates: { CNY: '1', USD: '7.10000000' },
    })
  })

  it('损坏 JSON / 未知字段 / 原型污染键抛中文 Error', () => {
    expect(() => parseBackup('{')).toThrow(/合法 JSON/)
    expect(() => parseBackup(JSON.stringify({ version: 1, asOf, entries: [], marks: [], rates: {}, extra: 1 }))).toThrow(/未知字段/)
    // 用原文键，避免对象字面量 __proto__ 被当成原型赋值
    expect(() => parseBackup(`{"version":1,"asOf":"${asOf}","entries":[],"marks":[],"rates":{"__proto__":{"x":1}}}`)).toThrow(/非法键|未知字段/)
    expect(() => parseBackup(`{"version":1,"asOf":"${asOf}","entries":[{"id":"e1","date":"2026-12-01","kind":"deposit","currency":"CNY","amount":"1.00","rate":"1","fee":"0.00","tax":"0.00","constructor":1}],"marks":[],"rates":{}}`)).toThrow(/非法键|未知字段/)
  })

  it('拒绝重复流水编号、乱序日期、晚于估值日、超额流水', () => {
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [
        entry({ id: 'dup', kind: 'deposit' }),
        entry({ id: 'dup', kind: 'withdraw', date: '2026-12-02' }),
      ],
    })))).toThrow(/编号重复/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [
        entry({ id: 'a', kind: 'deposit', date: '2026-12-02' }),
        entry({ id: 'b', kind: 'deposit', date: '2026-12-01' }),
      ],
    })))).toThrow(/升序/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'a', kind: 'deposit', date: '2026-12-18' })],
    })))).toThrow(/晚于估值日/)

    const tooMany = baseLedger({
      entries: Array.from({ length: 10001 }, (_, i) => entry({
        id: `id_${i}`,
        kind: 'deposit',
        date: '2026-12-01',
      })),
    })
    expect(() => parseBackup(JSON.stringify(tooMany))).toThrow(/10000/)
  })

  it('校验 kind 字段契约：symbol/shares/fee/tax/exchange', () => {
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'b', kind: 'buy' })],
    })))).toThrow(/证券代码/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'd', kind: 'dividend', symbol: 'AAPL', shares: '1' })],
    })))).toThrow(/份额/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'w', kind: 'withdraw', fee: '1.00', tax: '0.00' })],
    })))).toThrow(/0\.00/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({
        id: 'x',
        kind: 'exchange',
        currency: 'USD',
        amount: '10.00',
        rate: '7.2',
        fee: '0.00',
        tax: '0.00',
        toCurrency: 'USD',
        toAmount: '10.00',
        toRate: '7.2',
      })],
    })))).toThrow(/必须不同/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({
        id: 'x2',
        kind: 'exchange',
        currency: 'USD',
        amount: '10.00',
        rate: '7.2',
        toCurrency: 'CNY',
        toAmount: '72.00',
        toRate: '1',
      })],
    })))).not.toThrow()

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'f', kind: 'fee', amount: '1.00' })],
    })))).not.toThrow()
  })

  it('金额上限、零金额、非法代码与备注长度', () => {
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'z', kind: 'deposit', amount: '0.00' })],
    })))).toThrow(/金额/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'big', kind: 'deposit', amount: '1000000000000.00' })],
    })))).toThrow(/金额/)

    expect(parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'ok', kind: 'deposit', amount: '999999999999.99' })],
    }))).entries[0].amount).toBe('999999999999.99')

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 's', kind: 'buy', symbol: 'aapl', shares: '1' })],
    })))).toThrow(/证券代码/)

    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'n', kind: 'deposit', note: 'x'.repeat(101) })],
    })))).toThrow(/备注/)
  })

  it('marks 允许市值 0，currency+symbol 唯一，份额可与流水不符', () => {
    const ledger = baseLedger({
      entries: [entry({ id: 'o', kind: 'opening', symbol: 'BABA', shares: '10', amount: '500.00' })],
      marks: [
        { currency: 'CNY', symbol: 'BABA', shares: '9', amount: '0.00' },
      ],
    })
    expect(parseBackup(serializeBackup(ledger)).marks[0].shares).toBe('9')

    expect(() => parseBackup(JSON.stringify(baseLedger({
      marks: [
        { currency: 'USD', symbol: 'A', shares: '1', amount: '1.00' },
        { currency: 'USD', symbol: 'A', shares: '2', amount: '2.00' },
      ],
    })))).toThrow(/重复证券/)
  })

  it('rates 不全可暂存；缺估值也可', () => {
    const ledger = baseLedger({
      entries: [entry({ id: 'u', kind: 'deposit', currency: 'USD', amount: '1.00', rate: '7.1' })],
      rates: { USD: '7.1' },
    })
    expect(parseBackup(serializeBackup(ledger)).rates.CNY).toBeUndefined()
  })

  it('买卖流水的关联判断合法往返，缺省字段不写入', () => {
    const linked = {
      market: 'ndx' as const,
      code: 'AAPL',
      at: '2026-12-03T02:00:00.000Z',
    }
    const ledger = baseLedger({
      entries: [
        entry({ id: 'b', kind: 'buy', currency: 'USD', rate: '7.1', symbol: 'AAPL', shares: '10', decision: linked }),
        entry({ id: 's', kind: 'sell', date: '2026-12-02', currency: 'USD', rate: '7.1', symbol: 'AAPL', shares: '5', decision: { ...linked, market: 'us' } }),
      ],
    })
    expect(parseBackup(serializeBackup(ledger))).toEqual(ledger)
    expect(parseBackup(serializeBackup(baseLedger({
      entries: [entry({ id: 'plain', kind: 'buy', symbol: 'AAPL', shares: '1' })],
    }))).entries[0].decision).toBeUndefined()
  })

  it('非买卖带 decision、多余键、坏 at 均报错', () => {
    const decision = { market: 'us', code: 'AAPL', at: '2026-12-03T02:00:00.000Z' }
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'o', kind: 'opening', symbol: 'AAPL', shares: '1', decision } as Entry)],
    })))).toThrow(/不得关联判断/)
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({ id: 'd', kind: 'deposit', decision } as Entry)],
    })))).toThrow(/不得关联判断/)
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({
        id: 'x',
        kind: 'buy',
        symbol: 'AAPL',
        shares: '1',
        decision: { ...decision, extra: 1 } as Entry['decision'],
      })],
    })))).toThrow(/未知字段/)
    expect(() => parseBackup(JSON.stringify(baseLedger({
      entries: [entry({
        id: 'bad',
        kind: 'sell',
        symbol: 'AAPL',
        shares: '1',
        decision: { market: 'us', code: 'AAPL', at: 'not-a-time' },
      })],
    })))).toThrow(/时间不合法/)
    expect(parseBackup(JSON.stringify(baseLedger({
      entries: [entry({
        id: 'gspc',
        kind: 'buy',
        currency: 'USD',
        rate: '7.1',
        symbol: 'GSPC',
        shares: '1',
        decision: { market: 'adr', code: '^GSPC', at: '2026-12-03T02:00:00.000Z' },
      })],
    }))).entries[0].decision).toEqual({ market: 'adr', code: '^GSPC', at: '2026-12-03T02:00:00.000Z' })
    expect(parseBackup(JSON.stringify(baseLedger({
      entries: [entry({
        id: 'long-at',
        kind: 'buy',
        symbol: 'AAPL',
        shares: '1',
        decision: { market: 'us', code: 'AAPL', at: '2026-12-03T10:00:00.000000+08:00' },
      })],
    }))).entries[0].decision?.at).toBe('2026-12-03T10:00:00.000000+08:00')
  })
})

describe('readLedger / writeLedger', () => {
  it('无数据返回双 null；写入后可读；冲突不覆盖', () => {
    const s = memoryStorage()
    expect(readLedger(s)).toEqual({ ledger: null, raw: null })

    const ledger = emptyLedger(asOf)
    const raw = writeLedger(s, ledger, null)
    expect(s.data[STORAGE_KEY]).toBe(raw)
    expect(readLedger(s)).toEqual({ ledger, raw })

    const next = baseLedger({
      entries: [entry({ id: 'e1', kind: 'deposit' })],
    })
    expect(() => writeLedger(s, next, null)).toThrow(/冲突/)
    expect(s.data[STORAGE_KEY]).toBe(raw)

    const raw2 = writeLedger(s, next, raw)
    expect(readLedger(s).ledger).toEqual(next)
    expect(raw2).toBe(s.data[STORAGE_KEY])
  })

  it('损坏本机原文：read 返回 raw 且 ledger 为 null，不抛；写坏账本不落盘', () => {
    const s = memoryStorage({ [STORAGE_KEY]: '{坏' })
    const got = readLedger(s)
    expect(got.ledger).toBeNull()
    expect(got.raw).toBe('{坏')

    const before = s.data[STORAGE_KEY]
    expect(() => writeLedger(s, { version: 2 as 1, asOf, entries: [], marks: [], rates: {} }, before)).toThrow()
    expect(s.data[STORAGE_KEY]).toBe(before)
  })

  it('不读写其他键', () => {
    const s = memoryStorage({ 'plan2026:cashflow': '{"x":1}', 'rn-candidates': '[]' })
    writeLedger(s, emptyLedger(asOf), null)
    expect(s.data['plan2026:cashflow']).toBe('{"x":1}')
    expect(s.data['rn-candidates']).toBe('[]')
    expect(Object.keys(s.data).filter(k => k !== 'plan2026:cashflow' && k !== 'rn-candidates')).toEqual([STORAGE_KEY])
  })
})
