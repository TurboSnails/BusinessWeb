import React from 'react'
import {afterEach,expect,it} from 'vitest'
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {StressBacktest} from './StressBacktest'

afterEach(cleanup)
function openStudy() {
  render(<StressBacktest/>)
  fireEvent.click(screen.getByText(/历史回测 · 加入/))
}
it('切换区间时同时更新基准、年化收益与最大回撤',()=>{
  openStudy()
  const table=screen.getByRole('table',{name:'ACWI 防守模拟'})
  expect(within(table).getByText('8.87%')).toBeTruthy()
  expect(within(table).getByText('-26.66%')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'2013–2019'}))
  expect(within(table).getByText('-23.58%')).toBeTruthy()
  expect(within(table).getByText('-20.47%')).toBeTruthy()
  expect(within(table).queryByText('8.87%')).toBeNull()
  fireEvent.click(screen.getByText(/为何保留原规则/))
  expect(screen.getByText(/仅增加分母/).textContent).toContain('8.93%')
})
it('日期匹配不纳入未覆盖的 2026 年，不与收益事件数混淆',()=>{
  openStudy()
  fireEvent.click(screen.getByRole('button',{name:'信号匹配'}))
  expect(screen.getByText(/2020-01-02 至 2025-12-31/)).toBeTruthy()
  const row=screen.getByRole('row',{name:/扩充版 \+ 7 项/})
  expect(within(row).getByText('8 / 9')).toBeTruthy()
  expect(within(row).getAllByText('1')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button',{name:'2013 年起'}))
  expect(within(row).getByText('13 / 16')).toBeTruthy()
  expect(screen.queryByText('年化收益')).toBeNull()
})

it('V3 仓位模拟可切换区间、延迟及成本，独立于原版结果',()=>{
  openStudy()
  fireEvent.click(screen.getByRole('button',{name:'动态仓位与趋势'}))
  const table=within(screen.getByRole('table',{name:'V3 仓位模拟'}))
  expect(table.getByText('9.24%')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'延后 5 日'}))
  expect(table.getByText('9.10%')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'延后 2 日'}))
  fireEvent.click(screen.getByRole('button',{name:'2021 年起'}))
  expect(table.getByText('9.46%')).toBeTruthy()
  fireEvent.click(screen.getByText(/减仓错过了多少/))
  expect(screen.getByRole('table',{name:'上涨与下跌分解'}).textContent).toContain('9.54% / 9.46% / 9.39%')
})
