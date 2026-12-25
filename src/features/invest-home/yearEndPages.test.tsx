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

function responses(stage: typeof stages[number], target: number) {
  const { close, frozen, now } = stage
  const tier = target === 70 ? 'neutral' : 'lean-offense'
  const generatedAt = new Date(now).toISOString()
  const strategy = read('combined-strategy')
  const macro = read('macro-posture')
  const daily = read('macro-posture-daily')
  const shadow = read('refill-shadow/l086')
  const record = shadow.readings.find((r: { m: string }) => r.m === '2026-11')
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
  shadow.readings = [record]
  if (janClose) {
    shadow.asOf = '2026-12-31'
    shadow.generatedAt = generatedAt
    shadow.readings.push({ ...record, m: '2026-12', next: { ...record.next, t: '2027-01',
      R2: { eq: target / 100, mf: 0.15, cash: target === 70 ? 0.15 : 0 } } })
  } else shadow.asOf = '2026-11-30'
  const valuation = { ...read('owner-valuation'), asOf: close, generatedAt }
  const files: Record<string, unknown> = { 'earnings-track': { schemaVersion: 1, asOf: close, events: [] }, 'owner-valuation': valuation, 'combined-strategy': strategy, 'macro-posture': macro,
    'macro-posture-daily': daily, 'refill-shadow/l086': shadow }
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
    })
    if (frozen) expect(strategy.querySelector('#cs-now')?.textContent).not.toMatch(/待确认|11 月底正式定档/)
    if (pending) expect(strategy.querySelector('[data-testid="cs-instruction"]')?.textContent).toContain('2026 年 12 月底')
    const rule = rules.querySelector('.rules-list li:first-child')!.textContent!
    expect(rule).toContain(pending ? '等结果' : official + '%')
    const allocation = rules.querySelector('[data-testid="ip-owner-plan-table"] tr:nth-child(2) td:last-child')!.textContent!
    expect(rules.querySelector('.rules-plan-mobile details:nth-child(2)')?.textContent).toContain(allocation)
    if (close.startsWith('2027-01')) expect(allocation).toMatch(new RegExp('这 40% 现在：' + (target === 70 ? 28 : 34) + '% 买标普 500.*2027 年 1 月配置'))
    else if (stage.now.startsWith('2027')) expect(allocation).toContain('2027 年 1 月配置还没公布')
    else expect(allocation).toMatch(/这 40% 现在：34% 买标普 500.*2026 年 12 月配置/)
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
  })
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

it('在金额表勾好按月份额，重开每日页就按当期记录给出换档金额', async () => {
  const stage = stages.at(-1)!
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(stage.now))
  vi.stubGlobal('fetch', responses(stage, 70))
  const rules = render(<MemoryRouter><MyRules /></MemoryRouter>)
  try {
    fireEvent.change(rules.getByLabelText('一共打算投'), { target: { value: '50' } })
    fireEvent.click(rules.getByLabelText('按月那份标普买好了'))
    rules.unmount()
    const daily = render(<MemoryRouter><DailyDecision /></MemoryRouter>)
    await waitFor(() => expect(daily.container.textContent).toContain('按月那份标普从 17 万调到 14 万：卖掉约 3 万标普基金，钱转到货币基金。'))
    expect(daily.container.textContent).toContain('前 5 笔买好了 1 笔。')
    expect(daily.container.textContent).not.toContain('还没开始买。')
  } finally {
    localStorage.clear()
  }
})
