import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CombinedStrategyState } from '../features/combined-strategy/load'
import type { CompositeState } from '../features/macro-posture/composite/types'
import type { MarketState } from '../features/market-radar/market/market'
import type { RadarSummaryState } from '../features/market-radar/load'
import { combinedStrategyFixture, combinedStrategyNoCellFixture } from '../features/combined-strategy/fixture'
import type { CombinedStrategyFile } from '../features/combined-strategy/types'
import realStrategy from '../../public/data/combined-strategy.json'
import { compositeFixture } from '../features/macro-posture/composite/fixture'
import { marketReferenceFixture } from '../features/market-radar/market/market.fixture'
import { radarFixture } from '../features/market-radar/fixture'
import { ownerVerdict } from '../features/combined-strategy/NowPanel'
import { OWNER_RESCORE } from '../features/investment-plan/ownerRescore'
import CombinedStrategy, { COMBINED_STRATEGY_FOOTER, COMBINED_STRATEGY_LEAD } from './CombinedStrategy'

vi.mock('../features/combined-strategy/load', () => ({
  useCombinedStrategy: vi.fn(),
  resetCombinedStrategyCache: vi.fn(),
  COMBINED_STRATEGY_URL: '/data/combined-strategy.json',
}))

vi.mock('../features/macro-posture/composite/load', () => ({
  useCompositePosture: vi.fn(),
  tierDef: vi.fn((file: { tiers: { id: string; equityShare: number }[] }, id: string) => (
    file.tiers.find(t => t.id === id)
  )),
  resetCompositeCache: vi.fn(),
  COMPOSITE_URL: '/data/macro-posture.json',
}))

vi.mock('../features/market-radar/market/market', () => ({
  useMarket: vi.fn(),
}))

vi.mock('../features/market-radar/load', () => ({
  useMarketRadarSummary: vi.fn(),
  resetRadarCache: vi.fn(),
  RADAR_URL: '/data/market-radar.json',
  RADAR_SUMMARY_URL: '/data/market-radar-summary.json',
}))

import { useCombinedStrategy } from '../features/combined-strategy/load'
import { useCompositePosture } from '../features/macro-posture/composite/load'
import { useMarket } from '../features/market-radar/market/market'
import { useMarketRadarSummary } from '../features/market-radar/load'

/** 带回撤口径表（#cs-caliber）的读数 */
const withCaliber = (): CombinedStrategyState => ({
  status: 'ready',
  data: { ...combinedStrategyFixture(), caliber: (realStrategy as unknown as CombinedStrategyFile).caliber },
})

const mockedStrategy = vi.mocked(useCombinedStrategy)
const mockedComposite = vi.mocked(useCompositePosture)
const mockedMarket = vi.mocked(useMarket)
const mockedRadar = vi.mocked(useMarketRadarSummary)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
})

function renderPage(
  strategy: CombinedStrategyState = { status: 'ready', data: combinedStrategyFixture() },
  composite: CompositeState = { status: 'ready', data: compositeFixture() },
  market: MarketState = { status: 'ready', data: marketReferenceFixture() },
  radar: RadarSummaryState = { status: 'ready', data: radarFixture() },
  entry = '/invest/strategy',
) {
  mockedStrategy.mockReturnValue({ ...strategy, retry: vi.fn() } as ReturnType<typeof useCombinedStrategy>)
  mockedComposite.mockReturnValue(composite)
  mockedMarket.mockReturnValue(market)
  mockedRadar.mockReturnValue({ ...(radar), retry: vi.fn() })
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <CombinedStrategy />
    </MemoryRouter>,
  )
}

