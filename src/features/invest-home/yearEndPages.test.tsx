// 同一组到达时间与档位走五个实际界面。只替换 HTTP 响应，组件仍走正常的加载与校验路径。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import DailyDecision from '../../pages/DailyDecision'
import MyRules from '../../pages/MyRules'
import MyPlan from '../../pages/MyPlan'
import CombinedStrategy from '../../pages/CombinedStrategy'
import { resetCombinedStrategyCache } from '../combined-strategy/load'
import { resetCompositeCache } from '../macro-posture/composite/load'
import { OWNER_ENTRY } from '../investment-plan/ownerPortfolio'
import { resetDataJsonCache } from '../../utils/dataJson'
import ConclusionCard from '../macro-posture/composite/ConclusionCard'
import type { CompositeFile } from '../macro-posture/composite/types'
import { HomeToday } from './HomeToday'
import { HomeHero } from './HomeHero'
import { refill } from '../strategy-health/managedDecisions.fixtures'
import { summarize, targets } from '../../../scripts/lib/refill-shadow.mjs'
import { realRegistry as registry } from '../research-registry/realRegistry.fixture'

const read = (file: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../public/data', file + '.json'), 'utf8'))
const stages = [
  { now: '2026-12-31T15:30:00-05:00', close: '2026-12-30', frozen: false },
  { now: '2026-12-31T20:00:00-05:00', close: '2026-12-30', frozen: false },
  { now: '2026-12-31T23:30:00-05:00', close: '2026-12-31', frozen: false },
  // 定档按 UTC 日期进入一月就冻结，纽约此时还是 12 月 31 日晚上
  { now: '2026-12-31T23:45:00-05:00', close: '2026-12-31', frozen: true },
  { now: '2027-01-01T12:00:00-05:00', close: '2026-12-31', frozen: true },
  { now: '2027-01-02T12:00:00+08:00', close: '2026-12-31', frozen: true },
  { now: '2027-01-03T12:00:00+08:00', close: '2026-12-31', frozen: true },
  { now: '2027-01-04T21:00:00-05:00', close: '2027-01-04', frozen: true },
  { now: '2027-01-05T21:00:00-05:00', close: '2027-01-05', frozen: true },
]

const marks: Record<string, [number, number]> = {
  '2026-12-30': [1.01, 1], '2026-12-31': [1.02, 1.01], '2027-01-04': [1.03, 1.02], '2027-01-05': [1.025, 1.03],
}
const pricesAt = (factor: number) => Object.fromEntries(Object.entries(OWNER_ENTRY.prices).map(([code, price]) => [code, price * factor]))

function shadowBook(now: string, target: number, january: boolean) {
  const book = refill([], [], Number(january))
  const readings = book.readings.map(r => {
    if (!r.next) return r
    const w = r.m === '2026-11' ? 0.85 : target / 100
    return { ...r, w, tier: w === 0.7 ? 'neutral' : 'lean-offense', next: { ...r.next, ...targets(w, w) } }
  })
  const months = book.months.map(row => ({
    ...row, w: 0.85, tier: 'lean-offense', weights: targets(0.85, 0.85),
    sleeve: { eq: 0, mf: 0, cash: 0 }, net: { R2: 0, B: 0, E1: 0, H: 0 },
  }))
  return {
    ...book, schemaVersion: 1, status: 'complete', calendar: 'us', frequency: 'monthly', expectedLagDays: 45,
    source: [{ id: 'test', url: null, fetchedAt: null }], currency: null, units: {},
    generatedAt: new Date(now).toISOString(), readings, months, summary: summarize(readings, months),
  }
}

function responses(stage: typeof stages[number], target: number, evidence: 'valid' | 'missing-row' | 'future-month' = 'valid') {
  const { close, frozen, now } = stage
  const tier = target === 70 ? 'neutral' : 'lean-offense'
  const generatedAt = new Date(now).toISOString()
  const strategy = read('combined-strategy')
  const macro = read('macro-posture')
  const daily = read('macro-posture-daily')
  const final = frozen ? tier : 'lean-offense'
  const price = target === 70 ? 7318 : 8100
  const effective = frozen ? target : 85
  const janClose = close.startsWith('2027-01')
  const pending = close === '2026-12-31' && !frozen
  const month = frozen || pending ? '2026-12' : '2026-11'
  const official = { month, tier: pending ? null : final, previousTier: 'lean-offense' }
  Object.assign(strategy, { asOf: close, generatedAt })
  Object.assign(strategy.current, { macroTier: pending ? tier : final, equityShare: (pending ? target : effective) / 100,
    official, nextReview: generatedAt.startsWith('2027') ? '2027-01-29' : '2026-12-31', instruction: pending ? '上月底正式档位待确认，暂不给出仓位。' : '' })
  Object.assign(macro, { asOf: close, generatedAt })
  macro.current.asOf = close
  macro.current.final = { tier: final, equityShare: effective / 100 }
  macro.current.tactical.below = frozen && target === 70
  macro.current.tactical.mtd = { month: close.slice(0, 7), days: janClose ? Number(close.slice(-2)) - 3 : close === '2026-12-30' ? 21 : 22,
    remaining: janClose ? 18 : close === '2026-12-31' ? 0 : 1, average: price, prior9: 7384, sma10: 7380,
    threshold: close === '2026-12-31' ? null : 7800, below: target === 70, lastClose: { date: close, value: price },
    source: '测试行情', display: '测试月均价', tiers: { above: 'lean-offense', below: 'neutral' } }
  Object.assign(daily, { generatedAt, asOf: close, start: '2026-11-30', end: close, changes: [],
    rows: [['2026-11-30', 7400, 1, 1, 1, 0], ['2026-12-30', price, 1, 1, 0, 0],
      ...['2026-12-31', '2027-01-04', '2027-01-05'].filter(d => d <= close).map(d => [d, price, 1, target === 70 ? 2 : 1, Number(d === '2026-12-31'), 0])] })
  const shadow = shadowBook(now, target, janClose || evidence === 'future-month')
  const registryFile = evidence === 'missing-row' ? { ...registry, rows: registry.rows.filter(r => r.key !== 'L-086') } : registry
  const valuation = { ...read('owner-valuation'), asOf: close, generatedAt }
  const files: Record<string, unknown> = { 'earnings-track': { schemaVersion: 1, asOf: close, events: [] }, 'owner-valuation': valuation, 'combined-strategy': strategy, 'macro-posture': macro,
    'macro-posture-daily': daily, 'refill-shadow/l086': shadow, 'research-registry': registryFile }
  return async (url: RequestInfo | URL) => {
    const name = String(url).split('/data/')[1]?.split('.json')[0]
    if (name && Object.hasOwn(files, name)) return Response.json(files[name])
    if (String(url).endsWith('owner-quotes')) return Response.json({
      asOf: close + ' 16:00:00', prices: pricesAt(marks[close][0]), previousClose: pricesAt(marks[close][1]),
    })
    return new Response('', { status: 404 })
  }
}

afterEach(() => { cleanup(); resetDataJsonCache(); resetCombinedStrategyCache(); resetCompositeCache(); vi.unstubAllGlobals(); vi.useRealTimers() })

for (const target of [70, 85]) {
  it.each(stages)(target + '% 分支，五个界面 $now', async stage => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(stage.now))
    vi.stubGlobal('fetch', responses(stage, target))
    const mount = (ui: JSX.Element) => render(<MemoryRouter>{ui}</MemoryRouter>).container
    const home = mount(<HomeHero />)
    const front = mount(<HomeToday />)
    const postureFile: CompositeFile = await (await fetch('/data/macro-posture.json')).json()
    const posture = mount(<ConclusionCard data={postureFile} />)
    const daily = mount(<DailyDecision />)
    const rules = mount(<MyRules />)
    const strategy = mount(<CombinedStrategy />)
    const plan = mount(<MyPlan />)
    const localPlan = render(<MemoryRouter initialEntries={['/invest/my-plan?view=local']}><MyPlan /></MemoryRouter>).container
    const { close, frozen } = stage
    const pending = close === '2026-12-31' && !frozen
    const official = frozen ? target : 85
    await waitFor(() => {
      // 档位可以先于持仓显示，后面的断言核对完整的今日事项。
      expect(front.querySelector('.dc-answer')?.textContent).toBeTruthy()
      expect(front.querySelector('.dc-answer')?.textContent).toBe(home.querySelector('h2')?.textContent)
      expect(posture.querySelector('.mp-position')?.getAttribute('data-tier')).toBe(
        pending ? 'none' : frozen && target === 70 ? 'neutral' : 'lean-offense',
      )
      expect(home.querySelector('.hh-today')?.getAttribute('data-state')).not.toBe('checking')
      expect(daily.querySelector('.rf-hero')?.getAttribute('data-state')).not.toBe('checking')
      expect(localPlan.textContent).toContain('建立你的投资计划')
      expect(rules.querySelector('.rules-list')?.getAttribute('aria-busy')).toBe('false')
      expect(home.querySelector('.hh-official')?.textContent).toMatch(pending ? /12 月底的还没出来/ : new RegExp('目标 ' + official + '%'))
      expect(daily.querySelector('.rf-hero__cells')?.textContent).toContain(pending ? '等结果' : '目标 ' + official + '%')
      expect(strategy.querySelector('[data-testid="mp-equity-cap-implied"]')?.textContent).toContain(pending ? '暂不换算' : official + '%')
      expect(plan.querySelector('[data-testid="ip-kpis"]')?.textContent).toContain(close)
    }, { timeout: 5_000 }) // 同时挂载八个视图，等待各自的异步数据完成。
    if (frozen) expect(strategy.querySelector('#cs-now')?.textContent).not.toMatch(/待确认|11 月底正式定档/)
    if (pending) expect(strategy.querySelector('[data-testid="cs-instruction"]')?.textContent).toContain('2026 年 12 月底')
    const rule = rules.querySelector('.rules-list li:first-child')!.textContent!
    expect(rule).toContain(pending ? '等结果' : official + '%')
    const allocation = rules.querySelector('[data-testid="ip-owner-plan-table"] tr:nth-child(2) td:last-child')!.textContent!
    expect(rules.querySelector('.rules-plan-mobile details:nth-child(2)')?.textContent).toContain(allocation)
    if (close.startsWith('2027-01')) expect(allocation).toContain('2027 年 1 月，这 40% 仅模拟分配为' + (target === 70 ? 28 : 34) + '% 买标普 500')
    else if (stage.now.startsWith('2027')) {
      expect(allocation).toContain('2027 年 1 月配置还没公布')
      expect(allocation).not.toContain('34%')
    }
    else expect(allocation).toContain('2026 年 12 月，这 40% 仅模拟分配为34% 买标普 500')
    if (frozen && target === 70) {
      expect(home.querySelector('h2')?.textContent).toContain('已从 85% 改为 70%')
      expect(daily.textContent).toContain('已从 85% 改为 70%')
    }
    if (pending) {
      expect(strategy.querySelector('.cs-review-day')?.textContent).toMatch(/2026-12-31.*1 月 2 日中午/)
      expect(rule).toContain('先不用调，1 月 2 日中午再看')
      expect(daily.textContent).toContain('先不变，1 月 2 日中午再看')
    }
    if (pending || stage.now.includes('T20:00')) for (const el of [home, daily]) {
      expect(el.textContent).toContain('12 月底的结果还没出来')
      expect(el.textContent).toContain('股票比例 1 月 2 日中午再看')
    }
    if (stage.now.includes('T20:00')) {
      for (const el of [home, daily, rules]) expect(el.textContent).toContain('等待 2026-12-31 收盘数据')
      expect(strategy.textContent).toContain('等待 2026-12-31 收盘数据')
      expect(strategy.querySelector('[data-testid="cs-now-watch"]')).toBeNull()
    }
    if (stage.now.startsWith('2027-01-01')) {
      expect(plan.querySelector('.hf-hero__gains .rf-sub')?.textContent).toContain('2026-12-31')
    }
    const gains = plan.querySelector('[data-testid="ip-kpis"]')!.textContent!
    expect(plan.querySelector('[data-testid="ip-track-summary"] strong b')?.textContent).toMatch(/^\+/)
    expect(plan.querySelector('.hf-hero__gains .rf-metric strong b')?.textContent)
      .toMatch(close === '2027-01-05' ? /^[-−]/ : /^\+/)
    expect(gains).toContain('累计盈亏')
    expect(gains).not.toMatch(/NaN|Infinity|今年收益/)
  }, 10_000)
}

