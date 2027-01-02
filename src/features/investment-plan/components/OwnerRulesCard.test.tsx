import React from 'react'
import { realRegistry } from '../../research-registry/realRegistry.fixture'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { combinedStrategyFixture } from '../../combined-strategy/fixture'
import { broadExecution, broadLine, type BroadItem } from '../broadSignals'
import { BROAD_ETFS } from '../ownerPlanDomestic'
import { BroadTable, monthEndText, monthTodo, OwnerRulesCard, ownerTargetShares, refillGap, refillSentence } from './OwnerRulesCard'

// 固定时钟：北京时间 2026-12-05 08:00，默认 12 月 4 日的信号还没到开盘
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-05T08:00:00+08:00')) })
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

const official = vi.hoisted(() => ({ tier: 'lean-offense' as string | null }))
vi.mock('../../combined-strategy/load', () => ({
  loadCombinedStrategyDataset: async () => {
    const data = combinedStrategyFixture({ generatedAt: '2026-12-01T06:00:00Z' })
    data.current.official = official.tier ? { month: '2026-11', tier: official.tier as 'lean-offense', previousTier: null } : null
    return { data, freshness: { stale: false, partial: false } }
  },
}))

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const withRegistry = (read: typeof fetch, index = realRegistry): typeof fetch => (url, options) =>
  String(url).includes('research-registry') ? Promise.resolve(json(index)) : read(url, options)

const POSTURE = {
  ruleVersion: 'v2.2', outer: [], backtest: {},
  tiers: [{ id: 'lean-offense', label: '偏进攻', equityShare: 0.85, range: '', meaning: '' }],
  current: { asOf: '2026-12-04', final: { tier: 'lean-offense', equityShare: 0.85 } },
}
const DAILY_META = { schemaVersion: 1, asOf: '2026-12-04', generatedAt: '2026-12-04T10:00:00Z', status: 'complete',
  source: [{ id: 'test', url: null, fetchedAt: null }], frequency: 'daily', expectedLagDays: 3,
  calendar: 'cn', currency: null, units: {} }
const MARKET = { ...DAILY_META, latest: { date: '2026-12-04', medPremium: 65.19, pctPremium: 99.31 } }
const READING = { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq: 0.85, mf: 0.15, cash: 0 } } } as const
const REFILL = { readings: [{ ...READING, m: '2026-10' }, READING] }
const item = (over: Partial<BroadItem>): BroadItem => ({ code: '510300', name: '沪深300ETF', index: '沪深 300', date: '2026-12-04', close: 5, holding: false, pending: null, lastSignal: null, ...over })
const BROAD = { ...DAILY_META, hs300Bull: true, items: [
  item({ holding: true, lastSignal: { date: '2026-11-27', side: 'buy' } }),
  item({ code: '159915', index: '创业板指', lastSignal: { date: '2026-11-20', side: 'sell' } }),
  ...BROAD_ETFS.slice(1, 3).map(({ code, name }) => item({ code, index: name })),
] }

const bearFile = (date: string) => ({ ...BROAD, asOf: date, generatedAt: date + 'T08:00:00Z', hs300Bull: false,
  items: [item({ date, holding: true, pending: 'sell', lastSignal: { date, side: 'sell' } }), ...BROAD.items.slice(1).map(i => ({ ...i, date }))] })

