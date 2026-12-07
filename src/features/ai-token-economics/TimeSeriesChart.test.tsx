import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import TimeSeriesChart from './TimeSeriesChart'
import type { TsSeries } from './series'

afterEach(cleanup)

const fmt = (v: number) => `${v.toFixed(0)}%`
// a 一直有值；b 只在早期有值，最近几周「不在前 9 名」（null 带说明）
const series: TsSeries[] = [
  { key: 'a', label: '甲', tone: 1, source: '测试', gapDays: 8, points: [
    { t: '2026-01-05', v: 10 }, { t: '2026-06-01', v: 20 }, { t: '2026-11-23', v: 30 },
  ] },
  { key: 'b', label: '乙', tone: 2, source: '测试', gapDays: 8, points: [
    { t: '2026-01-05', v: 5 }, { t: '2026-06-01', v: null, note: '当周不在前 9 名' }, { t: '2026-11-23', v: null, note: '当周不在前 9 名' },
  ] },
]
const RANGES = [{ key: 'all', label: '全部', days: null }, { key: '3m', label: '近三个月', days: 92 }]
const readout = () => document.querySelector('.ate-ts-readout')?.textContent ?? ''

const mixedLine = {
  ...series[0], gapDays: 3, gapDaysUntil: { t: '2026-05-01', days: 100 },
  points: [
    { t: '2026-01-01', v: 10 }, { t: '2026-04-11', v: 20 }, { t: '2026-05-01', v: 30 },
    { t: '2026-05-05', v: 40 }, { t: '2026-05-08', v: 50 }, { t: '2026-05-12', v: 60 },
  ],
}

describe('TimeSeriesChart 读数与空区间', () => {
  it('连起相隔 100 天以内的存档点，实时点继续按 3 天断开', () => {
    const { container } = render(<TimeSeriesChart title="存档图" series={[mixedLine]} format={fmt} />)
    expect(container.querySelector('.ate-ts-line')?.getAttribute('d')?.match(/[ML]/g)?.join('')).toBe('MLLMLM')
  })

  it('存档日期显示附近的月度读数与实际日期，实时日期使用原有容差', () => {
    const other = { ...series[1], points: [{ t: '2026-01-20', v: 5 }, { t: '2026-04-17', v: 6 }, { t: '2026-05-03', v: 7 }] }
    render(<TimeSeriesChart title="存档图" series={[mixedLine, other]} format={fmt} />)
    const chart = screen.getByRole('img')
    fireEvent.keyDown(chart, { key: 'Home' })
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(readout()).toContain('甲 10%（2026-01-01）')
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(readout()).toContain('甲 20%（2026-04-11）')
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(readout()).toContain('甲 —')
  })

  it('不悬停时每条线显示自己最后一个有值的点，并注明日期', () => {
    render(<TimeSeriesChart title="测试图" series={series} format={fmt} ranges={RANGES} />)
    expect(readout()).toContain('甲 30%')
    expect(readout()).toMatch(/乙 5%（2026-01-05）/)
  })

  it('区间内全是空值的线：读数保留「当周不在前 9 名」说明', () => {
    render(<TimeSeriesChart title="测试图" series={series} format={fmt} ranges={RANGES} />)
    fireEvent.click(screen.getByRole('button', { name: '近三个月' }))
    expect(readout()).toMatch(/乙 —当周不在前 9 名/)
  })

  it('选中的线在区间内都没有数据时，提示「区间内无数据」而不是「请选择一条线」', () => {
    render(<TimeSeriesChart title="测试图" series={series} format={fmt} ranges={RANGES} />)
    fireEvent.click(screen.getByRole('button', { name: '近三个月' }))
    fireEvent.click(screen.getByRole('button', { name: '甲' }))
    expect(screen.getByText(/所选的线在这个区间里没有数据/)).toBeTruthy()
    expect(screen.queryByText('请至少选择一条线。')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '乙' }))
    expect(screen.getByText('请至少选择一条线。')).toBeTruthy()
  })
})