it('一月仍只收到十二月的策略文件，宽限期内也不显示本月执行方案', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T12:00:00-05:00'))
  vi.stubGlobal('fetch', responses(stages[0], 85))
  const card = render(<MemoryRouter><ConclusionCard data={read('macro-posture') as CompositeFile} /></MemoryRouter>)
  await waitFor(() => expect(card.getByTestId('mp-plain').textContent).toContain('这个月的股票比例还没定'))
  expect(card.getByTestId('verdict-bar').getAttribute('data-tier')).toBe('none')
  card.unmount()
  const { findByTestId } = render(<MemoryRouter><CombinedStrategy /></MemoryRouter>)
  expect((await findByTestId('cs-instruction')).textContent).toContain('等待')
  expect((await findByTestId('mp-equity-cap-implied')).textContent).toBe('暂不换算')
})

it.each(['03', '04'])('一月 %s 日仍未定档时不再提示将于二日出结果', async day => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-' + day + 'T00:01:00+08:00'))
  vi.stubGlobal('fetch', responses(stages[2], 85))
  const { container, findByTestId } = render(<MemoryRouter><CombinedStrategy /></MemoryRouter>)
  await findByTestId('cs-instruction')
  expect(container.querySelector('.cs-review-day')?.textContent).toContain('2026-12-31')
  expect(container.querySelector('.cs-review-day')?.textContent).not.toContain('能看到结果')
  expect(!!container.querySelector('.cs-outdated')).toBe(day === '04')
})

