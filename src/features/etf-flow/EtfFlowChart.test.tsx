import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { EtfFlowView } from '../../pages/EtfFlowLab'
import { EtfFlowChart } from './EtfFlowChart'
import { asEtfFlow } from './model'

it('recomputes legacy KPIs and leaves missing observations visible when switching scope', () => {
  const data = asEtfFlow({
    series: [
      { date: '2026-11-13', flow_all: 1, flow_broad: -1, index: 3000 },
      { date: '2026-11-16', flow_all: 0, flow_broad: 0, index: null },
      { date: '2026-11-17', flow_all: 2, flow_broad: null, index: 3020 },
    ],
    kpi: { broad: { yesterday: 0, cum60: 999 } },
    updated: '2026-11-18T02:00:00.000Z',
  })
  const { container } = render(<MemoryRouter><EtfFlowView data={data} /></MemoryRouter>)
  expect(screen.getByTestId('etf-flow-plain').textContent).toContain('最近一天（2026-11-17）净流入 2.00 亿元')
  expect(screen.getByRole('link', { name: '同花顺 · ETF资金' }).getAttribute('href')).toBe('/ths-mood/etf')
  expect(screen.getByText(/数据截至 2026-11-17/)).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: '宽基' }))
  expect(screen.getByTestId('etf-flow-plain').textContent).toContain('有数据的天数2/60 日')
  expect(screen.getAllByText('数据不全')).toHaveLength(2) // 结论卡的最近一天 + 近 60 日合计；缺数不当 0
  expect(screen.getByTestId('etf-flow-window-sum').textContent).toMatch(/所选区间累计 暂无数据/)
  const chart = screen.getByRole('img', { name: '宽基 ETF 净流入与上证指数' })
  expect(chart.querySelectorAll('.etf-flow__bar')).toHaveLength(1)
  expect(container.querySelectorAll('.etf-flow__ov .etf-flow__bar')).toHaveLength(1)
  expect(chart.querySelector('path')?.getAttribute('d')?.match(/M/g)).toHaveLength(2)
})

it('opens on the KPI window and can show the complete series', () => {
  const series = Array.from({ length: 70 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    flow_all: 1, flow_broad: 0, index: null,
  }))
  const { container } = render(<EtfFlowChart series={series} scope="all" />)
  expect(container.querySelectorAll('.etf-flow__chart .etf-flow__bar')).toHaveLength(60)
  expect(screen.getByTestId('etf-flow-window-sum').textContent).toMatch(/所选区间累计 \+60\.00 亿元/)
  fireEvent.click(screen.getByRole('button', { name: '全部历史' }))
  expect(container.querySelectorAll('.etf-flow__chart .etf-flow__bar')).toHaveLength(70)
  expect(screen.getByTestId('etf-flow-window-sum').textContent).toMatch(/所选区间累计 \+70\.00 亿元/)
})
