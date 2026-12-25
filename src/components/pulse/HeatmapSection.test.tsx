import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HeatmapSection, { initialRegion } from './HeatmapSection'

vi.mock('./IndexHeatmap', () => ({ default: ({ market, tick }: { market: string; tick: number }) => <div data-testid={`index-${market}`} data-tick={tick} /> }))
vi.mock('./UsMarketCharts', () => ({ default: () => <div data-testid="us-kline" /> }))
vi.mock('./ChinaMarketCharts', () => ({ default: () => <div data-testid="cn-kline" /> }))

beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/pulse') })
afterEach(() => { cleanup(); localStorage.clear() })

describe('股市热力图按地区分页签', () => {
  it('页签依次是美股、港股、A股，默认美股：标普500、纳指100 热力图加美股 K 线', () => {
    render(<HeatmapSection />)
    const group = screen.getByRole('group', { name: '选择地区' })
    expect([...group.querySelectorAll('button')].map(b => b.textContent)).toEqual(['美股', '港股', 'A股'])
    expect(screen.getByRole('button', { name: '美股' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('index-spx')).toBeTruthy()
    expect(screen.getByTestId('index-ndx')).toBeTruthy()
    expect(screen.getByTestId('us-kline')).toBeTruthy()
    expect(screen.queryByTestId('index-hsi')).toBeNull() // 其他地区不挂载、不发请求
    expect(screen.queryByTestId('cn-kline')).toBeNull()
    expect(screen.getByText(/点一个方块，看股票名称、价格和当天涨跌。再点一次关闭。/)).toBeTruthy()
    expect(screen.getByText(/绿涨红跌/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '全屏查看 标普500' })).toBeTruthy()
  })

  it('切到港股只剩恒指、恒生科技，没有 K 线；切到 A股是中证500 加 A 股 K 线；选择写进地址并记住', () => {
    render(<HeatmapSection />)
    fireEvent.click(screen.getByRole('button', { name: '港股' }))
    expect(screen.getByTestId('index-hsi')).toBeTruthy()
    expect(screen.getByTestId('index-hstech')).toBeTruthy()
    expect(screen.queryByTestId('index-spx')).toBeNull()
    expect(screen.queryByTestId('us-kline')).toBeNull()
    expect(screen.getByText(/红涨绿跌/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'A股' }))
    expect(screen.getByTestId('index-csi500')).toBeTruthy()
    expect(screen.getByTestId('cn-kline')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'A股热力图' }).className).toContain('is-single')
    expect(window.location.search).toBe('?region=cn')
    expect(localStorage.getItem('pulse_heatmap_region')).toBe('cn')
  })

  it('地址参数优先，旧链接 ?hm=指数 打开所属地区，其次本机记忆', () => {
    expect(initialRegion('?region=hk', 'cn')).toBe('hk')
    expect(initialRegion('?hm=csi500', null)).toBe('cn')
    expect(initialRegion('?hm=hstech', 'us')).toBe('hk')
    expect(initialRegion('', 'cn')).toBe('cn')
    expect(initialRegion('?region=jp', 'bad')).toBe('us')
  })

  it('手动刷新和回到前台立即请求更新，不将请求时间标为行情更新时间', () => {
    render(<HeatmapSection />)
    expect(screen.getByTestId('index-spx').getAttribute('data-tick')).toBe('0')
    fireEvent.click(screen.getByRole('button', { name: '刷新行情' }))
    expect(screen.getByTestId('index-spx').getAttribute('data-tick')).toBe('1')
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.getByTestId('index-spx').getAttribute('data-tick')).toBe('2')
    expect(screen.queryByText(/上次刷新/)).toBeNull()
  })
})
