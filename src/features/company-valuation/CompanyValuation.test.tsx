import { expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CompanyValuationCell, CompanyValuationDetail, CompanyValuationFilterChips } from './CompanyValuation'
import { matchValuationFilter } from './model'
import { exampleValuation, fixtureNvidia, fixtureQihoo360 } from './testFixture'
import type { Company } from '../../data/companies'
const company: Company = { market: 'us', code: 'TEST', name: '测试公司', sector: '软件', batch: '测试', rating: '观察', headline: '旧研究结论', metrics: [], thesis: [], risk: [], next: [], asOf: '2026-10-21' }

it('列表显示条件区间、现价和空间，不覆盖研究评级，详情展示推导及来源', () => {
  const c = { ...company, valuation: exampleValuation() }
  render(<MemoryRouter><CompanyValuationCell company={c} /><CompanyValuationDetail company={c} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: /估值 TEST/ }).getAttribute('href')).toContain('#company-valuation')
  expect(screen.getAllByText(/90.*120/).length).toBeGreaterThan(0)
  expect(screen.getByText('EPS 5 × PE 18/20/24')).toBeTruthy()
  expect(screen.getByRole('link', { name: '测试来源' }).getAttribute('href')).toBe('https://example.com/test')
  expect(screen.getByText(/研究评级仍沿用原研究/)).toBeTruthy()
})

it('未取得估值时显示等待数据，不回退到旧DCF冒充综合估值', () => {
  render(<MemoryRouter><CompanyValuationCell company={company} /></MemoryRouter>)
  expect(screen.getByText('等待估值数据')).toBeTruthy()
  expect(screen.queryByText(/DCF/)).toBeNull()
})

it('重看过的公司直接写还要再跌多少才便宜，不再写估到哪年比现价高多少', () => {
  const gate = { key: 'us:TEST', market: 'us', code: 'TEST', name: '测试公司', rating: '条件关注', date: '2026-12-25', gate: 60.11, price: 64.75, priceDate: '2026-12-23', currency: 'USD', gap: 1 - 60.11 / 64.75 }
  const { rerender } = render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: exampleValuation() }} cheap={gate} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: '估值 TEST 再跌 7% 才便宜' })
  expect(link.textContent).toContain('便宜价 60.11 美元 · 现价 64.75')
  expect(link.textContent).toContain('股价截至 2026-12-23')
  rerender(<MemoryRouter><CompanyValuationCell company={company} cheap={{ ...gate, price: 60, gap: 1 - 60.11 / 60 }} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: '估值 TEST 到便宜价了' }).classList.contains('is-under')).toBe(true)
})

it.each([
  [80, '低估 20.0%', 'is-under'],
  [120, '高估 20.0%', 'is-over'],
  [100, '接近基准', 'is-fair'],
])('用基准价值作分母，突出价格%s对应的高低估判断', (price, label, tone) => {
  const valuation = exampleValuation()
  valuation.price.value = price
  render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation }} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: /估值 TEST/ })
  expect(screen.getByText(label, { exact: false })).toBeTruthy()
  expect(link.classList.contains(tone)).toBe(true)
  expect(link.textContent).not.toContain('90–120')
  expect(link.textContent).not.toContain('条件初稿')
})

it('缺少价格时不产生高低估判断', () => {
  const valuation = exampleValuation()
  valuation.price.value = null
  render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation }} /></MemoryRouter>)
  expect(screen.getByText('缺少现价')).toBeTruthy()
  expect(screen.queryByText(/低估|高估/)).toBeNull()
})

it('undated未定期限：金额仅展示，不称情景偏高低、不高亮', () => {
  const valuation = exampleValuation()
  valuation.value = { ...valuation.value!, kind: 'undated', low: 90, base: 100, high: 120, date: null }

  const { rerender } = render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: { ...valuation, price: { ...valuation.price, value: 95 } } }} /></MemoryRouter>)
  const linkWithin = screen.getByRole('link', { name: /估值 TEST/ })
  expect(linkWithin.textContent).toContain('粗略估价，没写到哪年')
  expect(linkWithin.textContent).not.toMatch(/情景偏低|情景偏高|低估|高估/)
  expect(linkWithin.textContent).toContain('基准 100')
  expect(linkWithin.classList.contains('is-fair')).toBe(true)
  expect(linkWithin.classList.contains('is-muted')).toBe(true)
  expect(linkWithin.classList.contains('is-strong')).toBe(false)

  rerender(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: { ...valuation, price: { ...valuation.price, value: 80 } } }} /></MemoryRouter>)
  const linkBelow = screen.getByRole('link', { name: /估值 TEST/ })
  expect(linkBelow.textContent).toContain('粗略估价，没写到哪年')
  expect(linkBelow.classList.contains('is-fair')).toBe(true)
  expect(linkBelow.classList.contains('is-muted')).toBe(true)

  rerender(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: { ...valuation, price: { ...valuation.price, value: 130 } } }} /></MemoryRouter>)
  const linkAbove = screen.getByRole('link', { name: /估值 TEST/ })
  expect(linkAbove.textContent).toContain('粗略估价，没写到哪年')
  expect(linkAbove.classList.contains('is-fair')).toBe(true)
  expect(linkAbove.classList.contains('is-muted')).toBe(true)
})

it('future未来情景：明确目标日期与相对现价空间，不称今日低估', () => {
  const valuation = exampleValuation()
  valuation.value = { ...valuation.value!, kind: 'future', date: '2027-12-31', base: 100 }
  valuation.price.value = 80
  render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation }} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: /估值 TEST/ })
  expect(link.textContent).toContain('估到 2027-12-31，比现价高 25.0%')
  expect(link.textContent).not.toMatch(/今日低估|低估|高估/)
  expect(link.classList.contains('is-fair')).toBe(true)
  expect(link.classList.contains('is-muted')).toBe(true)
})

