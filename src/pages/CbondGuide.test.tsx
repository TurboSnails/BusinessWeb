import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALERTS, alertsEnvelope, BACKTEST, FORWARD, NEXT } from '../features/cbond-guide/fixtures'
import { resetDataJsonCache } from '../utils/dataJson'
import CbondGuide from './CbondGuide'

const FAIL = () => new Response(null, { status: 404 })
const JSON_RESPONSE = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
const CYCLE = { ...FORWARD, rankings: [...FORWARD.rankings, NEXT] }
const CYCLE_ALERTS = alertsEnvelope({ ...ALERTS, asOf: NEXT.rankDate, checkedAt: NEXT.recordedAt, generatedAt: NEXT.recordedAt })

function marketResponse(expensive: boolean) {
  const date = '2026-12-04'
  const [medPrice, medPremium, medDoubleLow] = expensive ? [119, 62.6, 191.7] : [99, 15, 114]
  const history = [
    ...Array.from({ length: 7 }, (_, i) => [`2018-01-0${i + 2}`, 110, 30, 140, 300]),
    [date, medPrice, medPremium, medDoubleLow, 379],
  ]
  const pct = expensive ? 100 : 12.5
  return JSON_RESPONSE({
    schemaVersion: 1, asOf: date, generatedAt: '2026-12-04T12:00:00Z', source: [{ id: 'eastmoney', url: null, fetchedAt: null }], history,
    latest: { date, medPrice, medPremium, medDoubleLow, n: 379, pctPrice: pct, pctPremium: pct, pctDoubleLow: pct },
  })
}

function mockData(overrides: { forward?: () => Response; alerts?: () => Response; backtest?: () => Response; market?: () => Response } = {}) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('cbond-forward/l093.json')) return overrides.forward?.() ?? JSON_RESPONSE(FORWARD)
    if (url.includes('cbond-guide/alerts.json')) return overrides.alerts?.() ?? JSON_RESPONSE(alertsEnvelope())
    if (url.includes('cbond-guide/backtest.json')) return overrides.backtest?.() ?? JSON_RESPONSE(BACKTEST)
    if (url.includes('cbond-guide/market.json')) return overrides.market?.() ?? marketResponse(true)
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const open = () => render(<MemoryRouter><CbondGuide /></MemoryRouter>)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-07T09:00:00Z'))
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  resetDataJsonCache()
})

