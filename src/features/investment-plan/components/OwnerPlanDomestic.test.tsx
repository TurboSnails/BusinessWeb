import { readFileSync } from 'node:fs'
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMESTIC_CAPITAL, DOMESTIC_TIERS, SP500_FUNDS, domesticAmounts, parseCapital, premiumState, spPick, spPremiums } from '../ownerPlanDomestic'
import { OwnerPlanDomestic, domesticPlain } from './OwnerPlanDomestic'
import { bondLedger } from '../../strategy-health/cbondDecision.fixtures'
import { bondAdvice } from '../../cbond-guide/decision'
import { OwnerPlanCard } from './OwnerPlanCard'
import { MemoryRouter } from 'react-router-dom'

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-24T08:00:00+08:00')) })
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

const fund = (code: string, close: number | null, iopv: number, tracks = '标普 500', kind = 'etf') => ({ code, name: `基金${code}`, kind, tracks, latest: { date: '2026-12-21', close, iopv } })
const file = (close: number, date = '2026-12-21') => ({
  schemaVersion: 1, source: [{ id: 'x', url: null, fetchedAt: null }], asOf: date, generatedAt: date + 'T10:00:00Z',
  frequency: 'daily', expectedLagDays: 3, calendar: 'cn', units: {}, currency: 'CNY', status: 'complete',
  funds: [fund('513500', 2.553, 2.3156), fund('159655', close, 1.7829), fund('513100', 1, 1, '纳斯达克 100'), fund('050025', 1, 1, '标普 500', 'otc'), fund('159612', null, 1.8)]
    .map(row => ({ ...row, latest: { ...row.latest, date } })),
})
const fetcher = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
const readings = (eq: number, tone: 'info' | 'muted' = 'info'): React.ComponentProps<typeof OwnerPlanDomestic>['readings'] => ({
  entry: { state: '模拟', action: '只观察，等月底新名单公布后再核对。', latest: { date: '2026-12-21', medPremium: 25, pctPremium: 60 } },
  attempt: 0, broad: null, outlook: null, forward: undefined, periodNotice: null,
  issues: { plan: null, posture: null, broad: null },
  reviews: {
    refill: { key: 'refill', state: 'pending', detail: '积累证据', tracking: true, asOf: '2026-11-30' },
    cbond: { key: 'cbond', state: 'pending', detail: '积累证据', tracking: true, asOf: '2026-12-21' },
  },
  signals: [{ id: 'rule-refill', rule: '大跌见底时补仓', tone, state: '模拟不补仓', date: '2026-12', value: '', label: '', note: '' }],
  refill: { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq, mf: 0.15, cash: 0.85 - eq } } },
})

