import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EtfTimingLab from './EtfTimingLab'
import { fixture, y1Fixture } from '../features/etf-timing/fixtures'

const NOW = new Date('2026-11-16T02:00:00Z')
const renderPage = (now = NOW) => render(<MemoryRouter><EtfTimingLab now={now} /></MemoryRouter>)
const okFetch = () => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => fixture() })))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('择时实验页', () => {
  it('固定提示 + 当前结论大字 + 三个数字', async () => {
    const data = fixture()
    data.latest.summary.missing = 2
    data.latest.complete = false
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => data })))
    renderPage()
    expect(screen.getByText('观察中，未验证，不是买卖指令')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: '这页记录规则怎样模拟买卖。' })).toBeTruthy()
    const summary = screen.getByRole('region', { name: '模拟买卖记录' })
    expect(summary.textContent).toContain('共 5 只，已查到 3 只。')
    expect(summary.textContent).toContain('模拟持有 1 只，未持有 2 只。另有 2 只缺数据。')
    expect(summary.textContent).toContain('近 7 天有变化1 只')
    expect(summary.textContent).toContain('你不用操作')
    expect(summary.textContent).toContain('11 月 13 日收盘后，规则暂不新增买入。')
    expect(document.body.textContent).not.toMatch(/建议买入|建议卖出|立即买|立即卖/)
  })

  it('名单分组：近 7 天新信号、较早进场持有、空仓折叠；不重复出现', async () => {
    okFetch()
    renderPage()
    const recent = await screen.findByRole('region', { name: '近 7 天新信号' })
    expect(within(recent).getByText('芯片ETF')).toBeTruthy()
    expect(within(recent).getByText('11月10日进场')).toBeTruthy()
    const holding = screen.getByRole('region', { name: '规则持有中' })
    expect(within(holding).queryByText('芯片ETF')).toBeNull()
    expect(within(holding).getByText('没有。')).toBeTruthy()
    const fold = screen.getByText(/空仓（近 7 天无信号）/, { selector: 'h3' }).closest('details')!
    expect(fold.open).toBe(false)
    expect(within(fold).getByText('上证50ETF')).toBeTruthy()
  })

  it('长历史检验：持有 → 择时对比带单位与差值，分组通过/未通过，可切换区间与对照策略', async () => {
    okFetch()
    renderPage()
    expect(await screen.findByText('部分通过：两项都过 1 / 2')).toBeTruthy()
    const t = screen.getByRole('region', { name: '长历史检验结果' })
    expect(within(t).getByText('3.1%')).toBeTruthy()
    expect(within(t).getByText('4.8%')).toBeTruthy()
    expect(within(t).getByText('+1.7')).toBeTruthy()
    expect(within(t).getByText('浅 27.3')).toBeTruthy()
    expect(within(t).getByText('两项都通过 · 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '2015 股灾' }))
    expect(within(screen.getByRole('region', { name: '长历史检验结果' })).getByText('7.7%')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '长历史检验结果' })).queryByText('MACD')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: '显示对照策略' }))
    expect(within(screen.getByRole('region', { name: '长历史检验结果' })).getByText('MACD')).toBeTruthy()
  })

  it('分成「当前观察」与「历史验证」两段，目录沿用并按两段标注', async () => {
    okFetch()
    renderPage()
    await screen.findByRole('heading', { name: '这页记录规则怎样模拟买卖。' })
    const groups = screen.getAllByRole('group').filter(g => g.classList.contains('et-part'))
    expect(groups.map(g => g.getAttribute('aria-labelledby'))).toEqual(['et-part-now', 'et-part-hist'])
    const [cur, hist] = groups
    expect(cur.querySelector('#et-shadow')).toBeTruthy()
    expect(hist.querySelector('#et-long')).toBeTruthy()
    expect(hist.querySelector('#et-oos')).toBeTruthy()
    expect(cur.querySelector('#et-long')).toBeNull()
    expect(screen.getAllByRole('navigation', { name: '本页目录' })).toHaveLength(1)
  })

  it('加载失败给出说明；静态样本外结论照常显示', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })))
    renderPage()
    expect(await screen.findByText('实验数据暂时无法加载')).toBeTruthy()
    expect(screen.getByText('「MACD 优秀」名单：不采用')).toBeTruthy()
  })

  it('收起的每一块用一句话说结果', async () => {
    okFetch()
    renderPage()
    await screen.findByRole('heading', { name: '这页记录规则怎样模拟买卖。' })
    const plain = (id: string) => document.querySelector(`#${id} > details.pf-fold .pf-plain`)?.textContent
    expect(screen.getByRole('region', { name: '模拟买卖记录' }).textContent).toContain('数据已齐。')
    expect(plain('et-shadow')).toBe('已查到 3 只。模拟持有 1 只，未持有 2 只。近 7 天有 1 只变了。')
    expect(plain('et-long')).toMatch(/两项都做到的只有 \d+ \/ \d+ 个指数/)
    expect(document.querySelector<HTMLDetailsElement>('#et-shadow > details')!.open).toBe(false)
  })

  it('点目录直接打开对应的收起块', async () => {
    okFetch()
    renderPage()
    await screen.findByRole('heading', { name: '这页记录规则怎样模拟买卖。' })
    for (const label of ['当前名单', '并行观察 Y1', '长历史检验', '样本外检验', '相关']) {
      const link = within(screen.getByRole('navigation', { name: '本页目录' })).getByRole('link', { name: label })
      fireEvent.click(link)
      expect(document.querySelector<HTMLDetailsElement>(`${link.getAttribute('href')} > details`)!.open).toBe(true)
    }
  })

  it('没有记录时不给偏攻偏守的结论', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ...fixture(), latest: null }) })))
    renderPage()
    expect(await screen.findByText('还没有影子运行记录。')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '模拟买卖记录' })).toBeNull()
  })

  it('读取中与读取失败都不先闪结论', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })))
    renderPage()
    expect(screen.queryByRole('region', { name: '模拟买卖记录' })).toBeNull()
    expect(await screen.findByText('实验数据暂时无法加载')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '模拟买卖记录' })).toBeNull()
  })

  it('记录过期超过 9 天时提示', async () => {
    okFetch()
    renderPage(new Date('2026-11-30T02:00:00Z'))
    expect(await screen.findByText(/影子记录已 17 天未更新/)).toBeTruthy()
  })
})

