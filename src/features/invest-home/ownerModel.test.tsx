// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ownerMarks } from '../investment-plan/ownerMarks'
import { THESIS_CHECKS_AS_OF } from '../investment-plan/thesisChecks'
import { monthDay } from '../../utils/monthDay'
import { OWNER_ENTRY, OWNER_LINES, ownerPlanDocument } from '../investment-plan/ownerPortfolio'
import { ModelTrackingView } from '../investment-plan/components/ModelTrackingView'
import { OwnerSeats } from '../investment-plan/components/OwnerSeats'
import type { OwnerValuationFile } from '../investment-plan/ownerValuation'
import { serializeBackup, STORAGE_KEY } from '../return-attribution/storage'
import { emptyLedger } from '../return-attribution/types'
import type { EarningsTrackFile } from '../research-hub/earningsTrack'
import { DailyTasks, dailyVerdict } from './DailyTasks'
import { HomeToday } from './HomeToday'
import { OwnerDaily } from './OwnerDaily'
import { overCap, ownerBook, ownerCalendar, holdOffTask, ownerTasks, premiumTask, recentReports, swingExitTasks } from './ownerModel'

afterEach(() => { cleanup(); localStorage.clear() })

const day = OWNER_ENTRY.asOf.slice(0, 10)
const at = (n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)
const now = new Date(at(1) + 'T20:00:00Z')
const first = OWNER_LINES.find(l => l.target === 15)!
const entry: Record<string, number> = OWNER_ENTRY.prices
const prices = { ...entry, [first.code]: entry[first.code] * 1.3 }
const marks = ownerMarks(OWNER_ENTRY, {}, { asOf: at(1) + ' 15:00:00', prices, previousClose: OWNER_ENTRY.prices })
const missing = ownerMarks(OWNER_ENTRY, {}, null)
const none = { status: 'ready' as const, soon: [], next: null, unknown: [] }