describe('我的策略卡片', () => {
  it('建仓目标：股票 74%（另计白银）、不持比特币', () => {
    expect(ownerTargetShares()).toEqual({ stocks: 74, crypto: 0 })
  })

  it('③本月配置：股票 / 管理期货 / 现金，不用补仓时说满足了几个条件；触发时说补满', () => {
    expect(refillSentence(READING)).toBe('2026 年 12 月按这条：股票 85%、管理期货 15%（DBMF、KMLM 各一半）。还不用补仓：要四个条件都满足，现在满足 0 个。')
    expect(refillSentence({ ...READING, P: 1, D: 1, next: { t: '2027-03', refill: 1, R2: { eq: 1, mf: 0, cash: 0 } } })).toBe('2027 年 3 月按这条：股票 100%。大跌后的补仓正在生效：股票补满到 100%。')
  })

  it('④每只宽基 ETF 一句话：按读者拿没拿着说该买、该卖还是不动', () => {
    const line = (over: Partial<BroadItem>, held: boolean) => broadLine(item(over), '2026-12-04', held)
    expect(line({ pending: 'sell', holding: true }, true)).toBe('沪深 300（510300）：出现卖出信号，12 月 7 日开盘卖')
    expect(line({ pending: 'sell', holding: true }, false)).toBe('沪深 300（510300）：信号转弱（没拿着，不用卖）')
    expect(line({ pending: 'buy' }, false)).toBe('沪深 300（510300）：12 月 4 日出现买入信号，12 月 7 日开盘买入')
    // 规则早就卖了、自己还拿着：不能说「没拿着，等下一次买入」
    expect(line({ lastSignal: { date: '2026-11-20', side: 'sell' } }, true)).toBe('沪深 300（510300）：规则已经不拿了，该卖了，还没卖就尽快卖')
    expect(line({ holding: true }, true)).toBe('沪深 300（510300）：继续拿着，出现卖出信号再卖')
    expect(broadLine(BROAD.items[0], '2026-12-04', false)).toBe('沪深 300（510300）：规则拿着，你没拿。不追，等下一次买入信号（上次 11 月 27 日）')
    expect(broadLine(BROAD.items[1], '2026-12-04', false)).toBe('创业板指（159915）：没拿着，等牛市里下一次买入信号（11 月 20 日按信号卖出）')
  })

  it('登记有效但前推缺失时保留独立档位与风险，停用未核实的月度配置', async () => {
    const fetcher = vi.fn(async (url: string) => (String(url).includes('macro-posture') ? json(POSTURE) : String(url).includes('refill-shadow') ? json(REFILL) : String(url).includes('etf-timing-broad') ? json(BROAD) : json(MARKET))) as unknown as typeof fetch
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(fetcher)} /></MemoryRouter>)
    const card = screen.getByRole('region', { name: '我的策略' })
    expect(await within(card).findByText(/偏进攻/)).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('11 月底正式定下的股票比例为 85%')
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('只管按月调整的那 40%，不管个股')
    expect((await within(card).findByTestId('ip-rule-cbond')).textContent).toContain('65.2%')
    expect(card.textContent).toContain('估值偏高，新开仓先等')
    expect(card.textContent).toContain('模拟换仓窗口为下月前 3 个交易日。')
    expect(within(card).getByRole('link', { name: '看名单' }).getAttribute('href')).toBe('/invest/cbond-double-low-guide')
    expect(card.textContent).toContain('暂停建议')
    expect(within(card).queryByTestId('ip-rule-refill')).toBeNull()
    expect(within(card).getByRole('link', { name: '核对前推记录' }).getAttribute('href')).toBe('/invest/strategy-lab?tab=forward')
    expect(within(card).queryByText(/513530/)).toBeNull()
    expect((await within(card).findByText(/规则拿着，你没拿。不追，等下一次买入信号/))).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-broad').textContent).toContain('牛市')
    expect(within(card).getByTestId('ip-rule-bottom').textContent).toContain('第③条只作模拟')
  })

  it('缺少四宽基登记时不从历史快照恢复买卖信号，保留勾选持仓和独立宏观读数', async () => {
    localStorage.setItem('owner-plan-domestic-broad', '["510300"]')
    const read: typeof fetch = async url => String(url).includes('macro-posture') ? json(POSTURE) : json(bearFile('2026-12-04'))
    const without = { ...realRegistry, rows: realRegistry.rows.filter(r => r.key !== 'L-056') }
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(read, without)} /></MemoryRouter>)
    const line = await screen.findByText(/L-056.*暂停四宽基模拟信号/)
    expect(line.textContent).toContain('510300')
    expect(screen.queryByTestId('ip-rule-broad')).toBeNull()
    expect(document.getElementById('rule-broad')!.textContent).not.toMatch(/该卖了|有卖出信号|开盘卖/)
    expect((await screen.findByTestId('ip-rule-posture')).textContent).toContain('暂停组合配置')
    expect(document.getElementById('ip-owner-rules')!.textContent).not.toMatch(/那 40%|原方案占比|计划里它占|现在的资金分法/)
  })

  it('登记整体失效时撤下档位、月底预估与四宽基提示，保留转债风险核对', async () => {
    const read: typeof fetch = async url => String(url).includes('macro-posture') ? json(POSTURE) :
      String(url).includes('etf-timing-broad') ? json(BROAD) : json(MARKET)
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(read, { ...realRegistry, status: 'partial' })} /></MemoryRouter>)
    expect((await screen.findByTestId('ip-rule-cbond')).textContent).toContain('65.2%')
    expect(await screen.findByText(/登记索引不完整.*暂停档位建议/)).toBeTruthy()
    expect(screen.queryByTestId('ip-rule-month-end')).toBeNull()
    expect(screen.queryByTestId('ip-rule-posture')).toBeNull()
    expect(screen.queryByTestId('ip-rule-broad')).toBeNull()
    expect(document.getElementById('rule-cbond')!.textContent).toContain('核对强赎公告')
  })

  it('ETF 异日快照保留原日期，整组标为待核实且不提示买卖', async () => {
    const items = [item({ pending: 'buy', lastSignal: { date: '2026-12-04', side: 'buy' } }),
      { ...BROAD.items[1], date: '2026-12-03' }, ...BROAD.items.slice(2)]
    const fetcher = async () => json({ ...BROAD, items })
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(fetcher)} /></MemoryRouter>)
    const table = within(await screen.findByTestId('ip-rule-broad'))
    expect(table.getAllByText('待核实')).toHaveLength(4)
    expect(table.queryByText('出现买入信号')).toBeNull()
    fireEvent.click(table.getByRole('button', { name: '只看新信号（0）' }))
    expect(table.queryAllByRole('listitem')).toHaveLength(0)
    fireEvent.click(table.getByRole('button', { name: '显示全部' }))
    expect(table.getAllByRole('listitem')).toHaveLength(4)
  })
  it('④没拿着时只说信号转弱，不叫人卖；拿着的写该卖', () => {
    const file = bearFile('2026-12-04')
    const todo = (held: string[], broad = file) => monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: null, broad, held })[3].todo
    const { container } = render(<BroadTable file={file} now={new Date()} />)
    expect(container.textContent).toContain('信号转弱（没拿着，不用卖）')
    expect(container.textContent).not.toMatch(/该卖了|开盘卖/)
    expect(todo([])).toBe('沪深 300：信号转弱（没拿着，不用卖）')
    cleanup()
    const mine = render(<BroadTable file={file} now={new Date()} held={['510300']} />)
    expect(mine.container.textContent).toContain('该卖了')
    expect(mine.container.textContent).toContain('只看新信号（1）')
    expect(todo(['510300'])).toBe('12 月 7 日开盘卖 沪深 300')
    // 信号过期就不照旧信号叫人动
    expect(todo(['510300'], { ...file, status: 'partial' })).toBe('信号待更新，先不动')
  })

  it('勾了拿着，规则卡片跟着变：标出有卖出信号，不再写还没买', async () => {
    localStorage.setItem('owner-plan-domestic-broad', '["510300"]')
    const file = bearFile('2026-12-04')
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(async () => json(file))} /></MemoryRouter>)
    await screen.findByTestId('ip-rule-broad')
    const card = document.getElementById('rule-broad')!
    expect(card.textContent).toContain('有卖出信号')
    expect(card.textContent).not.toContain('还没买')
    expect(document.getElementById('rule-cbond')!.textContent).toContain('还没买')
  })

  it('①只认正式档位：月中预估不顶替；没有正式档写待确认', async () => {
    const fetcher = async (url: string) => (String(url).includes('macro-posture')
      ? json({ ...POSTURE, tiers: [...POSTURE.tiers, { id: 'neutral', label: '中性', equityShare: 0.7, range: '', meaning: '' }], current: { asOf: '2026-12-04', final: { tier: 'lean-offense', equityShare: 0.85 } } })
      : new Response('', { status: 404 }))
    official.tier = 'neutral'
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(fetcher as typeof fetch)} /></MemoryRouter>)
    expect((await screen.findByTestId('ip-rule-posture')).textContent).toContain('股票比例为 70%')
    cleanup()
    official.tier = null
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(fetcher as typeof fetch)} /></MemoryRouter>)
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

  it('④12-24 开盘前写哪天卖；开盘过了还拿着就催着卖，没拿着始终不用管', () => {
    const file = bearFile('2026-12-23')
    const sell = file.items[0]
    const before = new Date('2026-12-24T08:00:00+08:00'), after = new Date('2026-12-24T10:00:00+08:00')
    expect(broadExecution(sell, before)).toEqual({ day: '2026-12-24', passed: false })
    expect(broadExecution(sell, after)).toEqual({ day: '2026-12-24', passed: true })
    expect(broadExecution(item({ date: '2026-12-31', pending: 'buy' }), before)?.day).toBe('2027-01-04')
    const todo = (held: string[], now: Date) => monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: null, broad: file, held, now })[3].todo
    expect(todo(['510300'], before)).toBe('12 月 24 日开盘卖 沪深 300')
    expect(todo(['510300'], after)).toBe('该卖了，还没卖就尽快卖 沪深 300')
    expect(todo([], after)).toBe('沪深 300：信号转弱（没拿着，不用卖）')
    vi.setSystemTime(after)
    const late = render(<BroadTable file={file} now={after} held={['510300']} />)
    expect(late.container.textContent).toContain('还没卖就尽快卖')
    expect(late.container.textContent).toContain('只看新信号（1）')
    // 买入信号错过那个开盘：等新记录，不追
    expect(broadLine(item({ date: '2026-12-23', pending: 'buy' }), '2026-12-23', false, after)).toBe('沪深 300（510300）：原定 12 月 24 日开盘买，等下一份收盘记录')
  })

  it('①月底提示：有风险写条件和截止日，没有迹象、缺数据分别说清', async () => {
    expect(monthEndText({ status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-21', remaining: 7, condition: '条件。' }))
      .toBe('条件。数据截至 2026-12-21 收盘。')
    expect(monthEndText({ status: 'steady', asOf: '2026-12-21', remaining: 7, offset: null })).toContain('暂无月底换档迹象')
    expect(monthEndText({ status: 'steady', asOf: '2026-12-21', remaining: 7, offset: '说明。' })).not.toContain('没有')
    expect(monthEndText({ status: 'steady', asOf: '2026-12-21', remaining: 7, offset: '说明。' })).not.toContain('暂无')
    expect(monthEndText({ status: 'pending' })).toContain('本月还没有收盘读数')
    render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(async () => json(POSTURE))} /></MemoryRouter>)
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
  render(<MemoryRouter><OwnerRulesCard fetcher={withRegistry(fetcher as typeof fetch)} /></MemoryRouter>)
  await screen.findByTestId('ip-rule-cbond')
  expect(screen.queryByTestId('ip-rule-refill')).toBeNull()
})
