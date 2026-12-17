import { describe, expect, it } from 'vitest'
import type { Series } from './replay'
import { replayFx } from './replayFx'
import type { Portfolio } from './types'

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 12)

type CashBy = Partial<Record<'CNY' | 'USD' | 'HKD', bigint>>

const pf = (
  holdings: Portfolio['holdings'],
  cash: bigint,
  asOf = '2020-04-01',
  cashByCurrency?: CashBy,
): Portfolio =>
  ({
    asOf,
    cash,
    holdings,
    total: cash + holdings.reduce((t, h) => t + h.value, 0n),
    ...(cashByCurrency ? { cashByCurrency } : {}),
  }) as Portfolio

const ser = (dates: string[], values: number[], weekly?: boolean): Series =>
  weekly ? { dates, values, weekly: true } : { dates, values }

const mapOf = (...entries: [string, Series][]) => new Map(entries)

describe('replayFx 美元/港元', () => {
  it('美元：原币涨跌×汇率，CNY 收益手算', () => {
    // 价 100→110；USD/CNY 7→6.5；CNY 值 700→715 → +15/700
    const series = mapOf(['USD:QQQ', ser(['2020-02-19', '2020-03-05'], [100, 110])])
    const fx = { USD: ser(['2020-02-19', '2020-03-05'], [7, 6.5]) }
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 1000n }], 0n), series, '2020-02-19', '2020-03-05', fx)
    near(r.impact!, 715 / 700 - 1)
    near(r.covered, 1)
    near(r.rows[0]!.change!, 715 / 700 - 1)
  })

  it('港元：单独汇率通道', () => {
    // 价不变 50→50；HKD/CNY 0.90→0.80 → -1/9
    const series = mapOf(['HKD:2800', ser(['2020-01-02', '2020-01-09'], [50, 50])])
    const fx = { HKD: ser(['2020-01-02', '2020-01-09'], [0.9, 0.8]) }
    const r = replayFx(
      pf([{ symbol: '2800', currency: 'HKD', value: 900n }], 100n),
      series,
      '2020-01-02',
      '2020-01-09',
      fx,
    )
    near(r.cash, 0.1)
    near(r.covered, 0.9)
    near(r.impact!, 0.9 * (0.8 / 0.9 - 1))
  })

  it('CNY 持仓不换汇，与外币并存', () => {
    const series = mapOf(
      ['CNY:510300', ser(['2020-01-02', '2020-01-03'], [100, 110])],
      ['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 100])],
    )
    const fx = { USD: ser(['2020-01-02', '2020-01-03'], [7, 7.7]) }
    const r = replayFx(
      pf(
        [
          { symbol: '510300', currency: 'CNY', value: 500n },
          { symbol: 'QQQ', currency: 'USD', value: 500n },
        ],
        0n,
      ),
      series,
      '2020-01-02',
      '2020-01-03',
      fx,
    )
    // CNY +10%；USD 价平汇率 +10% → 各贡献 0.5*0.1
    near(r.impact!, 0.1)
  })
})

describe('replayFx 汇率与价格交叉', () => {
  it('价涨汇跌、价跌汇涨的交叉路径', () => {
    // 中间日：价 100→120→90；汇 7→6→8
    // CNY：700 → 720 → 720；相对起点 0 / +20/700 / +20/700
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03', '2020-01-06'], [100, 120, 90])])
    const fx = { USD: ser(['2020-01-02', '2020-01-03', '2020-01-06'], [7, 6, 8]) }
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 700n }], 0n), series, '2020-01-02', '2020-01-06', fx)
    near(r.path[0]!.change, 0)
    near(r.path[1]!.change, 720 / 700 - 1)
    near(r.path[2]!.change, 720 / 700 - 1)
    near(r.impact!, 720 / 700 - 1)
    near(r.drawdown!, 0) // 未跌破起点峰值路径（720≥700）
  })

  it('≤5 自然日回看：价格日无汇用更早汇率，不用未来', () => {
    // 价有 01-06；汇只有 01-02（差 4 日）与 01-10（未来相对 01-06）
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-06'], [100, 110])])
    const fx = { USD: ser(['2020-01-02', '2020-01-10'], [7, 9]) }
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n), series, '2020-01-02', '2020-01-06', fx)
    // 两端都用 7，CNY 700→770
    near(r.impact!, 0.1)
  })
})

describe('replayFx 现金', () => {
  it('未给 cashByCurrency：现金按人民币不变', () => {
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 80])])
    const fx = { USD: ser(['2020-01-02', '2020-01-03'], [7, 7]) }
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 800n }], 200n), series, '2020-01-02', '2020-01-03', fx)
    near(r.cash, 0.2)
    near(r.impact!, 0.8 * -0.2)
    expect(r.rows.every(row => row.symbol !== '现金')).toBe(true)
  })

  it('外币现金参与汇率重估，符号为「现金」；纯现金有 path', () => {
    const fx = { USD: ser(['2020-01-02', '2020-01-03'], [7, 6.3]) }
    const r = replayFx(
      pf([], 1000n, '2020-04-01', { USD: 1000n }),
      new Map(),
      '2020-01-02',
      '2020-01-03',
      fx,
    )
    near(r.cash, 0) // 人民币现金为 0
    near(r.covered, 1)
    near(r.impact!, 6.3 / 7 - 1)
    expect(r.path.length).toBeGreaterThan(0)
    expect(r.rows[0]).toMatchObject({ symbol: '现金', currency: 'USD' })
  })

  it('分项现金 + 股票：人民币现金不动，外币现金与股票同路径', () => {
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 100])])
    const fx = { USD: ser(['2020-01-02', '2020-01-03'], [7, 7.7]) }
    const r = replayFx(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 400n }], 600n, '2020-04-01', { CNY: 200n, USD: 400n }),
      series,
      '2020-01-02',
      '2020-01-03',
      fx,
    )
    near(r.cash, 0.2)
    // QQQ 权重 0.4、现金USD 0.4，均 +10% 汇率
    near(r.impact!, 0.8 * 0.1)
    const cashRow = r.rows.find(row => row.symbol === '现金')!
    near(cashRow.change!, 0.1)
    near(cashRow.weight, 0.4)
  })

  it('纯人民币现金（有分项）：无 path', () => {
    const r = replayFx(
      pf([], 500n, '2020-04-01', { CNY: 500n }),
      new Map(),
      '2020-01-02',
      '2020-01-03',
      { USD: ser(['2020-01-02', '2020-01-03'], [7, 8]) },
    )
    near(r.cash, 1)
    expect(r.impact).toBeNull()
    expect(r.path).toEqual([])
  })
})

