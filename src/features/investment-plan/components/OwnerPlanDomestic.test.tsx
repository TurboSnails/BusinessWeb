import { readFileSync } from 'node:fs'
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMESTIC_CAPITAL, DOMESTIC_TIERS, SP500_FUNDS, domesticAmounts, parseCapital, premiumState, spPick, spPremiums } from '../ownerPlanDomestic'
import { OwnerPlanDomestic, domesticPlain } from './OwnerPlanDomestic'
import { OwnerPlanCard } from './OwnerPlanCard'
import { MemoryRouter } from 'react-router-dom'

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-24T08:00:00+08:00')) })
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

const fund = (code: string, close: number | null, iopv: number, tracks = '标普 500', kind = 'etf') => ({ code, name: `基金${code}`, kind, tracks, latest: { date: '2026-12-21', close, iopv } })
const file = (close: number) => ({ funds: [fund('513500', 2.553, 2.3156), fund('159655', close, 1.7829), fund('513100', 1, 1, '纳斯达克 100'), fund('050025', 1, 1, '标普 500', 'otc'), fund('159612', null, 1.8)] })
const fetcher = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
const readings = (eq: number, tone = 'good') => ({
  signals: [{ id: 'rule-refill', tone }],
  refill: { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq, mf: 0.15, cash: 0.85 - eq } } },
}) as unknown as React.ComponentProps<typeof OwnerPlanDomestic>['readings']