describe('作者模拟组合', () => {
  it('盈亏、偏离、超上限按仓位汇总，偏离与「我的持仓」逐仓一致', () => {
    const book = ownerBook(marks, now)
    expect(book.status).toBe('ready')
    expect(book.daily!.amount).toBeGreaterThan(0)
    expect(book.cumulative!.amount).toBeCloseTo(book.daily!.amount, 2)
    expect(book.over.map(s => s.codes)).toEqual([[first.code]])
    expect(book.seats[0].codes).toEqual([first.code])
    render(<MemoryRouter><ModelTrackingView doc={ownerPlanDocument()} marks={marks}>
      {rows => <OwnerSeats marks={marks} holdings={rows} linkFor={() => null} />}
    </ModelTrackingView></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /再看 \d+ 个仓位/ }))
    for (const seat of book.seats) {
      const card = document.querySelector(`[data-seat="${seat.label}"]`)!
      expect(card.querySelector('[data-direction]')!.textContent).toContain(Math.abs(seat.drift).toFixed(2))
    }
  })

  it.each([
    [15.04, 0, undefined], [15.05, 0, undefined], [15.06, 1, 'info'], [16.49, 1, 'info'], [16.5, 1, 'watch'],
  ] as const)('第一档仓位 %s%%：列出 %s 个超上限，提示级别 %s', (actual, listed, tone) => {
    const seats = [{ label: '甲', codes: ['AAA'], target: 15, actual, drift: Number((actual - 15).toFixed(2)) }]
    const over = overCap(seats)
    expect(over).toHaveLength(listed)
    const tasks = ownerTasks({ book: { ...ownerBook(marks, now), seats, over }, calendar: none, reports: [], monthEnd: null })
    expect(tasks.map(t => t.tone)).toEqual(tone ? [tone] : [])
    expect(dailyVerdict(tasks, { checking: false, nextReview: null }).tone).toBe(tone === 'watch' ? 'watch' : 'ok')
    if (tone === 'info') {
      expect(tasks[0].title).toContain('略高于 15% 上限')
      expect(tasks[0].note).toContain(`${actual.toFixed(2)}%（AAA），属价格波动，加仓前先核对`)
    }
  })

  it('先不加仓的持仓合成一条，说法相同的并在一起；芯片和云合计超线另列，都不算今天要处理', () => {
    const task = holdOffTask()!
    expect(task).toMatchObject({ title: '先不加仓 · 6 只持仓', tone: 'info' })
    expect(task.note).toBe('谷歌：2 月 3 日看财报。\n其余 5 只等各自下次财报，今天不用卖。')
    const basis = task.details!.join('')
    expect(basis).toMatch(/^谷歌[^。]*：花完投资后剩下的现金连续两个季度是负数。2 月 3 日的财报还是这样，就先减一半。/)
    expect(basis).toMatch(/。其余 5 只都没碰到认错条件，等下次财报对过再加，最早台积电 1 月 14 日。/)
    expect(basis).toContain(monthDay(THESIS_CHECKS_AS_OF) + '核对财报时，都不用卖。')
    expect(basis).toContain('公司突然出大事，先别加仓，看公告再说。')
    expect(basis).toContain('最多占全部资产的 5%')
    expect(task.note).not.toContain('白银')
    const book = ownerBook(marks, now)
    const titles = ownerTasks({ book, calendar: none, reports: [], monthEnd: null, holdOff: task })
    expect(titles.find(t => t.title.startsWith('AI 芯片和 AI 云合计'))).toMatchObject({ tone: 'info' })
    expect(titles).toContain(task)
  })

  it('白银到价或到期才提醒：只认收盘价，盘中跌破不算，补齐数据前不判断价格', () => {
    const at15 = (price: number, time: string) => ownerMarks(OWNER_ENTRY, {}, {
      asOf: `${at(1)} ${time}`, prices: { ...entry, SLV: price }, previousClose: OWNER_ENTRY.prices,
    })
    expect(swingExitTasks(at15(32.64, '16:00:00'), at(1))).toEqual([])
    expect(swingExitTasks(at15(32.63, '15:00:00'), at(1))).toEqual([])
    const [broken] = swingExitTasks(at15(32.63, '16:00:01'), at(1))
    expect(broken).toMatchObject({ title: '模拟组合 · 白银跌到退出价，该卖了', tone: 'watch' })
    expect(broken.note).toBe(`${at(1)} 收盘 32.63 美元，低于定好的 32.64 美元。`)
    expect(swingExitTasks(missing, '2027-02-08')).toEqual([])
    expect(swingExitTasks(missing, '2027-02-09')).toMatchObject([{ title: '模拟组合 · 白银还有 7 天到期', tone: 'info' }])
    expect(swingExitTasks(undefined, '2027-02-16')).toMatchObject([{ title: '模拟组合 · 白银到期，该卖了', tone: 'watch' }])
    expect(ownerTasks({ book: ownerBook(marks, now), calendar: none, reports: [], monthEnd: null, exits: [broken] })[0]).toBe(broken)
  })

  it('标普基金溢价降到 3% 以内才提醒买；还贵、读不到或读数太旧都不提醒', () => {
    const fund = (premium: number) => [{ code: '161125', name: '易方达标普 500 LOF', kind: 'lof' as const, date: at(1), premium }]
    const task = premiumTask(fund(0.029), new Date(at(2) + 'T20:00:00+08:00'))!
    expect(task).toMatchObject({ title: '标普 500 基金不贵了，可以按方案买', tone: 'watch' })
    expect(task.note).toContain('比净值贵 2.9%')
    expect(premiumTask(fund(0.031), new Date(at(2) + 'T20:00:00+08:00'))).toBeNull()
    expect(premiumTask([], new Date(at(2)))).toBeNull()
    expect(premiumTask(fund(0.01), new Date(at(9)))).toMatchObject({ title: '这个价旧了，等更新。' })
    expect(ownerTasks({ book: ownerBook(marks, now), calendar: none, reports: [], monthEnd: null, premium: task })[0]).toBe(task)
  })

  it('行情缺失或过期不判断偏离，结论写资料不全', () => {
    expect(ownerBook(missing, now)).toMatchObject({ status: 'missing', daily: null, seats: [], over: [] })
    const old = ownerBook(marks, new Date(at(12) + 'T20:00:00Z'))
    expect(old.status).toBe('stale')
    for (const book of [ownerBook(missing, now), old]) {
      const tasks = ownerTasks({ book, calendar: none, reports: [], monthEnd: null })
      expect(tasks.map(t => t.tone)).toEqual(['unknown'])
      expect(dailyVerdict(tasks, { checking: false, nextReview: null }).text).toContain('1 项资料不全')
    }
    render(<MemoryRouter><OwnerDaily book={ownerBook(missing, now)} calendar={{ status: 'missing' }} reports={[]} plan={null} /></MemoryRouter>)
    expect(screen.getAllByText('行情暂缺，暂不判断。')).toHaveLength(2)
    expect(document.body.textContent).toContain('财报日历缺失或过期')
  })

  it('月底读数缺失列为待补充并写原因；正式档位缺失时不重复；月初不提示；待办写明截至日期', () => {
    const base = { book: { ...ownerBook(marks, now), seats: [], over: [] }, calendar: none, reports: [] }
    const unknown = { status: 'unknown' as const, reason: '本月均线读数停在 2026-12-21' }
    const tasks = ownerTasks({ ...base, monthEnd: unknown })
    expect(tasks).toMatchObject([{ tone: 'unknown', note: '本月均线读数停在 2026-12-21，暂不判断月底是否换档。' }])
    expect(dailyVerdict(tasks, { checking: false, nextReview: null }).text).not.toContain('今天没有需要处理的事')
    expect(ownerTasks({ ...base, monthEnd: unknown, noPlan: true }).map(t => t.title)).toEqual(['美股正式档位待核对'])
    expect(ownerTasks({ ...base, monthEnd: { status: 'pending' } })).toEqual([])
    const change = { status: 'change' as const, direction: 'down' as const, from: 'lean-offense' as const, to: 'neutral' as const, asOf: '2026-12-21', remaining: 7, condition: '条件。' }
    expect(ownerTasks({ ...base, monthEnd: change })[0].note).toMatch(/^截至 2026-12-21 收盘：条件。/)
    expect(ownerTasks({ ...base, monthEnd: { status: 'steady', asOf: '2026-12-21', remaining: 7, offset: '说明。' } })).toMatchObject([{ tone: 'info' }])
  })

  it('正式换档后提示几天，没换档或过了期限不提示；还没买入时只作关注', () => {
    const base = { book: { ...ownerBook(marks, now), seats: [], over: [] }, calendar: none, reports: [], monthEnd: null }
    const plan = { guidance: null, tier: '中性' as const, share: 70, target: 70, previous: 85, date: '2026-12-31', unchanged: false, review: '2027-01-29' }
    const [task] = ownerTasks({ ...base, plan, day: '2027-01-04' })
    expect(task).toMatchObject({ title: '计划里的股票比例已从 85% 改为 70%', tone: 'info' })
    expect(task.note).toContain('按月那份标普还没买，没有东西要卖')
    const input = { ...base, plan, day: '2027-01-04', capital: 1_000_000, shares: { previous: 0.85, current: 0.7 } }
    expect(ownerTasks({ ...input, bought: ['cash', 'hold'] })[0].note).toContain('没有东西要卖')
    expect(ownerTasks({ ...input, bought: ['refill'] })[0].note).toContain('从 34 万调到 28 万')
    expect(ownerTasks({ ...input, bought: ['cash', 'hold', 'refill', 'broad', 'cbond', 'lowvol'] })[0].note).toContain('从 34 万调到 28 万')
    expect(ownerTasks({ ...input, bought: ['refill'], shares: { previous: 0.85, current: 1 } })[0].note).toContain('从 34 万调到 40 万')
    expect(ownerTasks({ ...input, bought: ['refill'], shares: null })[0].note).toContain('按新比例调。')
    expect(ownerTasks({ ...base, plan, day: '2027-01-15' })).toEqual([])
    expect(ownerTasks({ ...base, plan: { ...plan, unchanged: true }, day: '2027-01-04' })).toEqual([])
  })

  it('财报日历：14 天内（含当天）列出，未公布单列，过期不当成没有', () => {
    const [a, b, c] = OWNER_LINES.filter(l => !l.kind)
    const file = { schemaVersion: 1, generatedAt: '', asOf: day, spx: null, items: {
      [a.code]: { status: 'ok', nextEarnings: at(14), nextEarningsEstimate: true },
      [b.code]: { status: 'ok', nextEarnings: day, nextEarningsEstimate: false },
      [c.code]: { status: 'ok', nextEarnings: at(15) },
    } } as OwnerValuationFile
    const out = ownerCalendar(file, day)
    if (out.status !== 'ready') throw new Error('expected ready')
    expect(out.soon.map(r => r.code)).toEqual([b.code, a.code])
    expect(out.unknown).not.toContain(c.code)
    expect(out.unknown).toHaveLength(OWNER_LINES.filter(l => !l.kind).length - 3)
    expect(ownerCalendar(file, at(9)).status).toBe('missing')
    expect(ownerCalendar(undefined, day).status).toBe('loading')
  })

  it('最近披露的持仓列为待核对，一周后只作提示', () => {
    const file: EarningsTrackFile = { schemaVersion: 1, asOf: at(20), events: [{
      market: 'us', code: first.code, name: first.name, date: day, period: null, periodEnd: null, forecasts: [],
      result: { asOf: at(1), epsActual: 1, revenueActual: null, currency: 'USD', source: 'x', revenuePeriodEnd: null },
    }] }
    const tone = (n: number) => ownerTasks({ book: ownerBook(marks, now), calendar: none, reports: recentReports(file, at(n)), monthEnd: null })
      .find(t => t.title.startsWith('财报后核对'))?.tone
    expect([tone(3), tone(10), tone(16)]).toEqual(['watch', 'info', undefined])
  })
})

