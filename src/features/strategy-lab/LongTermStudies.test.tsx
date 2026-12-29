import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import LongTermStudies from './LongTermStudies'

it('行业与 ETF 分别对照各自全池，切换回撤排序保留大盘参照', () => {
  render(<MemoryRouter><LongTermStudies /></MemoryRouter>)
  const group = within(screen.getByRole('region', { name: /美股每年选五个行业/ }))
  const rows = () => group.getAllByRole('row')
  expect(rows()).toHaveLength(5)
  expect(rows()[1].textContent).toContain('行业全池等权')
  expect(rows()[2].textContent).toContain('差 −0.36')
  const period = group.getByLabelText('样本与压力测试')
  fireEvent.change(period, { target: { value: 'ETF · 2005 至 2025 年' } })
  expect(rows()[1].textContent).toContain('美股大盘参照')
  expect(rows()[2].textContent).toContain('差 +0.21')
  fireEvent.change(period, { target: { value: 'ETF · 2015 至 2025 年' } })
  fireEvent.change(group.getByLabelText('组内排序'), { target: { value: 'drawdown' } })
  expect(group.getByText('选平均相关性最低的五个').closest('tr')?.textContent).toContain('差 −1.19')
  expect(rows()).toHaveLength(5)
})

it('油价减仓同时对照满仓和事后固定仓位，区分全期与近期回撤', () => {
  render(<MemoryRouter><LongTermStudies /></MemoryRouter>)
  const group = within(screen.getByRole('region', { name: /油价突破三年高点/ }))
  const rows = () => group.getAllByRole('row')
  expect(rows()).toHaveLength(4)
  expect(rows()[1].textContent).toContain('美股满仓')
  expect(rows()[2].textContent).toContain('差 −0.53')
  expect(rows()[3].textContent).toContain('10.06%')
  fireEvent.change(group.getByLabelText('组内排序'), { target: { value: 'drawdown' } })
  expect(rows()[1].textContent).toContain('35.15%')
  fireEvent.change(group.getByLabelText('样本与压力测试'), { target: { value: '2015 至 2025 年' } })
  expect(rows()[1].textContent).toContain('固定持股')
  expect(rows()[2].textContent).toContain('20.22%')
})