describe('并行观察：朋友规则 Y1', () => {
  it('没有 y1Parallel 时只显示说明与回测摘要，不报错', async () => {
    okFetch()
    renderPage()
    const sec = await screen.findByRole('region', { name: '并行观察：朋友的创业板择时规则（Y1）' })
    expect(sec.textContent).toContain('第一份数据会在下一次影子运行后出现')
    expect(sec.textContent).toContain('只记录、不作买卖依据')
    expect(sec.textContent).toContain('7.6%、最大回撤 −11.5%')
    expect(sec.textContent).toContain('2027-11 起按事先写好的规则复核')
  })

  it('有记录时显示 Y1 择时、持有只数对比与和本站不同的新信号', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ...fixture(), y1Parallel: y1Fixture() }) })))
    renderPage()
    const sec = await screen.findByRole('region', { name: '并行观察：朋友的创业板择时规则（Y1）' })
    expect(within(sec).getByText('偏进攻')).toBeTruthy()
    expect(within(sec).getByText('13 / 76 只')).toBeTruthy()
    expect(sec.textContent).toContain('本站规则 17 只，两边都持有 9 只')
    const differ = within(sec).getByRole('region', { name: 'Y1 与本站不同的新信号' })
    expect(within(differ).getByText('创业板ETF')).toBeTruthy()
    expect(within(differ).getByText(/站上10日线 · 买入，下一交易日开盘/)).toBeTruthy()
    expect(within(differ).getByText(/熊市破10日线 · 卖出，当日收盘/)).toBeTruthy()
    expect(differ.textContent).toContain('另有 1 只两边同日同向：芯片ETF')
    const lOnly = within(sec).getByRole('region', { name: '本站有、Y1 没有的新信号' })
    expect(within(lOnly).getByText('芯片ETF华夏')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/建议买入|建议卖出|立即买|立即卖/)
  })
})

describe('择时实验页图表', () => {
  it('状态总览格与收益/回撤成对条形图', async () => {
    okFetch()
    renderPage()
    const grid = await screen.findByRole('group', { name: '状态总览' })
    expect(within(grid).getByText(/近 7 天进场 1/)).toBeTruthy()
    expect(within(grid).getByTitle(/芯片ETF.*近 7 天进场/)).toBeTruthy()
    const figs = document.querySelectorAll('figure.et-chart')
    expect(figs.length).toBe(2)
    expect(figs[1].textContent).toContain('最大回撤')
    expect(figs[0].querySelectorAll('.et-bar__fill--timing').length).toBeGreaterThan(0)
    const link = within(grid).getByRole('link', { name: '芯片ETF' })
    expect(link.getAttribute('href')).toMatch(/^\/lab\/etf-signal-plans\?code=\d{6}&name=/)
  })
})

describe('择时页单只价格图', () => {
  it('默认不拉行情；选中一只 ETF 后才开始加载', async () => {
    const fetchMock = vi.fn(async (url: string) => (String(url).includes('etf-timing.json') ? { ok: true, json: async () => fixture() } : { ok: false, status: 500, text: async () => '' }))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    const region = await screen.findByRole('region', { name: '单只价格图' })
    expect(within(region).getByText(/选中后现场拉取腾讯日线/)).toBeTruthy()
    expect(fetchMock.mock.calls.every(([u]) => String(u).includes('etf-timing.json'))).toBe(true)
    fireEvent.change(within(region).getByRole('combobox'), { target: { value: fixture().latest.items[0].code } })
    expect(await within(region).findByText(/正在拉取|暂时拉不到/)).toBeTruthy()
  })
})
