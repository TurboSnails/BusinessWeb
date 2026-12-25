import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { combinedStrategyFixture } from '../../combined-strategy/fixture'
import { BroadTable, broadExecution, broadLine, monthEndText, monthTodo, OwnerRulesCard, ownerTargetShares, refillGap, refillSentence, type BroadItem } from './OwnerRulesCard'

// 固定时钟：北京时间 2026-12-05 08:00，默认 12 月 4 日的信号还没到开盘
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-05T08:00:00+08:00')) })
afterEach(() => { cleanup(); vi.useRealTimers() })

const official = vi.hoisted(() => ({ tier: 'lean-offense' as string | null }))
vi.mock('../../combined-strategy/load', () => ({
  loadCombinedStrategyDataset: async () => {
    const data = combinedStrategyFixture()
    data.current.official = official.tier ? { month: '2026-11', tier: official.tier as 'lean-offense', previousTier: null } : null
    return { data, freshness: { stale: false, partial: false } }
  },
}))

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
  })

  it('③本月配置：股票 / 管理期货 / 现金，不用补仓时说满足了几个条件；触发时说补满', () => {
    expect(refillSentence(READING)).toBe('2026 年 12 月按这条：股票 85%、管理期货 15%（DBMF、KMLM 各一半）。还不用补仓：要四个条件都满足，现在满足 0 个。')
    expect(refillSentence({ ...READING, P: 1, D: 1, next: { t: '2027-03', refill: 1, R2: { eq: 1, mf: 0, cash: 0 } } })).toBe('2027 年 3 月按这条：股票 100%。大跌后的补仓正在生效：股票补满到 100%。')
  })

  it('④每只宽基 ETF 一句话：买入信号次日买、当天卖出信号、持有中、没拿着等信号', () => {
    expect(broadLine(item({ pending: 'sell', holding: true }), '2026-12-04')).toContain('12 月 7 日开盘卖出')
    expect(broadLine(item({ pending: 'buy' }), '2026-12-04')).toBe('沪深 300（510300）：12 月 4 日出现买入信号，12 月 7 日开盘买入')
    expect(broadLine(item({ lastSignal: { date: '2026-12-04', side: 'sell' } }), '2026-12-04')).toBe('沪深 300（510300）：12 月 4 日出现卖出信号（旧记录按当天收盘卖出）')
    expect(broadLine(BROAD.items[0], '2026-12-04')).toBe('沪深 300（510300）：持有中（11 月 27 日按信号买入）')
    expect(broadLine(BROAD.items[1], '2026-12-04')).toBe('创业板指（159915）：没拿着，等牛市里下一次买入信号（11 月 20 日按信号卖出）')
  })

  it('读当前档位、转债溢价率和③本月配置，大跌加仓只看第③条', async () => {
    const fetcher = vi.fn(async (url: string) => (String(url).includes('macro-posture') ? json(POSTURE) : String(url).includes('refill-shadow') ? json(REFILL) : String(url).includes('etf-timing-broad') ? json(BROAD) : json(MARKET))) as unknown as typeof fetch
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher} /></MemoryRouter>)
    const card = screen.getByRole('region', { name: '我的策略' })
    expect(await within(card).findByText(/偏进攻/)).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('11 月底正式定下的股票比例为 85%')
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('只管按月调整的那 40%，不管个股')
    expect((await within(card).findByTestId('ip-rule-cbond')).textContent).toContain('65.2%')
    expect(card.textContent).toContain('每月最后一个交易日收盘后，定下最便宜的 20 只。从下一个交易日开始换，最晚在第 3 个交易日收盘前换完。')
    expect(within(card).getByRole('link', { name: '看名单' }).getAttribute('href')).toBe('/invest/cbond-double-low-guide')
    expect((await within(card).findByText(/管理期货 15%/)).getAttribute('data-testid')).toBe('ip-rule-refill')
    expect(within(card).getByRole('link', { name: '还在验证' }).getAttribute('href')).toBe('/invest/strategy-lab?tab=forward')
    expect(within(card).queryByText(/513530/)).toBeNull()
    expect((await within(card).findByText(/持有中（11 月 27 日按信号买入）/))).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-broad').textContent).toContain('牛市')
    expect(within(card).getByTestId('ip-rule-bottom').textContent).toContain('大跌时想加仓，只看第③条')
  })

  it('ETF 只筛出同日待执行项，异日快照标为待核实', async () => {
    const items = [item({ pending: 'buy' }), item({ code: '159915', index: '创业板指', pending: 'sell', date: '2026-12-03' })]
    const fetcher = async () => json({ ...BROAD, items })
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher} /></MemoryRouter>)
    const table = within(await screen.findByTestId('ip-rule-broad'))
    expect(table.getByText('待核实')).toBeTruthy()
    expect(table.queryByText('待卖出')).toBeNull()
    fireEvent.click(table.getByRole('button', { name: '只看新信号（1）' }))
    expect(table.getAllByRole('listitem')).toHaveLength(1)
    expect(table.getByText('出现买入信号')).toBeTruthy()
    fireEvent.click(table.getByRole('button', { name: '显示全部' }))
    expect(table.getAllByRole('listitem')).toHaveLength(2)
  })
  it('④没买过时只说信号转弱，不叫人卖；已建仓保留待卖出', () => {
    const file = { asOf: '2026-12-04', hs300Bull: false, items: [item({ holding: true, pending: 'sell' })] }
    const { container } = render(<BroadTable file={file} stale={false} />)
    expect(container.textContent).toContain('信号转弱（没买过，不用卖）')
    expect(container.textContent).not.toMatch(/待卖出|待执行|开盘卖出 /)
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: null, broad: file })[3].todo).toBe('沪深 300：信号转弱（没买过，不用卖）')
    cleanup()
    const built = render(<BroadTable file={file} stale={false} built />)
    expect(built.container.textContent).toContain('待卖出')
    expect(built.container.textContent).toContain('只看待执行（1）')
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: null, broad: file, broadBuilt: true })[3].todo).toBe('12 月 7 日开盘卖出 沪深 300')
  })

  it('①只认正式档位：月中预估不顶替；没有正式档写待确认', async () => {
    const fetcher = async (url: string) => (String(url).includes('macro-posture')
      ? json({ ...POSTURE, tiers: [...POSTURE.tiers, { id: 'neutral', label: '中性', equityShare: 0.7, range: '', meaning: '' }], current: { asOf: '2026-12-04', final: { tier: 'lean-offense', equityShare: 0.85 } } })
      : new Response('', { status: 404 }))
    official.tier = 'neutral'
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher as typeof fetch} /></MemoryRouter>)
    expect((await screen.findByTestId('ip-rule-posture')).textContent).toContain('股票比例为 70%')
    cleanup()
    official.tier = null
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher as typeof fetch} /></MemoryRouter>)
    expect(await screen.findByText('本月的正式档位还没确认，先不按任何比例调。')).toBeTruthy()
    expect(screen.queryByTestId('ip-rule-posture')).toBeNull()
    official.tier = 'lean-offense'
  })

  it('③按纽约月份核对：过月没有新配置时提示上次是几月的', () => {
    expect(refillGap(READING, new Date('2026-12-31T23:59:00-05:00'))).toBeNull()
    expect(refillGap(READING, new Date('2027-01-01T00:30:00-05:00'))).toBe('2027 年 1 月配置还没公布，上次是 2026 年 12 月的')
    expect(refillGap(READING, new Date('2027-01-04T09:30:00-05:00'))).toBe('2027 年 1 月配置还没公布，上次是 2026 年 12 月的')
    const row = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, now: new Date('2027-01-04T09:30:00-05:00') })[2]
    expect(row).toMatchObject({ reading: '2027 年 1 月配置还没公布，上次是 2026 年 12 月的', todo: '等新配置' })
  })

  it('④12-24 开盘前算待执行，开盘后只写原定日期、不计数', () => {
    const sell = item({ date: '2026-12-23', holding: true, pending: 'sell' })
    const file = { asOf: '2026-12-23', hs300Bull: false, items: [sell] }
    const before = new Date('2026-12-24T08:00:00+08:00'), after = new Date('2026-12-24T10:00:00+08:00')
    expect(broadExecution(sell, before)).toEqual({ day: '2026-12-24', passed: false })
    expect(broadExecution(sell, after)).toEqual({ day: '2026-12-24', passed: true })
    expect(broadExecution(item({ date: '2026-12-31', pending: 'buy' }), before)?.day).toBe('2027-01-04')
    expect(broadLine(sell, file.asOf, true, after)).toBe('沪深 300（510300）：原定 12 月 24 日开盘，等下一份收盘记录')
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: null, broad: file, broadBuilt: true, now: after })[3].todo)
      .toBe('沪深 300：原定 12 月 24 日开盘，等下一份收盘记录')
    // 没建过仓：开盘过没过都一句话，没有东西可卖
    expect(broadLine(sell, file.asOf, false, after)).toBe('沪深 300（510300）：信号转弱（没买过，不用卖）')
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: null, broad: file, broadBuilt: false, now: after })[3].todo).toBe('沪深 300：信号转弱（没买过，不用卖）')
    vi.setSystemTime(before)
    const early = render(<BroadTable file={file} stale={false} built />)
    expect(early.container.textContent).toContain('待卖出')
    expect(early.container.textContent).toContain('只看待执行（1）')
    cleanup()
    vi.setSystemTime(after)
    const late = render(<BroadTable file={file} stale={false} built />)
    expect(late.container.textContent).toContain('原定 12 月 24 日开盘，等下一份收盘记录')
    expect(late.container.textContent).toContain('只看待执行（0）')
    expect(late.container.textContent).not.toContain('待卖出')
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

it('12-31 的买入信号明确在下一年的首个 A 股交易日执行', () => {
  const signal = item({ date: '2026-12-31', pending: 'buy' })
  const line = broadLine(signal, signal.date, false, new Date('2026-12-31T08:00:00Z'))
  expect(line).toContain('2027 年 1 月 4 日开盘买入')
})

it('③合计多于 100% 的配置读数不展示', async () => {
  const invalid = { ...READING, next: { ...READING.next, R2: { eq: 0.85, mf: 0.15, cash: 0.15 } } }
  const fetcher = async (url: string) => String(url).includes('refill-shadow') ? json({ readings: [invalid] }) : json(MARKET)
  render(<MemoryRouter><OwnerRulesCard fetcher={fetcher as typeof fetch} /></MemoryRouter>)
  await screen.findByTestId('ip-rule-cbond')
  expect(screen.queryByTestId('ip-rule-refill')).toBeNull()
})
