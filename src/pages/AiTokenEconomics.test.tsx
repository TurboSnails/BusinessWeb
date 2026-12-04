import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AiTokenEconomics from './AiTokenEconomics'
import { SAVED_SNAPSHOTS, impliedPriceChange, naiveSpendChange, pickLatest } from '../features/ai-token-economics/data'

// 页面显示最新一期；预期值从同一份快照算，每周新增数据不用改测试
const latest = pickLatest(SAVED_SNAPSHOTS)
const pct = (v: number) => `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1)}%`
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const renderPage = (tab?: string) => render(<MemoryRouter initialEntries={[`/invest/ai-token-economics${tab ? `?tab=${tab}` : ''}`]}><AiTokenEconomics /></MemoryRouter>)

describe('AI 降价与利润页', () => {
  it('说明 Ramp 数字来自页面解析，其余为对话所述', () => {
    renderPage()
    expect(screen.getByRole('note').textContent).toContain('由脚本直接解析自 Ramp AI Index')
    expect(screen.getByRole('note').textContent).toContain('对话所述')
  })

  it('显示数据截至日期与已保存的最新一期', () => {
    const { container } = renderPage('price')
    expect(container.querySelector('.ate-databar')?.textContent).toContain(`数据截至 ${latest.weekEnding} 当周`)
  })

  it('手动刷新：取到更新一期时覆盖显示并标注未保存', async () => {
    const snap = JSON.parse(JSON.stringify(SAVED_SNAPSHOTS[SAVED_SNAPSHOTS.length - 1]))
    const next = addDays(latest.weekEnding, 7)
    snap.weekEnding = next; snap.comparedWeekEnding = addDays(next, -28); snap.tokenUsage = 0.3
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => snap })))
    const { container } = renderPage('price')
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    await waitFor(() => expect(container.querySelector('.ate-status')?.textContent).toContain('更新的一期'))
    expect(container.querySelector('.ate-databar')?.textContent).toContain(`数据截至 ${next} 当周`)
    expect(container.querySelector('.ate-databar')?.textContent).toContain('未保存')
    expect(container.textContent).toContain('+30.0%')
  })

  it('手动刷新：同一期提示已是最新；失败时保留已保存数据', async () => {
    const saved = SAVED_SNAPSHOTS[SAVED_SNAPSHOTS.length - 1]
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => saved })))
    const { container } = renderPage('price')
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    await waitFor(() => expect(container.querySelector('.ate-status')?.textContent).toContain('已是最新一期'))
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ error: 'x' }) })))
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    await waitFor(() => expect(container.querySelector('.ate-status')?.textContent).toContain('暂时取不到'))
    expect(container.querySelector('.ate-databar')?.textContent).toContain(`数据截至 ${latest.weekEnding} 当周`)
  })

  it('展示 Ramp 三个数字及反推的同口径单价', () => {
    const { container } = renderPage('price')
    const text = container.textContent ?? ''
    expect(text).toContain(pct(latest.tokenUsage))
    expect(text).toContain(pct(latest.tokenSpend))
    expect(text).toContain(pct(impliedPriceChange(latest.tokenSpend, latest.tokenUsage)))
    expect(text).toContain(pct(naiveSpendChange(latest.tokenUsage, latest.price.combined.change)))
  })

  it('图表带文字替代', () => {
    renderPage('price')
    expect(screen.getAllByRole('img').length).toBeGreaterThanOrEqual(4)
    const usage = pct(latest.tokenUsage).replace(/[+.]/g, m => `\\${m}`)
    expect(screen.getByRole('img', { name: new RegExp(`Ramp 样本：对应周变化.*Token 用量 ${usage}`) })).toBeTruthy()
  })

  it('时间序列：多张图，键盘可逐点查看读数（日期、数值、来源）', () => {
    const { container } = renderPage('rivals')
    expect(screen.getByRole('heading', { name: '企业付费：Ramp 样本里两家怎么分' })).toBeTruthy()
    const charts = container.querySelectorAll('.ate-ts')
    expect(charts.length).toBeGreaterThanOrEqual(6)
    const price = screen.getByRole('img', { name: /每百万 Token 平均价格/ })
    fireEvent.keyDown(price, { key: 'Home' })
    const tip = container.querySelector('.ate-ts-tip')
    expect(tip?.textContent).toContain('2025-01-01')
    expect(tip?.textContent).toContain('来源：Ramp 逐日（网页存档）')
    fireEvent.keyDown(price, { key: 'Escape' })
    expect(container.querySelector('.ate-ts-tip')).toBeNull()
  })

  it('时间序列：可关掉某条线，也可切换区间', () => {
    const { container } = renderPage('rivals')
    const fig = [...container.querySelectorAll('.ate-ts')].find(f => f.textContent?.includes('为 AI 付费的企业占比'))!
    const toggle = [...fig.querySelectorAll('button')].find(b => b.textContent === 'OpenAI')!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(fig.querySelector('.ate-ts-readout')?.textContent).not.toContain('OpenAI')
    const half = [...fig.querySelectorAll('button')].find(b => b.textContent === '近半年')!
    fireEvent.click(half)
    expect(half.getAttribute('aria-pressed')).toBe('true')
  })

  it('历次快照：默认最新在前，点表头可排序', () => {
    const { container } = renderPage('price')
    const table = container.querySelector('.ate-snap-table')!
    const firstRow = () => table.querySelector('tbody tr th')?.textContent
    expect(firstRow()).toBe(latest.weekEnding)
    expect(table.querySelectorAll('tbody tr')).toHaveLength(SAVED_SNAPSHOTS.length)
    fireEvent.click([...table.querySelectorAll('thead button')].find(b => b.textContent === 'Token 用量')!)
    const top = [...SAVED_SNAPSHOTS].sort((a, b) => b.tokenUsage - a.tokenUsage)[0]
    expect(firstRow()).toBe(top.weekEnding)
    expect(screen.getByRole('button', { name: '下载 CSV' })).toBeTruthy()
  })

  it('敏感性滑块即时重算毛利', () => {
    const { container } = renderPage('margin')
    expect(container.querySelector('.ate-result')?.textContent).toContain('60.8')
    fireEvent.change(screen.getByLabelText(/API 平均售价变化/), { target: { value: '-50' } })
    // 收入 100×1.52×0.5=76，成本 50×1.52×0.7=53.2，毛利 22.8
    expect(container.querySelector('.ate-result')?.textContent).toContain('22.8')
  })

  it('十个页签：默认总览，点页签切换内容并写入地址', () => {
    renderPage()
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(10)
    expect(screen.getByRole('tab', { name: '总览' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '十个维度的信号' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'AI 云与资本开支' }))
    expect(screen.getByRole('heading', { name: 'AI 云：增速不但还在，而且在加速' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '十个维度的信号' })).toBeNull()
  })

  it('总览：信号表每行可跳到对应页签', () => {
    const { container } = renderPage()
    const rows = container.querySelectorAll('.ate-signal-table tbody tr')
    expect(rows).toHaveLength(10)
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
    fireEvent.click(screen.getByRole('button', { name: '数据平台' }))
    expect(screen.getByRole('tab', { name: '数据平台 · Databricks / Snowflake' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '数据平台：AI 工作负载开始拉动企业数据消费' })).toBeTruthy()
  })

  it.each([
    ['usage', 'Token 用量：每个能看到的窗口都在以每年数倍的速度涨'],
    ['inference', '推理平台：开源模型的 Token 需求涨得最快'],
    ['data', '数据平台：AI 工作负载开始拉动企业数据消费'],
    ['cloud', 'AI 云：增速不但还在，而且在加速'],
    ['labs', '前沿实验室：增速在分化，最先放慢的是 OpenAI'],
    ['openrouter', 'OpenRouter：开发者渠道里，开源和中国模型拿走了大部分用量'],
    ['rivals', 'Claude 与 OpenAI：企业和开发者选 Claude，消费者选 ChatGPT'],
    ['price', '另一头的价格：Token 在降价，GPU 在涨价'],
  ])('%s 页签有标题、图表和出处', (tab, heading) => {
    const { container } = renderPage(tab)
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
    expect(container.querySelectorAll('.ate-ts, .ate-chart').length).toBeGreaterThan(0)
    expect(container.querySelector('.ate-src-list a[href^="http"]')).toBeTruthy()
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('利润与跟踪：逐条核对危险组合', () => {
    renderPage('margin')
    expect(screen.getByText(/逐条核对/)).toBeTruthy()
    expect(screen.getAllByText('已出现').length).toBeGreaterThanOrEqual(2)
  })
})