describe('100 万、只在境内买', () => {
  it('每个档位买齐后合计都是 100 万；开始那天的三笔也合计 100 万', () => {
    for (const t of DOMESTIC_TIERS) {
      const a = domesticAmounts(t / 100)
      expect(a.spTotal + a.refillCash + a.cbond + a.lowvol + a.broad).toBe(DOMESTIC_CAPITAL)
      expect(a.parked + a.cbond + a.lowvol).toBe(DOMESTIC_CAPITAL)
    }
    expect(DOMESTIC_TIERS.map(t => domesticAmounts(t / 100).spTotal)).toEqual([800_000, 740_000, 680_000, 600_000, 520_000])
  })

  it('溢价只取标普 500 场内基金，低的在前；缺价格、过期或文件坏了不报错', () => {
    expect(spPremiums(file(1.94)).map(p => p.code)).toEqual(['159655', '513500'])
    // LOF 没有参考净值，用收盘前最新一份净值；净值太旧或整只过期就不算
    const lof = (navDate: string, extra = {}) => ({ code: '161125', name: 'LOF', kind: 'lof', tracks: '标普 500', latest: { date: '2026-12-23', close: 3.128, iopv: null, nav: 2.9828, navDate }, ...extra })
    expect(spPremiums({ funds: [lof('2026-12-22')] })[0].premium).toBeCloseTo(0.0487, 4)
    expect(spPremiums({ funds: [lof('2026-12-10'), lof('2026-12-24')] })).toEqual([])
    expect(spPremiums(null)).toEqual([])
    expect(spPremiums({ funds: 'x' })).toEqual([])
  })

  it('收起时的一句话：贵就写先不买，降到线内写可以买，没数据写没读到', () => {
    const at = (premium: number) => [{ code: '161125', name: '易方达标普 500 LOF', kind: 'lof' as const, date: '2026-12-23', premium }]
    expect(domesticPlain(at(0.049))).toBe('先不买标普 500 基金：最便宜的也贵了 4.9%，等降到 3% 以内。')
    expect(domesticPlain(at(0.02))).toBe('可以买标普 500 基金了，易方达标普 500 LOF 只贵 2.0%。')
    expect(domesticPlain([])).toContain('没读到')
  })

  it('后备办法：4 月 1 日起、长期那份没买齐、贵 5% 以内，才说可以买一小份', () => {
    const at = (premium: number, date = '2027-04-01') => [{ code: '161125', name: '易方达标普 500 LOF', kind: 'lof' as const, date, premium }]
    const april = new Date('2027-04-01T20:00:00+08:00')
    expect(domesticPlain(at(0.049), april)).toBe('标普 500 基金贵 4.9%：这个月可以买长期那份的 6 分之一。')
    expect(domesticPlain(at(0.051), april)).toContain('先不买')
    expect(domesticPlain(at(0.049), april, true)).toContain('先不买')
    expect(domesticPlain(at(0.049, '2027-03-31'), new Date('2027-03-31T20:00:00+08:00'))).toContain('先不买')
    expect(domesticPlain(at(0.02), april)).toContain('可以买标普 500 基金了')
  })

  it('有 ETF 在 3% 以内就选 ETF；只有 LOF 在 3% 以内才选 LOF；都不到就给最低的', () => {
    const at = (code: string, kind: 'etf' | 'lof', premium: number) => ({ code, name: code, kind, date: '2026-12-23', premium })
    expect(spPick([at('161125', 'lof', 0.01), at('513650', 'etf', 0.025)])?.code).toBe('513650')
    expect(spPick([at('161125', 'lof', 0.02), at('513650', 'etf', 0.05)])?.code).toBe('161125')
    expect(spPick([at('161125', 'lof', 0.05), at('513650', 'etf', 0.09)])?.code).toBe('161125')
    expect(spPick([])).toBeUndefined()
  })

  it('页面盯的基金和每天抓价格的名单一致，一只不漏', () => {
    const source = readFileSync('scripts/lib/qdii-funds.mjs', 'utf8')
    const watched = [...source.matchAll(/code: '(\d{6})'[^\n]*kind: '(?:etf|lof)'[^\n]*tracks: '标普 500'/g)].map(m => m[1])
    expect(watched.sort()).toEqual(Object.keys(SP500_FUNDS).sort())
  })

  it('列出每一笔金额；溢价高于 3% 写先不买', async () => {
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.94))} /></MemoryRouter>)
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getAllByRole('row')).toHaveLength(7)
    for (const text of ['850,000 元', '50,000 元', '400,000 元', '340,000 元', '每只约 5,000 元，预算 100,000 元']) expect(table.getByText(text)).toBeTruthy()
    expect(table.getByText('每只 12,500 元，共 50,000 元')).toBeTruthy()
    for (const code of ['510300', '510500', '512100', '159915']) expect(table.getByText(new RegExp(code))).toBeTruthy()
    expect(await screen.findByText(/先不买，继续等。按 12 月 21 日收盘价算/)).toBeTruthy()
    expect(screen.getByTestId('ip-domestic-premium').textContent).toContain('比净值贵 8.8%')
    expect(screen.getByText(/只填好几年都用不到的钱/).querySelector('a')?.getAttribute('href')).toBe('/invest/start#start-emergency-title')
    expect(table.getByText(/买足 74 万标普约少 7.4 万/)).toBeTruthy()
    expect(screen.getByText(/3% 只是避免多付钱的线/)).toBeTruthy()
    // 后备办法写清从哪天起、一份多少、超过多少不买、最坏少多少
    const fallback = screen.getByTestId('ip-domestic-fallback').textContent
    for (const words of ['从 4 月 1 日起', '分成 6 份，每份约 66,667 元', '贵 5% 以内才买', '那个月就不买', '「按月调整」的那份不用后备办法', '历史证明不了', '会少约 1.9 万']) expect(fallback).toContain(words)
    expect(screen.getByTestId('ip-domestic-tax').querySelectorAll('li')).toHaveLength(3)
    expect(table.getByText('先去可转债页看名单')).toBeTruthy()
  })

  it('自己填金额：每一笔跟着变并记住；钱不够凑齐转债时说清楚；清空和填错都不列单', () => {
    const { unmount } = render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
    const input = screen.getByLabelText('一共打算投') as HTMLInputElement
    expect(input.value).toBe('100')
    expect(screen.getByText(/下面是按 100 万元举的例子/)).toBeTruthy()
    fireEvent.change(input, { target: { value: '30' } })
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getByText('每只约 1,500 元，预算 30,000 元')).toBeTruthy()
    expect(table.getByText('120,000 元')).toBeTruthy()
    fireEvent.change(input, { target: { value: '20' } })
    expect(table.getByText('先不买，20,000 元放货币基金')).toBeTruthy()
    expect(table.getByText(/不够买 1 手.*总共约 26 万以上才凑得齐 20 只/)).toBeTruthy()
    unmount()
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
    expect((screen.getByLabelText('一共打算投') as HTMLInputElement).value).toBe('20')
    for (const value of ['', 'abc']) {
      fireEvent.change(screen.getByLabelText('一共打算投'), { target: { value } })
      expect(screen.getByRole('status').textContent).toContain('先填本金')
      expect(screen.queryByTestId('ip-owner-plan-domestic-table')).toBeNull()
      expect(screen.getByText('先填本金，再看每笔金额。')).toBeTruthy()
    }
    expect([parseCapital('0'), parseCapital(''), parseCapital('1e9'), parseCapital(' 12.5 ')]).toEqual([null, null, null, 125_000])
  })

  it('溢价在 3% 以内写可以买；本月读数过期时不给规则③金额', async () => {
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85, 'muted')} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
    expect(await screen.findByText(/可以买了。按 12 月 21 日收盘价算/)).toBeTruthy()
    expect(screen.getByText('等本月读数')).toBeTruthy()
    expect(screen.queryByText('340,000 元')).toBeNull()
  })

  it('跨年过月：纽约 01-04 09:30 还是 12 月配置时，不算金额、写清是上次的', () => {
    vi.setSystemTime(new Date('2027-01-04T09:30:00-05:00'))
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
    expect(screen.getByText('等新配置')).toBeTruthy()
    expect(screen.getByText(/2027 年 1 月配置还没公布，上次是 2026 年 12 月的：股票 85%/)).toBeTruthy()
    expect(screen.queryByText('340,000 元')).toBeNull()
    cleanup()
    render(<MemoryRouter><OwnerPlanCard readings={{ ...readings(0.85), broad: null }} /></MemoryRouter>)
    expect(within(screen.getByTestId('ip-owner-plan-table')).getByText('2027 年 1 月配置还没公布，上次是 2026 年 12 月的：34% 买标普 500，3% 买 DBMF，3% 买 KMLM（后两个是管理期货基金）')).toBeTruthy()
  })
})