describe('CombinedStrategy 页面', () => {
  it('月末盘中生成的档位不会出现在当前执行说明里', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T15:55:00-05:00'))
    const data = combinedStrategyFixture({ generatedAt: '2026-12-31T20:45:00Z' })
    data.current.official = { month: '2026-12', tier: 'lean-offense', previousTier: 'neutral' }
    renderPage({ status: 'ready', data })
    const instruction = screen.getByTestId('cs-instruction').textContent
    expect(instruction).toContain('等待2026 年 12 月底正式定档')
    expect(instruction).not.toContain('85%')
  })

  it('页头与免责声明', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('综合策略')
    expect(screen.getByTestId('cs-head-lead').textContent).toBe(COMBINED_STRATEGY_LEAD)
    expect(document.body.textContent).toContain(COMBINED_STRATEGY_FOOTER)
  })

  it('正文后有策略说明书入口，页脚的版本号也链过去', () => {
    renderPage()
    const entry = screen.getByTestId('cs-spec-entry')
    expect(entry.getAttribute('href')).toBe('/invest/strategy/spec')
    expect(entry.textContent).toMatch(/策略说明书 · v\d+\.\d+\.\d+/)
    expect(entry.textContent).toContain('查看完整说明')
    expect(screen.getByTestId('cs-footer-spec').getAttribute('href')).toBe('/invest/strategy/spec')
  })

  it('加载中 / 失败状态', () => {
    renderPage({ status: 'loading' })
    expect(screen.getByRole('status').textContent).toContain('加载中')
    cleanup()
    const retry = vi.fn()
    mockedStrategy.mockReturnValue({ status: 'error', message: 'HTTP 404', retry } as ReturnType<typeof useCombinedStrategy>)
    mockedComposite.mockReturnValue({ status: 'ready', data: compositeFixture() })
    mockedMarket.mockReturnValue({ status: 'ready', data: marketReferenceFixture() })
    mockedRadar.mockReturnValue({ status: 'ready', data: radarFixture(), retry: vi.fn() })
    render(
      <MemoryRouter initialEntries={['/invest/strategy']}>
        <CombinedStrategy />
      </MemoryRouter>,
    )
    const alert = screen.getByTestId('cs-error')
    expect(alert.textContent).toContain('数据暂时取不到')
    expect(alert.textContent).toContain('HTTP 404')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('分组目录：现在怎么做 → 什么时候改 → 靠不靠得住，小节按页面顺序', () => {
    renderPage()
    const nav = screen.getByRole('navigation', { name: '综合策略目录' })
    const links = within(nav).getAllByRole('link')
    const groups = links.filter(a => a.classList.contains('invest-outline__group'))
    expect(groups.map(a => [a.textContent, a.getAttribute('href')])).toEqual([
      ['现在怎么做', '#cs-now'],
      ['什么时候改', '#cs-objective'],
      ['靠不靠得住', '#cs-evidence'],
    ])
    // jsdom 没有布局，当前段落在最后一组；小节行只列这一组
    expect(links.filter(a => !a.classList.contains('invest-outline__group')).map(a => [a.textContent, a.getAttribute('href')])).toEqual([
      ['靠不靠得住', '#cs-evidence'],
      ['我的看法', '#cs-view'],
      ['规则与依据', '#cs-details'],
    ])
    const body = document.querySelector('.cs-body') as HTMLElement
    const top = [...body.children].filter(el => el.tagName === 'SECTION').map(el => el.id)
    expect(top).toEqual(['cs-now', 'cs-objective', 'cs-change', 'cs-evidence', 'cs-view', 'cs-details'])
  })

  it('计分输入最旧日直接显示在当前规则旁，并保留逐项日期', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '标普收盘', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', scored: true, status: null },
      { group: '市场冷热', label: '家庭股票占比', observedOn: '2026-06-30', dateText: '2026 年 6 月 30 日', frequency: 'quarterly', frequencyText: '季频', scored: true, status: 'fresh' },
    ]
    data.current.inputsAsOf = { date: '2026-06-30', labels: ['家庭股票占比'] }
    renderPage({ status: 'ready', data })

    expect(document.body.textContent).not.toContain('计分输入最旧日')
    const details = screen.getByTestId('cs-details')
    const dates = screen.getByTestId('cs-dates')
    expect(details.contains(dates)).toBe(false)
    expect(document.getElementById('cs-input-dates')?.contains(dates)).toBe(true)
    expect(document.getElementById('cs-now')?.contains(dates)).toBe(true)
    expect(screen.getByTestId('cs-inputs-asof').textContent).toContain('2026 年 6 月 30 日')
    expect(dates.textContent).toContain('家庭股票占比：2026 年 6 月 30 日（季频）')
  })

  it('当前规则：读实时档位与股票比例，港股、卫星、自己的持仓各一行', () => {
    const data = combinedStrategyFixture()
    renderPage({ status: 'ready', data })
    const plan = screen.getByTestId('cs-now-plan')
    expect(plan.querySelectorAll('li')).toHaveLength(4)
    expect(screen.getByTestId('cs-now-plan-us').textContent).toContain('偏进攻，股票占 85%')
    expect(screen.getByTestId('cs-now-plan-us').textContent).toContain('不另设上限')
    cleanup()
    // 换一个档位，文字跟着数据走，不是写死的 85%
    const neutral = combinedStrategyFixture()
    neutral.current.macroTier = 'neutral'
    neutral.current.equityShare = 0.6
    renderPage({ status: 'ready', data: neutral })
    expect(screen.getByTestId('cs-now-plan-us').textContent).toContain('中性，股票占 60%')
    expect(screen.getByTestId('cs-now-plan-hk').textContent).toContain('高股息指数 ETF 代替恒指')
    expect(screen.getByTestId('cs-now-plan-hk').textContent).toContain('2014 年以来年化多 4.6 个百分点、最大回撤浅 14.5；窗口不含 2008')
    expect(screen.getByTestId('cs-now-plan-satellite').textContent).toContain('合计不超过 5%')
    const owner = screen.getByTestId('cs-now-plan-owner')
    expect(owner.textContent).toContain(`${ownerVerdict(OWNER_RESCORE)}；2008 那样的危机里估计最深跌 ${Math.abs(OWNER_RESCORE.crises.find(c => c.id === 'gfc2008')!.mdd).toFixed(0)}%`)
    expect(within(owner).getByRole('link').getAttribute('href')).toBe('/invest/my-plan#ip-owner-objective-title')
  })

  it('旧分区都收进默认折叠的「规则与依据」，旧锚点 id 仍在；我的看法有作者署名日期', () => {
    renderPage(withCaliber())
    const details = screen.getByTestId('cs-details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(screen.getByTestId('cs-details-summary').textContent).toContain('主结论与诊断 · 现在的位置 · 为什么 · 仓位规则 · 九种状态 · × 1.3 对照 · 研究记录')
    for (const id of ['cs-diagnostics', 'cs-position', 'cs-why', 'cs-rules', 'cs-matrix', 'cs-return', 'cs-research']) {
      const el = document.getElementById(id)
      expect(el, id).toBeTruthy()
      expect(details.contains(el)).toBe(true)
    }
    // 不在细节里、但旧链接用到的锚点
    expect(document.getElementById('cs-triggers')).toBeTruthy()
    expect(document.getElementById('cs-caliber')).toBeTruthy()
    expect(document.querySelectorAll('#cs-caliber')).toHaveLength(1)
    expect(screen.getByTestId('cs-view').textContent).toContain('2026-12-06')
    expect(screen.getByTestId('cs-view').textContent).toContain('仓位比挑什么更重要')

    const research = screen.getByTestId('cs-research-details') as HTMLDetailsElement
    expect(research.open).toBe(false)
    expect(screen.getByTestId('cs-research-summary').textContent).toContain('不影响操作')
    expect(screen.queryByTestId('cs-fusion-table')).toBeNull()
    fireEvent.click(screen.getByTestId('cs-research-summary'))
    expect(screen.getByTestId('cs-fusion-table')).toBeTruthy()
    expect(document.getElementById('mp-market')).toBeTruthy()
  })

  it.each(['cs-rules', 'cs-research', 'cs-matrix', 'cs-return'])('带 #%s 进页：自动展开细节并滚过去', id => {
    const spy = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = spy
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 0 })
    try {
      renderPage(undefined, undefined, undefined, undefined, `/invest/strategy#${id}`)
      expect((screen.getByTestId('cs-details') as HTMLDetailsElement).open).toBe(true)
      expect(spy).toHaveBeenCalled()
      expect(spy.mock.contexts.some(ctx => (ctx as HTMLElement).id === id)).toBe(true)
    } finally {
      raf.mockRestore()
      Element.prototype.scrollIntoView = original
    }
  })

  it('带 #cs-caliber 进页：展开证据里的口径折叠；细节保持收起', () => {
    renderPage(withCaliber(), undefined, undefined, undefined, '/invest/strategy#cs-caliber')
    expect((screen.getByTestId('cs-evidence-caliber') as HTMLDetailsElement).open).toBe(true)
    expect((screen.getByTestId('cs-details') as HTMLDetailsElement).open).toBe(false)
  })

  it('页内锚点变化（hashchange）指向细节里的一节时也会展开', () => {
    renderPage()
    expect((screen.getByTestId('cs-details') as HTMLDetailsElement).open).toBe(false)
    window.location.hash = '#cs-matrix'
    fireEvent(window, new HashChangeEvent('hashchange'))
    expect((screen.getByTestId('cs-details') as HTMLDetailsElement).open).toBe(true)
    window.location.hash = ''
  })

  it('无 cell 时仍渲染其余部分', () => {
    renderPage({ status: 'ready', data: combinedStrategyNoCellFixture() })
    expect(screen.queryByTestId('cs-position-cell')).toBeNull()
    expect(document.getElementById('cs-rules')).toBeTruthy()
    expect(document.getElementById('cs-matrix')).toBeTruthy()
  })

  it('仓位规则取宏观档位与换档成本', () => {
    renderPage()
    expect(screen.getByTestId('cs-tiers-table').textContent).toContain('偏进攻')
    expect(screen.getByTestId('cs-tier-current').getAttribute('data-tier')).toBe('lean-offense')
    expect(screen.getByTestId('cs-cadence').textContent).toContain('每月最后一个交易日')
    expect(screen.getByTestId('cs-cost-note').textContent).toContain('换档约')
  })
})
