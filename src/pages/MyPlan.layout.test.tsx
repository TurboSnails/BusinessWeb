// 「我的计划与持仓」首页布局：顶部永远是作者持仓（这里换成虚构组合），本机计划收在最下方。持仓数据全是虚构的。
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetPlanRepositoryForTests } from '../features/investment-plan/repository'
import { createEmptyPlan, PLAN_KEYS, type PlanDocument, type ResearchPosition } from '../features/investment-plan/types'
import { DAY0 } from '../features/investment-plan/components/modelPortfolioTestData'
import { OWNER_RESCORE } from '../features/investment-plan/ownerRescore'
import { OBJ_STATUS_LABEL } from '../features/strategy-lab/data/objective-rescore'
import MyPlan from './MyPlan'

vi.mock('../features/investment-plan/ownerPortfolio', async () => (await import('../features/investment-plan/components/modelPortfolioTestData')).fakeOwnerModule())
vi.mock('../features/portfolio-rebalance/data', async () => (await import('../features/investment-plan/components/modelPortfolioTestData')).priceDataMock)
vi.mock('../utils/fx', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/fx')>()
  const { TEST_FX: fx } = await import('../features/investment-plan/components/modelPortfolioTestData')
  return { ...actual, loadFxTable: vi.fn(async () => ({ data: fx, meta: null, freshness: null })) }
})
vi.mock('../features/investment-plan/holdingResearch', () => ({
  loadHoldingResearch: vi.fn(async () => ({
    MSFT: { scenario: { market: 'us', price: 400, priceDate: '2026-11-27', bear: 300, base: 500 }, lynch: { t: '稳健型', g: 10, rg: 12, pe: 30 } },
    GOOGL: { scenario: null, lynch: { t: '快速增长型', g: 20, rg: 15, pe: 25 } },
    BTC: { scenario: null, lynch: null },
  })),
}))
vi.mock('../utils/dataJson', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/dataJson')>()
  return { ...actual, loadDataJson: vi.fn(async () => ({ items: [] })) }
})

const NOW = '2026-11-28T12:00:00.000Z'
const TOOLS = '计划工具（可选）：预算、配置类别、检查日、复盘、备份'
const STRESS = '如果历史重演：这些持仓放回过去的危机'
const SIZING = '仓位控制建议'
const OBJECTIVE = '对照目标：现在的组合过线吗'
const VALUATION = '估值与财报：每只的市盈率、组合对比标普 500'
const BOOKS = '两本账：长线与波段'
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

const holdingsTable = () => screen.getByTestId('ip-holdings-table')
const bodyRows = () => within(holdingsTable()).getAllByRole('row').filter(r => r.closest('tbody'))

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

