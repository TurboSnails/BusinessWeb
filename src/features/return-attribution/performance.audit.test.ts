/**
 * 独立手算审计：覆盖同额复投换汇、期初本金、出入金前估值、历史编辑作废、TWR/XIRR。
 * 金额均为人民币分；收益率小数（0.1=10%）。不改业务代码。
 */
import { describe, expect, it } from 'vitest'
import { revise, preserveFlowValues, validateBook } from './book'
import { applyCsvImport, CSV_HEADERS, previewCsvEntries } from './csv'
import { calculate } from './engine'
import { compare, MAX_LOOKBACK, percent, performance } from './performance'
import { parseBackup, serializeBackup } from './storage'
import { twr } from './twr'
import type { BenchmarkSeries } from './benchmarkData'
import type { Entry, ExternalFlow, Ledger } from './types'
import { xirr } from './xirr'

const fee0 = { fee: '0.00', tax: '0.00' } as const
const entry = (p: Partial<Entry> & Pick<Entry, 'id' | 'kind' | 'currency' | 'amount' | 'date'>): Entry => ({
  rate: p.currency === 'CNY' ? '1' : '7',
  ...fee0,
  ...p,
})

const flow = (
  id: string,
  date: string,
  amount: bigint,
  before: bigint | null,
  kind: ExternalFlow['kind'] = 'deposit',
  source: ExternalFlow['source'] = 'manual',
): ExternalFlow => ({ id, date, kind, amount, before, source, minimum: 0n })

// ---------------------------------------------------------------------------
// 同额复投基准：价格×中间价 → 人民币单位净值；份额允许小数，终值四舍五入到分
// ---------------------------------------------------------------------------
describe('同额复投基准换汇（compare）', () => {
  const series: BenchmarkSeries = {
    source: 'audit-hand',
    prices: [
      ['2026-01-02', 100],
      ['2026-04-01', 110],
      ['2026-07-01', 120],
    ],
    fx: [
      ['2026-01-02', 7],
      ['2026-04-01', 7.1],
      ['2026-07-01', 7.2],
    ],
  }
  // 单位人民币价：700 / 781 / 864

  it('单笔投入：份额=金额/期初cny，终值 round(份额×期末cny)，累计=期末/期初−1', () => {
    // 1400.00 CNY @700 → 200 份；期末 200×864=172800；累计 864/700−1
    const flows = [flow('d1', '2026-01-02', 1400_00n, 0n, 'deposit', 'initial')]
    const r = compare(flows, '2026-07-01', series, true)
    expect(r.reason).toBe('')
    expect(r.ending).toBe(1728_00n)
    expect(r.profit).toBe(328_00n)
    expect(r.cumulative).toBeCloseTo(864 / 700 - 1, 12)
    // 180 天：ACT/365 年化 (1728/1400)^(365/180)−1
    const days = (Date.parse('2026-07-01') - Date.parse('2026-01-02')) / 86400000
    expect(days).toBe(180)
    expect(r.annual).toBeCloseTo(Math.pow(1728 / 1400, 365 / 180) - 1, 10)
    expect(r.prices.map(p => [p.date, p.cny])).toEqual([
      ['2026-01-02', 700],
      ['2026-07-01', 864],
    ])
  })

  it('两笔同额申购（换汇后单位价变）：各买 100 份，终值 200×864', () => {
    // 700.00@700→100；781.00@781→100；期末 172800；本金 148100；盈 24700
    const flows = [
      flow('a', '2026-01-02', 700_00n, 0n, 'deposit', 'initial'),
      flow('b', '2026-04-01', 781_00n, 700_00n, 'deposit', 'manual'),
    ]
    const r = compare(flows, '2026-07-01', series, true)
    expect(r.ending).toBe(1728_00n)
    expect(r.profit).toBe(247_00n)
    expect(r.cumulative).toBeCloseTo(864 / 700 - 1, 12)
    const irr = xirr([
      { date: '2026-01-02', amount: -700_00n },
      { date: '2026-04-01', amount: -781_00n },
      { date: '2026-07-01', amount: 1728_00n },
    ])
    expect(r.annual).toBeCloseTo(irr.rate!, 12)
  })

  it('人民币基准 foreign=false：fx 恒为 1，不读中间价序列', () => {
    const cny: BenchmarkSeries = {
      source: 'cny',
      prices: [['2026-01-02', 3000], ['2026-06-30', 3300]],
      fx: [],
    }
    const r = compare([flow('a', '2026-01-02', 3000_00n, 0n)], '2026-06-30', cny, false)
    expect(r.ending).toBe(3300_00n)
    expect(r.profit).toBe(300_00n)
    expect(r.cumulative).toBeCloseTo(0.1, 12)
    expect(r.prices.every(p => p.fx === 1)).toBe(true)
  })

  it('出金超过模拟余额拒绝；向过去 lookback≤MAX_LOOKBACK', () => {
    const over = compare(
      [flow('a', '2026-01-02', 100_00n, 0n), flow('b', '2026-04-01', -200_00n, 100_00n, 'withdraw')],
      '2026-07-01',
      series,
      true,
    )
    expect(over.ending).toBeNull()
    expect(over.reason).toMatch(/出金超过/)

    const sparse: BenchmarkSeries = {
      source: 'sparse',
      prices: [['2026-01-02', 10]],
      fx: [['2026-01-02', 7]],
    }
    const okDate = new Date(Date.UTC(2026, 0, 2 + MAX_LOOKBACK)).toISOString().slice(0, 10)
    const badDate = new Date(Date.UTC(2026, 0, 2 + MAX_LOOKBACK + 1)).toISOString().slice(0, 10)
    expect(compare([flow('a', okDate, 70_00n, 0n)], okDate, sparse, true).ending).toBe(70_00n)
    expect(compare([flow('a', badDate, 70_00n, 0n)], badDate, sparse, true).reason).toMatch(/缺少有效/)
  })

  it('percent 格式：正负与极小值', () => {
    expect(percent(0.1)).toBe('+10.00%')
    expect(percent(-0.1)).toBe('−10.00%')
    expect(percent(0)).toBe('0.00%')
    expect(percent(0.1 + 0.2 - 0.3, ' 个百分点')).toBe('0.00 个百分点')
    expect(percent(0.00001)).toBe('+<0.01%')
    expect(percent(null)).toBe('—')
  })
})

