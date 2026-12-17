// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MetricHistory, cleanPoints, percentileRank } from './MetricHistory'
import type { Metric, Point } from './types'

const dayN = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
const series = (n: number, f: (i: number) => number = i => i + 1): Point[] => Array.from({ length: n }, (_, i) => [dayN(i), f(i)])
const metric = (points: Point[], extra: Partial<Metric> = {}): Metric =>
  ({ label: '虚构指标', unit: '点', points, source: 's', frequency: '日', note: 'n', ...extra })
const mount = (m: Metric, day = m.points.map(p => p[0]).sort().at(-1) ?? '2026-12-31') => render(<MetricHistory metric={m} day={day} />)
const stat = (name: string) => screen.getByText(name).closest('div')!

afterEach(cleanup)

describe('MetricHistory 数据处理', () => {
  it('清洗：去重取最后、排序、丢弃无效点与未来点', () => {
    const out = cleanPoints([['2026-01-03', 3], ['2026-01-01', 1], ['2026-01-01', 9], ['bad', 1], ['2026-01-02', NaN], ['2026-01-04', Infinity], ['2027-01-01', 5]] as Point[], '2026-06-01')
    expect(out).toEqual([['2026-01-01', 9], ['2026-01-03', 3]])
  })
  it('分位采用不高于当前值的占比', () => {
    expect(percentileRank([1, 2, 2, 3], 2)).toBe(75)
    expect(percentileRank([1, 2, 3, 4], 4)).toBe(100)
  })
})

