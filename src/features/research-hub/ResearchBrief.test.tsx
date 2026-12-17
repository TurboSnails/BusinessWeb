import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ResearchBrief } from './ResearchBrief'

afterEach(cleanup)
const decision = { at: '2026-01-01T00:00:00Z', action: 'sell' as const, why: '客户延迟验收', wrong: '回款改善', nextCheck: '2026-01-10' }
it('只在展开时挂载本机记录，不凭卖出记录推断已清仓', () => {
  render(<MemoryRouter><ResearchBrief market="us" today="2026-01-10" decision={decision} localError={false} unverified={false} /></MemoryRouter>)
  expect(screen.queryByText(/客户延迟验收/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /我的判断/ }))
  expect(screen.getByText(/客户延迟验收/)).toBeTruthy()
  expect(screen.getByText(/今天复查/)).toBeTruthy()
  expect(screen.queryByText(/清仓/)).toBeNull()
  expect(screen.getByText('复盘我的决策').getAttribute('href')).toBe('/invest/review')
})
it('行情日不替代原研究日，拒绝未定期限或读取失败的推断', () => {
  render(<MemoryRouter><ResearchBrief market="cn" priceDate="2026-12-01" today="2026-12-02" decision={decision} unverified localError
    valuation={{ status: 'conditional', asOf: '2026-11-22', value: { low: 1, base: 2, high: 3, kind: 'undated', date: null, primaryMethod: 'PE' } }} /></MemoryRouter>)
  expect(screen.getByText('日期待核')).toBeTruthy()
  expect(screen.getByText('期限待核')).toBeTruthy()
  expect(screen.queryByText('机构评级')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /我的判断/ }))
  expect(screen.getByText(/暂不可读/)).toBeTruthy()
  expect(screen.queryByText(/客户延迟验收/)).toBeNull()
})
