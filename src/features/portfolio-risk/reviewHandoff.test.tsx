// @vitest-environment jsdom
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import MyPlan from '../../pages/MyPlan'
import PortfolioRisk from '../../pages/PortfolioRisk'
import { largeRawDocument } from '../investment-plan/largePlan.fixture'
import { parsePlanDocument } from '../investment-plan/validation'
import { MAX_PLAN_V3_BYTES, PLAN_KEYS } from '../investment-plan/types'
import { resetPlanRepositoryForTests } from '../investment-plan/repository'
import { date, now, proposal, reviewPlan, reviewRecord } from '../investment-plan/reviewSimulation.fixture'
import { readPortfolio } from './sources'
import { handoffProblem, reviewContextProblem, startHandoff, takeHandoff, buildReviewSimulation } from './reviewHandoff'
import { summarizeRisk } from './summary'
import { simulate } from './rebalance'
import type { Catalog } from './types'

vi.mock('../../utils/dataJson', async original => ({
  ...await original<typeof import('../../utils/dataJson')>(),
  loadDataJson: vi.fn(async (file: string) => file === 'company-index.json'
    ? { asOf: date, items: [{ m: 'us', c: 'AAPL', n: 'Apple', s: '科技' }] }
    : { holdings: {} }),
}))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
})
afterEach(() => { cleanup(); localStorage.clear(); resetPlanRepositoryForTests(); vi.useRealTimers() })

function seed() {
  const doc = reviewPlan()
  localStorage.setItem(PLAN_KEYS.document, JSON.stringify(doc))
  return doc
}
const atRisk = '/invest/portfolio-risk?source=plan&view=simulate'
function CurrentAddress() {
  const { pathname, search, hash } = useLocation()
  return <output data-testid="address" data-action={useNavigationType()}>{pathname + search + hash}</output>
}
function mount(url: string) {
  return render(<StrictMode><MemoryRouter initialEntries={[url]}><CurrentAddress /><Routes>
    <Route path="/invest/portfolio-risk" element={<PortfolioRisk />} />
    <Route path="/invest/my-plan" element={<MyPlan />} />
  </Routes></MemoryRouter></StrictMode>)
}

it('只交接同一计划、同估值日和检查期；超时以及再次领取会拒收', () => {
  const doc = seed()
  const base = readPortfolio('plan', date).portfolio!
  const limits = { company: 75, sector: null }
  const edits = [{ symbol: 'AAPL', currency: 'USD' as const, target: '60' }]
  const catalog: Catalog = { funds: new Map(), sectorAsOf: date, security: () => ({ key: 'apple', symbol: 'AAPL', name: 'Apple', sector: '科技' }) }
  const built = buildReviewSimulation(base, edits, summarizeRisk(base, catalog), summarizeRisk(simulate(base, edits), catalog), limits, 'full', true)
  expect(built).toMatchObject({ ...proposal, disclosure: 'full', partialData: true, triggers: [{ ...proposal.triggers[0], name: 'Apple · AAPL' }] })
  expect(() => startHandoff(undefined, built, doc, date)).toThrow('同一本机计划')
  expect(() => startHandoff(base.planRef, built, null, date)).toThrow('先建立')
  expect(reviewContextProblem(base.planRef, date, doc, '2026-11-22')).toMatch(/超过七天/)
  const token = startHandoff(base.planRef, built, doc, date)
  expect(takeHandoff('wrong-ticket')).toBeNull()
  const received = takeHandoff(token)!
  expect(takeHandoff(token)).toBeNull()
  expect(handoffProblem(received, doc, date)).toBe('')
  expect(handoffProblem(received, { ...doc, id: 'another-plan' }, date)).toMatch(/同一本机计划/)
  expect(handoffProblem(received, { ...doc, localRevision: 2 }, date)).toMatch(/交接后计划被保存过.*本页保存检查日.*其他标签页修改.*回到组合风险页/)
  expect(handoffProblem(received, { ...doc, review: { ...doc.review!, completedDates: [date] } }, date)).toMatch(/没有到期/)
  expect(handoffProblem(received, doc, date, Date.now() + 30 * 60000)).toMatch(/已过期/)
  doc.research[0].mark.asOf = '2026-11-13'
  expect(handoffProblem(received, doc, date)).toMatch(/估值日不一致/)
})