// ---------------------------------------------------------------------------
// 期初本金 + 出入金前估值（engine.flows）
// ---------------------------------------------------------------------------
describe('期初本金与出入金前估值（engine）', () => {
  it('首日 opening+deposit 同组 initial：before 为累计已入本金', () => {
    // opening 1000 HKD@0.9 = 900.00；随后同日 deposit 1000 CNY
    // 首笔 before=0 source=initial；次笔 before=90000 source=initial（deposits 已含 opening）
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-06-30',
      rates: { HKD: '0.95' },
      marks: [{ currency: 'HKD', symbol: '0700', shares: '10', amount: '1100.00' }],
      entries: [
        entry({ id: 'o1', date: '2026-01-05', kind: 'opening', currency: 'HKD', amount: '1000.00', rate: '0.9', symbol: '0700', shares: '10' }),
        entry({ id: 'd1', date: '2026-01-05', kind: 'deposit', currency: 'CNY', amount: '1000.00' }),
      ],
    }
    const r = calculate(ledger)
    expect(r.errors).toEqual([])
    expect(r.flows).toEqual([
      expect.objectContaining({ id: 'o1', kind: 'opening', amount: 900_00n, before: 0n, source: 'initial' }),
      expect.objectContaining({ id: 'd1', kind: 'deposit', amount: 1000_00n, before: 900_00n, source: 'initial' }),
    ])
    // 期末：现金 1000 + 证券 1100×0.95=1045 → 2045；本金 1900；盈 145
    expect(r.totals).toMatchObject({
      deposits: 1900_00n, ending: 2045_00n, profit: 145_00n, residual: 0n,
    })
  })

  it('纯现金账户：变动前估值由已知现金推算 source=cash', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-03-31',
      rates: {},
      marks: [],
      entries: [
        entry({ id: 'd1', date: '2026-01-10', kind: 'deposit', currency: 'CNY', amount: '1000.00' }),
        entry({ id: 'w1', date: '2026-02-10', kind: 'withdraw', currency: 'CNY', amount: '200.00' }),
        entry({ id: 'd2', date: '2026-03-10', kind: 'deposit', currency: 'CNY', amount: '50.00' }),
      ],
    }
    const r = calculate(ledger)
    expect(r.errors).toEqual([])
    expect(r.flows).toEqual([
      expect.objectContaining({ id: 'd1', before: 0n, source: 'initial', amount: 1000_00n }),
      expect.objectContaining({ id: 'w1', before: 1000_00n, source: 'cash', amount: -200_00n }),
      expect.objectContaining({ id: 'd2', before: 800_00n, source: 'cash', amount: 50_00n }),
    ])
    expect(r.totals).toMatchObject({ ending: 850_00n, netCapital: 850_00n, profit: 0n, residual: 0n })
  })

  it('持仓期间入金：现金推算不足，须 manual flowValues；冲突拒绝', () => {
    const base: Ledger = {
      version: 1,
      asOf: '2026-06-30',
      rates: {},
      marks: [{ currency: 'CNY', symbol: 'A', shares: '10', amount: '1200.00' }],
      entries: [
        entry({ id: 'd0', date: '2026-01-01', kind: 'deposit', currency: 'CNY', amount: '1000.00' }),
        entry({ id: 'b1', date: '2026-01-02', kind: 'buy', currency: 'CNY', amount: '800.00', symbol: 'A', shares: '10' }),
        entry({ id: 'd1', date: '2026-03-01', kind: 'deposit', currency: 'CNY', amount: '100.00' }),
      ],
    }
    const miss = calculate(base)
    expect(miss.errors).toEqual([])
    expect(miss.flows!.find(f => f.id === 'd1')).toMatchObject({
      before: null, source: 'missing', minimum: 200_00n, // 买入后剩现金 200
    })

    const ok = calculate({
      ...base,
      flowValues: [{ id: 'd1', amount: '1100.00' }], // ≥现金 200，含证券市值手填
    })
    expect(ok.errors).toEqual([])
    expect(ok.flows!.find(f => f.id === 'd1')).toMatchObject({
      before: 1100_00n, source: 'manual', minimum: 200_00n,
    })

    // 手填低于已知现金 → 冲突
    const low = calculate({ ...base, flowValues: [{ id: 'd1', amount: '100.00' }] })
    expect(low.errors.map(e => e.message).join('|')).toMatch(/冲突|低于/)
    expect(low.totals).toBeNull()

    // initial/cash 场景不应残留 flowValues
    const cashOnly: Ledger = {
      version: 1, asOf: '2026-02-01', rates: {}, marks: [],
      entries: [
        entry({ id: 'a', date: '2026-01-01', kind: 'deposit', currency: 'CNY', amount: '100.00' }),
        entry({ id: 'b', date: '2026-02-01', kind: 'deposit', currency: 'CNY', amount: '10.00' }),
      ],
      flowValues: [{ id: 'b', amount: '100.00' }],
    }
    expect(calculate(cashOnly).errors.map(e => e.message).join('|')).toMatch(/冲突|低于/)
  })

  it('storage 规整 flowValues；非法 id／非外部流水／重复拒绝', () => {
    const good: Ledger = {
      version: 1, asOf: '2026-02-01', rates: {}, marks: [],
      entries: [
        entry({ id: 'a', date: '2026-01-01', kind: 'deposit', currency: 'CNY', amount: '100.00' }),
        entry({ id: 'b', date: '2026-02-01', kind: 'deposit', currency: 'CNY', amount: '10.00' }),
      ],
      flowValues: [{ id: 'b', amount: '105.00' }],
    }
    expect(parseBackup(serializeBackup(good)).flowValues).toEqual([{ id: 'b', amount: '105.00' }])
    expect(() => parseBackup(JSON.stringify({
      ...good, flowValues: [{ id: 'nope', amount: '1.00' }],
    }))).toThrow(/找不到|重复/)
    expect(() => parseBackup(JSON.stringify({
      ...good,
      entries: [...good.entries, entry({ id: 'c', date: '2026-02-01', kind: 'fee', currency: 'CNY', amount: '1.00' })],
      flowValues: [{ id: 'c', amount: '1.00' }],
    }))).toThrow(/找不到|重复/)
  })
})

