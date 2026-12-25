// 「我的计划与持仓」首页布局：顶部永远是作者持仓（这里换成虚构组合），本机计划收在最下方。持仓数据全是虚构的。
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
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
const SPLIT = '钱分在哪、当天谁在拉动'
const TOOLS = '计划工具（可选）：预算、配置类别、检查日、复盘、备份'
const STRESS = '压力测试'
const SIZING = '仓位控制'
const OBJECTIVE = '对照目标'
const VALUATION = '估值与财报'
const BOOKS = '两本账'
const RISK_TITLES = ['集中度', STRESS, SIZING]
const BASIS_TITLES = [VALUATION, BOOKS, '半凯利测算']
const REVIEW_TITLES = [OBJECTIVE, '我的策略', '观察室']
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

/** 站内别处的链接与浏览器后退，用来验证锚点 */
function Nav() {
  const navigate = useNavigate()
  const location = useLocation()
  return <>
    <button onClick={() => navigate(-1)}>后退</button>
    {['#ip-sizing-title', '#ip-holdings-filter'].map(h => <button key={h} onClick={() => navigate(h)}>去 {h}</button>)}
    <output data-testid="hash">{location.hash}</output>
  </>
}
const renderPage = (hash = '') =>
  render(
    <MemoryRouter initialEntries={['/invest/my-plan' + hash]}>
      <MyPlan />
      <Nav />
    </MemoryRouter>,
  )
const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
const visitAll = () => { for (const name of ['风险检查', '持仓依据', '规则复盘', '收益与持仓']) openTab(name) }
const showTable = () => fireEvent.click(within(screen.getByRole('group', { name: '持仓显示方式', hidden: true })).getByText('完整表格'))
const panelTitles = (name: string) => [...document.getElementById(screen.getByRole('tab', { name }).getAttribute('aria-controls')!)!.querySelectorAll('h2')].map(h => h.textContent)