it('从模拟器打开本期预览，确认估值日、方案和实际选择后才保存，可在复盘中查看', async () => {
  const original = seed()
  mount(atRisk)
  fireEvent.change(await screen.findByLabelText('USD:AAPL 目标占比'), { target: { value: '60' } })
  fireEvent.click(screen.getByRole('button', { name: '带到本次检查' }))
  expect(await screen.findByRole('heading', { name: '模拟方案预览' })).toBeTruthy()
  expect(screen.getByText(/100.00% → 60.00%/)).toBeTruthy()
  const save = () => fireEvent.click(screen.getByText('保存本次检查记录'))
  fireEvent.click(screen.getByLabelText('这些金额已按该日核对'))
  save()
  expect(screen.getByText(/请先确认带入模拟方案/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText('确认将此方案随本次实际选择保存'))
  save()
  expect(screen.getByText('请选择本次实际结果。')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('本次未调整'))
  fireEvent.change(screen.getByLabelText('本次核对估值日'), { target: { value: '2026-11-12' } })
  save()
  expect(screen.getByText('本次核对估值日与模拟方案不一致。')).toBeTruthy()
  const read = () => JSON.parse(localStorage.getItem(PLAN_KEYS.document)!)
  expect(read().history).toEqual([])
  fireEvent.change(screen.getByLabelText('本次核对估值日'), { target: { value: date } })
  save()
  await waitFor(() => expect(read().history).toHaveLength(1))
  expect(read().history[0]).toMatchObject({ outcome: 'no-action', simulation: { changes: proposal.changes, source: 'plan-research' } })
  expect(screen.getByTestId('address').textContent).toBe('/invest/my-plan?view=local')
  expect(read().review.completedDates).toEqual([date])
  expect(read().research).toEqual(original.research)
  fireEvent.click(screen.getByRole('button', { name: '复盘记录' }))
  expect(screen.getByText('当时的模拟方案')).toBeTruthy()
})

it('过期方案到达检查页会说明原因，不显示确认控件', async () => {
  const doc = seed()
  const token = startHandoff({ id: doc.id, revision: doc.localRevision }, proposal, doc, date, Date.now() - 31 * 60000)
  mount('/invest/my-plan?view=local&simulation=' + token)
  expect(await screen.findByText('模拟方案已过期，请重新模拟。')).toBeTruthy()
  expect(screen.queryByLabelText('确认将此方案随本次实际选择保存')).toBeNull()
})

it('示例不能交接，没有本机计划时提供建计划入口', async () => {
  mount('/invest/portfolio-risk?source=example&view=simulate')
  const carry = await screen.findByRole('button', { name: '带到本次检查' })
  expect((carry as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByRole('link', { name: '建立本机计划' }).getAttribute('href')).toBe('/invest/my-plan?view=local')
})

it('领取时替换地址并保留其他参数与锚点，移除后刷新不会提示票据失效', async () => {
  const doc = seed()
  const token = startHandoff({ id: doc.id, revision: doc.localRevision }, proposal, doc, date)
  const first = mount('/invest/my-plan?view=local&simulation=' + token + '&origin=risk#ip-review-title')
  await screen.findByRole('heading', { name: '模拟方案预览' })
  const address = screen.getByTestId('address')
  await waitFor(() => expect(address.textContent).toBe('/invest/my-plan?view=local&origin=risk#ip-review-title'))
  expect(address.getAttribute('data-action')).toBe('REPLACE')
  fireEvent.click(screen.getByText('移除本次带入的方案'))
  const refreshUrl = address.textContent!
  first.unmount()
  mount(refreshUrl)
  fireEvent.click(screen.getByRole('button', { name: '检查与定投' }))
  expect(screen.queryByText(/已取用或刷新失效/)).toBeNull()
  expect(screen.queryByRole('heading', { name: '模拟方案预览' })).toBeNull()
  expect(JSON.parse(localStorage.getItem(PLAN_KEYS.document)!).history).toEqual([])
})

it('接近上限时只提示容量问题，保留原计划及本次选择，移除模拟后可重试', async () => {
  const doc = reviewPlan()
  const full = parsePlanDocument(largeRawDocument(3, MAX_PLAN_V3_BYTES, 200))
  if (!full.ok) throw Error('无效的大计划测试夹具')
  // 填充历史，保留此次真实研究持仓。为普通检查预留空间，但不足以附加模拟方案。
  const old = reviewRecord(doc)
  doc.history = [...full.value.history, { ...old, id: 'prior', scheduledDate: null, scheduleId: null,
    snapshot: { ...old.snapshot, core: full.value.core, research: [] } }]
  doc.annualReviews = full.value.annualReviews
  const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length
  const projected = { ...doc, history: [...doc.history, reviewRecord(doc)] }
  const trim = bytes(projected) - (MAX_PLAN_V3_BYTES - 180)
  expect(trim).toBeGreaterThan(0)
  const review = doc.annualReviews[0]
  expect(trim).toBeLessThan(review.followedRules.length + review.changedNeeds.length)
  const firstTrim = Math.min(trim, review.followedRules.length)
  review.followedRules = review.followedRules.slice(firstTrim)
  review.changedNeeds = review.changedNeeds.slice(trim - firstTrim)

  const original = JSON.stringify(doc)
  localStorage.setItem(PLAN_KEYS.document, original)
  const ticket = startHandoff({ id: doc.id, revision: doc.localRevision }, proposal, doc, date)
  mount('/invest/my-plan?view=local&simulation=' + ticket)
  fireEvent.click(await screen.findByLabelText('确认将此方案随本次实际选择保存'))
  fireEvent.click(screen.getByLabelText('这些金额已按该日核对'))
  fireEvent.click(screen.getByLabelText('本次未调整'))
  fireEvent.click(screen.getByText('保存本次检查记录'))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/超过计划大小上限.*移除方案/))
  expect(screen.queryByText(/填写不符合要求|请核对计划是否有变更/)).toBeNull()
  expect(localStorage.getItem(PLAN_KEYS.document)).toBe(original)
  expect(screen.getByLabelText('确认将此方案随本次实际选择保存')).toBeTruthy()
  fireEvent.click(screen.getByText('移除本次带入的方案'))
  fireEvent.click(screen.getByText('保存本次检查记录'))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  const updated = JSON.parse(localStorage.getItem(PLAN_KEYS.document)!)
  expect(updated.history).toHaveLength(doc.history.length + 1)
  expect(updated.history.at(-1).outcome).toBe('no-action')
  expect(updated.history.at(-1).simulation).toBeUndefined()
  expect(updated.review.completedDates).toEqual([date])
})