// ---------------------------------------------------------------------------
// 历史编辑作废 flowValues（book.preserveFlowValues / revise / csv）
// ---------------------------------------------------------------------------
describe('历史编辑作废出入金前估值', () => {
  const book: Ledger = {
    version: 1,
    asOf: '2026-06-30',
    rates: {},
    marks: [],
    entries: [
      entry({ id: 'a', date: '2026-01-01', kind: 'deposit', currency: 'CNY', amount: '1000.00' }),
      entry({ id: 'b', date: '2026-03-01', kind: 'deposit', currency: 'CNY', amount: '200.00', note: '旧' }),
      entry({ id: 'c', date: '2026-05-01', kind: 'withdraw', currency: 'CNY', amount: '50.00' }),
    ],
    flowValues: [
      { id: 'b', amount: '1100.00' },
      { id: 'c', amount: '1300.00' },
    ],
  }

  it('改备注：前缀未变，保留全部 flowValues', () => {
    const entries = book.entries.map(e => e.id === 'b' ? { ...e, note: '新备注' } : e)
    expect(preserveFlowValues(book, entries).flowValues).toEqual(book.flowValues)
    const next = revise(book, 'b', { ...book.entries[1], note: '新备注' })
    expect(next.flowValues).toEqual(book.flowValues)
  })

  it('只改关联判断：和改备注一样不动余额，保留全部 flowValues', () => {
    const linked: Ledger = {
      ...book,
      entries: [
        entry({ id: 'buy1', date: '2026-01-15', kind: 'buy', currency: 'CNY', amount: '100.00', symbol: 'AAA', shares: '1' }),
        ...book.entries,
      ],
    }
    const entries = linked.entries.map(e => e.id === 'buy1'
      ? { ...e, decision: { market: 'cn' as const, code: 'AAA', at: '2026-01-10T00:00:00.000Z' } }
      : e)
    expect(preserveFlowValues(linked, entries).flowValues).toEqual(linked.flowValues)
  })

  it('改金额：自该笔起作废后续估值，仅保留未受影响前缀', () => {
    // 改 b 的金额 → a 未变可保留其估值（若有）；b/c 作废
    const next = revise(book, 'b', { ...book.entries[1], amount: '250.00' })
    expect(next.flowValues).toEqual([])
    // 改 c：a、b 前缀完整 → 保留 b
    const onlyC = revise(book, 'c', { ...book.entries[2], amount: '60.00' })
    expect(onlyC.flowValues).toEqual([{ id: 'b', amount: '1100.00' }])
  })

  it('删除中段流水：后续估值作废', () => {
    const next = revise(book, 'b', null)
    expect(next.entries.map(e => e.id)).toEqual(['a', 'c'])
    expect(next.flowValues).toEqual([])
  })

  it('CSV 追加导入经 preserveFlowValues：前缀不变则保留旧估值，并清空 marks', () => {
    const text = `${CSV_HEADERS.join(',')}\r\n2026-06-15,入金,CNY,30.00,1,0.00,0.00,,,,,,审计`
    // 持仓账本才能让 b/c 的 manual 有意义；这里纯现金 + 多余 flowValues 在 validate 前会被 preserve
    // 用带证券的账本：改用持仓场景
    const held: Ledger = {
      version: 1,
      asOf: '2026-06-30',
      rates: {},
      marks: [{ currency: 'CNY', symbol: 'A', shares: '1', amount: '100.00' }],
      entries: [
        entry({ id: 'a', date: '2026-01-01', kind: 'deposit', currency: 'CNY', amount: '500.00' }),
        entry({ id: 'buy', date: '2026-01-02', kind: 'buy', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '1' }),
        entry({ id: 'b', date: '2026-03-01', kind: 'deposit', currency: 'CNY', amount: '50.00' }),
      ],
      flowValues: [{ id: 'b', amount: '450.00' }],
    }
    const preview = previewCsvEntries(text)
    const next = applyCsvImport(held, preview, '2026-12-17')
    expect(next.marks).toEqual([])
    expect(next.rates).toEqual({})
    // 前缀 a,buy,b 未改，新行插在末尾 → 保留 b 的估值
    expect(next.flowValues).toEqual([{ id: 'b', amount: '450.00' }])
    expect(next.entries.map(e => e.kind)).toEqual(['deposit', 'buy', 'deposit', 'deposit'])
  })
})

