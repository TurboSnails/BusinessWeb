import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import CompanyDetailHeader from '../../components/research/CompanyDetailHeader'
import published from '../../../public/data/reach-odds.json'
import { NearCheapCard } from './ReviewNotes'
import { ReachOddsNote, reachRate } from './ReachOddsNote'

const drops = [3, 5, 10, 15, 20, 25, 30, 40]
const monthly = [0.95, 0.8, 0.5, 0.42, 0.3, 0.25, 0.15, 0.09]
const market = (rates: number[]) => ({ periods: { '252': { all: { monthly: rates } } } })
const table = { drops, startMonth: '2006-01', markets: { hk: market(monthly), us: market(monthly.map(x => x / 2)), cn: market(monthly) } }
const refs = { items: { 'hk:00001': { n: '测试公司', r: '条件关注', w: { d: '2026-12-24', g: 94 }, q: { price: 100, priceDate: '2026-12-24', currency: 'HKD' } } } }

afterEach(() => vi.unstubAllGlobals())

it('同市场的相邻两档之间插值', () => {
  expect(reachRate(drops, monthly, 6)).toBeCloseTo(0.74)
  expect(reachRate(drops, monthly, 25)).toBe(0.25)
  expect(reachRate(drops, monthly, 50)).toBeUndefined()
})

it('卡片按最近公司的市场读表，公司短句按所在市场和跌幅读表', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('company-refs') ? refs : table))))
  render(<MemoryRouter><NearCheapCard /><ReachOddsNote market="adr" gap={6} /></MemoryRouter>)
  expect((await screen.findByText(/港股大公司等一年/)).textContent).toContain('再跌 6%，10 次里约有 7 次等到；再跌 25%，10 次里约有 3 次等到')
  expect((await screen.findByText(/美股大公司等一年/)).textContent).toContain('再跌 6%，10 次里约有 4 次等到。到价了')
})

it('表缺失时保留便宜价卡片，省去历史比例', async () => {
  let attempts = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('company-refs')) return new Response(JSON.stringify(refs))
    attempts++
    return new Response('', { status: 404 })
  }))
  render(<MemoryRouter><NearCheapCard /><ReachOddsNote market="hk" gap={6} /></MemoryRouter>)
  expect(await screen.findByTestId('near-cheap')).toBeTruthy()
  await waitFor(() => expect(attempts).toBeGreaterThan(0))
  expect(screen.queryByText(/等得到吗/)).toBeNull()
})

it('公司页在现价结论下读取实际发布的小表，超过最大跌幅只列有记录的一档', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(published))))
  const verdict = '先不买 · 再跌 46% 才便宜'
  render(<MemoryRouter><CompanyDetailHeader name="测试" market="cn" code="600000" sector="银行" rating="观察"
    isCandidate={false} onToggleCandidate={() => {}} valuationHref="#" dcfHref="#" notesHref="#" back={null}
    verdict={verdict} verdictDrop={46} /></MemoryRouter>)
  const line = await screen.findByText(/这家要跌得更多，更难等到/)
  expect(screen.getByText(verdict).nextElementSibling).toBe(line)
  const rate = published.markets.cn.periods['252'].all.monthly[published.drops.indexOf(40)]
  expect(line.textContent).toContain(`再跌 40%，10 次里约有 ${Math.round(rate * 10)} 次等到`)
})
