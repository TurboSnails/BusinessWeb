import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Checklist, RiskAlert } from './parts'
import type { BondAlert } from './types'
import { MQ } from '../../styles/breakpoints'

afterEach(cleanup)

const base: BondAlert = {
  name: '测转债', status: 'alert', kind: 'maturity',
  noticeDate: '2026-12-01', recordDate: '2026-12-22',
  lastTradeDate: '2026-12-17', lastConvertDate: '2026-12-22',
  redeemPrice: 111, dateSource: 'override',
  officialUrl: 'https://example.com/notice.pdf',
}

function textOf(alert: BondAlert, now: string) {
  const { container } = render(<RiskAlert code="123000" alert={alert} now={new Date(now)} />)
  return container.textContent ?? ''
}

describe('RiskAlert 边界', () => {
  it('交易截止后仍分列转股和资金发放日，不保证可转股', () => {
    const text = textOf({ ...base, paymentDate: '2026-12-23' }, '2026-12-17T07:00:00Z')
    expect(text).toContain('已过当日 15:00')
    expect(text).toContain('最后转股日 2026-12-22')
    expect(text).toContain('兑付资金发放日 2026-12-23')
    expect(text).toContain('能否转股请核对公告及券商安排')
  })
  it('超出 covered 的最后交易日：不宣称今日最后、仍能卖出或已经停牌', () => {
    // covered() 仅到 holidayCoverageThrough('cn')=2027；2028 在覆盖外。
    const text = textOf({
      ...base,
      lastTradeDate: '2028-01-05',
      lastConvertDate: '2028-01-10',
      dateSource: 'override',
    }, '2028-01-05T02:00:00Z')
    expect(text).toContain('最后交易日待确认，请查公告')
    expect(text).toContain('最后转股日待确认，请查公告')
    expect(text).not.toContain('今天是最后交易日')
    expect(text).not.toContain('可卖出')
    expect(text).not.toContain('已停止交易')
    expect(text).not.toContain('已停牌')
    expect(text).not.toContain('不用急')
  })

  it('dateSource=rule：推算日不当公告日，交易窗口与转股窗口分开表述', () => {
    // 上银转债口径：规则推算最后交易 2027-01-19，转股至 2027-01-22。
    const text = textOf({
      ...base,
      name: '上银转债', kind: 'maturity',
      noticeDate: '2026-12-12', recordDate: '2027-01-22',
      lastTradeDate: '2027-01-19', lastConvertDate: '2027-01-22',
      redeemPrice: 112, dateSource: 'rule',
    }, '2026-12-17T02:00:00Z')
    expect(text).toContain('规则推算最后交易日 2027-01-19')
    expect(text).toContain('最后转股日 2027-01-22')
    expect(text).not.toContain('规则推算最后转股日')
    expect(text).toContain('推算日期以交易所和发行人公告为准')
    expect(text).not.toContain('公告最后交易日')
    expect(text).not.toContain('15:00 前可卖出')
    expect(text).not.toContain('可在')
    expect(text).not.toContain('不用急')
  })

  it('到期最后交易日当天（公告 override）：无「不用急」、不保证仍可卖出，转股另述', () => {
    const text = textOf(base, '2026-12-17T02:00:00Z')
    expect(text).toContain('按公告，今天是最后交易日')
    expect(text).toContain('今天是最后交易日（2026-12-17')
    expect(text).toContain('最后转股日 2026-12-22')
    expect(text).toContain('能否交易以盘面与公告为准')
    expect(text).toContain('111.00 元/张')
    expect(text).not.toContain('不用急')
    expect(text).not.toContain('还可卖出')
    expect(text).not.toContain('15:00 前可卖出')
  })
})

describe('清单先露几只', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ code: `11000${i}`, name: `转债${i}`, price: 100, priceDate: '2026-12-01', label: '预览' }))

  it('超过上限的收进「点开看」，一只不少', () => {
    const { container } = render(<Checklist title="预览" rows={rows} limit={3} />)
    expect(container.querySelector('details > summary')?.textContent).toBe('还有 2 只，点开看')
    expect(container.querySelectorAll('li')).toHaveLength(5)
    expect(container.querySelectorAll('details li')).toHaveLength(2)
  })

  it('电脑上一次列全，没有要点开的', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === MQ.lg, addEventListener: () => {}, removeEventListener: () => {} }))
    const { container } = render(<Checklist title="预览" rows={rows} limit={3} />)
    expect(container.querySelector('details')).toBeNull()
    expect(container.querySelectorAll('li')).toHaveLength(5)
    vi.unstubAllGlobals()
  })

  it('上限为 0 时整组收起', () => {
    const { container } = render(<Checklist title="续持" rows={rows} limit={0} />)
    expect(container.querySelector('details > summary')?.textContent).toBe('5 只都在这里，点开看')
    expect(container.querySelectorAll('details li')).toHaveLength(5)
  })
})

