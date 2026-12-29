import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Earnings from './Earnings'
import { calendar, item } from '../features/earnings/fixtures'
import { OWNER_LINES } from '../features/investment-plan/ownerPortfolio'
import { CANDIDATES_KEY } from '../features/candidates/store'
import { MQ } from '../styles/breakpoints'

// 2026-11-16（周一）美东上午：本周 = 11/16–11/20（条目日期按交易所当地日，不再用北京凌晨误判成周日）
const NOW = new Date('2026-11-16T15:00:00Z')
const okFetch = (body: unknown) => vi.fn(async () => ({ ok: true, json: async () => body }))
const renderPage = (now = NOW) => render(<MemoryRouter><Earnings now={now} /></MemoryRouter>)
const Search = () => <output data-testid="search">{useLocation().search}</output>

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('财报日历页', () => {
  it('加载中 → 本周日历：按日列出，盘前 / 盘后分组，公司链接到研究页', async () => {
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    expect(screen.getByRole('status').textContent).toContain('正在加载')
    const tue = await screen.findByRole('listitem', { name: /周二 2026-11-17/ })
    expect(within(tue).getByRole('heading', { name: '盘后' })).toBeTruthy()
    expect(within(tue).getByRole('link', { name: '英伟达' }).getAttribute('href')).toBe('/research-notes/us/NVDA')
    expect(within(screen.getByRole('listitem', { name: /周四 2026-11-19/ })).getByRole('heading', { name: '盘前' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '本周 11/16–11/20' }).getAttribute('aria-pressed')).toBe('true')
    // 一致预期与评级
    const nvda = screen.getByRole('article', { name: '英伟达 财报' })
    expect(nvda.textContent).toContain('EPS 预期 $2.47')
    expect(nvda.textContent).toContain('条件关注')
    expect(nvda.textContent).toContain('已确认')
    // 展开内容：历史超预期、情景带、这次要验证什么
    expect(nvda.textContent).toContain('近 2 季 EPS 实际 vs 预期')
    expect(nvda.textContent).toContain('距基准情景 +15.8%')
    expect(nvda.textContent).toContain('Q3 业绩：数据中心收入与毛利率')
  })

  it('筛选：市场、只看候选池、只看条件关注以上、搜索', async () => {
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([{ market: 'ndx', code: 'WMT', addedAt: '2026-11-01T00:00:00Z' }]))
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    await screen.findByRole('article', { name: '英伟达 财报' })
    fireEvent.click(screen.getByRole('button', { name: /港股/ }))
    expect(screen.queryByRole('article', { name: '英伟达 财报' })).toBeNull()
    expect(screen.getByRole('article', { name: '腾讯控股 财报' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /全部/ }))
    fireEvent.click(screen.getByRole('button', { name: '只看候选池' }))
    expect(screen.getAllByRole('article').map(a => a.getAttribute('aria-label'))).toEqual(['沃尔玛 财报'])
    fireEvent.click(screen.getByRole('button', { name: '只看候选池' }))
    fireEvent.click(screen.getByRole('button', { name: '只看条件关注以上' }))
    expect(screen.queryByRole('article', { name: '小公司 财报' })).toBeNull()
    expect(screen.queryByRole('article', { name: '沃尔玛 财报' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '只看条件关注以上' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索公司名称或代码' }), { target: { value: 'zzz' } })
    expect(screen.getAllByRole('article').map(a => a.getAttribute('aria-label'))).toEqual(['小公司 财报'])
  })

  it('本周最受关注：站内口径（候选池、评级、市值），写明规则', async () => {
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([{ market: 'us', code: 'WMT', addedAt: '2026-11-01T00:00:00Z' }]))
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    const box = await screen.findByRole('region', { name: '本周最受关注' })
    expect(within(box).getAllByRole('link').map(a => a.textContent)).toEqual(['沃尔玛', '腾讯控股', '英伟达'])
    expect(box.textContent).toContain('不是外部热度')
  })

  it('这一周没有财报时，直接写最近的一批是哪天、哪几家', async () => {
    vi.stubGlobal('fetch', okFetch(calendar({ items: [
      item({ code: 'AAA', name: '甲公司', date: '2026-12-08' }), item({ code: 'BBB', name: '乙公司', date: '2026-12-08', confirmed: false }), item({ code: 'CCC', name: '丙公司', date: '2026-12-10' }),
    ] })))
    renderPage()
    const line = await screen.findByText(/最近的一批是/)
    expect(screen.getByTestId('earnings-plain').textContent).toContain('接下来是甲公司、乙公司，日期待确认，预计 12 月 8 日公布。')
    expect(line.textContent).toBe('最近的一批是 12/8（周二）：甲公司、乙公司。')
    expect(screen.queryByRole('region', { name: '本周最受关注' })).toBeNull()
  })

  it('这周没有要发的、下周有：直接打开下周；读者自己点过就听读者的', async () => {
    vi.stubGlobal('fetch', okFetch(calendar()))
    // 2026-11-09 起的这一周没有条目，条目都在下一周（11/16–11/20）
    renderPage(new Date('2026-11-10T15:00:00Z'))
    const next = await screen.findByRole('button', { name: '下周 11/16–11/20' })
    expect(next.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('article', { name: '英伟达 财报' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '本周 11/9–11/13' }))
    expect(next.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('article', { name: '英伟达 财报' })).toBeNull()
  })

  it('电脑上家数不多时，卡片里的历史和待验证直接铺开；手机上收着', async () => {
    const more = () => screen.getByRole('article', { name: '英伟达 财报' }).querySelector('details')!.open
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    await screen.findByRole('article', { name: '英伟达 财报' })
    expect(more()).toBe(false)
    cleanup()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === MQ.lg, addEventListener: () => {}, removeEventListener: () => {} }))
    renderPage()
    await screen.findByRole('article', { name: '英伟达 财报' })
    expect(more()).toBe(true)
  })

  it('A 股淡季：本周没有 A 股条目时说明下一个披露窗口', async () => {
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    await screen.findByRole('article', { name: '英伟达 财报' })
    fireEvent.click(screen.getByRole('button', { name: /A股/ }))
    expect(screen.getByText(/下一个披露窗口/).textContent).toContain('2026 年年报')
    expect(screen.getByText(/下一个披露窗口/).textContent).toContain('2027-01-01 至 2027-04-30')
  })

  it('近两周已公布：实际 vs 预期与超预期标记（美股绿色类），A 股只列同比', async () => {
    const cal = calendar()
    cal.items.push(item({ name: '待确认公司', code: 'TBD', date: '2026-11-13', confirmed: false }))
    vi.stubGlobal('fetch', okFetch(cal))
    renderPage()
    await screen.findByRole('article', { name: '英伟达 财报' })
    fireEvent.click(screen.getByRole('button', { name: '近两周已公布' }))
    expect(screen.queryByRole('article', { name: '待确认公司 已公布' })).toBeNull()
    expect(screen.getByRole('button', { name: '全部 2' })).toBeTruthy()
    const csco = screen.getByRole('article', { name: '思科 已公布' })
    expect(csco.textContent).toContain('EPS $1.40')
    expect(csco.querySelector('.ec-surprise')?.className).toBe('ec-surprise is-beat is-us')
    expect(csco.textContent).toContain('超预期 +5.6%')
    const moutai = screen.getByRole('article', { name: '贵州茅台 已公布' })
    expect(moutai.querySelector('.ec-surprise')).toBeNull()
    expect(moutai.textContent).toContain('净利同比 −0.3%')
  })

  it('周历剔除已核实披露：有结果的条目不进本周卡片，只出现在「近两周已公布」；筛选计数同步剔除', async () => {
    const reportedInWeek = item({
      code: 'NDSN', name: '诺信', date: '2026-11-17', time: 'unknown', confirmed: false,
      result: { epsActual: 3.52, epsEstimate: 3.4, surprisePct: 3.5, revenueActual: 1e9, revenueYoY: 2, currency: 'USD', asOf: '2026-11-17', source: 'yahoo' },
    })
    vi.stubGlobal('fetch', okFetch(calendar({ items: [...calendar().items, reportedInWeek] })))
    // 美东 11-17 下午：诺信日期已到且有结果 → 周历排除，已公布收录
    renderPage(new Date('2026-11-17T18:00:00Z'))
    await screen.findByRole('article', { name: '英伟达 财报' })
    expect(screen.queryByRole('article', { name: '诺信 财报' })).toBeNull()
    // fixture 本周未披露：NVDA/WMT/ZZZ/腾讯 = 4；诺信已剔除，芯片数与卡片一致
    expect(screen.getByRole('button', { name: '全部 4' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '近两周已公布' }))
    expect(screen.getByRole('article', { name: '诺信 已公布' }).textContent).toContain('EPS $3.52')
  })

  it('过了交易所当地日且无结果：卡片提示「日期已过，结果待核」', async () => {
    const overdue = item({ code: 'LEN', name: '莱纳', date: '2026-11-16', time: 'amc', confirmed: true, result: null })
    vi.stubGlobal('fetch', okFetch(calendar({ items: [overdue] })))
    renderPage(new Date('2026-11-17T18:00:00Z'))
    const card = await screen.findByRole('article', { name: '莱纳 财报' })
    expect(card.textContent).toContain('日期已过，结果待核')
    expect(card.textContent).not.toContain('已确认')
  })

  it('北京已入周末、美东仍周五：周列按美东不跳到「下周」', async () => {
    // 2026-11-14T02:00Z = 北京周六 10:00、美东周五 21:00（11-13）
    const cal = calendar({ items: [
      item({ code: 'FRI', name: '周五公司', date: '2026-11-13', time: 'amc', confirmed: true }),
      item({ code: 'NXT', name: '下周一公司', date: '2026-11-16', time: 'bmo', confirmed: true }),
    ] })
    vi.stubGlobal('fetch', okFetch(cal))
    renderPage(new Date('2026-11-14T02:00:00Z'))
    expect(await screen.findByRole('button', { name: '本周 11/9–11/13' })).toBeTruthy()
    expect(screen.getByRole('article', { name: '周五公司 财报' })).toBeTruthy()
    expect(screen.queryByRole('article', { name: '下周一公司 财报' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '下周 11/16–11/20' }))
    expect(screen.getByRole('article', { name: '下周一公司 财报' })).toBeTruthy()
  })

  it('A 股预告 / 快报视图', async () => {
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    await screen.findByRole('article', { name: '英伟达 财报' })
    fireEvent.click(screen.getByRole('button', { name: 'A 股预告 / 快报' }))
    const row = screen.getByRole('article', { name: '宁德时代 业绩预告' })
    expect(row.textContent).toContain('预增')
    expect(row.textContent).toContain('¥500 亿 至 ¥600 亿')
  })

  it('来源失败与过期：列出失败来源和沿用日期；生成超过 2 天提示', async () => {
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage(new Date('2026-11-18T02:00:00Z'))
    await screen.findByRole('article', { name: '英伟达 财报' })
    expect(screen.getByText('部分来源本次没有取到')).toBeTruthy()
    // 正文只说大白话；错误原文和日期收在页底「数据来源」里
    expect(screen.getByText(/港交所披露易·董事会会议通告没更新，先用上次取到的/)).toBeTruthy()
    const sources = screen.getByRole('heading', { name: '数据来源' }).closest('details')!
    expect(sources.open).toBe(false)
    expect(sources.textContent).toContain('最近成功 2026-11-12；HTTP 503')
    expect(screen.getByText('数据已 3 天未更新')).toBeTruthy()
    expect(screen.getByRole('note', { name: '数据更新时间' }).textContent).toContain('核验日期 2026-11-14')
  })

  it('加载失败显示错误；美东周末时第一页签是下周', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
    renderPage(new Date('2026-11-14T02:00:00Z'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('数据暂时取不到'))
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    cleanup()
    vi.stubGlobal('fetch', okFetch(calendar()))
    // 美东周六凌晨：周列跳到下一周（不再用北京周六误判）
    renderPage(new Date('2026-11-15T08:00:00Z'))
    expect(await screen.findByRole('button', { name: '下周 11/16–11/20' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '再下周 11/23–11/27' })).toBeTruthy()
  })
  it('市场与只看候选池写进网址：从 ?venue=&mine=1 恢复，回到默认时删掉参数', async () => {
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([{ market: 'ndx', code: 'WMT', addedAt: '2026-11-01T00:00:00Z' }]))
    vi.stubGlobal('fetch', okFetch(calendar()))
    render(<MemoryRouter initialEntries={['/earnings?venue=hk']}><Earnings now={NOW} /><Search /></MemoryRouter>)
    expect(await screen.findByRole('article', { name: '腾讯控股 财报' })).toBeTruthy()
    expect(screen.queryByRole('article', { name: '英伟达 财报' })).toBeNull()
    expect(screen.getByRole('button', { name: /港股/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /全部/ }))
    expect(screen.getByTestId('search').textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '只看候选池' }))
    expect(screen.getByTestId('search').textContent).toBe('?mine=1')
    expect(screen.getAllByRole('article').map(a => a.getAttribute('aria-label'))).toEqual(['沃尔玛 财报'])
    fireEvent.click(screen.getByRole('button', { name: /美股/ }))
    expect(new URLSearchParams(screen.getByTestId('search').textContent!).toString()).toBe('mine=1&venue=us')
    cleanup()
    render(<MemoryRouter initialEntries={['/earnings?mine=1&venue=nope']}><Earnings now={NOW} /></MemoryRouter>)
    expect(await screen.findByRole('article', { name: '沃尔玛 财报' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '只看候选池' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /全部/ }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('财报日历结论卡', () => {
  const card = () => screen.findByTestId('earnings-plain')

  it('这周有要发的：家数和最早一家；不受下面筛选影响', async () => {
    vi.stubGlobal('fetch', okFetch(calendar()))
    renderPage()
    expect((await card()).textContent).toMatch(/本周有 \d+ 家要发财报。最早的是英伟达，11 月 \d+ 日公布/)
    const before = (await card()).textContent
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索公司名称或代码' }), { target: { value: 'zzz' } })
    expect((await card()).textContent).toBe(before)
    expect((await card()).textContent).toContain('不要赌结果')
    expect((await card()).textContent).toContain('近两周已经公布')
  })

  it('这周没有：下一家和本站模拟持仓各自写明', async () => {
    const holding = OWNER_LINES[0]
    vi.stubGlobal('fetch', okFetch(calendar({ items: [item({ code: 'AAA', name: '甲公司', date: '2026-12-08' }),
      item({ code: holding.code, name: holding.name, date: '2026-12-09' })] })))
    renderPage()
    expect((await card()).textContent).toContain('本站收录的公司中，本周已没有待公布的财报。接下来是甲公司，12 月 8 日公布。')
    expect((await card()).textContent).toContain(`本站模拟持仓中，最早公布的是${holding.name}，12 月 9 日公布`)
  })

  it('没有任何日程：不编日期；读不到便宜价时不显示那一行', async () => {
    vi.stubGlobal('fetch', okFetch(calendar({ items: [] })))
    renderPage()
    expect((await card()).textContent).toContain('后面的日期还没排出来')
    expect((await card()).textContent).not.toContain('便宜价附近')
  })

  it('加载失败：不出结论卡', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
    renderPage()
    await screen.findByRole('alert')
    expect(screen.queryByTestId('earnings-plain')).toBeNull()
  })

  it('已公布里没有营收数据时，不写营收这一行', async () => {
    const result = { epsActual: 1.2, epsEstimate: 1, surprisePct: 0.2, revenueActual: null, revenueYoY: null, netProfitYoY: null, currency: 'USD', source: 'x', asOf: '2026-11-13' }
    vi.stubGlobal('fetch', okFetch(calendar({ items: [item({ name: '空白公司', date: '2026-11-13', result } as never)] })))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /已公布/ }))
    const card = await screen.findByRole('article', { name: '空白公司 已公布' })
    expect(card.textContent).toContain('EPS')
    expect(card.textContent).not.toContain('营收')
    expect(card.textContent).not.toContain('缺失')
  })
})