it.each(['正在核对研究登记', 'L-157 完整登记或明细与复核时不一致', '缺少登记 L-056'])('方案暂不可用时不展示建议，保留持仓记录（%s）', async issue => {
  localStorage.setItem('owner-plan-domestic-wan', '100')
  localStorage.setItem('owner-plan-domestic-bought', '["cbond"]')
  localStorage.setItem('owner-plan-domestic-broad', '["510500"]')
  const data = readings(0.85)
  const fetch = fetcher(file(1.8))
  const view = (plan: string | null) => {
    const reviewed = { ...data, issues: { ...data.issues, plan } }
    return <MemoryRouter><OwnerPlanCard readings={reviewed} /><OwnerPlanDomestic readings={reviewed} fetcher={fetch} /></MemoryRouter>
  }
  const { rerender } = render(view(null))
  await screen.findByText(/可以买了。/)

  rerender(view(issue))
  const plan = within(screen.getByTestId('ip-owner-plan'))
  const domestic = within(screen.getByTestId('ip-owner-plan-domestic'))
  expect(plan.getByRole('status').textContent).toContain(issue)
  expect(domestic.getByRole('status').textContent).toContain(issue)
  expect(plan.queryByTestId('ip-owner-plan-table')).toBeNull()
  expect(plan.queryByTestId('ip-owner-plan-history')).toBeNull()
  expect(plan.getByRole('link', { name: '查阅原研究与复算记录' }).getAttribute('href')).toBe('/invest/strategy-lab?tab=search&q=%3DL-157')
  expect(plan.getByRole('link', { name: '查看境内成交记录' }).getAttribute('href')).toBe('/invest/my-rules#ip-owner-plan-domestic-title')
  expect(domestic.queryByTestId('ip-owner-plan-domestic-table')).toBeNull()
  expect(domestic.queryByText(/可以买|限价|下一笔/)).toBeNull()
  expect(domestic.getByRole('link', { name: /强赎公告和信用风险/ }).getAttribute('href')).toBe('/invest/cbond-double-low-guide')
  expect((domestic.getByLabelText('可转债买好了') as HTMLInputElement).checked).toBe(true)
  expect((domestic.getByLabelText('拿着中证 500') as HTMLInputElement).checked).toBe(true)

  rerender(view(null))
  expect(screen.getByText('340,000 元')).toBeTruthy()
  expect((screen.getByLabelText('一共打算投') as HTMLInputElement).value).toBe('100')
  expect((screen.getByLabelText('可转债买好了') as HTMLInputElement).checked).toBe(true)
  expect((screen.getByLabelText('拿着中证 500') as HTMLInputElement).checked).toBe(true)
})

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

  it.each([
    ['净值冲突', { navCheck: { mismatches: [{ code: '159655', date: '2026-12-21' }] } }],
    ['快照不完整', { status: 'partial' }],
    ['没有生成时间', { generatedAt: null }],
    ['生成时间在未来', { generatedAt: '2026-12-24T01:00:00Z' }],
    ['收盘日与快照不符', { asOf: '2026-12-23' }],
  ])('%s时不提示标普基金买入或限价', async (_, patch) => {
    const body = { ...file(1.8), ...patch }
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(body)} /></MemoryRouter>)
    const card = screen.getByTestId('ip-domestic-premium')
    await within(card).findByText(/先等更新/)
    expect(card.textContent).not.toMatch(/可以买|限价|159655/)
  })

  it('收起时的一句话：贵就写先不买，降到线内写可以买，没数据写没读到', () => {
    const at = (premium: number) => [{ code: '161125', name: '易方达标普 500 LOF', kind: 'lof' as const, date: '2026-12-23', premium }]
    expect(domesticPlain(at(0.049))).toBe('先不买标普 500 基金：最便宜的也贵了 4.9%，等溢价降下来。')
    expect(domesticPlain(at(0.02))).toBe('可以买标普 500 基金了，易方达标普 500 LOF 只贵 2.0%。')
    expect(domesticPlain([])).toContain('没读到')
  })

  it('后备办法：4 月 1 日起、长期那份没买齐、贵 5% 以内，才说可以买一小份', () => {
    const at = (premium: number, date = '2027-04-01') => [{ code: '161125', name: '易方达标普 500 LOF', kind: 'lof' as const, date, premium }]
    const april = new Date('2027-04-01T20:00:00+08:00')
    expect(domesticPlain(at(0.049), april)).toBe('标普 500 基金贵 4.9%：核对后备条件后，本月最多一份。')
    expect(domesticPlain(at(0.051), april)).toContain('先不买')
    expect(domesticPlain(at(0.049), april, { state: 'complete', used: 6, remaining: 0, reason: '已记满' })).toBe('已记满')
    expect(domesticPlain(at(0.02, '2027-03-31'), april)).toBe('等待本月有效报价。')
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

  it.each([
    bondAdvice(null, new Date(), { key:'cbond', state:'failed', asOf:'2026-12-21', detail:'前推不成立', tracking:false }),
    bondAdvice(null, new Date()),
    { state: '读取中', action: '正在核对转债估值和前推记录。', latest: null } as const,
  ])('转债 $state 时只显示预留预算', entry => {
    const paused = { ...readings(0.85), entry }
    render(<MemoryRouter><OwnerPlanDomestic readings={paused} fetcher={fetcher(file(1.94))} /></MemoryRouter>)
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getByText('暂不买，预留 100,000 元')).toBeTruthy()
    expect(table.queryByText(/每只约/)).toBeNull()
  })

  it('列出每一笔金额；溢价高于 3% 写先不买', async () => {
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.94))} /></MemoryRouter>)
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getAllByRole('row')).toHaveLength(7)
    for (const text of ['850,000 元', '50,000 元', '400,000 元', '340,000 元', '暂不买，预留 100,000 元']) expect(table.getByText(text)).toBeTruthy()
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
    expect(table.getByText('去可转债页核对公告')).toBeTruthy()
  })

  it('自己填金额：每一笔跟着变并记住；钱不够凑齐转债时说清楚；清空和填错都不列单', () => {
    const { unmount } = render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
    const input = screen.getByLabelText('一共打算投') as HTMLInputElement
    expect(input.value).toBe('100')
    expect(screen.getByText(/下面是按 100 万元举的例子/)).toBeTruthy()
    fireEvent.change(input, { target: { value: '30' } })
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getByText('暂不买，预留 30,000 元')).toBeTruthy()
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
    expect(screen.getByText(/2027 年 1 月配置还没公布，上次是 2026 年 12 月的/)).toBeTruthy()
    expect(screen.queryByText('340,000 元')).toBeNull()
    cleanup()
    render(<MemoryRouter><OwnerPlanCard readings={{ ...readings(0.85), broad: null }} /></MemoryRouter>)
    expect(within(screen.getByTestId('ip-owner-plan-table')).getByText('2027 年 1 月配置还没公布，上次是 2026 年 12 月的')).toBeTruthy()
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

it('可以买时写清限价最高多少；月底可能降档，按月那份只按较低的比例模拟', async () => {
  const outlook = { status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-23', remaining: 5, condition: '' } as const
  render(<MemoryRouter><OwnerPlanDomestic readings={{ ...readings(0.85), outlook }} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
  expect((await screen.findByText(/可以买了。/)).textContent).toContain('最高 1.836 元，超过就不买')
  const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
  expect(table.getByText('280,000 元')).toBeTruthy()
  expect(table.getByText('按较低的 70% 模拟。月底比例可能从 85% 降到 70%，1 月 2 日中午核对结果，差额 6 万。')).toBeTruthy()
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


it('同一份当期名单、估值和公告核对后才模拟，否决后保留预算和持仓风险核查', async () => {
  const day = '2026-12-31'
  vi.setSystemTime(new Date('2027-01-01T10:00:00+08:00'))
  const time = day + 'T10:00:00Z'
  const alerts = { schemaVersion: 1, asOf: day, generatedAt: time, checkedAt: time, source: [],
    coverage: { rankDate: day, codes: ['113001'], failed: [] }, calendar: { coverageThrough: day, upcoming: [] },
    bonds: { '113001': { name: '甲', status: 'clear' } } }
  const review = { key: 'cbond', state: 'pending', detail: '积累证据', tracking: true, asOf: day } as const
  const market = { ...file(1.8), asOf: day, generatedAt: time, latest: { date: day, medPremium: 30, pctPremium: 45 } }
  const data = { ...readings(0.85), forward: bondLedger('cbond', day), entry: bondAdvice(market, new Date(), review) }
  const fetch = fetcher(alerts)
  const view = (state: 'pending' | 'failed') => <MemoryRouter><OwnerPlanDomestic
    readings={{ ...data, reviews: { cbond: { ...review, state, detail: state === 'failed' ? '前推不成立' : review.detail } } }} fetcher={fetch} /></MemoryRouter>
  const { rerender } = render(view('pending'))
  const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
  expect(await table.findByText('模拟每只约 5,000 元，预算 100,000 元')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('可转债买好了'))
  rerender(view('failed'))
  expect(table.queryByText(/每只约/)).toBeNull()
  expect(table.getByText(/暂不买，预留 100,000 元/)).toBeTruthy()
  expect(table.getByText(/已有持仓先查强赎与信用风险.*前推不成立/)).toBeTruthy()
})

it('补仓失败后，即使基金溢价低也不提示下一笔、限价或回补金额', async () => {
  localStorage.setItem('owner-plan-domestic-bought', '["cash","lowvol","hold"]')
  const data = { ...readings(0.85), reviews: { refill: {
    key: 'refill', state: 'failed', asOf: '2026-11-30', detail: '前推不成立', tracking: false,
  } } } as const
  render(<MemoryRouter><OwnerPlanDomestic readings={data} fetcher={fetcher(file(1.8))} /></MemoryRouter>)
  const card = screen.getByTestId('ip-owner-plan-domestic')
  await within(screen.getByTestId('ip-domestic-premium')).findByText(/长期那份已记录/)
  expect(card.textContent).not.toMatch(/下一笔：|340,000 元|最高 1.836 元|现在就可以买/)
  expect(card.textContent).toContain('前推不成立')
})

const installmentsKey = 'owner-plan-domestic-installments'

it('本月记过一份后，停止长期加仓与限价提示，仍显示按月配置的独立模拟', async () => {
  vi.setSystemTime(new Date('2027-04-07T20:00:00+08:00'))
  localStorage.setItem('owner-plan-domestic-bought', '["cash","lowvol"]')
  const data = readings(0.85)
  const april = { ...data, refill: { ...data.refill!, next: { ...data.refill!.next!, t: '2027-04' } } }
  const view = (close: number) => <MemoryRouter><OwnerPlanDomestic readings={april} fetcher={fetcher(file(close, '2027-04-07'))} /></MemoryRouter>
  const { rerender } = render(view(1.854216))
  const premium = within(screen.getByTestId('ip-domestic-premium'))
  await premium.findByText(/核对后备条件，本月最多一份/)
  expect(premium.getByText(/最高 1.872 元/)).toBeTruthy()
  expect(screen.getByTestId('ip-domestic-fallback').textContent).toMatch(/恢复大额申购.*连续三个月.*提高/)
  const records = within(screen.getByTestId('ip-domestic-installments'))
  fireEvent.click(records.getByRole('button', { name: '记一份已成交' }))
  expect(records.getByText(/已记录 1 份，剩余 5 份/)).toBeTruthy()
  expect((records.getByRole('button', { name: '记一份已成交' }) as HTMLButtonElement).disabled).toBe(true)
  expect(JSON.parse(localStorage.getItem(installmentsKey)!)).toEqual([{ month: '2027-04', capital: 1_000_000 }])
  expect(screen.getByText('340,000 元')).toBeTruthy()

  rerender(view(1.8))
  await premium.findByText(/比净值贵 1.0%/)
  expect(premium.queryByText(/可以买|限价|最高/)).toBeNull()
  expect(screen.queryByText(/下一笔：长期那份标普/)).toBeNull()
  expect(screen.getByText('剩余 5 份待核对')).toBeTruthy()

  fireEvent.click(records.getByRole('button', { name: '撤销 2027-04 的记录' }))
  expect(records.getByText(/已记录 0 份，剩余 6 份/)).toBeTruthy()
  expect(premium.getByText(/长期那份可以买了/)).toBeTruthy()
})

it('常规溢价到线内只核对剩余份额，本金变化时停用并保留历史记录', async () => {
  vi.setSystemTime(new Date('2027-05-11T20:00:00+08:00'))
  const fetch = fetcher(file(1.8, '2027-05-11'))
  const view = (plan: string | null) => {
    const data = readings(0.85)
    return <MemoryRouter><OwnerPlanDomestic readings={{ ...data, issues: { ...data.issues, plan } }} fetcher={fetch} /></MemoryRouter>
  }
  const { rerender } = render(view(null))
  fireEvent.change(screen.getByLabelText('实际成交月份'), { target: { value: '2027-04' } })
  fireEvent.click(screen.getByRole('button', { name: '记一份已成交' }))
  const premium = within(screen.getByTestId('ip-domestic-premium'))
  expect(await premium.findByText(/可核对长期那份剩余 5 份/)).toBeTruthy()
  const amount = within(screen.getByTestId('ip-owner-plan-domestic-table'))
  expect(amount.getByText('333,333 元')).toBeTruthy()
  expect(amount.queryByText('400,000 元')).toBeNull()

  fireEvent.change(screen.getByLabelText('一共打算投'), { target: { value: '101' } })
  expect(premium.getByText(/本金无效或与分批记录不一致/)).toBeTruthy()
  expect(premium.queryByText(/可以买|限价|最高/)).toBeNull()
  expect(amount.getByText('待复核')).toBeTruthy()

  rerender(view('缺少登记 L-056'))
  const records = within(screen.getByTestId('ip-domestic-installments'))
  expect(records.getByText(/2027-04 · 已记录一份/)).toBeTruthy()
  expect(records.getByRole('button', { name: '撤销 2027-04 的记录' })).toBeTruthy()
  expect(screen.queryByTestId('ip-domestic-premium')).toBeNull()
})

it('只有上月报价时保留成交记账入口，隐藏限价与长期买入提示', async () => {
  vi.setSystemTime(new Date('2027-04-01T08:15:00+08:00'))
  render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8, '2027-03-31'))} /></MemoryRouter>)
  const premium = within(screen.getByTestId('ip-domestic-premium'))
  await premium.findByText(/等待本月有效报价/)
  expect(premium.queryByText(/可以买|限价|最高/)).toBeNull()
  expect(screen.getByRole('button', { name: '记一份已成交' })).toBeTruthy()
})

it('六份记满后可逐月撤销，保留原全额勾选且不提示新增', async () => {
  vi.setSystemTime(new Date('2027-10-11T20:00:00+08:00'))
  localStorage.setItem(installmentsKey, JSON.stringify(['04', '05', '06', '07', '08', '09'].map(month => ({ month: '2027-' + month, capital: 1_000_000 }))))
  render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8, '2027-10-11'))} /></MemoryRouter>)
  const records = within(screen.getByTestId('ip-domestic-installments'))
  expect(records.getByText(/已记录 6 份，剩余 0 份/)).toBeTruthy()
  expect(records.queryByRole('button', { name: '记一份已成交' })).toBeNull()
  const premium = within(screen.getByTestId('ip-domestic-premium'))
  await premium.findByText(/长期那份已记录/)
  expect(premium.queryByText(/可以买|限价|最高/)).toBeNull()
  expect((screen.getByLabelText('长期那份标普买好了') as HTMLInputElement).checked).toBe(false)
  fireEvent.click(records.getByRole('button', { name: '撤销 2027-09 的记录' }))
  expect(records.getByText(/已记录 5 份，剩余 1 份/)).toBeTruthy()
})

it('本机记录损坏时先确认，保留原串备份后才重置', () => {
  vi.setSystemTime(new Date('2027-04-07T20:00:00+08:00'))
  const stored = 'not valid JSON'
  localStorage.setItem(installmentsKey, stored)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    render(<MemoryRouter><OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8, '2027-04-07'))} /></MemoryRouter>)
    const records = within(screen.getByTestId('ip-domestic-installments'))
    expect(records.getByRole('status').textContent).toContain('本机分批记录无法读取')
    const reset = records.getByRole('button', { name: '在本机备份并重置分批记录' })
    fireEvent.click(reset)
    expect(localStorage.getItem(installmentsKey)).toBe(stored)
    fireEvent.click(reset)
    expect(localStorage.getItem(installmentsKey + '-backup-' + Date.now())).toBe(stored)
    expect(localStorage.getItem(installmentsKey)).toBe('[]')
    expect(records.getByText(/已记录 0 份，剩余 6 份/)).toBeTruthy()
  } finally {
    confirm.mockRestore()
  }
})