it('假期不算落后，第三个应更新的交易日收起买入提示', () => {
  const [p] = spPremiums(file(1.8))
  const quote = [{ ...p, date: '2026-09-30' }]
  expect(premiumState(quote, new Date('2026-10-08T10:00:00+08:00')).pick).toBeTruthy()
  const lof = { ...fund('161125', 1.02, 0, '标普 500', 'lof'), latest: {
    date: '2026-10-08', navDate: '2026-09-30', nav: 1, close: 1.02,
  } }
  expect(premiumState(spPremiums({ funds: [lof] }), new Date('2026-10-08T19:00:00+08:00')).pick?.code).toBe('161125')
  expect(premiumState([{ ...p, stale: true }], new Date('2026-12-23')).old).toBe(true)
  expect(domesticPlain([p], new Date('2026-12-24T20:00:00+08:00'))).toBe('这个价旧了，等更新。')
})

it('周六打开显示周一，勾选、重开和取消都会更新进度', () => {
  vi.setSystemTime(new Date('2026-12-26T09:00:00+08:00'))
  const view = <MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>
  render(view)
  expect(screen.getByText(/下一个能买的日子：12 月 28 日（周一）/)).toBeTruthy()
  const box = () => screen.getByLabelText('货币基金买好了') as HTMLInputElement
  fireEvent.click(box())
  expect(screen.getByText(/前 5 笔买好了 1 笔。下一笔：红利低波，开始那天就买/)).toBeTruthy()
  cleanup()
  render(view)
  expect(box().checked).toBe(true)
  fireEvent.click(box())
  expect(box().checked).toBe(false)
})