it('insufficient证据不足：显示简短待核原因，title保留完整缺失证据', () => {
  const valuation = exampleValuation()
  valuation.status = 'insufficient'
  valuation.value = null
  valuation.missing = ['PE主锚未计值：研究倍数缺失', '未取得有效现金流预测']
  render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation }} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: /估值 TEST/ })
  expect(link.textContent).toContain('还没法估价')
  expect(link.textContent).toContain('该按几倍估价还没定')
  expect(link.getAttribute('title')).toContain('PE主锚未计值：研究倍数缺失；未取得有效现金流预测')
  expect(link.classList.contains('is-waiting')).toBe(true)
  expect(link.classList.contains('is-muted')).toBe(true)
})

it('零基准base 0安全处理，显示基准不可比且无NaN/Infinity', () => {
  const valuation = exampleValuation()
  valuation.value = { ...valuation.value!, low: 0, base: 0, high: 0 }
  valuation.price.value = 50
  render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation }} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: /估值 TEST/ })
  expect(link.textContent).toContain('基准不可比')
  expect(link.textContent).not.toMatch(/NaN|Infinity/)
  expect(link.classList.contains('is-waiting')).toBe(true)
})

it('详情脚注准确说明分母区别、现值区间与未定期限不作现值判断', () => {
  const c = { ...company, valuation: exampleValuation() }
  render(<MemoryRouter><CompanyValuationDetail company={c} /></MemoryRouter>)
  const footnote = screen.getByText(/两者分母不同/)
  expect(footnote.textContent).toContain('基准价')
  expect(footnote.textContent).toContain('现价')
  expect(footnote.textContent).toContain('仅适用于基准日现值')
  expect(footnote.textContent).toContain('不作现值判断')
  expect(footnote.textContent).toMatch(/弱色.*强色/)
})

it('present 夹具三方向筛选与单元格文案一致', () => {
  const at = (price: number) => {
    const v = exampleValuation()
    v.price.value = price
    return v
  }
  const below = at(80), within = at(100), above = at(130)
  expect(matchValuationFilter('below', below)).toBe(true)
  expect(matchValuationFilter('within', within)).toBe(true)
  expect(matchValuationFilter('above', above)).toBe(true)
  expect(matchValuationFilter('below', within)).toBe(false)
  const { rerender } = render(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: below }} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: /估值 TEST/ }).textContent).toContain('低估 20.0%')
  expect(screen.getByRole('link', { name: /估值 TEST/ }).textContent).toContain('低于区间')
  rerender(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: within }} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: /估值 TEST/ }).textContent).toContain('接近基准')
  expect(screen.getByRole('link', { name: /估值 TEST/ }).textContent).toContain('区间内')
  rerender(<MemoryRouter><CompanyValuationCell company={{ ...company, valuation: above }} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: /估值 TEST/ }).textContent).toContain('高估 30.0%')
  expect(screen.getByRole('link', { name: /估值 TEST/ }).textContent).toContain('高于区间')
})

it('无 present 时筛选钮隐藏区间三项，URL 已选 below 仍保留；未定期限可见', () => {
  const seen: string[] = []
  const { rerender } = render(<CompanyValuationFilterChips value="all" onChange={() => {}} hasPresent={false} />)
  expect(screen.queryByRole('button', { name: '低于情景区间' })).toBeNull()
  expect(screen.queryByRole('button', { name: '区间内' })).toBeNull()
  expect(screen.queryByRole('button', { name: '高于情景区间' })).toBeNull()
  expect(screen.getByRole('button', { name: '未定期限' })).toBeTruthy()
  rerender(<CompanyValuationFilterChips value="below" onChange={id => seen.push(id)} hasPresent={false} />)
  expect(screen.getByRole('button', { name: '低于情景区间' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByRole('button', { name: '区间内' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '估值：全部' }))
  expect(seen).toContain('all')
})

it('不可信估值：单元格显示估值待核与原因 short，详情顶部有提示框', () => {
  const c = { ...company, market: 'cn' as const, code: '601360', name: '三六零', valuation: fixtureQihoo360() }
  render(<MemoryRouter><CompanyValuationCell company={c} /><CompanyValuationDetail company={c} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: /估值 601360 估值待核/ })
  expect(link.classList.contains('is-waiting')).toBe(true)
  expect(link.textContent).toContain('估值待核')
  expect(link.textContent).toContain('（待核）')
  expect(link.textContent).toContain('市盈率法不适用')
  expect(link.textContent).not.toMatch(/情景偏低|情景偏高|低估|高估/)
  expect(link.getAttribute('title')).toContain('按前瞻盈利计市盈率 741 倍')
  expect(link.getAttribute('title')).toContain('前瞻盈利不到过去 12 个月的 1/3')
  expect(link.getAttribute('title')).toContain('现价是基准的 23.2 倍')
  expect(link.textContent).toContain('盈利预测跨度过大')
  expect(link.textContent).toContain('现价与基准相差过大')
  expect(screen.getByText('该估值区间不宜作为偏低 / 偏高依据')).toBeTruthy()
  expect(screen.getByText(/按前瞻盈利计市盈率/)).toBeTruthy()
})

it('英伟达不可信：不显示情景偏低百分比', () => {
  const c = { ...company, code: 'NVDA', name: '英伟达', valuation: fixtureNvidia() }
  render(<MemoryRouter><CompanyValuationCell company={c} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: /估值 NVDA 估值待核/ })
  expect(link.textContent).toContain('现价与基准相差过大')
  expect(link.textContent).not.toMatch(/情景偏低/)
})
