// 情景从哪份名单找：us、ndx 优先，都没有这家公司才用 adr。公司与价格都是虚构的。
import { beforeEach, expect, it, vi } from 'vitest'
import { loadHoldingResearch } from './holdingResearch'

type Row = { code: string; market: string; marketRefresh?: unknown; scenarios?: unknown[] }
const lists = vi.hoisted(() => ({ us: [], ndx: [], adr: [] }) as Record<string, unknown[] | null>)
vi.mock('../../data/companies', () => ({
  loadCompanyListResult: async (m: string) => {
    if (!lists[m]) throw new Error('missing')
    return { list: lists[m] }
  },
  loadLynch: async () => ({ data: null }),
  lynchFor: () => null,
}))

const co = (market: string, code: string, base: number, note?: string): Row => ({
  code, market, marketRefresh: { price: 100, priceDate: '2026-12-21' },
  scenarios: [{ name: '悲观', price: { status: 'ok', value: 50, currency: 'USD', note } }, { name: '基准', price: { status: 'ok', value: base, currency: 'USD', note } }],
})
beforeEach(() => Object.assign(lists, { us: [], ndx: [], adr: [] }))
const load = async (code: string) => (await loadHoldingResearch([code]))[code].scenario

it('us、ndx 都没有才用 adr，并照实带上「估值初稿」', async () => {
  lists.adr = [co('adr', 'ZZA', 200, '估值初稿，未认证')]
  expect(await load('ZZA')).toMatchObject({ market: 'adr', price: 100, bear: 50, base: 200, draft: true })
})

it('us 有就用 us；us 有这家但没有情景时也不拿 adr 顶替', async () => {
  lists.adr = [co('adr', 'ZZA', 200)]
  lists.us = [co('us', 'ZZA', 150)]
  expect(await load('ZZA')).toMatchObject({ market: 'us', base: 150, draft: false })
  lists.us = [{ code: 'ZZA', market: 'us' }]
  expect(await load('ZZA')).toBeNull()
})

it('us 或 ndx 没读到时不能断定没有，不拿 adr 顶替', async () => {
  lists.adr = [co('adr', 'ZZA', 200)]
  lists.ndx = null
  expect(await load('ZZA')).toBeNull()
})