// ---------------------------------------------------------------------------
// performance 封装：缺 before → TWR 拒；XIRR 仍可算
// ---------------------------------------------------------------------------
describe('performance 封装', () => {
  it('齐全 before：TWR 与年化同时给出', () => {
    // 1000→1100（+10%）；再入 900→2000；期末 2200（+10%）⇒ 链接 0.21
    const flows = [
      flow('a', '2025-01-01', 1000_00n, 0n, 'deposit', 'initial'),
      flow('b', '2025-07-01', 900_00n, 1100_00n),
    ]
    const p = performance(flows, '2026-01-01', 2200_00n)
    expect(p.missing).toEqual([])
    expect(p.linked.rate).toBeCloseTo(0.21, 12)
    expect(p.annual.rate).toBeCloseTo(
      xirr([
        { date: '2025-01-01', amount: -1000_00n },
        { date: '2025-07-01', amount: -900_00n },
        { date: '2026-01-01', amount: 2200_00n },
      ]).rate!,
      12,
    )
    expect(p.span).toBe(365)
  })

  it('缺 before：linked 拒绝；annual 仍按现金流算', () => {
    const flows = [
      flow('a', '2025-01-01', 100_00n, 0n),
      flow('b', '2025-07-01', 50_00n, null),
    ]
    const p = performance(flows, '2026-01-01', 160_00n)
    expect(p.missing).toHaveLength(1)
    expect(p.linked.rate).toBeNull()
    expect(p.linked.reason).toMatch(/缺少资金变动前/)
    expect(p.annual.rate).not.toBeNull()
  })

  it('缺期末：annual 拒绝', () => {
    const p = performance([flow('a', '2025-01-01', 100_00n, 0n)], '2026-01-01', null)
    expect(p.annual.rate).toBeNull()
    expect(p.annual.reason).toMatch(/期末/)
  })
})