/** 页面里各块的先后：h2 标题与「计划工具」折叠栏的 summary */
const outline = (): string[] =>
  [...document.querySelectorAll('main h2, main summary')]
    .filter(el => el.tagName === 'SUMMARY' || !el.closest('details.ip-tools'))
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
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['收益与持仓', '风险检查', '持仓依据', '规则复盘'])
    visitAll()
    showTable()
    for (const id of ['ip-themes-title', 'ip-owner-stress-title', 'ip-sizing-title', 'ip-owner-valuation-title', 'ip-owner-books-title', 'ip-owner-objective-title', 'ip-owner-rules-title']) {
      expect(document.getElementById(id)).toBeTruthy()
    }
    expect(outline()).toEqual(['我的持仓与收益', SPLIT, '一个仓位，三只证券', ...RISK_TITLES, ...BASIS_TITLES, ...REVIEW_TITLES, TOOLS])
    // 2026-12-06 起不再对照 25% 回撤线：压力测试不标超线，改为按新目标评估（先给现组合结论，旧组合折叠可查）
    expect(within(screen.getByRole('region', { name: STRESS, hidden: true })).queryByTestId('ip-stress-line')).toBeNull()
    expect(screen.queryByText(/超过 25% 回撤线/)).toBeNull()
    const objective = within(screen.getByRole('region', { name: OBJECTIVE, hidden: true }))
    const verdict = objective.getByTestId('ip-objective-verdict')
    for (const v of [OWNER_RESCORE.real, OWNER_RESCORE.pureBeta]) expect(verdict.textContent).toContain(OBJ_STATUS_LABEL[v.status])
    const legacy = objective.getByTestId('ip-objective-legacy') as HTMLDetailsElement
    expect(legacy.open).toBe(false)
    expect(verdict.compareDocumentPosition(legacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(legacy).getByTestId('ip-objective-legacy-verdict').textContent).toContain('两种算法都不过线')
    expect(within(screen.getByRole('region', { name: SIZING, hidden: true })).getByTestId('ip-sizing-kpi-cap').textContent).toContain('不另设')
    const holdings = screen.getByRole('region', { name: '我的持仓与收益' })
    const kpis = screen.getByTestId('ip-kpis')
    expect(kpis).toBe(holdings)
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
  }, 15_000) // 一次打开四个标签，机器忙时超过默认 5 秒

  it('有本机计划：顶部仍是作者持仓，本机计划的研究持仓不在顶部显示；计划工具折叠', async () => {
    seed({ research: [row('a', 'ZZZ 本机样例', 'MSFT', '10', '4000.00', '本机主题')] })
    renderPage()
    visitAll()
    showTable()
    expect(outline()).toEqual(['我的持仓与收益', SPLIT, '一个仓位，三只证券', ...RISK_TITLES, ...BASIS_TITLES, ...REVIEW_TITLES, TOOLS])
    await waitFor(() => expect(bodyRows()).toHaveLength(4))
    expect(holdingsTable().textContent).not.toContain('ZZZ 本机样例')
    expect(screen.getByRole('table', { name: /^按主题/, hidden: true }).textContent).not.toContain('本机主题')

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
    showTable()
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

    const filter = screen.getByRole('group', { name: '按主题筛选持仓', hidden: true })
    fireEvent.click(within(filter).getByRole('button', { name: /^科技/, hidden: true }))
    expect(bodyRows()).toHaveLength(2)
    expect(holdingsTable().querySelector('tfoot')!.textContent).toContain('「科技」小计')
    fireEvent.click(within(filter).getByRole('button', { name: /^全部/, hidden: true }))
    expect(bodyRows()).toHaveLength(4)

    // 风险标签的主题表点主题名：切回持仓标签，持仓表跟着筛选并定位到结果
    openTab('风险检查')
    const themeTable = screen.getByRole('table', { name: /按主题/ })
    fireEvent.click(within(themeTable).getByRole('button', { name: '筛选持仓：只看「加密」' }))
    expect(screen.getByRole('tab', { name: '收益与持仓' }).getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement?.id).toBe('ip-holdings-filter')
    expect(document.getElementById('ip-holdings-filter')!.textContent).toContain('只看「加密」 1 条')
    expect(bodyRows()).toHaveLength(1)
    expect(bodyRows()[0].textContent).toContain('BTC')
    expect(within(filter).getByRole('button', { name: /^加密/, hidden: true }).getAttribute('aria-pressed')).toBe('true')
    // 表内主题按钮再点一次取消
    fireEvent.click(within(holdingsTable()).getByRole('button', { name: '只看「加密」' }))
    expect(bodyRows()).toHaveLength(4)

    // 「按主题」环形图的图例也能筛选
    await waitFor(() => expect(screen.getByTestId('ip-donut-theme')).toBeTruthy())
    openTab('风险检查')
    const legend = within(screen.getByTestId('ip-donut-theme')).getByRole('button', { name: /科技/ })
    fireEvent.click(legend)
    expect(legend.getAttribute('aria-pressed')).toBe('true')
    expect(bodyRows()).toHaveLength(2)
    fireEvent.click(within(filter).getByRole('button', { name: /^全部/, hidden: true }))
    expect(legend.getAttribute('aria-pressed')).toBe('false')

    // 主题按美元现价市值汇总，不应用主题限额
    expect(within(themeTable).getByTestId('ip-theme-加密').className).not.toContain('is-over')
    expect(themeTable.textContent).toContain('市值（美元）')
    expect(within(themeTable).queryByRole('textbox', { hidden: true })).toBeNull()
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
    openTab('风险检查')
    const region = screen.getByRole('region', { name: SIZING })
    expect(region.closest('details')).toBeNull()
    const stress = screen.getByRole('region', { name: STRESS })
    const tools = document.querySelector('details.ip-tools')!
    expect(stress.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(region.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 逐只表和林奇对照默认折叠，摘要和关键数字常显
    expect(within(region).getByTestId('ip-sizing-kpis')).toBeTruthy()
    // 只在本节这一层折叠里，点开就能看到
    expect(within(region).getByTestId('ip-sizing-summary').closest('details')!.parentElement).toBe(region)
    expect(region.querySelector('summary .hf-fold__note')!.textContent).toMatch(/载入|只里有/)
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

  it('标签：首次打开才挂载、之后保留；左右键切换；后退回到上一个标签', async () => {
    renderPage()
    expect(document.getElementById('ip-sizing-title')).toBeNull()
    const first = screen.getByRole('tab', { name: '收益与持仓' })
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    const risk = screen.getByRole('tab', { name: '风险检查' })
    expect(risk.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(risk)
    expect(first.tabIndex).toBe(-1)
    expect(panelTitles('风险检查')).toEqual(RISK_TITLES)
    fireEvent.click(document.getElementById('ip-sizing-title')!.closest('summary')!)
    fireEvent.keyDown(risk, { key: 'ArrowLeft' })
    expect(document.getElementById('ip-group-risk')!.hidden).toBe(true)
    fireEvent.click(screen.getByText('后退'))
    expect(risk.getAttribute('aria-selected')).toBe('true')
    expect(document.getElementById('ip-sizing-title')!.closest('details')!.open).toBe(true)
    fireEvent.click(screen.getByText('后退'))
    expect(first.getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(screen.getByTestId('ip-composition').textContent).not.toContain('正在载入'))
  })

  it.each([
    ['ip-holdings-title', '收益与持仓'], ['ip-holdings-filter', '收益与持仓'],
    ['ip-themes-title', '风险检查'], ['ip-owner-stress-title', '风险检查'], ['ip-sizing-title', '风险检查'], ['ip-group-risk', '风险检查'],
    ['ip-owner-valuation-title', '持仓依据'], ['ip-kelly', '持仓依据'], ['ip-owner-books-title', '持仓依据'], ['ip-group-basis', '持仓依据'],
    ['ip-owner-objective-title', '规则复盘'], ['ip-owner-rules-title', '规则复盘'], ['ip-watch', '规则复盘'], ['ip-group-review', '规则复盘'],
  ])('旧锚点 #%s 直接打开「%s」标签并展开所在小节', async (id, tab) => {
    renderPage('#' + id)
    expect(screen.getByRole('tab', { name: tab }).getAttribute('aria-selected')).toBe('true')
    const target = document.getElementById(id)!
    expect(target.closest('[hidden]')).toBeNull()
    const fold = target.closest('details')
    if (fold) expect(fold.open).toBe(true)
    if (id === 'ip-holdings-filter') expect(screen.getByRole('button', { name: '筛选与更多' }).getAttribute('aria-expanded')).toBe('true')
    if (tab === '风险检查') await waitFor(() => expect(screen.getByTestId('ip-composition').textContent).not.toContain('正在载入'))
  })

  it('同一锚点再点一次，收起的小节会重新展开', async () => {
    renderPage()
    fireEvent.click(screen.getByText('去 #ip-sizing-title'))
    const fold = document.getElementById('ip-sizing-title')!.closest('details')!
    expect(fold.open).toBe(true)
    fold.open = false
    fireEvent.click(screen.getByText('去 #ip-sizing-title'))
    expect(fold.open).toBe(true)
    await waitFor(() => expect(screen.getByTestId('ip-composition').textContent).not.toContain('正在载入'))
  })
})