describe('replayFx 缺失', () => {
  it('缺整条汇率：外币证券记未知', () => {
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 110])])
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n), series, '2020-01-02', '2020-01-03', {})
    near(r.unknown, 1)
    expect(r.impact).toBeNull()
    expect(r.rows[0]).toMatchObject({ symbol: 'QQQ', change: null })
  })

  it('窗口内某日汇率超出 5 日回看：该证券未知（不近似）', () => {
    // 价 01-02 与 01-10；汇只有 01-02（到 01-10 差 8 日 >5）
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-10'], [100, 110])])
    const fx = { USD: ser(['2020-01-02'], [7]) }
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n), series, '2020-01-02', '2020-01-10', fx)
    near(r.unknown, 1)
    expect(r.rows[0]!.change).toBeNull()
  })

  it('禁止用未来汇率填缺口', () => {
    // 起点 01-08，汇只有 01-10（未来）——回看找不到
    const series = mapOf(['USD:QQQ', ser(['2020-01-08', '2020-01-10'], [100, 110])])
    const fx = { USD: ser(['2020-01-10'], [7]) }
    const r = replayFx(pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n), series, '2020-01-08', '2020-01-10', fx)
    near(r.unknown, 1)
  })
})

describe('replayFx 非法', () => {
  const base = pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n)
  const prices = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 110])])

  it('汇率乱序、重复', () => {
    expect(() =>
      replayFx(base, prices, '2020-01-02', '2020-01-03', {
        USD: ser(['2020-01-03', '2020-01-02'], [7, 6]),
      }),
    ).toThrow(/乱序/)
    expect(() =>
      replayFx(base, prices, '2020-01-02', '2020-01-02', {
        USD: ser(['2020-01-02', '2020-01-02'], [7, 7.1]),
      }),
    ).toThrow(/乱序/)
  })

  it('汇率非正 / NaN / Infinity', () => {
    expect(() =>
      replayFx(base, prices, '2020-01-02', '2020-01-03', { USD: ser(['2020-01-02', '2020-01-03'], [7, 0]) }),
    ).toThrow(/非正|非数/)
    expect(() =>
      replayFx(base, prices, '2020-01-02', '2020-01-03', { USD: ser(['2020-01-02', '2020-01-03'], [7, NaN]) }),
    ).toThrow(/非正|非数/)
    expect(() =>
      replayFx(base, prices, '2020-01-02', '2020-01-03', {
        USD: ser(['2020-01-02', '2020-01-03'], [7, Infinity]),
      }),
    ).toThrow(/非正|非数/)
  })

  it('分项现金合计不一致', () => {
    expect(() =>
      replayFx(
        pf([{ symbol: 'QQQ', currency: 'CNY', value: 100n }], 50n, '2020-04-01', { CNY: 40n }),
        new Map(),
        '2020-01-02',
        '2020-01-03',
        {},
      ),
    ).toThrow(/分项现金/)
  })

  it('价格非法仍由 replay 抛错', () => {
    expect(() =>
      replayFx(
        base,
        mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, -1])]),
        '2020-01-02',
        '2020-01-03',
        { USD: ser(['2020-01-02', '2020-01-03'], [7, 7]) },
      ),
    ).toThrow(/非正/)
  })
})

describe('replayFx 同周对齐', () => {
  it('周线价格与周频汇率按共同观测日', () => {
    const series = mapOf([
      'USD:SMH',
      ser(['2020-01-03', '2020-01-10', '2020-01-17'], [100, 90, 80], true),
    ])
    const fx = {
      USD: ser(['2020-01-03', '2020-01-10', '2020-01-17'], [7, 7, 7]),
    }
    const r = replayFx(
      pf([{ symbol: 'SMH', currency: 'USD', value: 100n }], 0n, '2020-02-01'),
      series,
      '2020-01-03',
      '2020-01-17',
      fx,
    )
    expect(r.path.map(p => p.day)).toEqual(['2020-01-03', '2020-01-10', '2020-01-17'])
    near(r.impact!, -0.2)
  })

  it('日线价与稀疏汇率：回看对齐到同周邻近日', () => {
    // 价每日；汇仅周五 01-03、01-10
    const series = mapOf([
      'USD:QQQ',
      ser(['2020-01-03', '2020-01-06', '2020-01-07', '2020-01-10'], [100, 100, 100, 100]),
    ])
    const fx = { USD: ser(['2020-01-03', '2020-01-10'], [7, 7.7]) }
    const r = replayFx(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n),
      series,
      '2020-01-03',
      '2020-01-10',
      fx,
    )
    // 01-06/07 回看用 01-03 的 7；01-10 用 7.7
    near(r.impact!, 7.7 / 7 - 1)
    expect(r.path.map(p => p.day)).toEqual(['2020-01-03', '2020-01-06', '2020-01-07', '2020-01-10'])
  })
})