describe('MyPlan 首页布局（作者持仓在上）', () => {
  it('没有本机计划：照样显示作者持仓、关键数字和仓位分布；新建计划在页尾折叠栏里；没有「添加 / 调整持仓」', async () => {
    renderPage()
    const jumps = within(screen.getByRole('navigation', { name: '组合复盘目录' })).getAllByRole('link')
    // 分组目录：第一行四组，第二行只列当前组的小节（jsdom 无布局，落在最后一组）
    const groups = jumps.filter(j => j.classList.contains('invest-outline__group'))
    expect(groups.map(j => j.textContent)).toEqual(['收益与持仓', '风险检查', '持仓依据', '规则复盘'])
    for (const jump of jumps) expect(document.getElementById(jump.getAttribute('href')!.slice(1))).toBeTruthy()
    for (const id of ['ip-themes-title', 'ip-owner-stress-title', 'ip-sizing-title', 'ip-owner-valuation-title', 'ip-owner-books-title', 'ip-owner-objective-title', 'ip-owner-rules-title']) {
      expect(document.getElementById(id)).toBeTruthy()
    }
    expect(outline()).toEqual(['我的持仓与收益', '仓位分布与风险', STRESS, SIZING, VALUATION, BOOKS, OBJECTIVE, '我的策略', TOOLS])
    // 2026-12-06 起不再对照 25% 回撤线：压力测试不标超线，改为按新目标评估（先给现组合结论，旧组合折叠可查）
    expect(within(screen.getByRole('region', { name: STRESS })).queryByTestId('ip-stress-line')).toBeNull()
    expect(screen.queryByText(/超过 25% 回撤线/)).toBeNull()
    const objective = within(screen.getByRole('region', { name: OBJECTIVE }))
    const verdict = objective.getByTestId('ip-objective-verdict')
    for (const v of [OWNER_RESCORE.real, OWNER_RESCORE.pureBeta]) expect(verdict.textContent).toContain(OBJ_STATUS_LABEL[v.status])
    const legacy = objective.getByTestId('ip-objective-legacy') as HTMLDetailsElement
    expect(legacy.open).toBe(false)
    expect(verdict.compareDocumentPosition(legacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(legacy).getByTestId('ip-objective-legacy-verdict').textContent).toContain('两种算法都不过线')
    expect(within(screen.getByRole('region', { name: SIZING })).getByTestId('ip-sizing-kpi-cap').textContent).toContain('不另设')
    const holdings = screen.getByRole('region', { name: '我的持仓与收益' })
    const kpis = within(holdings).getByTestId('ip-kpis')
    // 起点 1000 + 4000 + 3400 + 9000 = 17400；截至 1000 + 4123.5 + 3610 + 9512.34 = 18245.84
    await waitFor(() => expect(kpis.textContent).toContain('$18,246'))
    for (const label of ['当前市值', '累计收益', '对比 QQQ', '对比 SPY', '现金占比', '持仓数']) expect(kpis.textContent).toContain(label)
    expect(kpis.textContent).toContain('+$846')
    expect(kpis.textContent).toContain('3 只')
    expect(bodyRows()).toHaveLength(4)
    expect(screen.queryByText('添加 / 调整持仓')).toBeNull()
    expect(screen.queryByTestId('ip-research-import')).toBeNull()

    const tools = document.querySelector('details.ip-tools') as HTMLDetailsElement
    expect(tools.open).toBe(false)
    expect(within(tools).getByRole('button', { name: '新建我的计划' })).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('ip-composition').textContent).not.toContain('正在载入'))
  })

  it('有本机计划：顶部仍是作者持仓，本机计划的研究持仓不在顶部显示；计划工具折叠', async () => {
    seed({ research: [row('a', 'ZZZ 本机样例', 'MSFT', '10', '4000.00', '本机主题')] })
    renderPage()
    expect(outline()).toEqual(['我的持仓与收益', '仓位分布与风险', STRESS, SIZING, VALUATION, BOOKS, OBJECTIVE, '我的策略', TOOLS])
    await waitFor(() => expect(bodyRows()).toHaveLength(4))
    expect(holdingsTable().textContent).not.toContain('ZZZ 本机样例')
    expect(screen.getByRole('table', { name: /^按主题/ }).textContent).not.toContain('本机主题')

    const tools = document.querySelector('details.ip-tools') as HTMLDetailsElement
    expect(tools.open).toBe(false)
    for (const name of ['本期待办', '家庭资金与三预算', '配置类别与市值', '备份与恢复']) {
      expect(within(tools).getAllByText(name).length).toBeGreaterThan(0)
    }
    expect(document.body.textContent).not.toMatch(/教学模板/)
    await waitFor(() => expect(screen.getByTestId('ip-composition').textContent).not.toContain('正在载入'))
  })

  it('持仓表点表头排序；主题筛选（筛选栏、主题表、表内主题）可用「全部」复位；分类只汇总展示', async () => {
    renderPage()
    await waitFor(() => expect(screen.getByTestId('ip-kpis').textContent).toContain('$18,246'))
    const firstCode = () => bodyRows()[0].querySelector('th')!.textContent
    // 默认按市值从大到小，现金固定在最后
    expect(firstCode()).toContain('BTC')
    expect(bodyRows()[3].textContent).toContain('现金')
    const valueHead = within(holdingsTable()).getByRole('button', { name: /^市值/ }).closest('th')!
    expect(valueHead.getAttribute('aria-sort')).toBe('descending')
    fireEvent.click(within(holdingsTable()).getByRole('button', { name: /^市值/ }))
    expect(valueHead.getAttribute('aria-sort')).toBe('ascending')
    expect(firstCode()).toContain('GOOGL')
    fireEvent.click(within(holdingsTable()).getByRole('button', { name: /^收益/ }))
    expect(firstCode()).toContain('GOOGL') // 6.18% 最高

    const filter = screen.getByRole('group', { name: '按主题筛选持仓' })
    fireEvent.click(within(filter).getByRole('button', { name: /^科技/ }))
    expect(bodyRows()).toHaveLength(2)
    expect(holdingsTable().querySelector('tfoot')!.textContent).toContain('「科技」小计')
    fireEvent.click(within(filter).getByRole('button', { name: /^全部/ }))
    expect(bodyRows()).toHaveLength(4)

    // 下面主题表点主题名，上面的持仓表跟着筛选
    const themeTable = screen.getByRole('table', { name: /按主题/ })
    fireEvent.click(within(themeTable).getByRole('button', { name: '筛选持仓：只看「加密」' }))
    expect(bodyRows()).toHaveLength(1)
    expect(bodyRows()[0].textContent).toContain('BTC')
    expect(within(filter).getByRole('button', { name: /^加密/ }).getAttribute('aria-pressed')).toBe('true')
    // 表内主题按钮再点一次取消
    fireEvent.click(within(holdingsTable()).getByRole('button', { name: '只看「加密」' }))
    expect(bodyRows()).toHaveLength(4)

    // 「按主题」环形图的图例也能筛选
    await waitFor(() => expect(screen.getByTestId('ip-donut-theme')).toBeTruthy())
    const legend = within(screen.getByTestId('ip-donut-theme')).getByRole('button', { name: /科技/ })
    fireEvent.click(legend)
    expect(legend.getAttribute('aria-pressed')).toBe('true')
    expect(bodyRows()).toHaveLength(2)
    fireEvent.click(within(filter).getByRole('button', { name: /^全部/ }))
    expect(legend.getAttribute('aria-pressed')).toBe('false')

    // 主题按美元现价市值汇总，不应用主题限额
    expect(within(themeTable).getByTestId('ip-theme-加密').className).not.toContain('is-over')
    expect(themeTable.textContent).toContain('市值（美元）')
    expect(within(themeTable).queryByRole('textbox')).toBeNull()
    expect(themeTable.textContent).not.toContain('上限')
    expect(document.body.textContent).not.toMatch(/主题分摊|主题上限|超过建议上限/)
  })

  it('向导没走完：计划工具照样默认折叠，标题提示向导未走完，展开后能点「继续向导」', () => {
    seed({ wizard: { nextStep: 2, completed: false, skippedSteps: [] } })
    renderPage()
    const tools = document.querySelector('details.ip-tools') as HTMLDetailsElement
    expect(tools.open).toBe(false)
    expect(tools.querySelector('summary')!.textContent).toContain('向导未走完')
    fireEvent.click(tools.querySelector('summary')!)
    expect(tools.open).toBe(true)
    fireEvent.click(within(tools).getByRole('button', { name: '继续向导' }))
    expect(document.querySelector('section.ip-wizard')).toBeTruthy()
  })

  it('仓位控制建议在作者持仓区、压力测试之后、计划工具之前，带来源标注', async () => {
    renderPage()
    const region = screen.getByRole('region', { name: SIZING })
    expect(region.closest('details')).toBeNull()
    const stress = screen.getByRole('region', { name: STRESS })
    const tools = document.querySelector('details.ip-tools')!
    expect(stress.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(region.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 逐只表和林奇对照默认折叠，摘要和关键数字常显
    expect(within(region).getByTestId('ip-sizing-kpis')).toBeTruthy()
    expect(within(region).getByTestId('ip-sizing-summary').closest('details')).toBeNull()
    expect(within(region).getByTestId('ip-sizing-kelly').hasAttribute('open')).toBe(false)
    expect(within(region).getByTestId('ip-sizing-lynch').hasAttribute('open')).toBe(false)
    expect(within(region).getByTestId('ip-sizing-kelly').querySelector('summary')!.textContent).toContain('半凯利')
    expect(region.textContent).toContain('你的主观判断，不是统计结果')
    expect(region.textContent).toContain('他管理基金时的配置习惯，不是给个人的配方')
    expect(region.textContent).toContain('Thorp 2006')
    expect(region.textContent).toContain('BTS p.306')
    // MSFT：b = (500 − 400) ÷ (400 − 300) = 1，胜率 50% → 全凯利 0
    const table = within(region).getByTestId('ip-sizing-table')
    await waitFor(() => expect(within(table).getByRole('row', { name: /MSFT/ }).textContent).toContain('1.00'))
    expect(within(table).getByRole('row', { name: /GOOGL/ }).textContent).toContain('没有可用情景')
  })
})
