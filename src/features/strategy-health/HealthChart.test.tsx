import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HealthChart, givebackSeries } from './HealthChart'
import { measure, type Point } from './metrics'

const D = (n: number) => `2026-01-${String(n).padStart(2, '0')}`
// 策略 1,1.2,0.9,1.0,1.3；基准 1,1.1,1.0,1.05,1.1
const pts: Point[] = [1, 1.2, 0.9, 1.0, 1.3].map((nav, i) => ({
  date: D(i + 1),
  nav,
  benchmark: [1, 1.1, 1.0, 1.05, 1.1][i],
}))
const m = measure(pts)!

describe('HealthChart', () => {
  it('回吐：相对净值除截至当日最高值减 1', () => {
    const g = givebackSeries([0, 0.2, -0.1, 0.1])
    expect(g[0]).toBe(0)
    expect(g[1]).toBe(0)
    expect(g[2]).toBeCloseTo(0.9 / 1.2 - 1, 10)
    expect(g[3]).toBeCloseTo(1.1 / 1.2 - 1, 10)
  })

  it('默认读末日，滑块与前后键逐日核对各读数', () => {
    render(<HealthChart metrics={m} benchmark="沪深300" />)
    expect(screen.getByTestId('shc-date').textContent).toBe(D(5))
    expect(screen.getByTestId('shc-strategy').textContent).toBe('+30.00%')
    const slider = screen.getByRole('slider', { name: '逐日核对' })
    fireEvent.change(slider, { target: { value: '2' } })
    expect(screen.getByTestId('shc-date').textContent).toBe(D(3))
    expect(screen.getByTestId('shc-strategy').textContent).toBe('−10.00%')
    expect(screen.getByTestId('shc-benchmark').textContent).toBe('0.00%')
    expect(screen.getByTestId('shc-sub').textContent).toBe('−25.00%')
    fireEvent.click(screen.getByRole('button', { name: '后一日' }))
    expect(screen.getByTestId('shc-date').textContent).toBe(D(4))
    fireEvent.click(screen.getByRole('button', { name: '前一日' }))
    fireEvent.click(screen.getByRole('button', { name: '前一日' }))
    expect(screen.getByTestId('shc-date').textContent).toBe(D(2))
    fireEvent.change(slider, { target: { value: '0' } })
    expect(screen.getByRole('button', { name: '前一日' }).hasAttribute('disabled')).toBe(true)
  })

  it('切换到领先少了多少，读数用回吐值', () => {
    render(<HealthChart metrics={m} benchmark="沪深300" />)
    const relNav = m.trail.map(t => 1 + t.relative)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '领先少了多少' }))
    const want = relNav[2] / Math.max(...relNav.slice(0, 3)) - 1
    expect(screen.getByTestId('shc-sub').textContent).toBe(`−${Math.abs(want * 100).toFixed(2)}%`)
    expect(within(screen.getByTestId('health-chart-read')).getByText('领先少了多少')).toBeTruthy()
    expect(screen.getByRole('button', { name: '领先少了多少' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('点按图面按横向位置定位日期', () => {
    render(<HealthChart metrics={m} benchmark="沪深300" />)
    const svg = screen.getByTestId('health-chart-top')
    svg.getBoundingClientRect = () => ({ left: 0, width: 400, top: 0, height: 100, right: 400, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(svg, { clientX: 100 })
    expect(screen.getByTestId('shc-date').textContent).toBe(D(2))
  })

  it('多实例互不影响，无内联样式，不含失效或买卖措辞', () => {
    const { container } = render(
      <>
        <HealthChart metrics={m} benchmark="A" />
        <HealthChart metrics={m} benchmark="B" />
      </>,
    )
    const [s1, s2] = screen.getAllByRole('slider')
    fireEvent.change(s1, { target: { value: '1' } })
    const dates = screen.getAllByTestId('shc-date').map(e => e.textContent)
    expect(dates).toEqual([D(2), D(5)])
    expect(s1.id).not.toBe(s2.id)
    expect(container.querySelector('[style]')).toBeNull()
    expect(container.textContent).not.toMatch(/失效|买入|卖出|建议/)
  })

  it('少于两个点不渲染', () => {
    const one = { ...m, trail: m.trail.slice(0, 1) }
    const { container } = render(<HealthChart metrics={one} benchmark="x" />)
    expect(container.firstChild).toBeNull()
  })
})
