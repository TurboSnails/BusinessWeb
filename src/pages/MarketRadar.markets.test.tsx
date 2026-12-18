/** 市场雷达：美股 / A股 / 港股切换（?market=us|cn|hk） */
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { radarFixture } from '../features/market-radar/fixture'
import { EMPTY_INPUTS, type CycleInputs } from '../features/market-radar/ah/model'
import type { CycleInputsState } from '../features/market-radar/ah/load'
import MarketRadar, { MARKET_RADAR_LEAD, MARKET_RADAR_LEAD_AH, parseRadarMarket } from './MarketRadar'

vi.mock('../features/market-radar/load', async importOriginal => {
  const actual = await importOriginal<typeof import('../features/market-radar/load')>()
  return { ...actual, useMarketRadar: vi.fn(), resetRadarCache: vi.fn() }
})

vi.mock('../features/market-radar/ah/load', async importOriginal => {
  const actual = await importOriginal<typeof import('../features/market-radar/ah/load')>()
  return { ...actual, useCycleInputs: vi.fn(), localObservations: vi.fn(() => ({})) }
})

vi.mock('../features/macro-posture/composite/load', () => ({
  useCompositePosture: vi.fn(() => ({ status: 'loading' })),
  tierDef: vi.fn(),
  resetCompositeCache: vi.fn(),
  COMPOSITE_URL: '/data/macro-posture.json',
}))

vi.mock('../features/combined-strategy/load', () => ({
  useCombinedStrategy: vi.fn(() => ({ status: 'ready', data: { current: { instruction: '股票仓位保持在你上限的 85%，本月不用调。' } } })),
  resetCombinedStrategyCache: vi.fn(),
  COMBINED_STRATEGY_URL: '/data/combined-strategy.json',
}))

import { useMarketRadar } from '../features/market-radar/load'
import { useCycleInputs } from '../features/market-radar/ah/load'

const mockedRadar = vi.mocked(useMarketRadar)
const mockedCycle = vi.mocked(useCycleInputs)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function radarWithGaps() {
  const data = radarFixture()
  const base = data.indicators[0]
  data.indicators.push(
    { ...base, id: 'sseGap', inScore: false, label: '上证综指相对 200 日均线', valueText: '-6.78%', display: '上证综指收盘低于 200 日均线 6.78%。', observedOn: '2026-11-30', percentile: 24.2, percentileSince: '1998-04-29' },
    { ...base, id: 'hsiGap', inScore: false, label: '恒生指数相对 200 日均线', valueText: '-8.33%', display: '恒生指数收盘低于 200 日均线 8.33%。', observedOn: '2026-11-30', percentile: 18.4, percentileSince: '1987-10-26' },
  )
  return data
}

let lastSearch = ''
function LocationProbe(): null {
  lastSearch = useLocation().search
  return null
}

function renderPage(entry = '/invest/market-radar', cycle: CycleInputsState = { status: 'ready', data: { ...EMPTY_INPUTS, hkPeStart: '2021-09-30' } as CycleInputs }) {
  mockedRadar.mockReturnValue({ status: 'ready', data: radarWithGaps(), retry: vi.fn() })
  mockedCycle.mockReturnValue({ ...cycle, retry: vi.fn() })
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <MarketRadar />
      <LocationProbe />
    </MemoryRouter>,
  )
}