describe('MetricHistory 展示', () => {
  it('默认全部，显示当前值日期、高低点、较期初、样本数', () => {
    mount(metric(series(10)))
    expect(screen.getByText('当前读数')).toBeTruthy()
    expect(document.querySelector('.mh-now-value')!.textContent).toBe('10点')
    expect(stat('区间最高').textContent).toContain('10点')
    expect(stat('区间最高').textContent).toContain(dayN(9))
    expect(stat('区间最低').textContent).toContain(dayN(0))
    expect(stat(`较期初（${dayN(0)}）`).textContent).toContain('+9点')
    expect(stat(`较期初（${dayN(0)}）`).textContent).toContain('+900%')
    expect(stat('样本').textContent).toContain('10 个')
    expect(stat('样本').textContent).toContain('日频')
    expect(screen.getByText(/不构成投资建议/)).toBeTruthy()
  })

  it('范围按点数显隐去重', () => {
    const btns = () => screen.queryAllByRole('button').map(b => b.textContent)
    const { unmount } = mount(metric(series(15))); expect(btns()).toEqual([]); unmount()
    const b = mount(metric(series(20))); expect(btns()).toEqual([]); b.unmount()
    const c = mount(metric(series(30))); expect(btns()).toEqual(['近 20 个', '全部']); c.unmount()
    const d = mount(metric(series(60))); expect(btns()).toEqual(['近 20 个', '全部']); d.unmount()
    mount(metric(series(70))); expect(btns()).toEqual(['近 20 个', '近 60 个', '全部'])
    expect(screen.getByRole('button', { name: '全部' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('切换范围改变样本与统计，换指标回到全部', () => {
    const m = metric(series(70))
    const { rerender } = mount(m)
    fireEvent.click(screen.getByRole('button', { name: '近 20 个' }))
    expect(stat('样本').textContent).toContain('20 个')
    expect(stat('区间最低').textContent).toContain('51点')
    expect(screen.getByText(/所选的 20 个观测/)).toBeTruthy()
    rerender(<MetricHistory metric={metric(series(70), { label: '另一个' })} day="2026-12-31" />)
    expect(stat('样本').textContent).toContain('70 个')
  })

  it('分位：≥20 点按不高于当前值占比，并标明限所选样本', () => {
    mount(metric(series(40)))
    expect(stat('所选样本分位').textContent).toContain('100%')
    expect(stat('所选样本分位').textContent).toContain('偏高区')
    expect(screen.getByText(/只相对当前所选的 40 个观测/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '近 20 个' }))
    expect(stat('所选样本分位').textContent).toContain('100%')
  })

  it('分位：最新值偏低、中间', () => {
    mount(metric(series(25, i => (i === 24 ? 2 : i + 10))))
    expect(stat('所选样本分位').textContent).toContain('4%')
    expect(stat('所选样本分位').textContent).toContain('偏低区')
    cleanup()
    mount(metric(series(20, i => (i === 19 ? 10 : i))))
    expect(stat('所选样本分位').textContent).toContain('60%')
    expect(stat('所选样本分位').textContent).toContain('中间区')
  })

  it('分位：不足 20 点不计算，常数不分级', () => {
    mount(metric(series(19)))
    expect(stat('所选样本分位').textContent).toContain('不足 20 个观测')
    cleanup()
    mount(metric(series(30, () => 5)))
    expect(stat('所选样本分位').textContent).toContain('无差异，不分级')
    expect(stat('所选样本分位').textContent).not.toMatch(/%|偏/)
  })

  it('% 单位用百分点', () => {
    mount(metric([['2026-01-01', 4], ['2026-01-02', 3.5]], { unit: '%' }))
    expect(stat(`较期初（2026-01-01）`).textContent).toContain('−0.5 个百分点')
    expect(document.querySelector('.mh-now-value')!.textContent).toBe('3.5%')
  })

  it('样本不足：单点与空数据不虚构', () => {
    const { container } = mount(metric([['2026-12-30', 7]]))
    expect(screen.getByText(/仅 1 个观测/)).toBeTruthy()
    expect(container.querySelector('svg')).toBeNull()
    expect(screen.queryByText('区间最高')).toBeNull()
    cleanup()
    const e = mount(metric([['bad', 1]] as Point[]))
    expect(screen.getByText(/暂无可用的历史观测/)).toBeTruthy()
    expect(e.container.querySelector('svg')).toBeNull()
  })

  it('过期数据显式标注为历史', () => {
    mount(metric(series(10)), '2026-03-01')
    expect(screen.getByText('最近一次读数')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toMatch(/已过期 · 距上次观测 \d+ 天.*历史数据/)
    cleanup()
    mount(metric(series(10)), dayN(10))
    expect(screen.getByText('当前读数')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('时间轴首尾与极值刻度出现在图中', () => {
    const { container } = mount(metric(series(10)))
    const t = container.querySelector('svg')!.textContent!
    expect(t).toContain(dayN(0)); expect(t).toContain(dayN(9)); expect(t).toContain('10'); expect(t).toContain('1')
    expect(container.querySelector('.mh-line')).toBeTruthy()
  })

  it('键盘逐点查看日期与值，Escape 清除', () => {
    mount(metric(series(10)))
    const plot = screen.getByRole('group', { name: /虚构指标历史折线/ })
    const readout = () => document.querySelector('.mh-readout')!.textContent!
    expect(readout()).toContain('方向键')
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    expect(readout()).toContain(`${dayN(9)} · 10点`)
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    expect(readout()).toContain(`${dayN(8)} · 9点`)
    fireEvent.keyDown(plot, { key: 'Home' })
    expect(readout()).toContain(`${dayN(0)} · 1点`)
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    expect(readout()).toContain(`${dayN(0)} · 1点`)
    fireEvent.keyDown(plot, { key: 'End' })
    fireEvent.keyDown(plot, { key: 'ArrowRight' })
    expect(readout()).toContain(`${dayN(9)} · 10点`)
    fireEvent.keyDown(plot, { key: 'Escape' })
    expect(readout()).toContain('方向键')
  })

  it('指针/触控定位最近的点', () => {
    mount(metric(series(10)))
    const plot = screen.getByRole('group', { name: /虚构指标历史折线/ })
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 168, right: 320, bottom: 168, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerMove(plot, { clientX: 46 })
    expect(document.querySelector('.mh-readout')!.textContent).toContain(`${dayN(0)} · 1点`)
    fireEvent.pointerDown(plot, { clientX: 400 })
    expect(document.querySelector('.mh-readout')!.textContent).toContain(`${dayN(9)} · 10点`)
    fireEvent.pointerLeave(plot, { pointerType: 'mouse' })
    expect(document.querySelector('.mh-readout')!.textContent).toContain('方向键')
  })

  it('历史明细默认折叠，最新在前', () => {
    const { container } = mount(metric(series(10)))
    const d = container.querySelector('details')!
    expect(d.open).toBe(false)
    const rows = within(d).getAllByRole('row', { hidden: true })
    expect(rows[1].textContent).toContain(dayN(9))
    expect(rows).toHaveLength(11)
  })

  it('同日重复与乱序只计一次', () => {
    mount(metric([['2026-01-03', 3], ['2026-01-01', 1], ['2026-01-02', 2], ['2026-01-03', 4]]))
    expect(stat('样本').textContent).toContain('3 个')
    expect(document.querySelector('.mh-now-value')!.textContent).toBe('4点')
  })
})