it('在金额表勾好按月份额，重开每日页就按当期有效记录给出模拟换档金额', async () => {
  const stage = stages.at(-1)!
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(stage.now))
  vi.stubGlobal('fetch', responses(stage, 70))
  const rules = render(<MemoryRouter><MyRules /></MemoryRouter>)
  try {
    fireEvent.change(await rules.findByLabelText('一共打算投'), { target: { value: '50' } })
    fireEvent.click(rules.getByLabelText('按月那份标普买好了'))
    rules.unmount()
    const daily = render(<MemoryRouter><DailyDecision /></MemoryRouter>)
    await waitFor(() => expect(daily.container.textContent).toContain('按月那份仅作模拟：标普从 17 万变为 14 万，相差约 3 万。'), { timeout: 5_000 })
    expect(daily.container.textContent).toContain('前 5 笔买好了 1 笔。')
    expect(daily.container.textContent).not.toContain('还没开始买。')
  } finally {
    localStorage.clear()
  }
})

it.each([
  ['缺少登记行', stages.at(-1)!, 'missing-row', '缺少登记 L-086'],
  ['纽约尚未进入配置月份', stages[3], 'future-month', '缺少当月有效的模拟配置'],
] as const)('%s时，金额表和每日建议暂停按月调整', async (_, stage, evidence, reason) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(stage.now) })
  vi.stubGlobal('fetch', responses(stage, 70, evidence))
  localStorage.setItem('owner-plan-domestic-wan', '50')
  localStorage.setItem('owner-plan-domestic-bought', JSON.stringify(['refill']))
  const rules = render(<MemoryRouter><MyRules /></MemoryRouter>)
  try {
    const daily = render(<MemoryRouter><DailyDecision /></MemoryRouter>)
    await waitFor(() => {
      expect(rules.container.querySelector('.rules-list')?.textContent).toContain(reason)
      if (evidence === 'missing-row') expect(rules.getByTestId('ip-owner-plan-domestic').textContent).toContain('暂停展示境内配置金额')
      else {
        const row = rules.getByRole('rowheader', { name: '标普 500 基金，按月调整的部分' }).closest('tr')
        expect(row?.textContent).toContain('暂停调整')
        expect(row?.textContent).not.toMatch(/140,000|170,000|模拟配置 70% 标普/)
      }
      expect(daily.container.textContent).toContain(evidence === 'missing-row' ? '暂停提供股票比例' : '按月那份暂停调整')
      expect(daily.container.textContent).not.toContain('标普从 17 万变为 14 万')
    }, { timeout: 5_000 })
    expect(daily.container.textContent).toContain('前 5 笔买好了 1 笔。')
  } finally {
    localStorage.clear()
  }
})