// ---------------------------------------------------------------------------
// TWR 手算与边界（独立样例，不复用 twr.test 数字）
// ---------------------------------------------------------------------------
describe('TWR 手算与边界', () => {
  it('三段几何链接：(1.05)×(0.96)×(1.25)−1', () => {
    // 200→210；入 90→300→288；出 −88→200→250
    const r = twr(
      [
        { id: '1', date: '2026-01-15', amount: 200_00n, before: 0n },
        { id: '2', date: '2026-02-15', amount: 90_00n, before: 210_00n },
        { id: '3', date: '2026-03-15', amount: -88_00n, before: 288_00n },
      ],
      '2026-04-15',
      250_00n,
    )
    expect(r.reason).toBe('')
    expect(r.segments.map(s => s.rate)).toEqual([0.05, -0.04, 0.25])
    expect(r.rate).toBeCloseTo(1.05 * 0.96 * 1.25 - 1, 12)
  })

  it('真正亏光与取空再投可区分', () => {
    expect(twr([{ id: 'a', date: '2026-01-01', amount: 50_00n, before: 0n }], '2026-02-01', 0n).rate).toBe(-1)
    const restart = twr(
      [
        { id: 'a', date: '2026-01-01', amount: 50_00n, before: 0n },
        { id: 'b', date: '2026-02-01', amount: -55_00n, before: 55_00n },
        { id: 'c', date: '2026-03-01', amount: 40_00n, before: 0n },
      ],
      '2026-04-01',
      44_00n,
    )
    // 段1: 50→55 =0.1；取空；段2: 40→44=0.1 → 0.21
    expect(restart.rate).toBeCloseTo(0.21, 12)
  })

  it('边界：未知 before／出金超额／零本金伪余额／无流水', () => {
    expect(twr(
      [{ id: 'a', date: '2026-01-01', amount: 10n, before: 0n }, { id: 'b', date: '2026-02-01', amount: 1n, before: null }],
      '2026-03-01', 12n,
    ).reason).toMatch(/未知现金流前估值/)
    expect(twr(
      [{ id: 'a', date: '2026-01-01', amount: 10n, before: 0n }, { id: 'b', date: '2026-02-01', amount: -20n, before: 10n }],
      '2026-03-01', 0n,
    ).reason).toMatch(/出金超过/)
    expect(twr(
      [{ id: 'a', date: '2026-01-01', amount: 10n, before: 0n }, { id: 'b', date: '2026-02-01', amount: -10n, before: 10n }, { id: 'c', date: '2026-03-01', amount: 5n, before: 1n }],
      '2026-04-01', 6n,
    ).reason).toMatch(/无来源/)
    expect(twr([], '2026-01-01', 0n).reason).toMatch(/无现金流/)
  })
})

