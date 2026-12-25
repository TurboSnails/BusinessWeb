import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { EtfFlowView } from './EtfFlowLab'
import { asEtfFlow } from '../features/etf-flow/model'

afterEach(() => cleanup())
const show = (props: React.ComponentProps<typeof EtfFlowView>) => render(<MemoryRouter><EtfFlowView {...props} /></MemoryRouter>)
const rows = (n: number, value: number) => Array.from({ length: n }, (_, i) => ({
  date: new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), flow_all: value, flow_broad: value, index: 3000,
}))

describe('ETF 资金结论卡', () => {
  it('写最近一天和近 60 个记录日流进还是流出，并注明不是买卖信号', () => {
    show({ data: asEtfFlow({ series: rows(60, -2) })! })
    const card = screen.getByTestId('etf-flow-plain')
    expect(card.textContent).toContain('10 月 30 日，赎回比申购多约 2 亿元。')
    expect(card.textContent).toContain('A 股 ETF 的申购和赎回')
    expect(card.textContent).toContain('近 60 个记录日合计净流出 120.00 亿元')
    expect(card.textContent).toContain('你不用跟着买卖')
    expect(card.textContent).toContain('60/60 日')
  })
  it('不够 60 天：合计写数据不全', () => {
    show({ data: asEtfFlow({ series: rows(3, 1) })! })
    const card = screen.getByTestId('etf-flow-plain')
    expect(card.textContent).toContain('申购比赎回多约 1 亿元')
    expect(card.textContent).toContain('近 60 个记录日合计数据不全')
  })
  it('没数据、读取失败：不出结论卡', () => {
    show({ data: asEtfFlow({ series: [] })! })
    expect(screen.queryByTestId('etf-flow-plain')).toBeNull()
    cleanup()
    show({ data: null, failed: true })
    expect(screen.queryByTestId('etf-flow-plain')).toBeNull()
    expect(screen.getByText('资金流快照读取失败')).toBeTruthy()
  })
})