it('核心研究登记缺失时，首页与每日页暂停组合仓位、金额和日期提示，仍显示独立的本机进度', async () => {
  const stage = stages.at(-1)!
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(stage.now) })
  const respond = responses(stage, 70)
  let releaseRegistry: (body: string) => void = () => {}
  const promise = new Promise<string>(resolve => { releaseRegistry = resolve })
  const fetcher = vi.fn((url: RequestInfo | URL) => String(url).endsWith('/research-registry.json')
    ? promise.then(body => new Response(body, { headers: { 'content-type': 'application/json' } }))
    : respond(url))
  vi.stubGlobal('fetch', fetcher)
  localStorage.setItem('owner-plan-domestic-wan', '50')
  localStorage.setItem('owner-plan-domestic-bought', JSON.stringify(['refill', 'cbond']))
  try {
    const home = render(<MemoryRouter><HomeHero /></MemoryRouter>).container
    const daily = render(<MemoryRouter><DailyDecision /></MemoryRouter>).container
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).endsWith('/research-registry.json'))).toBe(true), { timeout: 5_000 })
    expect(home.textContent + daily.textContent).not.toMatch(/目标 70%|17 万变为 14 万/)
    releaseRegistry(JSON.stringify({ ...registry, rows: registry.rows.filter(row => row.key !== 'L-007') }))
    await waitFor(() => {
      expect(home.textContent).toContain('缺少登记 L-007')
      expect(daily.textContent).toContain('暂停提供股票比例')
    }, { timeout: 5_000 })
    for (const page of [home, daily]) expect(page.textContent).not.toMatch(/目标 70%|已从 85% 改为 70%|17 万变为 14 万|看股票比例变没变|核对按月那份标普的新模拟配置/)
    expect(daily.textContent).toContain('前 5 笔买好了 2 笔。')
  } finally {
    localStorage.clear()
  }
})
