// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lookthroughFixture } from './fixture'
import { datasetFreshness } from '../../utils/datasetEnvelope'
import LookthroughView, { LookthroughBody } from './LookthroughView'

const NOW = new Date('2026-12-26T10:00:00Z')
const fresh = { freshness: datasetFreshness({ asOf: '2026-12-25', expectedLagDays: 5, calendar: 'cn', status: 'complete' }, NOW), onRefresh: () => {} }

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('红利低波穿透', () => {
  it('结论在最前面，写明不改变买入计划；全页只有一块天色', () => {
    const { container } = render(<LookthroughBody data={lookthroughFixture()} {...fresh} />)
    const card = screen.getByTestId('dlt-plain')
    expect(container.querySelector('.dlt')!.firstElementChild).toBe(card)
    expect(card.textContent).toContain('不改变买入计划')
    expect(card.textContent).toContain('换个假设结论就会变')
    expect(card.textContent).toContain('截至 2026 年 12 月 25 日')
    expect(card.textContent).toContain('约 70% 的周比现在便宜，不算难得的低点')
    expect(screen.queryByRole('note')).toBeNull()
    expect(container.querySelectorAll('.plain-card, .sky-block')).toHaveLength(1)
  })

  it('只有公式和来源收起，并说明文章没公开公式', () => {
    const { container } = render(<LookthroughBody data={lookthroughFixture()} {...fresh} />)
    const folds = container.querySelectorAll('details')
    expect(folds).toHaveLength(1)
    expect(folds[0]!.textContent).toContain('没有公开公式')
    expect(folds[0]!.textContent).toContain('申购赎回清单推算（2026 年 12 月 25 日那份）')
    expect(folds[0]!.textContent).toContain('作者自己的图到 2026 年 11 月大约在 20 分')
    expect(folds[0]!.textContent).toContain('相差的中位数是 2.1%，最多 6.3%')
    expect(folds[0]!.querySelector('a')!.getAttribute('href')).toBe('https://www.bilibili.com/video/BV1UrWE68EDf')
  })

  it('成分股全部显示，可按价值比排序；默认假设有标记', () => {
    const { container } = render(<LookthroughBody data={lookthroughFixture()} {...fresh} />)
    const table = screen.getByRole('region', { name: '红利低波成分股，可横向滚动' })
    const names = (): string[] => within(table).getAllByRole('rowheader').map(n => n.textContent!)
    expect(names()).toHaveLength(5)
    expect(names()[0]).toContain('南京银行')
    fireEvent.click(screen.getByRole('button', { name: '最便宜的在前' }))
    expect(names()[0]).toContain('格力电器')
    expect(container.querySelector('[data-base]')!.textContent).toContain('1.28')
  })

  it('方向键移动十字线，读出当周的数', () => {
    const { container } = render(<LookthroughBody data={lookthroughFixture()} {...fresh} />)
    const chart = screen.getByRole('group', { name: /走势/ })
    expect(container.querySelector('.dlt-cross')).toBeNull()
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(container.querySelectorAll('.dlt-cross')).toHaveLength(2)
    expect(container.querySelector('.dlt-tip')!.textContent).toContain('2023 年 12 月 1 日')
    const xs = [...container.querySelectorAll('.dlt-cross')].map(l => l.getAttribute('x1'))
    expect(xs[0]).toBe(xs[1])
    const [, close, , low, mid, high] = lookthroughFixture().weekly[0]!
    const point = (v: number): string => Math.round(close * v).toLocaleString('en-US')
    const live = container.querySelector('.dlt-charts [aria-live]')!
    expect(live.textContent).toContain(`合理点位保守 ${point(low!)}，中性 ${point(mid!)}，乐观 ${point(high!)}`)
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(live.textContent).toContain('2023 年 12 月 8 日')
    expect(container.querySelector('.dlt-cross')!.getAttribute('x1')).not.toBe(xs[0])
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(container.querySelector('.dlt-cross')!.getAttribute('x1')).toBe(xs[0])
  })

  it('缺数的周断开，不画出坏坐标', () => {
    const data = lookthroughFixture()
    data.weekly[5] = [data.weekly[5]![0], 9100, null, null, null, null, null, null, null, null]
    const { container } = render(<LookthroughBody data={data} {...fresh} />)
    expect(container.innerHTML).not.toMatch(/NaN|undefined/)
    expect(container.querySelector('.dlt-line--fair')!.getAttribute('d')!.match(/M/g)).toHaveLength(2)
    expect(container.querySelector('.dlt-band')!.getAttribute('d')!.match(/M/g)).toHaveLength(2)
  })

  it('读取失败可以重试', async () => {
    let ok = false
    vi.stubGlobal('fetch', vi.fn(async () => (ok ? Response.json(lookthroughFixture()) : new Response(null, { status: 404 }))))
    render(<LookthroughView />)
    expect(screen.getByRole('status').className).toContain('hold-height')
    const retry = await screen.findByRole('button', { name: '重试' })
    ok = true
    fireEvent.click(retry)
    expect(await screen.findByTestId('dlt-plain')).toBeTruthy()
  })

  it.each([
    ['少了分位', (d: Record<string, unknown>) => { delete (d.current as Record<string, unknown>).pct }],
    ['每周数据是空的', (d: Record<string, unknown>) => { d.weekly = [] }],
  ])('返回 200 但%s：只在本页签报错，重试会重新请求', async (_, damage) => {
    const bad = lookthroughFixture()
    damage(bad)
    const fetcher = vi.fn(async () => Response.json(fetcher.mock.calls.length > 1 ? lookthroughFixture() : bad))
    vi.stubGlobal('fetch', fetcher)
    render(<LookthroughView />)
    fireEvent.click(await screen.findByRole('button', { name: '重试' }))
    expect(await screen.findByTestId('dlt-plain')).toBeTruthy()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('数据过期又不完整：首屏写成历史估算，刷新会重新请求', async () => {
    const old = { ...lookthroughFixture(), asOf: '2025-12-26', status: 'partial' as const }
    old.weekly = old.weekly.filter(w => w[0] <= '2025-12-26')
    old.current.date = '2025-12-26'
    const fetcher = vi.fn(async () => Response.json(fetcher.mock.calls.length > 1 ? lookthroughFixture() : old))
    vi.stubGlobal('fetch', fetcher)
    render(<LookthroughView />)
    const card = await screen.findByTestId('dlt-plain')
    expect(card.querySelector('h3')!.textContent).toContain('历史估算')
    expect(card.querySelector('h3')!.textContent).not.toContain('现价')
    const note = screen.getByRole('note').textContent
    expect(note).toContain('评分只算到 2025 年 12 月 26 日')
    expect(note).toContain('一部分来源没更新')
    fireEvent.click(screen.getByRole('button', { name: '重新读一次' }))
    await waitFor(() => expect(screen.getByTestId('dlt-plain').querySelector('h3')!.textContent).toContain('现价'))
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('最新一周早于文件日期也算没跟上', () => {
    const data = lookthroughFixture()
    data.weekly = data.weekly.filter(w => w[0] <= '2026-12-04')
    render(<LookthroughBody data={data} {...fresh} />)
    expect(screen.getByTestId('dlt-plain').textContent).toContain('截至 2026 年 12 月 4 日')
    expect(screen.getByRole('note').textContent).toContain('每周评分只到 2026 年 12 月 4 日')
  })

  it('有停更或没算进去的股票就在结论下面列出来', () => {
    const data = lookthroughFixture()
    data.checks.dropped = [{ code: '000001', name: '平安银行', reason: '没有市值' }]
    render(<LookthroughBody data={data} {...fresh} />)
    expect(screen.getByTestId('dlt-plain').nextElementSibling!.textContent).toContain('平安银行（000001）没算进去')
  })

  it('价值比正好是 1：不说高也不说低，表格用中性色', () => {
    const data = lookthroughFixture()
    data.current.vp = [0.995, 1, 1.005]
    data.current.score = [49.8, 50, 50.2]
    data.sensitivity.vp[1] = [0.995, 1, 1.005]
    const { container } = render(<LookthroughBody data={data} {...fresh} />)
    expect(screen.getByTestId('dlt-plain').textContent).toContain('49.8 分')
    expect(screen.getByTestId('dlt-plain').textContent).toContain('分档没变')
    expect(container.querySelector('.is-ours')!.textContent).toContain('现价正好等于估出的价值')
    expect(container.querySelector('[data-base]')!.getAttribute('data-side')).toBe('mid')
  })
})
