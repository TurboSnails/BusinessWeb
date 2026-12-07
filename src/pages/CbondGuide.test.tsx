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

function mockData(overrides: { forward?: () => Response; alerts?: () => Response; backtest?: () => Response } = {}) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('cbond-forward/l093.json')) return overrides.forward?.() ?? JSON_RESPONSE(FORWARD)
    if (url.includes('cbond-guide/alerts.json')) return overrides.alerts?.() ?? JSON_RESPONSE(alertsEnvelope())
    if (url.includes('cbond-guide/backtest.json')) return overrides.backtest?.() ?? JSON_RESPONSE(BACKTEST)
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const open = () => render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><CbondGuide /></MemoryRouter>)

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
    expect(screen.getByText(/前推记录正在读取/)).toBeTruthy()
  })

  it('前推记录失败时保留研究回测并显示安全提示', async () => {
    mockData({ forward: FAIL })
    open()
    expect(await screen.findByText(/前推记录数据尚未发布/)).toBeTruthy()
    expect(await screen.findByText('小资金整手回测')).toBeTruthy()
    expect(screen.getByText('10.00%')).toBeTruthy()
    expect(screen.getByText('+5.22 个百分点')).toBeTruthy()
    expect(screen.getByText('只换不调（偏离规则的做法）').closest('details')?.open).toBe(false)
    expect(screen.queryByText('目标张数表')).toBeNull()
  })

  it('提醒 404 时保留有效名单预览，整表停用数量', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: FAIL })
    open()
    expect(await screen.findByText(/今天 15:00 前调仓/)).toBeTruthy()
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

  it('小资金回测缺失时省略该段，其他内容照常显示', async () => {
    mockData({ backtest: FAIL })
    open()
    expect(await screen.findByText(/本月不用操作/)).toBeTruthy()
    expect(screen.queryByText('小资金整手回测')).toBeNull()
    expect(screen.getByText('这套方法靠谱吗')).toBeTruthy()
  })

  it('广核红条列出确切日期、最后转股日期、原公告与赎回价；长海到期兑付排在后面、不告急', async () => {
    mockData()
    open()
    const region = await screen.findByRole('region', { name: '紧急提醒' })
    const [urgent] = within(region).getAllByRole('alert')
    expect(urgent.className).toBe('cg-danger')
    expect(urgent.textContent).toContain('广核转债（127110）：已公告强赎')
    expect(urgent.textContent).toContain('2026-12-23（周三）')
    expect(urgent.textContent).toContain('2026-12-28（周一）')
    expect(urgent.textContent).toContain('100.19 元/张（含税）')
    expect(within(urgent).getByRole('link', { name: '查看公告' }).getAttribute('href')).toBe(ALERTS.bonds['127110'].officialUrl)
    const maturity = within(region).getByRole('note')
    expect(maturity.textContent).toContain('长海转债（123091）：到期赎回')
    expect(maturity.textContent).toContain('不用急')
    expect(within(region).getAllByRole('alert')).toHaveLength(1)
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
    await screen.findByText(/本月不用操作/)
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    const cash = screen.getByLabelText('可用现金（元）') as HTMLInputElement
    fireEvent.change(cash, { target: { value: '2000' } })
    expect(cash.value).toBe('2000')
  })

  it('手动刷新与回前台都重新请求三份数据', async () => {
    const fetch = mockData()
    open()
    await screen.findByText(/本月不用操作/)
    expect(fetch).toHaveBeenCalledTimes(3)
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(6))
    await screen.findByText(/本月不用操作/)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(9))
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
})
