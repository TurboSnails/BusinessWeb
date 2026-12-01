// 「我的计划与持仓」首页布局：持仓优先，计划工具收在最下方。持仓数据全是虚构的。
import React from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetPlanRepositoryForTests } from '../features/investment-plan/repository'
import { createEmptyPlan, PLAN_KEYS, type PlanDocument, type ResearchPosition } from '../features/investment-plan/types'
import { DAY0 } from '../features/investment-plan/components/modelPortfolioTestData'
import MyPlan from './MyPlan'

vi.mock('../features/portfolio-rebalance/data', async () => (await import('../features/investment-plan/components/modelPortfolioTestData')).priceDataMock)
vi.mock('../utils/fx', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/fx')>()
  const { TEST_FX: fx } = await import('../features/investment-plan/components/modelPortfolioTestData')
  return { ...actual, loadFxTable: vi.fn(async () => ({ data: fx, meta: null, freshness: null })) }
})
vi.mock('../utils/dataJson', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/dataJson')>()
  return { ...actual, loadDataJson: vi.fn(async () => ({ items: [] })) }
})

const NOW = '2026-11-28T12:00:00.000Z'
const row = (id: string, label: string, code: string | null, shares: string, usd: string, tag: string): ResearchPosition => ({
  id,
  label,
  mark: { value: { currency: 'CNY', amount: (Number(usd) * 7.1).toFixed(2) }, asOf: DAY0, source: 'manual', verifiedAt: NOW },
  instrument: code ? { market: 'us', code } : null,
  candidateRef: null,
  riskTags: [tag],
  exposure: { currency: null, market: null, sector: null },
  holding: { currency: 'USD', amount: usd, cost: usd, shares, fx: { rate: '7.1', asOf: DAY0, source: 'cfets-ccpr' } },
})

function seed(over: Partial<PlanDocument> = {}): void {
  const doc: PlanDocument = {
    ...createEmptyPlan(NOW, 'plan-layout'),
    wizard: { nextStep: 4, completed: true, skippedSteps: [] },
    ...over,
  }
  localStorage.setItem(PLAN_KEYS.document, JSON.stringify(doc))
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/invest/my-plan']}>
      <MyPlan />
    </MemoryRouter>,
  )

/** 页面里各块的先后：h2 标题与「计划工具」折叠栏的 summary */
const outline = (): string[] =>
  [...document.querySelectorAll('main h2, main summary')]
    .filter(el => el.tagName === 'SUMMARY' || !el.closest('details'))
    .filter(el => el.tagName !== 'SUMMARY' || el.parentElement?.classList.contains('ip-tools'))
    .map(el => el.textContent?.trim() ?? '')

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
  localStorage.clear()
  resetPlanRepositoryForTests()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  resetPlanRepositoryForTests()
})

describe('MyPlan 首页布局（持仓优先）', () => {
  it('有持仓：收益对比 → 仓位分布 → 折叠的计划工具；编辑区折叠；没有教学模板', async () => {
    seed({ research: [row('a', 'MSFT 样例', 'MSFT', '10', '4000.00', '科技'), row('b', 'GLD 样例', 'GLD', '20', '5000.00', '防守')] })
    renderPage()
    expect(outline()).toEqual(['我的持仓与收益', '仓位分布与风险', '计划工具（可选）：预算、配置类别、检查日、复盘、备份'])

    const holdings = screen.getByRole('region', { name: '我的持仓与收益' })
    expect(await within(holdings).findByTestId('ip-track-summary')).toBeTruthy()
    const edit = within(holdings).getByText('添加 / 调整持仓').closest('details')!
    expect(edit.open).toBe(false)
    expect(within(edit).getByTestId('ip-research-import')).toBeTruthy()
    expect(within(edit).getAllByLabelText(/^市值（元）$/)).toHaveLength(2)

    const tools = document.querySelector('details.ip-tools') as HTMLDetailsElement
    expect(tools.open).toBe(false)
    for (const name of ['本期待办', '家庭资金与三预算', '配置类别与市值', '备份与恢复']) {
      expect(within(tools).getAllByText(name).length).toBeGreaterThan(0)
    }
    expect(document.body.textContent).not.toMatch(/教学模板/)
    await waitFor(() => expect(screen.getByTestId('ip-composition').textContent).not.toContain('正在载入'))
  })

  it('没有持仓：直接显示批量粘贴，不显示仓位分布和收益对比', () => {
    seed()
    renderPage()
    const holdings = screen.getByRole('region', { name: '我的持仓与收益' })
    const panel = within(holdings).getByTestId('ip-research-import')
    expect(panel.closest('details')).toBeNull()
    expect(screen.queryByRole('heading', { name: '仓位分布与风险' })).toBeNull()
    expect(screen.queryByText('添加 / 调整持仓')).toBeNull()
    expect(screen.queryByTestId('ip-track-summary')).toBeNull()
    expect(outline()).toEqual(['我的持仓与收益', '计划工具（可选）：预算、配置类别、检查日、复盘、备份'])
  })

  it('向导没走完：计划工具默认展开，能看到「继续向导」', () => {
    seed({ wizard: { nextStep: 2, completed: false, skippedSteps: [] } })
    renderPage()
    const tools = document.querySelector('details.ip-tools') as HTMLDetailsElement
    expect(tools.open).toBe(true)
    expect(within(tools).getByRole('button', { name: '继续向导' })).toBeTruthy()
  })
})