describe('本机账本是可选入口', () => {
  it('没有账本：不列待办、不说资料不全，只留一行入口', () => {
    render(<MemoryRouter><DailyTasks owner={{ tasks: [], checking: false, nextReview: '2026-12-31' }} /></MemoryRouter>)
    expect(document.body.textContent).not.toContain('还没有收益账本')
    expect(screen.getByRole('status').textContent).toBe('今天没有需要处理的事，不用盯盘。下次计划检查日 2026-12-31。')
    expect(screen.getByRole('link', { name: '建一本收益账本' }).getAttribute('href')).toBe('/invest/returns')
  })
  it('网站首页的资料没读完时只说正在核对，不说今天无事', () => {
    render(<MemoryRouter><HomeToday /></MemoryRouter>)
    expect(screen.getByRole('status').textContent).toBe('正在核对今天的事项…')
    expect(screen.queryByText(/没有需要处理|不用操作/)).toBeNull()
  })
  it('账本损坏仍提示检查；有账本时保留估值提醒，不出现可选入口', () => {
    const owner = { tasks: [], checking: false, nextReview: null }
    localStorage.setItem(STORAGE_KEY, 'bad')
    render(<MemoryRouter><DailyTasks owner={owner} /></MemoryRouter>)
    expect(screen.getByText(/本机账本无法读取/)).toBeTruthy()
    cleanup()
    const date = '2025-01-10'
    const book = emptyLedger(date)
    book.entries = [{ date, kind: 'opening', symbol: '600000', id: 'one', currency: 'CNY', shares: '1', rate: '1', amount: '100.00', fee: '0.00', tax: '0.00' }]
    book.marks = [{ currency: 'CNY', symbol: '600000', shares: '1', amount: '100.00' }]
    localStorage.setItem(STORAGE_KEY, serializeBackup(book))
    render(<MemoryRouter><DailyTasks owner={owner} /></MemoryRouter>)
    expect(screen.getByText('收益账本估值待更新')).toBeTruthy()
    expect(screen.queryByRole('link', { name: '建一本收益账本' })).toBeNull()
  })
})

it('刚换的正式比例写进首页重点，避免被「没有需要处理的事」盖住', async () => {
  const { dailyHero } = await import('./dailyHero')
  const plan = { guidance: null, tier: '中性' as const, share: 70, target: 70, previous: 85, date: '2026-12-31', unchanged: false, review: '2027-01-29' }
  const monthEnd = { status: 'pending' as const }
  const tasks = ownerTasks({ book: { ...ownerBook(marks, now), seats: [], over: [] }, calendar: none, reports: [], monthEnd, plan, day: '2027-01-04' })
  const hero = dailyHero({ tasks, checking: false, nextReview: plan.review, rules: { loading: false, plan, cap: 100, monthEnd, signals: [] } })
  expect(hero.title).toContain('已从 85% 改为 70%')
})
