import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GpuRentTab from '../tabs/GpuRentTab'
import { historyFixture, latestFixture, quote } from './fixtures'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function mockPrices({ missing = false, latest = latestFixture, liveBody = { status: 'error' } as unknown } = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('view=gpu-live')) return Response.json(liveBody)
    if (missing) return new Response('', { status: 404 })
    if (url.includes('latest.json')) return Response.json(latest)
    if (url.includes('history.json')) return Response.json(historyFixture)
    throw new Error('unexpected URL')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('GPU 租价页签', () => {
  it('首屏答价格和涨跌，可切换型号、看图和展开一条报价的出处', async () => {
    mockPrices()
    render(<GpuRentTab />)
    const heading = await screen.findByRole('heading', { name: /租一张 H100 一小时.*\$2.40.*\$6.20.*\$7.40/ })
    expect(within(heading.parentElement!).getByText(/贵了/)).toBeTruthy()
    expect(screen.getByRole('img', { name: /H100 租价走势/ })).toBeTruthy()
    expect(within(screen.getByRole('group', { name: '选择型号' })).getByRole('button', { name: /^H100/ }).getAttribute('aria-pressed')).toBe('true')

    const trend = screen.getByRole('region', { name: '租价怎么走？' })
    expect(within(trend).getByRole('button', { name: '全部' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(trend).getByRole('button', { name: '近 1 年' })).toBeTruthy()
    expect(within(trend).getByText(/2024 年 8 月.*\$3.29.*\$3.10.*便宜了 6%.*近半年又涨/)).toBeTruthy()
    expect(within(trend).getByText(/Internet Archive.*大约每月/)).toBeTruthy()
    expect(within(trend).queryByRole('button', { name: /Azure H100 Spot/ })).toBeNull()
    fireEvent.click(within(trend).getByRole('button', { name: '更多报价线' }))
    const spot = within(trend).getByRole('button', { name: /Azure H100 Spot/ })
    expect(spot.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(spot)
    expect(spot.getAttribute('aria-pressed')).toBe('true')

    const ladder = screen.getByRole('region', { name: '同一个型号，在哪租差多少？' })
    expect(within(ladder).getAllByRole('heading', { level: 3 }).map(group => group.textContent))
      .toEqual(['市场现货 $2.40', '新兴云按需 $3.10', '大型云按需 $6.20–$7.40', 'Spot 与其他租法 $3.70'])
    const onDemand = within(ladder).getByRole('heading', { name: '大型云按需 $6.20–$7.40' }).parentElement!
    fireEvent.click(within(onDemand).getByText('Azure', { exact: true }))
    expect(within(ladder).getByText(/原价 \$49.60.*除以 8/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: '先弄懂这几个词' })).toBeTruthy()

    const sources = screen.getByRole('region', { name: '数据从哪来' })
    expect(within(sources).getByRole('link', { name: 'Internet Archive' })).toBeTruthy()
    expect(within(sources).getByText('沿用上次')).toBeTruthy()
    expect(within(sources).getByRole('link', { name: 'vast.ai' }).getAttribute('href')).toBe('https://vast.ai/')
    fireEvent.click(screen.getByRole('button', { name: /TPU v7\s*每芯片小时/ }))
    expect(screen.getByRole('heading', { name: /租一颗 TPU v7.*\$9.30/ })).toBeTruthy()
    expect(screen.queryByText('30 天历史不足')).toBeNull()
    expect(screen.getByRole('img', { name: /TPU v7 租价走势.*芯片小时/ })).toBeTruthy()
  })

  it('型号卡显示同一种租法的一年前报价', async () => {
    mockPrices({ latest: { ...latestFixture, series: latestFixture.series.filter(item => item.source !== 'vast') } })
    render(<GpuRentTab />)
    await screen.findByRole('heading', { name: /租一张 H100/ })
    const models = screen.getByRole('group', { name: '选择型号' })
    expect(within(models).getByRole('button', { name: /H100.*一年前约 \$2.90/ })).toBeTruthy()
  })

  it('同一家报价折叠，保留原价精度，长列表只预览 12 家报价', async () => {
    const additional = Array.from({ length: 15 }, (_, i) => quote({
      id: `neo-${i}`, source: `neo-${i}`, label: `新兴云 ${i}`, value: 4 + i, kind: 'neocloud', pricingModel: 'on_demand',
    }))
    const shadeform = [1, 2].map(i => quote({
      id: `shadeform-${i}`, source: 'shadeform', label: `Shadeform 云 ${i}`, value: 1.2345 + i, kind: 'neocloud', pricingModel: 'on_demand',
    }))
    mockPrices({ latest: { ...latestFixture, series: [...latestFixture.series, ...additional, ...shadeform] } })
    render(<GpuRentTab />)
    await screen.findByRole('heading', { name: /租一张 H100/ })
    const ladder = screen.getByRole('region', { name: '同一个型号，在哪租差多少？' })
    expect(ladder.querySelectorAll('.gpu-rent-ladder > li')).toHaveLength(12)
    const shade = within(ladder).getByText('Shadeform 各家明细（2 条）').closest('summary')!
    expect(shade.textContent).toContain('$2.23–$3.23')
    expect(shade.textContent).not.toContain('$2.2345')
    fireEvent.click(shade)
    expect(within(ladder).getByText(/原价 \$2.2345/)).toBeTruthy()
    fireEvent.click(within(ladder).getByRole('button', { name: '展开全部 21 条' }))
    expect(ladder.querySelectorAll('.gpu-rent-ladder > li')).toHaveLength(21)
  })

  it('404 时给出友好的报价和历史空态', async () => {
    mockPrices({ missing: true })
    render(<GpuRentTab />)
    expect(await screen.findByText(/第一批报价还没上线/)).toBeTruthy()
    expect(await screen.findByText(/还没攒下每日记录/)).toBeTruthy()
    expect(screen.queryByText('$0.00')).toBeNull()
  })

  it('刷新失败时继续显示上次报价', async () => {
    const fetchMock = mockPrices()
    render(<GpuRentTab />)
    await screen.findByRole('heading', { name: /租一张 H100/ })
    fireEvent.click(screen.getByRole('button', { name: '刷新报价' }))
    expect(await screen.findByText('没拿到新的报价，先看已经保存的价格。')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/ai-token-economics?view=gpu-live'), expect.anything())
    expect(screen.getByRole('heading', { name: /租一张 H100.*\$2.40/ })).toBeTruthy()
  })

  it('成功刷新只更新返回的报价，单源失败时保留旧数据', async () => {
    const fetchMock = mockPrices({ liveBody: {
      status: 'ok', asOf: '2026-12-07T15:00:00Z',
      series: [{ ...latestFixture.series[0], value: 2.65, sourcePrice: 2.65, observedAt: '2026-12-07T15:00:00Z' }],
      sources: { vast: { label: 'vast.ai', status: 'ok' }, runpod: { status: 'error', note: 'HTTP 502' } },
    } })
    render(<GpuRentTab />)
    await screen.findByRole('heading', { name: /租一张 H100/ })
    fireEvent.click(screen.getByRole('button', { name: '刷新报价' }))
    expect(await screen.findByRole('heading', { name: /租一张 H100.*\$2.65.*\$6.20/ })).toBeTruthy()
    const sources = screen.getByRole('region', { name: '数据从哪来' })
    expect(within(sources).getByText(/刚刚刷新/)).toBeTruthy()
    expect(within(sources).getByText('沿用上次')).toBeTruthy()

    fetchMock.mockResolvedValueOnce(Response.json({
      status: 'ok',
      series: [{ ...latestFixture.series[1], value: 3.15, sourcePrice: 3.15, observedAt: '2026-12-07T16:00:00Z' }],
      sources: { vast: { status: 'error' }, runpod: { label: 'RunPod', status: 'ok' } },
    }))
    fireEvent.click(screen.getByRole('button', { name: '刷新报价' }))
    const vast = within(sources).getByRole('link', { name: 'vast.ai' }).closest('li')!
    expect(await within(vast).findByText('沿用上次')).toBeTruthy()
    expect(screen.getByRole('heading', { name: /租一张 H100.*\$2.65/ })).toBeTruthy()
  })
})