describe('市场雷达 · 市场切换', () => {
  it('parseRadarMarket：非法值回落到美股', () => {
    expect(parseRadarMarket('cn')).toBe('cn')
    expect(parseRadarMarket('hk')).toBe('hk')
    expect(parseRadarMarket('us')).toBe('us')
    expect(parseRadarMarket('jp')).toBe('us')
    expect(parseRadarMarket(null)).toBe('us')
  })

  it('默认是美股：原雷达视图与当前结论栏照旧，不出现 A股 / 港股视图', () => {
    renderPage()
    const seg = screen.getByRole('group', { name: '市场' })
    expect(within(seg).getByRole('button', { name: '美股', pressed: true })).toBeTruthy()
    expect(screen.getByTestId('mr-head-lead').textContent).toBe(MARKET_RADAR_LEAD)
    expect(screen.getByTestId('mr-heat')).toBeTruthy()
    expect(screen.getByRole('complementary', { name: '本站当前结论' })).toBeTruthy()
    expect(screen.queryByTestId('mr-ah-cn')).toBeNull()
    expect(screen.queryByTestId('mr-ah-label')).toBeNull()
    expect(mockedCycle).not.toHaveBeenCalled()
  })

  it('选择维度应一次切到全部并清除旧指标，保留市场和入口参数', () => {
    renderPage('/invest/market-radar?market=us&ref=nav&ind=vix&scored=1')
    fireEvent.click(screen.getByTestId('mr-dim-filter-valuation'))
    const params = new URLSearchParams(lastSearch)
    expect(Object.fromEntries(params)).toEqual({ market: 'us', ref: 'nav', dim: 'valuation', view: 'all' })
    expect(screen.queryByTestId('mr-detail-vix')).toBeNull()
    expect(screen.getByTestId('mr-ind-pe')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重置' }))
    expect(lastSearch).toBe('?market=us&ref=nav')
  })

  it('六维筛选列出中性和缺数，切换指数后恢复所有维度', () => {
    renderPage('/invest/market-radar?market=hk')
    const filters = within(screen.getByRole('group', { name: '按信号筛选维度' }))
    expect(filters.getByRole('button', { name: '中性 0' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(filters.getByRole('button', { name: '数据不足 6' }))
    expect(filters.getByRole('button', { name: '数据不足 6', pressed: true })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '恒生科技' }))
    expect(screen.getByRole('button', { name: '全部维度 6', pressed: true })).toBeTruthy()
  })

  it('?market=xx 回落到美股视图', () => {
    renderPage('/invest/market-radar?market=xx')
    expect(screen.getByTestId('mr-heat')).toBeTruthy()
    expect(screen.queryByTestId('mr-ah-cn')).toBeNull()
  })

  it('?market=cn：A股视图有六个维度、只展示标签、L-117 与牛熊周期链接、上证 200 日线行', () => {
    renderPage('/invest/market-radar?market=cn')
    expect(within(screen.getByRole('group', { name: '市场' })).getByRole('button', { name: 'A股', pressed: true })).toBeTruthy()
    expect(screen.getByTestId('mr-head-lead').textContent).toBe(MARKET_RADAR_LEAD_AH)
    expect(screen.queryByTestId('mr-heat')).toBeNull()
    expect(screen.queryByRole('complementary', { name: '本站当前结论' })).toBeNull()

    const view = screen.getByTestId('mr-ah-cn')
    expect(screen.getByTestId('mr-ah-label').textContent).toBe('只展示、未经检验，不改变仓位')
    const notice = screen.getByTestId('mr-ah-notice')
    expect(notice.textContent).toContain('L-035')
    expect(notice.textContent).toContain('L-117')
    expect(within(notice).getByRole('link', { name: '宏观攻守 · A股' }).getAttribute('href')).toBe('/invest/macro-posture?market=cn')
    expect(within(notice).getByRole('link', { name: '牛熊周期面板' }).getAttribute('href')).toBe('/monitor?tab=market-cycle&market=csi300')

    expect(within(view).getByRole('heading', { level: 2 }).textContent).toContain('沪深300')
    for (const [id, short] of [['valuation', '估值'], ['funding', '资金'], ['breadth', '宽度'], ['macro', '宏观'], ['technical', '技术'], ['overseas', '海外']]) {
      const card = screen.getByTestId(`mr-ah-dim-${id}`)
      expect(card.textContent).toContain(short)
      expect(screen.getByTestId(`mr-ah-vote-${id}`).textContent).toMatch(/^数据不足/)
      expect(screen.getByTestId(`mr-ah-coverage-${id}`).textContent).toContain('数据从哪天开始有')
    }
    expect(screen.getByTestId('mr-ah-state').textContent).toBe('观察状态：等待证据')
    expect(screen.getByTestId('mr-ah-gap-sseGap').textContent).toContain('−6.78%')
    expect(screen.getByTestId('mr-ah-gap-sseGap').textContent).toContain('没有预测力')
    expect(screen.queryByTestId('mr-ah-gap-hsiGap')).toBeNull()
    expect(document.body.textContent).toContain('六维规则 cycle-observation')
  })

  it('?market=hk：恒生指数为默认，可切到恒生科技（网址 index=hstech），有恒指 200 日线行', () => {
    renderPage('/invest/market-radar?market=hk')
    expect(screen.getByTestId('mr-ah-index-hsi')).toBeTruthy()
    expect(screen.getByTestId('mr-ah-gap-hsiGap')).toBeTruthy()
    expect(within(screen.getByTestId('mr-ah-notice')).getByRole('link', { name: '宏观攻守 · 港股' }).getAttribute('href')).toBe('/invest/macro-posture?market=hk')
    const indexSeg = screen.getByRole('group', { name: '指数' })
    fireEvent.click(within(indexSeg).getByRole('button', { name: '恒生科技' }))
    expect(screen.getByTestId('mr-ah-index-hstech')).toBeTruthy()
    expect(new URLSearchParams(lastSearch).get('index')).toBe('hstech')
    expect(new URLSearchParams(lastSearch).get('market')).toBe('hk')
  })

  it('点市场按钮切换并写入网址；切换市场时清掉指数参数', () => {
    renderPage('/invest/market-radar?market=hk&index=hstech')
    expect(screen.getByTestId('mr-ah-index-hstech')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '市场' })).getByRole('button', { name: 'A股' }))
    expect(new URLSearchParams(lastSearch).get('market')).toBe('cn')
    expect(new URLSearchParams(lastSearch).get('index')).toBeNull()
    expect(screen.getByTestId('mr-ah-cn')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '市场' })).getByRole('button', { name: '美股' }))
    expect(screen.getByTestId('mr-heat')).toBeTruthy()
  })

  it('牛熊周期数据加载中 / 全部失败', () => {
    renderPage('/invest/market-radar?market=cn', { status: 'loading' })
    expect(screen.getAllByRole('status').some(el => el.textContent?.includes('A股六维读数加载中'))).toBe(true)
    expect(screen.getByTestId('mr-ah-label')).toBeTruthy()
    cleanup()
    renderPage('/invest/market-radar?market=cn', { status: 'error', message: '牛熊周期数据全部读取失败' })
    expect(screen.getByTestId('mr-ah-error').textContent).toContain('牛熊周期数据现在拿不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })
})
