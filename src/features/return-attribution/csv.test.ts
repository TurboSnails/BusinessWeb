import { describe, expect, it } from 'vitest'
import {
  CSV_HEADERS,
  MAX_CSV_BYTES,
  applyCsvImport,
  buildTemplateCsv,
  parseCsv,
  previewCsvEntries,
} from './csv'
import { emptyLedger, type Entry, type Ledger } from './types'

const TODAY = '2026-12-17'

function csv(body: string): string {
  return `${CSV_HEADERS.join(',')}\r\n${body}`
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

describe('parseCsv', () => {
  it('处理引号、逗号与 CRLF', () => {
    const rows = parseCsv('a,b\r\n"x,y","z""z"\n1,2\n')
    expect(rows).toEqual([
      ['a', 'b'],
      ['x,y', 'z"z'],
      ['1', '2'],
    ])
  })

  it('剥离 BOM', () => {
    expect(parseCsv('\uFEFFa,b\nc,d')).toEqual([['a', 'b'], ['c', 'd']])
  })

  it('引号未闭合抛错', () => {
    expect(() => parseCsv('"a,b')).toThrow(/引号未闭合/)
  })
})

describe('buildTemplateCsv', () => {
  it('含 BOM、固定中文表头与说明行', () => {
    const text = buildTemplateCsv()
    expect(text.startsWith('\uFEFF')).toBe(true)
    expect(text).toContain('# 本模板用于批量导入')
    expect(text).toContain(CSV_HEADERS.join(','))
    expect(text).toContain('入金')
    expect(() => previewCsvEntries(text)).toThrow(/没有可导入的流水/)
    expect(text).not.toMatch(/fetch|http|localStorage/i)
  })
})

describe('previewCsvEntries + applyCsvImport', () => {
  it('追加流水、稳定排序、清空 marks/rates 并抬升 asOf', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-01',
      entries: [
        entry({ id: 'e1', kind: 'deposit', date: '2026-12-01', amount: '5000.00' }),
        entry({ id: 'e2', kind: 'deposit', date: '2026-12-10', amount: '100.00' }),
      ],
      marks: [{ currency: 'CNY', symbol: 'AAA', shares: '1', amount: '1.00' }],
      rates: { USD: '7.2' },
    }
    const text = csv([
      '2026-12-05,入金,CNY,200.00,1,0.00,0.00,,,,,,中途',
      '2026-12-12,入金,CNY,300.00,1,0.00,0.00,,,,,,新',
    ].join('\r\n'))
    const preview = previewCsvEntries(text)
    expect(preview).toHaveLength(2)
    const next = applyCsvImport(ledger, preview, TODAY)
    expect(next.marks).toEqual([])
    expect(next.rates).toEqual({})
    expect(next.asOf).toBe('2026-12-12')
    expect(next.entries.map(e => e.date)).toEqual([
      '2026-12-01', '2026-12-05', '2026-12-10', '2026-12-12',
    ])
    expect(next.entries.map(e => e.amount)).toEqual([
      '5000.00', '200.00', '100.00', '300.00',
    ])
    // 同日前：原有在前，新导入在后（稳定）
    expect(next.entries[0]!.id).toBe('e1')
  })

  it('跳过 # 说明行，规范化金额与证券代码', () => {
    const text = [
      '# 说明',
      CSV_HEADERS.join(','),
      '2026-06-01,买入,USD,800.5,7.1,1.2,0,aapl,10.5,,,,,备注里有,逗号应拆列失败',
    ].join('\n')
    // 备注含未加引号逗号会多列
    expect(() => previewCsvEntries(text)).toThrow(/列数/)

    const ok = [
      '# 说明',
      CSV_HEADERS.join(','),
      '2026-06-01,买入,USD,800.5,7.1,1.2,0,aapl,10.5,,,,"备注,含逗号"',
    ].join('\n')
    const ledger: Ledger = {
      ...emptyLedger('2026-06-01'),
      entries: [
        entry({ id: 'd', kind: 'deposit', date: '2026-05-01', amount: '10000.00' }),
        entry({
          id: 'x', kind: 'exchange', date: '2026-05-02', amount: '7000.00',
          toCurrency: 'USD', toAmount: '1000.00', toRate: '7',
        }),
      ],
    }
    const preview = previewCsvEntries(ok)
    expect(preview[0]!.entry).toMatchObject({
      kind: 'buy',
      amount: '800.50',
      fee: '1.20',
      tax: '0.00',
      symbol: 'AAPL',
      shares: '10.5',
      note: '备注,含逗号',
    })
    const next = applyCsvImport(ledger, preview, TODAY)
    expect(next.entries).toHaveLength(3)
    expect(next.marks).toEqual([])
  })

  it('禁止与已有流水内容重复', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-01',
      entries: [entry({ id: 'e1', kind: 'deposit', amount: '1000.00', note: '同' })],
      marks: [],
      rates: {},
    }
    const text = csv('2026-12-01,入金,CNY,1000.00,1,0.00,0.00,,,,,,同')
    const preview = previewCsvEntries(text)
    expect(() => applyCsvImport(ledger, preview, TODAY)).toThrow(/禁止重复导入/)
  })

  it('禁止文件内重复行', () => {
    const text = csv([
      '2026-12-01,入金,CNY,1000.00,1,0.00,0.00,,,,,,',
      '2026-12-01,入金,CNY,1000.00,1,0.00,0.00,,,,,,',
    ].join('\n'))
    const preview = previewCsvEntries(text)
    expect(() => applyCsvImport(emptyLedger('2026-12-01'), preview, TODAY)).toThrow(/文件内其他行重复/)
  })

  it('换汇与非法类型/人民币汇率校验', () => {
    expect(() => previewCsvEntries(csv(
      '2026-12-01,换汇,CNY,100.00,1,0.00,0.00,,,CNY,10.00,1,',
    ))).toThrow(/转入与转出币种必须不同/)

    expect(() => previewCsvEntries(csv(
      '2026-12-01,入金,CNY,100.00,1.1,0.00,0.00,,,,,,',
    ))).toThrow(/人民币汇率必须为 1/)

    expect(() => previewCsvEntries(csv(
      '2026-12-01,神秘,CNY,100.00,1,0.00,0.00,,,,,,',
    ))).toThrow(/类型不合法/)
  })

  it('超大体积拒绝', () => {
    const huge = `${'x'.repeat(MAX_CSV_BYTES + 1)}`
    expect(() => previewCsvEntries(huge)).toThrow(/KB/)
  })

  it('engine 校验：现金不足时 apply 失败', () => {
    const text = csv('2026-12-01,买入,CNY,100.00,1,0.00,0.00,AAA,1,,,,')
    const preview = previewCsvEntries(text)
    expect(() => applyCsvImport(emptyLedger('2026-12-01'), preview, TODAY)).toThrow()
  })
})
