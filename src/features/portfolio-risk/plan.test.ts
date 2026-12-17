import { describe, expect, it } from 'vitest'
import { CASH_LABEL } from '../investment-plan/tracking'
import type { Holding, Mark, ResearchPosition } from '../investment-plan/types'
import { planSource } from './plan'

const TODAY = '2026-12-18'
const AS_OF = '2026-12-16'
const NOW = '2026-12-16T08:00:00.000Z'

const mark = (amount: string | null, asOf: string | null = AS_OF): Mark => ({
  value: amount == null ? null : { currency: 'CNY', amount },
  asOf: amount == null ? null : asOf,
  source: 'manual',
  verifiedAt: amount == null || !asOf ? null : NOW,
})

const holding = (
  currency: Holding['currency'],
  amount: string | null,
  shares: string | null = '1',
): Holding => ({
  currency,
  amount,
  cost: amount,
  shares,
  fx: currency === 'CNY' ? null : { rate: '7.10000000', asOf: AS_OF, source: 'manual' },
})

function row(over: Partial<ResearchPosition> & Pick<ResearchPosition, 'id' | 'label'>): ResearchPosition {
  return {
    mark: mark(null, null),
    instrument: null,
    candidateRef: null,
    riskTags: [],
    exposure: { currency: null, market: null, sector: null },
    holding: null,
    ...over,
  }
}

const us = (id: string, code: string, amount: string, asOf = AS_OF): ResearchPosition =>
  row({
    id,
    label: `${code} 样例`,
    mark: mark(amount, asOf),
    instrument: { market: 'us', code },
    holding: holding('USD', '1.00'),
  })

describe('planSource', () => {
  it('美股 + 港股 + A股 + 现金：按 instrument.market 定币种，用 mark 人民币分', () => {
    const cash: ResearchPosition = row({
      id: 'cash',
      label: CASH_LABEL,
      mark: mark('100.00'),
      holding: holding('USD', '14.08', null),
    })
    const r = planSource(
      [
        us('a', 'AAPL', '200.50'),
        row({
          id: 'hk',
          label: '00700 腾讯',
          mark: mark('300.00'),
          instrument: { market: 'hk', code: '700' },
          holding: holding('HKD', '330.00'),
        }),
        row({
          id: 'cn',
          label: '600519 茅台',
          mark: mark('400.25'),
          instrument: { market: 'cn', code: '600519' },
          holding: holding('CNY', '400.25'),
        }),
        cash,
      ],
      TODAY,
    )
    expect(r.reason).toBeUndefined()
    expect(r.portfolio).toEqual({
      asOf: AS_OF,
      cash: 10000n,
      total: 20050n + 30000n + 40025n + 10000n,
      holdings: [
        { symbol: 'AAPL', currency: 'USD', value: 20050n },
        { symbol: '00700', currency: 'HKD', value: 30000n },
        { symbol: '600519', currency: 'CNY', value: 40025n },
      ],
    })
  })

  it('明确 0 可跳过；同代码同币种合并', () => {
    const r = planSource(
      [
        us('a', 'AAPL', '10.00'),
        us('z', 'MSFT', '0.00'),
        us('b', 'AAPL', '5.00'),
        row({ id: 'zero-nodate', label: '占位', mark: mark('0.00', null) }),
      ],
      TODAY,
    )
    expect(r.portfolio).toEqual({
      asOf: AS_OF,
      cash: 0n,
      total: 1500n,
      holdings: [{ symbol: 'AAPL', currency: 'USD', value: 1500n }],
    })
  })

  it('缺 instrument / 币种冲突 / 代码不合规 → 未识别 CNY，仍进分母；不猜候选或名称', () => {
    const r = planSource(
      [
        row({
          id: 'no-inst',
          label: '比特币',
          mark: mark('50.00'),
          candidateRef: { market: 'us', code: 'BTC' },
          holding: holding('USD', '7.00'),
        }),
        row({
          id: 'fx-mismatch',
          label: 'AAPL 错币',
          mark: mark('20.00'),
          instrument: { market: 'us', code: 'AAPL' },
          holding: holding('HKD', '20.00'),
        }),
        row({
          id: 'bad-code',
          label: '坏代码',
          mark: mark('30.00'),
          instrument: { market: 'cn', code: 'AAPL' },
          holding: holding('CNY', '30.00'),
        }),
        us('ok', 'MSFT', '100.00'),
      ],
      TODAY,
    )
    expect(r.portfolio).toEqual({
      asOf: AS_OF,
      cash: 0n,
      total: 20000n,
      holdings: [
        { symbol: '未识别', currency: 'CNY', value: 10000n },
        { symbol: 'MSFT', currency: 'USD', value: 10000n },
      ],
    })
  })

  it('拒绝：缺值、负值、无日期、未来、日期不一致、无正金额', () => {
    expect(planSource([row({ id: 'm', label: '缺市值', mark: mark(null) })], TODAY).reason)
      .toMatch(/缺市值.*人民币市值/)
    expect(planSource([row({ id: 'n', label: '负值', mark: { value: { currency: 'CNY', amount: '-1.00' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW } })], TODAY).reason)
      .toMatch(/负值.*为负/)
    expect(planSource([row({ id: 'd', label: '无日期', mark: { value: { currency: 'CNY', amount: '1.00' }, asOf: null, source: 'manual', verifiedAt: null } })], TODAY).reason)
      .toMatch(/无日期.*估值日/)
    expect(planSource([us('f', 'AAPL', '1.00', '2026-12-19')], TODAY).reason)
      .toMatch(/晚于今天/)
    expect(planSource([us('a', 'AAPL', '1.00', '2026-12-10'), us('b', 'MSFT', '2.00', '2026-12-11')], TODAY).reason)
      .toMatch(/不一致/)
    expect(planSource([], TODAY).reason).toMatch(/没有正金额/)
    expect(planSource([us('z', 'AAPL', '0.00')], TODAY).reason).toMatch(/没有正金额/)
  })

  it('非 isCashRow 的「现金」标签不算现金；非法金额格式拒绝', () => {
    const fakeCash = row({
      id: 'fake',
      label: '人民币现金',
      mark: mark('80.00'),
      holding: holding('CNY', '80.00', null),
    })
    const r = planSource([fakeCash], TODAY)
    expect(r.portfolio?.cash).toBe(0n)
    expect(r.portfolio?.holdings).toEqual([{ symbol: '未识别', currency: 'CNY', value: 8000n }])
    expect(planSource([row({ id: 'bad', label: '坏格式', mark: { value: { currency: 'CNY', amount: '1.2' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW } })], TODAY).reason)
      .toMatch(/格式不对/)
  })
})

it('计划中的交易所前后缀与股票代码不符时不识别为另一市场股票', () => {
  const positions = ['SZ600519','600519.SZ','600519.SH','SH600519'].map(code =>
    row({ id:code, label:code, mark:mark('1.00'), instrument:{market:'cn',code} }))
  expect(planSource(positions, TODAY).portfolio?.holdings).toEqual([
    { symbol:'未识别', currency:'CNY', value:200n },
    { symbol:'600519', currency:'CNY', value:200n },
  ])
})
