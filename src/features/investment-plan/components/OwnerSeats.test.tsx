import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { OwnerSeats } from './OwnerSeats'

it('九个仓位分组，候选与观察名单独立，披露手动覆盖和整股余款', () => {
  render(<MemoryRouter><OwnerSeats linkFor={code => ({ href: '/stock/' + code, title: code })} /></MemoryRouter>)
  const seats = screen.getAllByRole('listitem')
  expect(seats).toHaveLength(9)
  expect(seats[0].textContent).toContain('第二档8%AVGO 60%MRVL 40%$12,800')
  expect(seats[0].textContent).toContain('AVGO $7,680 · MRVL $5,120')
  expect(seats[2].textContent).toContain('第二档8%TSM$12,800')
  expect(document.body.textContent).not.toMatch(/主题参考上限|主题约束|主题限额/)
  expect(seats[1].textContent).toMatch(/第一档12%.*模型值 0.0%/)
  expect(seats[5].textContent).toContain('GOOG 55%MSFT 45%$9,600')
  expect(seats[5].textContent).toContain('GOOG $5,280 · MSFT $4,320')
  expect(seats[5].textContent).not.toContain('$4,320.00')
  for (const i of [4, 5, 7]) expect(seats[i].textContent).toMatch(/第三档6%.*\$9,600/)
  expect(seats[7].textContent).toContain('金银比反转')
  expect(seats[8].getAttribute('data-tier')).toBe('2')
  expect(seats[8].textContent).toContain('中概股第二档预留 8%')
  expect(seats[8].textContent).toContain('四选一 · 待选')
  expect(seats[8].textContent).toContain('$12,800')
  expect(screen.getByText('$42,570.34')).toBeTruthy()
  expect(within(seats[8]).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(
    ['hk/00700', 'hk/00981', 'hk/02382', 'adr/PDD'].map(k => '/research-notes/' + k),
  )
  expect(within(screen.getByRole('complementary', { name: '观察室' })).getAllByRole('link')).toHaveLength(5)
  expect(screen.getByText('$55,370.34')).toBeTruthy()
  screen.getByText(/查看各仓胜率/).click()
  expect(within(screen.getByRole('table', { name: '各仓凯利测算' })).getAllByRole('row')).toHaveLength(9)
})