// ---------------------------------------------------------------------------
// XIRR 手算与边界（独立样例）
// ---------------------------------------------------------------------------
describe('XIRR 手算与边界', () => {
  it('整年 −500 → +575 为 15%', () => {
    const r = xirr([
      { date: '2024-03-01', amount: -500_00n },
      { date: '2025-03-01', amount: 575_00n },
    ])
    expect(r.reason).toBe('')
    expect(r.rate).toBeCloseTo(0.15, 10)
  })

  it('两年期 ACT/365：−200 → 288（+44%）跨 730 天 → 年化 20%', () => {
    const r = xirr([
      { date: '2022-06-15', amount: -200_00n },
      { date: '2024-06-15', amount: 288_00n },
    ])
    const days = (Date.parse('2024-06-15') - Date.parse('2022-06-15')) / 86400000
    expect(days).toBe(731) // 含 2024 闰日
    expect(r.rate).toBeCloseTo(Math.pow(1.44, 365 / 731) - 1, 10)
  })

  it('多笔整年：−100@0、−100@1年、终值 231@2年 → r=10%', () => {
    // 100×1.1² + 100×1.1 = 121+110 = 231；2022→2024 为 730 天（非闰）
    const r = xirr([
      { date: '2022-01-01', amount: -100_00n },
      { date: '2023-01-01', amount: -100_00n },
      { date: '2024-01-01', amount: 231_00n },
    ])
    expect(r.reason).toBe('')
    expect(r.rate).toBeCloseTo(0.1, 9)
  })

  it('边界：多根拒绝、展示范围、单日无跨度、日期无效', () => {
    // −100,+230,−132 → r=10% 与 20%
    expect(xirr([
      { date: '2022-01-01', amount: -100_00n },
      { date: '2023-01-01', amount: 230_00n },
      { date: '2024-01-01', amount: -132_00n },
    ]).reason).toMatch(/多/)
    expect(xirr([
      { date: '2023-01-01', amount: -100_00n },
      { date: '2024-01-01', amount: 1200_00n },
    ]).rate).toBeNull()
    expect(xirr([
      { date: '2023-01-01', amount: -100_00n },
      { date: '2023-01-01', amount: 110_00n },
    ]).reason).toMatch(/跨度/)
    expect(xirr([
      { date: '2023-02-30', amount: -1n },
      { date: '2024-01-01', amount: 1n },
    ]).reason).toMatch(/日期/)
  })
})

// ---------------------------------------------------------------------------
// book.validateBook 与引擎对平抽检
// ---------------------------------------------------------------------------
describe('book.validateBook 抽检', () => {
  it('residual=0 的完整账本通过；份额不符抛错', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-06-30',
      rates: { USD: '7.2' },
      marks: [{ currency: 'USD', symbol: 'XYZ', shares: '5', amount: '600.00' }],
      entries: [
        entry({ id: 'd', date: '2026-01-10', kind: 'deposit', currency: 'CNY', amount: '5000.00' }),
        entry({
          id: 'x', date: '2026-01-10', kind: 'exchange', currency: 'CNY', amount: '3600.00',
          toCurrency: 'USD', toAmount: '500.00', toRate: '7.2',
        }),
        entry({ id: 'b', date: '2026-01-11', kind: 'buy', currency: 'USD', amount: '500.00', rate: '7.2', symbol: 'XYZ', shares: '5' }),
      ],
    }
    // 换汇无汇差；买入花光 USD；期末 600×7.2=4320；本金 5000；现金 CNY 1400；盈 720
    const r = validateBook(parseBackup(serializeBackup(ledger)), '2026-12-17')
    expect(r.totals).toMatchObject({
      deposits: 5000_00n, ending: 5720_00n, profit: 720_00n, residual: 0n,
      cash: 1400_00n, securities: 4320_00n, unrealized: 720_00n,
    })
    expect(() => validateBook({
      ...ledger,
      marks: [{ currency: 'USD', symbol: 'XYZ', shares: '4', amount: '600.00' }],
    }, '2026-12-17')).toThrow(/份额/)
  })
})
