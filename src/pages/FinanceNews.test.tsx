import React from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Link, MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FinanceNews from './FinanceNews'
import fixture from '../features/finance-news/__fixtures__/week.sample.json'
import { loadDataset } from '../utils/dataJson'

vi.mock('../utils/dataJson', async original => ({
  ...await original<typeof import('../utils/dataJson')>(),
  loadDataset: vi.fn(),
}))

const load = vi.mocked(loadDataset)

function Location(): JSX.Element {
  return <output data-testid="location">{useLocation().search}</output>
}

function show(search = ''): void {
  render(<MemoryRouter initialEntries={[`/invest/news${search}`]}><FinanceNews /><Location /></MemoryRouter>)
}

beforeEach(() => {
  load.mockResolvedValue({ data: fixture, meta: null, freshness: null })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  load.mockReset()
  vi.useRealTimers()
})

describe('财经热点页', () => {
  it('默认显示本周要闻、按天分组、元信息与热榜', async () => {
    show()
    expect(await screen.findByRole('heading', { name: '本周要闻' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '按天回看' })).toBeTruthy()
    expect(screen.getByText(/近 7 天 30 条 \/ 归并为 28 个事件/)).toBeTruthy()
    expect(screen.getByText(/见闻周榜 #2/)).toBeTruthy()
    expect(screen.getByRole('region', { name: '按天回看' }).textContent).toContain('12 月 18 日 周五 · 7 个事件')
    expect(screen.getByRole('heading', { name: '华尔街见闻热榜' })).toBeTruthy()
  })

  it('结论卡在前，要闻先露三条；没数据、读取失败时不出结论', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.fetchedAt) + 3_600_000)
    show()
    expect(screen.queryByTestId('fn-card')).toBeNull()
    const lead = await screen.findByRole('region', { name: '本周要闻' })
    expect(screen.getByTestId('fn-card').textContent).toContain(`这一周挑出 ${fixture.headlines.length} 件要闻`)
    expect(within(lead).getAllByRole('article')).toHaveLength(3)
    fireEvent.click(within(lead).getByRole('button', { name: `再看 ${fixture.headlines.length - 3} 条` }))
    expect(within(lead).getAllByRole('article')).toHaveLength(fixture.headlines.length)
    cleanup()
    load.mockRejectedValue(new Error('x'))
    show()
    await screen.findByText('财经要闻暂时取不到，请稍后重试。')
    expect(screen.queryByTestId('fn-card')).toBeNull()
  })

  it('选择美股后只保留美股事件并同步 URL', async () => {
    show()
    await screen.findByRole('heading', { name: '本周要闻' })
    fireEvent.change(screen.getByRole('combobox', { name: '市场' }), { target: { value: 'us' } })
    const timeline = screen.getByRole('region', { name: '按天回看' })
    expect(within(timeline).queryByText('美联储维持利率不变，强调继续观察通胀')).toBeNull()
    expect(within(timeline).getAllByText('微软上调 AI 数据中心投资计划')).toHaveLength(1)
    expect(screen.getByTestId('location').textContent).toBe('?market=us')
  })

  it('与我相关、URL 恢复和相关报道展开正常工作', async () => {
    show('?mine=1')
    const timeline = await screen.findByRole('region', { name: '按天回看' })
    expect(screen.getByRole('checkbox', { name: '与我相关' })).toHaveProperty('checked', true)
    expect(within(timeline).queryByText('美联储维持利率不变，强调继续观察通胀')).toBeNull()
    const firstCard = within(timeline).getAllByText('微软上调 AI 数据中心投资计划')[0].closest('article')!
    fireEvent.click(within(firstCard).getByRole('button', { name: '展开' }))
    expect(within(firstCard).getByText('微软详解算力投资：数据中心建设继续提速')).toBeTruthy()
  })

  it('Review Focus 5：筛选后结果为空时显示清除筛选而不是本周没有新闻', async () => {
    show()
    await screen.findByRole('heading', { name: '本周要闻' })
    // 搜索有 300 毫秒防抖：只伪造 setTimeout 把防抖拨过去。不能整体伪造计时器——URL 更新走 React 调度，
    // 调度器的 setImmediate/MessageChannel 若被冻结，恢复真实时钟后排队的渲染会丢（CI 上间歇失败的原因）
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索公司、代码或关键词' }), { target: { value: '绝不存在的关键词' } })
    act(() => { vi.advanceTimersByTime(300) })
    vi.useRealTimers()
    expect(await screen.findByText('没有符合条件的事件', undefined, { timeout: 3000 })).toBeTruthy()
    expect(screen.queryByText('本周没有新闻')).toBeNull()
    const timeline = screen.getByRole('region', { name: '按天回看' })
    // 筛选条和空状态各有一个「清除筛选」，这里点空状态里的那个
    const clearButtons = within(timeline).getAllByRole('button', { name: '清除筛选' })
    expect(clearButtons).toHaveLength(2)
    fireEvent.click(clearButtons[1])
    expect(screen.queryByText('没有符合条件的事件')).toBeNull()
    expect(screen.getByTestId('location').textContent).toBe('')
  })

  it('搜索框保留中间空格并在 300 毫秒后写入 URL', async () => {
    show()
    const input = await screen.findByRole('searchbox', { name: '搜索公司、代码或关键词' })
    vi.useFakeTimers()
    fireEvent.change(input, { target: { value: '美联储 ' } })
    expect(input).toHaveProperty('value', '美联储 ')
    expect(screen.getByTestId('location').textContent).toBe('')
    fireEvent.change(input, { target: { value: '美联储 加息' } })
    act(() => { vi.advanceTimersByTime(300) })
    const params = new URLSearchParams(screen.getByTestId('location').textContent)
    expect(params.get('q')).toBe('美联储 加息')
  })

  it('搜索框刚出现就输入，不会被首次渲染的收尾动作清空', async () => {
    // 复现 CI 间歇失败：高负载时，输入会落在「搜索框已进入页面」与「React 执行挂载副作用」之间。
    // MutationObserver 回调在提交后的微任务里执行，必然早于副作用，每次都能踩中这个窗口。
    const typed = new Promise<HTMLInputElement>(resolve => {
      const observer = new MutationObserver(() => {
        const input = document.querySelector<HTMLInputElement>('input[type="search"]')
        if (!input) return
        observer.disconnect()
        fireEvent.change(input, { target: { value: '美联储 ' } })
        resolve(input)
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    const before = env.IS_REACT_ACT_ENVIRONMENT
    show()
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      const input = await typed
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(input.value).toBe('美联储 ')
    } finally { env.IS_REACT_ACT_ENVIRONMENT = before }
  })

  it('停顿后关键词写入 URL，输入框里的尾部空格不丢，可接着输入', async () => {
    show()
    const input = await screen.findByRole('searchbox', { name: '搜索公司、代码或关键词' })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fireEvent.change(input, { target: { value: '美联储 ' } })
    act(() => { vi.advanceTimersByTime(300) })
    expect(new URLSearchParams(screen.getByTestId('location').textContent).get('q')).toBe('美联储')
    expect(input).toHaveProperty('value', '美联储 ')
  })

  it('地址里的关键词从外部改变时，输入框跟着变', async () => {
    render(<MemoryRouter initialEntries={['/invest/news?q=微软']}><FinanceNews /><Link to="/invest/news?q=黄金">换词</Link></MemoryRouter>)
    const input = await screen.findByRole('searchbox', { name: '搜索公司、代码或关键词' })
    expect(input).toHaveProperty('value', '微软')
    fireEvent.click(screen.getByRole('link', { name: '换词' }))
    expect(input).toHaveProperty('value', '黄金')
  })

  it('过期与部分来源失败均显示读者提示', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-19T17:30:00.000Z'))
    load.mockResolvedValue({
      data: { ...fixture, sourceStatus: { ...fixture.sourceStatus, lives: 'carried' } }, meta: null, freshness: null,
    })
    show()
    expect(await screen.findByText('新闻已有 30 小时没有更新，可能缺少最新消息。')).toBeTruthy()
    expect(screen.getByText('部分来源本次没有取到，列表可能不完整。')).toBeTruthy()
  })

  it('原文与热榜外链都在新窗口打开且带 noreferrer', async () => {
    show()
    await screen.findByRole('heading', { name: '本周要闻' })
    const links = screen.getAllByRole('link', { name: '微软上调 AI 数据中心投资计划' })
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noreferrer')
    }
  })

  it('展开当天全部后显示第六个及之后的事件', async () => {
    show()
    const timeline = await screen.findByRole('region', { name: '按天回看' })
    expect(within(timeline).queryByText('港交所优化上市公司回购披露安排')).toBeNull()
    fireEvent.click(within(timeline).getByRole('button', { name: '展开当天全部 7 个' }))
    expect(within(timeline).getByText('Optimus 人形机器人产线开始试生产')).toBeTruthy()
    expect(within(timeline).getByText('港交所优化上市公司回购披露安排')).toBeTruthy()
  })

  it('热榜可切换周榜并保留源站名次', async () => {
    show()
    await screen.findByRole('heading', { name: '华尔街见闻热榜' })
    const hotBoard = screen.getByRole('region', { name: '华尔街见闻热榜' })
    fireEvent.click(within(hotBoard).getByRole('button', { name: '周榜' }))
    expect(within(hotBoard).getByRole('link', { name: '美国最新 CPI 同比涨幅低于市场预期' })).toBeTruthy()
    expect(screen.getByText('原样保留源站名次，与本站筛选无关')).toBeTruthy()
  })
})