it('价格过期时，金额页写收盘日期，不显示买入提示', async () => {
  vi.setSystemTime(new Date('2026-12-26T09:00:00+08:00'))
  render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
  expect(await screen.findByText('这个价旧了，等更新。按 12 月 21 日收盘价算。')).toBeTruthy()
  expect(screen.queryByText(/可以买了/)).toBeNull()
})

it('本机不能存取时仍可输入本金并勾选', () => {
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error() })
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error() })
  try {
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('一共打算投'), { target: { value: '30' } })
    fireEvent.click(screen.getByLabelText('按月那份标普买好了'))
    expect(screen.getByText(/前 5 笔买好了 1 笔/)).toBeTruthy()
    expect(screen.getByText('102,000 元')).toBeTruthy()
  } finally {
    read.mockRestore()
    write.mockRestore()
  }
})

it('A 股四只分开记：买一只勾一只，卖了去掉；旧的合并勾选当作四只都拿着', () => {
  const view = <MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.94))} /></MemoryRouter>
  render(view)
  fireEvent.click(screen.getByLabelText('拿着中证 500'))
  expect(screen.getByText(/A 股四只拿着 1 只/)).toBeTruthy()
  expect(screen.getByText(/卖掉以后，把「拿着」的勾去掉/)).toBeTruthy()
  cleanup()
  render(view)
  expect((screen.getByLabelText('拿着中证 500') as HTMLInputElement).checked).toBe(true)
  expect((screen.getByLabelText('拿着沪深 300') as HTMLInputElement).checked).toBe(false)
  cleanup()
  localStorage.clear()
  localStorage.setItem('owner-plan-domestic-bought', '["cash","broad"]')
  render(view)
  expect(screen.getByText(/前 5 笔买好了 1 笔.*A 股四只拿着 4 只/)).toBeTruthy()
  // 再勾别的，四只的记录不能丢
  fireEvent.click(screen.getByLabelText('红利低波买好了'))
  cleanup()
  render(view)
  expect(screen.getByText(/前 5 笔买好了 2 笔.*A 股四只拿着 4 只/)).toBeTruthy()
})

it('可以买时写清限价最高多少；月底可能降档，按月那份先按较低的比例买', async () => {
  const outlook = { status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-23', remaining: 5, condition: '' } as const
  render(<MemoryRouter><OwnerPlanDomestic readings={{ ...readings(0.85), outlook }} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
  expect((await screen.findByText(/可以买了。/)).textContent).toContain('最高 1.836 元，超过就不买')
  const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
  expect(table.getByText('280,000 元')).toBeTruthy()
  expect(table.getByText('先按较低的 70% 买。月底比例可能从 85% 降到 70%，1 月 2 日中午看结果，没降再补 6 万。')).toBeTruthy()
})

it('钱少时写清哪几样不够买 1 手', () => {
  const close: Record<string, number> = { 510300: 3.978, 510500: 6.365, 512100: 2.422, 159915: 2.206 }
  const broad = { asOf: '2026-12-23', hs300Bull: true, items: Object.entries(close).map(([code, price]) => ({ code, name: '', index: code, date: '2026-12-23', close: price, holding: false, pending: null, lastSignal: null })) }
  render(<MemoryRouter><OwnerPlanDomestic readings={{ ...readings(0.85), broad }} fetcher={fetcher(file(1.94))} /></MemoryRouter>)
  const fill = (value: string) => fireEvent.change(screen.getByLabelText('一共打算投'), { target: { value } })
  const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
  expect(table.getByText(/大约买 83 手/)).toBeTruthy()
  expect(table.queryByText(/那份先留在货币基金/)).toBeNull()
  fill('5')
  expect(table.getByText('中证 500 不够买 1 手，那份先留在货币基金。')).toBeTruthy()
  // 可转债一直买不起：下一笔不能卡在它上面
  for (const name of ['货币基金', '红利低波']) fireEvent.click(screen.getByLabelText(name + '买好了'))
  expect(screen.getByText(/下一笔：长期那份标普/)).toBeTruthy()
  fill('1')
  expect(table.getByText('不够买 1 手，先留在账户')).toBeTruthy()
})