describe('操作指南', () => {
  it('读数未返回时显示加载状态', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    open()
    expect(screen.getByText(/名单正在读取/)).toBeTruthy()
  })

  it('前推记录失败时保留研究回测并显示安全提示', async () => {
    mockData({ forward: FAIL })
    open()
    expect(await screen.findByText(/名单数据尚未发布/)).toBeTruthy()
    expect(await screen.findByText('小资金照着做，能拿到多少')).toBeTruthy()
    expect(screen.getByText('10.00%')).toBeTruthy()
    expect(screen.getByText('+5.22 个百分点')).toBeTruthy()
    expect(screen.getByText('只换不调（偏离规则的做法）').closest('details')?.open).toBe(false)
    expect(screen.queryByText('目标张数表')).toBeNull()
  })

  it('提醒 404 时保留有效名单预览，整表停用数量', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: FAIL })
    open()
    expect(await screen.findByText(/今天是换仓日/)).toBeTruthy()
    expect(await screen.findByText(/赎回核查数据尚未发布/)).toBeTruthy()
    expect(screen.getByText('甲转债')).toBeTruthy()
    expect(screen.queryByText('目标张数表')).toBeNull()
    expect(screen.queryByText(/^\d+ 张$/)).toBeNull()
  })

  it.each([
    ['<html>回退页面</html>', /站点暂未返回数据/],
    ['{broken', /数据无法识别/],
  ])('分别提示 HTML 回退与坏数据', async (body, text) => {
    mockData({ alerts: () => new Response(body, { headers: { 'content-type': 'text/html' } }) })
    open()
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('讲清原理与规则：月中「你在这里」在第一步，问答直接回答「双低时才买吗」，逐年成绩领先 6 年', async () => {
    mockData()
    open()
    await screen.findByText(/这个月不用换仓/)
    const steps = within(screen.getByRole('region', { name: '今天要做什么' })).getByRole('list', { name: '每个月的节奏' })
    const current = within(steps).getAllByRole('listitem').find(li => li.getAttribute('aria-current') === 'step')
    expect(current?.textContent).toContain('平时')
    expect(within(current!).getByText('你在这里')).toBeTruthy()
    expect(screen.getAllByText('你在这里')).toHaveLength(1)
    expect(within(screen.getByRole('region', { name: '今天要做什么' })).getByText(/还有 \d+ 个交易日/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: '双低想挑什么样的转债' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '买卖规则，就这几条' })).toBeTruthy()
    expect(screen.getByText('是等到「双低」的时候才买吗？')).toBeTruthy()
    expect(screen.getByText(/双低不是买入时机，是挑选标准/)).toBeTruthy()
    expect(screen.getByText('2018–2026 逐年回测：明显领先 6 年、落后 2 年、接近 1 年')).toBeTruthy()
    expect(screen.getByText(/的名单里，.+收盘 .+ ≈ /)).toBeTruthy()
    expect(screen.getByRole('link', { name: '看公告提醒' }).getAttribute('href')).toBe('#cg-urgent')
  })

  it.each([
    [true, '截至 2026-12-04 收盘，转债整体很贵', '191.7'],
    [false, '截至 2026-12-04 收盘，转债整体便宜', '114'],
  ])('按当前数据判断市场位置（高位 %s）', async (expensive, conclusion, value) => {
    mockData({ market: () => marketResponse(expensive) })
    open()
    const market = within(screen.getByRole('region', { name: '转债市场现在在什么位置' }))
    expect((await market.findByText(conclusion, { exact: false })).closest('p')?.textContent).toContain(value)
    // 默认看溢价率，可切到价格、双低值
    expect(market.getByRole('img', { name: /转股溢价率中位数走势/ })).toBeTruthy()
    fireEvent.click(market.getByRole('button', { name: '双低值' }))
    expect(market.getByRole('img', { name: /双低值中位数走势/ })).toBeTruthy()
    fireEvent.click(market.getByRole('button', { name: '价格' }))
    expect(market.getByRole('img', { name: /价格中位数走势/ })).toBeTruthy()
    fireEvent.click(screen.getByText('现在是好时候开始吗？'))
    expect(screen.getByText(/分两三个月慢慢建仓/)).toBeTruthy()
  })

  it('市场行情缺失时保留操作指南，并说明稍后再看', async () => {
    mockData({ market: FAIL })
    open()
    const market = within(screen.getByRole('region', { name: '转债市场现在在什么位置' }))
    expect(await market.findByText(/市场行情暂时看不到/)).toBeTruthy()
    expect(await screen.findByText(/这个月不用换仓/)).toBeTruthy()
  })

  it('月末收盘前点亮第二步，并提示下一个交易日换仓', async () => {
    vi.setSystemTime(new Date('2026-12-31T06:00:00Z'))
    mockData()
    open()
    await screen.findByText(/是月末最后一个交易日/)
    const card = within(screen.getByRole('region', { name: '今天要做什么' }))
    expect(card.getByText('你在这里').closest('li')?.textContent).toContain('月末出名单')
    expect(card.getByText('离换仓还有 1 个交易日。')).toBeTruthy()
  })

  it('换仓日「你在这里」移到第三步', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    open()
    await screen.findByText(/今天是换仓日/)
    const steps = screen.getByRole('list', { name: '每个月的节奏' })
    const current = within(steps).getAllByRole('listitem').find(li => li.getAttribute('aria-current') === 'step')
    expect(current?.textContent).toContain('下一个交易日')
  })

  it('换仓窗口刚过（成交日 15:01）不点亮任何一步', async () => {
    vi.setSystemTime(new Date('2027-01-04T07:01:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    open()
    await screen.findByText(/本期调仓窗口已过/)
    const steps = screen.getByRole('list', { name: '每个月的节奏' })
    expect(within(steps).getAllByRole('listitem').some(li => li.getAttribute('aria-current') === 'step')).toBe(false)
    expect(within(steps).queryByText('你在这里')).toBeNull()
  })

  it('成交日中午还在等名单：讲清到点没出就不换，且不点亮任何一步', async () => {
    vi.setSystemTime(new Date('2027-01-04T05:15:00Z'))
    mockData()
    open()
    await screen.findByText(/新名单还没出来，先等/)
    expect(screen.getByText(/到点还没有，这个月就不换/)).toBeTruthy()
    const steps = screen.getByRole('list', { name: '每个月的节奏' })
    expect(within(steps).queryByText('你在这里')).toBeNull()
  })

  it('小资金回测缺失时省略该段，其他内容照常显示', async () => {
    mockData({ backtest: FAIL })
    open()
    expect(await screen.findByText(/这个月不用换仓/)).toBeTruthy()
    expect(screen.queryByText('小资金照着做，能拿到多少')).toBeNull()
    expect(screen.getByText('这套方法靠谱吗')).toBeTruthy()
  })

  it.each([
    ['2026-12-23T06:59:00Z', '最后卖出日是 12 月 23 日。', '请向券商核对能否转股。'],
    ['2026-12-23T07:00:00Z', '卖出期限已过。', '请向券商核对能否转股。'],
    ['2026-12-28T07:00:00Z', '卖出和转股期限都已过。', '请向券商核对后续安排。'],
  ])('按北京时间先提醒持有人（%s）', async (at, deadline, next) => {
    vi.setSystemTime(new Date(at))
    mockData()
    open()
    const card = await screen.findByTestId('cg-plain')
    await waitFor(() => expect(card.querySelector('h3')?.textContent).toBe('若你持有广核转债，' + deadline))
    expect(card.textContent).toContain('最后转股日是 12 月 28 日。' + next)
    expect(card.textContent!.indexOf(next)).toBeLessThan(card.textContent!.indexOf('这个月不用换仓'))
  })

  it('没有公告时先给月度安排', async () => {
    const clear = { ...ALERTS, bonds: Object.fromEntries(Object.entries(ALERTS.bonds).map(([code, bond]) => [code, { ...bond, status: 'clear' as const }])) }
    mockData({ alerts: () => JSON_RESPONSE(alertsEnvelope(clear)) })
    open()
    const card = await screen.findByTestId('cg-plain')
    expect(within(card).getByRole('heading', { name: '现在不用换仓' })).toBeTruthy()
    expect(card.textContent).toContain('这个月不用换仓')
    expect(within(card).queryByRole('link', { name: '看公告提醒' })).toBeNull()
  })

  it('过了指南期限，仍分开列出同一期两种方案的截止日', async () => {
    vi.setSystemTime(new Date('2027-01-05T02:00:00Z'))
    mockData()
    open()
    await screen.findByTestId('cg-plain')
    expect(screen.getByText(/本页指南的换仓期限是/).textContent).toBe('对照 12 月 31 日的名单。本页指南的换仓期限是 1 月 4 日 15:00。境内方案可以分几天换。最晚到 1 月 6 日收盘。')
  })

  it('广核红条列出确切日期、最后转股日期、原公告与赎回价；长海到期兑付排在后面、不告急', async () => {
    mockData()
    open()
    const region = await screen.findByRole('region', { name: '先看这里：有转债发了公告' })
    const [urgent] = within(region).getAllByRole('alert')
    expect(urgent.className).toBe('cg-danger')
    expect(urgent.textContent).toContain('广核转债（127110）：已公告强赎')
    expect(urgent.textContent).toContain('2026-12-23（周三）')
    expect(urgent.textContent).toContain('2026-12-28（周一）')
    expect(urgent.textContent).toContain('100.19 元/张（含税）')
    expect(urgent.textContent).toContain('公告最后交易日')
    expect(urgent.textContent).toContain('最后转股日')
    expect(urgent.textContent).not.toContain('15:00 前可卖出')
    expect(within(urgent).getByRole('link', { name: '查看公告' }).getAttribute('href')).toBe(ALERTS.bonds['127110'].officialUrl)
    const maturity = within(region).getByRole('note')
    expect(maturity.textContent).toContain('长海转债（123091）：到期赎回')
    expect(maturity.textContent).toContain('到期兑付')
    expect(maturity.textContent).not.toContain('不用急')
    expect(within(region).getAllByRole('alert')).toHaveLength(1)
  })

  it('到期最后交易日当天标明公告日口径，不保证仍可卖出', async () => {
    vi.setSystemTime(new Date('2026-12-17T02:00:00Z'))
    mockData()
    open()
    const maturity = within(await screen.findByRole('region', { name: '先看这里：有转债发了公告' })).getByRole('note')
    expect(maturity.textContent).toContain('长海转债（123091）：到期赎回')
    expect(maturity.textContent).toContain('按公告，今天是最后交易日')
    expect(maturity.textContent).toContain('能否交易以盘面与公告为准')
    expect(maturity.textContent).not.toContain('不用急')
    expect(maturity.textContent).not.toContain('还可卖出')
  })

  it('局部未知只禁对应行；切换模式后给出退出、新入、续持预览', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    open()
    expect(await screen.findByText('目标张数表', { exact: false })).toBeTruthy()
    expect(screen.getByText('乙转债').closest('li')?.textContent).toContain('待核实')
    expect(screen.getByText('乙转债').closest('li')?.textContent).not.toMatch(/\d+ 张/)
    expect(screen.getByText('甲转债').closest('li')?.textContent).toMatch(/\d+ 张/)
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    expect(screen.getByLabelText('可用现金（元）')).toBeTruthy()
    expect(screen.getByText(/卖出 \/ 退出名单/)).toBeTruthy()
    expect(screen.getByText(/买入 \/ 新入名单/)).toBeTruthy()
    expect(screen.queryByText(/^\d+ 张$/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '第一次买' }))
    const capital = screen.getByLabelText('专项资金（元）')
    expect(capital).toBeTruthy()
    fireEvent.change(capital, { target: { value: '30000' } })
    expect(within(screen.getByRole('region', { name: '你的情况' })).getByText(/四分之一资金留在现金/)).toBeTruthy()
  })

  it('localStorage 读写抛错时仍能切换模式和继续输入', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage unavailable') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage unavailable') })
    mockData()
    open()
    await screen.findByText(/这个月不用换仓/)
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    const cash = screen.getByLabelText('可用现金（元）') as HTMLInputElement
    fireEvent.change(cash, { target: { value: '2000' } })
    expect(cash.value).toBe('2000')
  })

  it('手动刷新与回前台都重新请求四份数据', async () => {
    const fetch = mockData()
    open()
    await screen.findByText(/这个月不用换仓/)
    expect(fetch).toHaveBeenCalledTimes(4)
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(8))
    await screen.findByText(/这个月不用换仓/)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(12))
    visibility.mockRestore()
  })

  it('到点自动移除数量，并显示窗口已过', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:59:59.950Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    // 控制系统钟和定时器，保留真实计时以完成异步数据读取。
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2027-01-04T06:59:59.950Z'))
    open()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('目标张数表', { exact: false })).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    expect(screen.getByText(/本期调仓窗口已过/)).toBeTruthy()
    expect(screen.queryByText(/^\d+ 张$/)).toBeNull()
  })

  it('顶部卡片用大白话说结论，说明部分默认收起且每块有一句结果', async () => {
    mockData()
    open()
    const card = await screen.findByTestId('cg-plain')
    expect(within(card).getByRole('heading', { name: '若你持有广核转债，最后卖出日是 12 月 23 日。' })).toBeTruthy()
    await waitFor(() => expect(card.textContent).toContain('公告提醒2 只发了公告'))
    await waitFor(() => expect(card.textContent).toContain('转债贵不贵很贵'))
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds.map(d => d.parentElement!.id)).toEqual(['cg-market', 'cg-calendar', 'cg-intro', 'cg-beginner', 'cg-why', 'cg-rules', 'cg-faq', 'cg-record', 'cg-closing'])
    expect(folds.every(d => !d.open)).toBe(true)
    expect(document.querySelector('#cg-market .pf-plain')?.textContent).toBe('现在很贵：2018 年以来有 100% 的交易日不比现在贵。')
  })

  it('点页内目录直接打开对应的收起块', async () => {
    mockData()
    open()
    await screen.findByTestId('cg-plain')
    const nav = within(screen.getByRole('navigation', { name: '本页目录' }))
    for (const [label, id] of [['市场位置', 'cg-market'], ['原理', 'cg-why'], ['过去成绩', 'cg-record']]) {
      fireEvent.click(nav.getByRole('link', { name: label }))
      expect(document.querySelector<HTMLDetailsElement>(`#${id} > details`)!.open).toBe(true)
    }
  })

  it('名单和行情读不到时，不给「不用换仓」或贵贱结论', async () => {
    mockData({ forward: FAIL, market: FAIL })
    open()
    expect(await screen.findByText(/名单数据尚未发布/)).toBeTruthy()
    expect(screen.queryByTestId('cg-plain')).toBeNull()
    await waitFor(() => expect(document.querySelector('#cg-market .pf-plain')?.textContent).toBe('行情这会儿读不到，换仓安排不受影响。'))
  })

  it('读取中不出结论卡片', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    open()
    expect(screen.queryByTestId('cg-plain')).toBeNull()
    expect(document.querySelector('#cg-market .pf-plain')?.textContent).toBe('行情还在读取。')
  })
})
