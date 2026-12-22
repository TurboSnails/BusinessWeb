import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { broadLine, monthEndText, OwnerRulesCard, ownerTargetShares, postureAdvice, refillSentence, type BroadItem } from './OwnerRulesCard'

afterEach(() => cleanup())

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const POSTURE = {
  ruleVersion: 'v2.2', outer: [], backtest: {},
  tiers: [{ id: 'lean-offense', label: '偏进攻', equityShare: 0.85, range: '', meaning: '' }],
  current: { asOf: '2026-12-04', final: { tier: 'lean-offense', equityShare: 0.85 } },
}
const MARKET = { latest: { date: '2026-12-07', medPremium: 65.19, pctPremium: 99.31 } }
const READING = { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq: 0.85, mf: 0.15, cash: 0 } } } as const
const REFILL = { readings: [{ ...READING, m: '2026-10' }, READING] }
const item = (over: Partial<BroadItem>): BroadItem => ({ code: '510300', name: '沪深300ETF', index: '沪深 300', date: '2026-12-04', holding: false, pending: null, lastSignal: null, ...over })
const BROAD = { asOf: '2026-12-04', hs300Bull: true, items: [
  item({ holding: true, lastSignal: { date: '2026-11-27', side: 'buy' } }),
  item({ code: '159915', index: '创业板指', lastSignal: { date: '2026-11-20', side: 'sell' } }),
] }

describe('我的策略卡片', () => {
  it('建仓目标：股票 74%（另计白银）、不持比特币', () => {
    expect(ownerTargetShares()).toEqual({ stocks: 74, crypto: 0 })
  })

  it('股票比例和 v2.2 建议差 5 个百分点以内算一致，超出就说该降到多少', () => {
    expect(postureAdvice(87, 85)).toContain('基本一致')
    expect(postureAdvice(87, 70)).toContain('比建议多 17 个百分点；按规则该把股票降到约 70%，多出来的放管理期货和现金')
    expect(postureAdvice(60, 100)).toContain('可以加回到约 100%')
  })

  it('③本月配置：股票 / 管理期货 / 现金，回补没触发时说亮了几个条件；触发时说补满', () => {
    expect(refillSentence(READING)).toBe('2026 年 12 月按这条：股票 85%、管理期货 15%（DBMF、KMLM 各一半）。谷底回补没触发（四个条件亮了 0 个：恐慌、深跌 15% 以上、波动回落四成、站回十个月均线，要全亮）。')
    expect(refillSentence({ ...READING, P: 1, D: 1, next: { t: '2027-03', refill: 1, R2: { eq: 1, mf: 0, cash: 0 } } })).toBe('2027 年 3 月按这条：股票 100%。谷底回补正在生效：股票补满到 100%。')
  })

  it('④每只宽基 ETF 一句话：金叉次日买、当天死叉卖、持有中、空仓等金叉', () => {
    expect(broadLine(item({ pending: 'sell', holding: true }), '2026-12-04')).toContain('下一个交易日开盘卖出')
    expect(broadLine(item({ pending: 'buy' }), '2026-12-04')).toBe('沪深 300（510300）：12 月 4 日出现金叉，下一个交易日开盘买入')
    expect(broadLine(item({ lastSignal: { date: '2026-12-04', side: 'sell' } }), '2026-12-04')).toBe('沪深 300（510300）：12 月 4 日死叉（旧快照按当天收盘卖出）')
    expect(broadLine(BROAD.items[0], '2026-12-04')).toBe('沪深 300（510300）：持有中（11 月 27 日金叉买入）')
    expect(broadLine(BROAD.items[1], '2026-12-04')).toBe('创业板指（159915）：空仓，等牛市里的下一个金叉（11 月 20 日死叉卖出）')
  })

  it('读当前档位、转债溢价率和③本月配置，底部加仓只用谷底回补', async () => {
    const fetcher = vi.fn(async (url: string) => (String(url).includes('macro-posture') ? json(POSTURE) : String(url).includes('refill-shadow') ? json(REFILL) : String(url).includes('etf-timing-broad') ? json(BROAD) : json(MARKET))) as unknown as typeof fetch
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher} /></MemoryRouter>)
    const card = screen.getByRole('region', { name: '我的策略' })
    expect(await within(card).findByText(/偏进攻/)).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('规则中的股票比例为 85%')
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('模拟股票目标为 74%')
    expect((await within(card).findByTestId('ip-rule-cbond')).textContent).toContain('65.2%')
    expect(within(card).getByRole('link', { name: '可转债双低' }).getAttribute('href')).toBe('/invest/cbond-double-low-guide')
    expect((await within(card).findByText(/管理期货 15%/)).getAttribute('data-testid')).toBe('ip-rule-refill')
    expect(within(card).getByRole('link', { name: '谷底回补 + 管理期货补位' }).getAttribute('href')).toBe('/invest/strategy-lab?tab=forward')
    expect(within(card).queryByText(/513530/)).toBeNull()
    expect((await within(card).findByText(/持有中（11 月 27 日金叉买入）/))).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-broad').textContent).toContain('牛市')
    expect(within(card).getByTestId('ip-rule-bottom').textContent).toContain('底部加仓只用③的谷底回补')
  })

  it('ETF 只筛出同日待执行项，异日快照标为待核实', async () => {
    const items = [item({ pending: 'buy' }), item({ code: '159915', index: '创业板指', pending: 'sell', date: '2026-12-03' })]
    const fetcher = async () => json({ ...BROAD, items })
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher} /></MemoryRouter>)
    const table = within(await screen.findByTestId('ip-rule-broad'))
    expect(table.getByText('待核实')).toBeTruthy()
    expect(table.queryByText('待卖出')).toBeNull()
    fireEvent.click(table.getByRole('button', { name: '只看待执行（1）' }))
    expect(table.getAllByRole('listitem')).toHaveLength(1)
    expect(table.getByText('待买入')).toBeTruthy()
    fireEvent.click(table.getByRole('button', { name: '显示全部' }))
    expect(table.getAllByRole('listitem')).toHaveLength(2)
  })
  it('①月底提示：有风险写条件和截止日，没有迹象、缺数据分别说清', async () => {
    expect(monthEndText({ status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-21', remaining: 7, condition: '条件。' }))
      .toBe('条件。数据截至 2026-12-21 收盘。')
    expect(monthEndText({ status: 'steady', asOf: '2026-12-21', remaining: 7, offset: null })).toContain('暂无月底换档迹象')
    expect(monthEndText({ status: 'steady', asOf: '2026-12-21', remaining: 7, offset: '说明。' })).not.toContain('没有')
    expect(monthEndText({ status: 'steady', asOf: '2026-12-21', remaining: 7, offset: '说明。' })).not.toContain('暂无')
    expect(monthEndText({ status: 'pending' })).toContain('本月还没有收盘读数')
    render(<MemoryRouter><OwnerRulesCard fetcher={async () => json(POSTURE)} /></MemoryRouter>)
    const line = await screen.findByTestId('ip-rule-month-end')
    expect(line.textContent).toMatch(/暂不判断.*月中观察不改变正式档位/)
    expect(line.textContent).not.toContain('调到')
  })
})
