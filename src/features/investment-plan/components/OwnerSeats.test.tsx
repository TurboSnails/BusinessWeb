import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { ownerMarks } from '../ownerMarks'
import { OWNER_ENTRY, ownerPlanDocument } from '../ownerPortfolio'
import { ModelTrackingView } from './ModelTrackingView'
import { OwnerSeats } from './OwnerSeats'

it('九个仓位分组，候选与观察名单独立，披露手动覆盖和整股余款', () => {
  render(<MemoryRouter><OwnerSeats marks={ownerMarks(OWNER_ENTRY, {}, null)} holdings={[]} linkFor={code => ({ href: '/stock/' + code, title: code })} /></MemoryRouter>)
  const seats = screen.getAllByRole('listitem')
  expect(seats).toHaveLength(9)
  expect(screen.getByLabelText('目标分配').textContent).toContain('已配置 81%中概股预留 10%剩余现金 9%')
  expect(screen.getByText(/9.92%/)).toBeTruthy()
  expect(seats[0].textContent).toContain('第二档10%AVGO 60%MRVL 40%预算 $16,000')
  expect(seats[0].textContent).toContain('AVGO $9,600 · MRVL $6,400')
  expect(seats[2].textContent).toContain('第二档10%TSM预算 $16,000')
  expect(document.body.textContent).not.toMatch(/主题参考上限|主题约束|主题限额/)
  expect(seats[1].textContent).toMatch(/第一档15%.*模型值 0.0%/)
  expect(seats[5].textContent).toContain('GOOG 55%MSFT 45%预算 $11,200')
  expect(seats[5].textContent).toContain('GOOG $6,160 · MSFT $5,040')
  expect(seats[5].textContent).not.toContain('$5,040.00')
  for (const i of [4, 5, 7]) expect(seats[i].textContent).toMatch(/第三档7%.*\$11,200/)
  expect(seats[7].textContent).toContain('金银比反转')
  expect(seats[1].textContent).toContain('188 股报价 $127.04')
  expect(seats[7].textContent).toContain('294 份报价 $38.08')
  expect(seats[8].getAttribute('data-tier')).toBe('2')
  expect(seats[8].textContent).toContain('中概股第二档预留 10%')
  expect(seats[8].textContent).toContain('四选一 · 待选')
  expect(seats[8].textContent).toContain('$16,000')
  expect(screen.getByText('$15,872.73')).toBeTruthy()
  expect(within(seats[8]).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(
    ['hk/00700', 'hk/00981', 'hk/02382', 'adr/PDD'].map(k => '/research-notes/' + k),
  )
  expect(within(screen.getByRole('complementary', { name: '观察室' })).getAllByRole('link')).toHaveLength(5)
  expect(screen.getByText('$31,872.73')).toBeTruthy()
  screen.getByText(/查看各仓胜率/).click()
  expect(within(screen.getByRole('table', { name: '各仓凯利测算' })).getAllByRole('row')).toHaveLength(9)
})

it('按实际持有股数合并两只股票的盈亏和分母，待选仓不产生盈亏', () => {
  const prices = { ...OWNER_ENTRY.prices, AVGO: 366.02, MRVL: 159.13, MSFT: 425.99, GOOG: 261.2 }
  const previousClose = { ...prices, AVGO: 365.02, MRVL: 160.13, MSFT: 424.99, GOOG: 259.2 }
  const marks = ownerMarks(OWNER_ENTRY, {}, { asOf: '2026-12-17 10:00:00', prices, previousClose })
  render(<MemoryRouter><ModelTrackingView doc={ownerPlanDocument()} marks={marks}>
    {rows => <OwnerSeats marks={marks} holdings={rows} linkFor={() => null} />}
  </ModelTrackingView></MemoryRouter>)
  const seats = within(screen.getByLabelText('模拟持仓分组')).getAllByRole('listitem')
  expect(seats[0].textContent).toMatch(/今日盈亏−\$13.00.*−0.08%.*累计盈亏\+\$13.00.*\+0.08%/)
  expect(seats[5].textContent).toMatch(/今日盈亏\+\$57.00.*\+0.54%.*累计盈亏−\$12.00.*−0.11%/)
  expect(seats[1].textContent).toMatch(/今日盈亏\$0.00.*累计盈亏\$0.00/)
  expect(seats[8].textContent).toContain('未建仓')
  expect(seats[8].textContent).not.toContain('$0.00')
})
