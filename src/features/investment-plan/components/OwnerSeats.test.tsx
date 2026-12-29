import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { MQ } from '../../../styles/breakpoints'
import { ownerMarks } from '../ownerMarks'
import { OWNER_ENTRY, OWNER_LINES, ownerPlanDocument } from '../ownerPortfolio'
import { ModelTrackingView } from './ModelTrackingView'
import { DailyDrivers, FundAllocation, OwnerSeats, OwnerKellyDetails, ObservationRoom } from './OwnerSeats'

const LIST = '仓位列表'
const showAll = () => fireEvent.click(screen.getByRole('button', { name: /再看 \d+ 个仓位/ }))
const seatOf = (name: string) => within(screen.getByRole('group', { name: LIST })).getAllByRole('listitem')
  .find(row => row.querySelector('summary strong')?.textContent === name)!

it('九个仓位分组，候选与观察名单独立，披露手动覆盖和整股余款', () => {
  const linkFor = (code: string) => ({ href: '/stock/' + code, title: code })
  render(
    <MemoryRouter>
      <FundAllocation holdings={[]} />
      <OwnerSeats marks={ownerMarks(OWNER_ENTRY, {}, null)} holdings={[]} linkFor={linkFor} />
      <OwnerKellyDetails />
      <ObservationRoom linkFor={linkFor} />
    </MemoryRouter>,
  )
  // 默认只露前 3 个仓位，点开才是全部
  expect(screen.getAllByRole('listitem')).toHaveLength(3)
  showAll()
  expect(screen.getAllByRole('listitem')).toHaveLength(9)
  const seats = ['定制芯片', '加速芯片', '半导体制造', 'AI 医疗应用', '金融', 'AI 云', '航天', '白银', '中概股'].map(seatOf)
  expect(screen.getByLabelText('资金分配').textContent).toMatch(/已投入.*81%.*中概股预留.*10%.*可用现金.*9%/)
  expect(screen.getByLabelText('资金分配').textContent).not.toContain('NaN')
  expect(screen.getByRole('group', { name: LIST }).textContent).not.toContain('+$0.00')
  for (const seat of seats) fireEvent.click(seat.querySelector('summary')!)
  expect(screen.getByText(/9.92%/)).toBeTruthy()
  expect(seats[0].textContent).toContain('第二档目标 10%AVGO 60%MRVL 40%预算 $16,000')
  expect(seats[0].textContent).toContain('当前市值—实际占比—')
  expect(seats[0].textContent).toContain('目标偏差—')
  expect(seats[0].textContent).toContain('AVGO $9,600 · MRVL $6,400')
  expect(seats[2].textContent).toContain('第二档目标 10%TSM预算 $16,000')
  expect(document.body.textContent).not.toMatch(/主题参考上限|主题约束|主题限额/)
  expect(seats[1].textContent).toMatch(/第一档目标 15%.*第一档是作者手动给的.*算出来是 0.0%/)
  // 不点开也能看到的提醒，只出现在该出现的仓位；白银写齐退出价和到期日以后不再提示
  expect(seats[1].querySelector('summary')!.textContent).toContain('作者手动给的，公式算出来是 0，证据最弱')
  expect(screen.getAllByText(/作者手动给的，公式|补齐前不加仓/)).toHaveLength(1)
  expect(seats[5].textContent).toContain('GOOG 55%MSFT 45%预算 $11,200')
  expect(seats[5].textContent).toContain('GOOG $6,160 · MSFT $5,040')
  expect(seats[5].textContent).not.toContain('$5,040.00')
  for (const i of [4, 5, 7]) expect(seats[i].textContent).toMatch(/第三档目标 7%.*\$11,200/)
  expect(seats[7].textContent).toContain('金银比反转')
  expect(seats[1].textContent).toMatch(/188 股成本 \/ 现价\$127\.04 \/ \$127\.04/)
  expect(seats[7].textContent).toMatch(/294 份成本 \/ 现价\$38\.08 \/ \$38\.08/)
  expect(seats[8].getAttribute('data-tier')).toBe('2')
  expect(seats[8].textContent).toContain('第二档预留 10%')
  expect(seats[8].textContent).toContain('四选一 · 待选')
  expect(seats[8].textContent).toContain('$16,000')
  expect(screen.getByLabelText('资金分配').textContent).toContain('$15,872.73')
  expect(within(seats[8]).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(
    ['hk/00700', 'hk/00981', 'hk/02382', 'adr/PDD'].map(k => '/research-notes/' + k),
  )
  expect(within(screen.getByRole('complementary', { name: '观察室' })).getAllByRole('link')).toHaveLength(5)
  expect(screen.getByText('$31,872.73')).toBeTruthy()
  screen.getByText('半凯利测算').click()
  expect(within(screen.getByRole('table', { name: '各仓凯利测算' })).getAllByRole('row')).toHaveLength(9)
})

it('按实际持有股数合并两只股票的盈亏和分母，待选仓不产生盈亏', () => {
  const prices = { ...OWNER_ENTRY.prices, AVGO: 366.02, MRVL: 159.13, MSFT: 425.99, GOOG: 261.2 }
  const previousClose = { ...prices, AVGO: 365.02, MRVL: 160.13, MSFT: 424.99, GOOG: 259.2 }
  const marks = ownerMarks(OWNER_ENTRY, {}, { asOf: '2026-12-17 10:00:00', prices, previousClose })
  const view = (marks: ReturnType<typeof ownerMarks>) => <MemoryRouter><ModelTrackingView doc={ownerPlanDocument()} marks={marks} belowHero={rows => <FundAllocation holdings={rows} />}>
    {rows => <OwnerSeats marks={marks} holdings={rows} linkFor={() => null} />}
  </ModelTrackingView></MemoryRouter>
  const { rerender } = render(view(marks))
  showAll()
  const list = screen.getByRole('group', { name: LIST })
  const labels = () => [...list.querySelectorAll('summary strong')].map(el => el.textContent)
  fireEvent.click(screen.getByRole('button', { name: '按当日贡献' }))
  expect(labels()[0]).toBe('AI 云')
  expect(labels().slice(-2)).toEqual(['定制芯片', '中概股'])
  expect(screen.getByLabelText('资金分配').textContent).toMatch(/可用现金.*9.92%.*9%.*[+]0.92/)
  fireEvent.click(list.querySelector('summary')!)
  fireEvent.click(screen.getByRole('button', { name: '按档位' }))
  expect(labels().slice(0, 2)).toEqual(['加速芯片', 'AI 医疗应用'])
  expect(list.querySelector('details[open] summary strong')?.textContent).toBe('AI 云')
  fireEvent.click(screen.getByRole('button', { name: '按当日贡献' }))
  const seats = ['定制芯片', '加速芯片', '半导体制造', 'AI 医疗应用', '金融', 'AI 云', '航天', '白银', '中概股'].map(seatOf)
  expect(seats[0].querySelector('summary')?.textContent).toContain('当天亏了 13.00 美元累计赚了 13.00 美元（0.08%）')
  expect(seats[5].querySelector('summary')?.textContent).toContain('当天赚了 57.00 美元累计亏了 12.00 美元（0.11%）')
  expect(seats[0].textContent).toMatch(/当日盈亏−\$13.00.*−0.08%.*累计盈亏\+\$13.00.*\+0.08%/)
  expect(seats[5].textContent).toMatch(/当日盈亏\+\$57.00.*\+0.54%.*累计盈亏−\$12.00.*−0.11%/)
  expect(seats[1].textContent).toMatch(/当日盈亏\$0.00.*累计盈亏\$0.00/)
  expect(seats[8].textContent).toContain('未建仓')
  expect(seats[8].textContent).toContain('当前市值$0.00实际占比0.00%')
  expect(seats[8].textContent).not.toContain('当日盈亏')
  expect(seats[0].textContent).toContain('当前市值$15,722.59实际占比9.83%')
  expect(seats[5].textContent).toContain('当前市值$10,693.49实际占比6.68%')

  expect(seats[0].textContent).toContain('目标偏差低配 0.17 个百分点')
  expect(seats[5].textContent).toContain('目标偏差低配 0.32 个百分点')
  expect(seats[7].textContent).toContain('目标偏差持平 0.00 个百分点')
  expect(seats[8].textContent).toContain('目标偏差−10.00 个百分点（已预留）')
  // CBRS 上涨 50 美元，组合总市值（含现金）从 160,001 变为 169,401。其他仓位市值不变，占比降低。
  rerender(view(ownerMarks(OWNER_ENTRY, {}, {
    asOf: '2026-12-17 11:00:00', prices: { ...prices, CBRS: 177.04 }, previousClose,
  })))
  expect(labels()[0]).toBe('加速芯片')
  expect(screen.getByLabelText('资金分配').textContent).toMatch(/可用现金.*9.37%.*9%.*[+]0.37/)
  expect(seats[1].textContent).toContain('当前市值$33,283.52实际占比19.65%')
  expect(seats[0].textContent).toContain('当前市值$15,722.59实际占比9.28%')
  expect(seats[5].textContent).toContain('当前市值$10,693.49实际占比6.31%')
  expect(seats[7].textContent).toContain('当前市值$11,195.52实际占比6.61%')
  expect(seats[1].textContent).toContain('目标偏差超配 4.65 个百分点')
  expect(seats[0].textContent).toContain('目标偏差低配 0.72 个百分点')
  expect(seats[5].textContent).toContain('目标偏差低配 0.69 个百分点')
})

it('从公司页返回恢复排序、多个展开仓位和原证券焦点', () => {
  function Stock() {
    const navigate = useNavigate()
    return <button onClick={() => navigate(-1)}>返回</button>
  }
  const { container } = render(<MemoryRouter initialEntries={['/invest/my-plan']}>
    <Routes>
      <Route path="/invest/my-plan" element={<OwnerSeats holdings={[]} linkFor={code => ({ href: '/stock/' + code, title: code })} />} />
      <Route path="/stock/:code" element={<Stock />} />
    </Routes>
  </MemoryRouter>)
  fireEvent.click(screen.getByText('按偏离'))
  showAll()
  for (const label of ['AI 云', '中概股']) fireEvent.click(screen.getAllByText(label)[0].closest('summary')!)
  fireEvent.click(screen.getByRole('link', { name: 'GOOG' }))
  fireEvent.click(screen.getByText('返回'))
  expect(screen.getByText('按偏离').getAttribute('aria-pressed')).toBe('true')
  expect([...container.querySelectorAll('details[open] summary strong')].map(el => el.textContent)).toEqual(['AI 云', '中概股'])
  expect(document.activeElement?.textContent).toBe('GOOG')
  window.history.replaceState(null, '')
})

it('直接进入半凯利锚点时展开，手动仍可收起', () => {
  render(<MemoryRouter initialEntries={['/invest/my-plan#ip-kelly']}><OwnerKellyDetails /></MemoryRouter>)
  const panel = document.querySelector<HTMLDetailsElement>('#ip-kelly')!
  expect(panel.open).toBe(true)
  fireEvent.click(panel.querySelector('summary')!)
  expect(panel.open).toBe(false)
})

it('按盈亏和代码组合筛选，按偏差排序不改变资金分配，预留仓单独查看', () => {
  const prices = { ...OWNER_ENTRY.prices, CBRS: 177.04 }
  const marks = ownerMarks(OWNER_ENTRY, {}, { asOf: '2026-12-17 11:00:00', prices, previousClose: OWNER_ENTRY.prices })
  render(<MemoryRouter><ModelTrackingView doc={ownerPlanDocument()} marks={marks} belowHero={rows => <FundAllocation holdings={rows} />}>
    {rows => <OwnerSeats marks={marks} holdings={rows} linkFor={() => null} />}
  </ModelTrackingView></MemoryRouter>)
  const list = screen.getByRole('group', { name: LIST })
  const before = screen.getByLabelText('资金分配').textContent
  fireEvent.click(screen.getByRole('button', { name: '按偏离' }))
  expect(list.querySelector('summary strong')?.textContent).toBe('加速芯片')
  fireEvent.click(screen.getByRole('button', { name: '筛选与更多' }))
  fireEvent.click(screen.getByRole('button', { name: '盈利 1' }))
  expect(within(list).getAllByRole('listitem')).toHaveLength(1)
  fireEvent.change(screen.getByRole('searchbox', {name:'搜索模拟持仓'}),{target:{value:'tsm'}})
  fireEvent.click(screen.getByRole('button', {name:'重置筛选'}))
  fireEvent.click(screen.getByRole('button', { name: '待选 1' }))
  expect(list.querySelector('summary strong')?.textContent).toBe('中概股')
  expect(screen.getByLabelText('资金分配').textContent).toBe(before)
})

it('当日拉动按盈亏从高到低排；没有报价时照实说明，不画条', () => {
  const previousClose: Record<string, number> = { ...OWNER_ENTRY.prices, ...Object.fromEntries(OWNER_LINES.map(l => [l.code, Number(l.price)])) }
  const prices = { ...previousClose, AVGO: previousClose.AVGO + 2, CBRS: previousClose.CBRS - 1 }
  const marks = ownerMarks(OWNER_ENTRY, {}, { asOf: '2026-12-17 10:00:00', prices, previousClose })
  const view = (m: typeof marks) => <MemoryRouter><ModelTrackingView doc={ownerPlanDocument()} marks={m} belowHero={rows => <DailyDrivers holdings={rows} marks={m} />} /></MemoryRouter>
  const { unmount } = render(view(marks))
  const panel = screen.getByRole('group', { name: '当天谁在拉动' })
  const rows = within(panel).getAllByRole('listitem').map(r => r.textContent)
  expect(rows).toHaveLength(8)
  expect(rows[0]).toBe('定制芯片+$52')
  expect(rows[7]).toBe('加速芯片−$188')
  expect(panel.textContent).toContain('2026-12-17 · 美元')
  unmount()
  render(view(ownerMarks(OWNER_ENTRY, {}, null)))
  const empty = screen.getByRole('group', { name: '当天谁在拉动' })
  expect(within(empty).queryAllByRole('listitem')).toHaveLength(0)
  expect(empty.textContent).toContain('等待当日报价和昨收价')
})

it('默认露前 3 个仓位；搜索能搜到收起的仓位，清空后仍只露 3 个', () => {
  render(<MemoryRouter><OwnerSeats holdings={[]} linkFor={() => null} /></MemoryRouter>)
  const list = screen.getByRole('group', { name: LIST })
  expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  expect(screen.getByRole('button', { name: '再看 6 个仓位' }).getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(screen.getByRole('button', { name: /筛选与更多/ }))
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索模拟持仓' }), { target: { value: '白银' } })
  expect(seatOf('白银')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /个仓位$/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '清空仓位搜索' }))
  expect(within(list).getAllByRole('listitem')).toHaveLength(3)
})

it('电脑上九个仓位全列出，每只证券的股数、成本、现价直接看得到；点开后不重复', () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === MQ.lg, media: q, addEventListener: () => {}, removeEventListener: () => {} }))
  try {
    render(<MemoryRouter><OwnerSeats marks={ownerMarks(OWNER_ENTRY, {}, null)} holdings={[]} linkFor={code => ({ href: '/stock/' + code, title: code })} /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: /再看|只看前/ })).toBeNull()
    const list = screen.getByRole('group', { name: LIST })
    const lines = [...list.querySelectorAll('.hf-lines li')]
    expect(lines).toHaveLength(OWNER_LINES.length)
    expect(lines.map(x => x.textContent).join('|')).toMatch(/CBRS188 股成本 \$127\.04现价 \$127\.04/)
    fireEvent.click(list.querySelector('summary')!)
    expect(list.querySelectorAll('.hf-lines li').length).toBeLessThan(OWNER_LINES.length)
  } finally { vi.unstubAllGlobals() }
})
