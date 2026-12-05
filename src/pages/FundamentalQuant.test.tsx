import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import FundamentalQuant from './FundamentalQuant'
import { FACTORS, RESEARCH_STATUS } from '../features/fundamental-quant/content'
import { SCREEN_MINI } from '../features/fundamental-quant/screen/__fixtures__/screen-mini'
import { useScreen } from '../features/fundamental-quant/data'
import { resolveSeo } from '../utils/seo'
import { findInvestEntry, searchPages } from '../data/siteMap'

vi.mock('../features/fundamental-quant/data', () => ({
  useScreen: vi.fn(),
  useEvidence: vi.fn(() => ({ state: 'loading' })),
  useForward: vi.fn(() => ({ state: 'loading' })),
}))

const mockedScreen = vi.mocked(useScreen)

afterEach(cleanup)

function Location(): JSX.Element {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}

function renderPage(search = ''): void {
  render(
    <MemoryRouter initialEntries={[`/invest/fundamental-quant${search}`]}>
      <FundamentalQuant />
      <Location />
    </MemoryRouter>,
  )
}

function factorSection(): HTMLElement {
  return screen.getByRole('region', { name: '因子手册' })
}

beforeEach(() => {
  mockedScreen.mockReturnValue({ state: 'ok', data: SCREEN_MINI })
})

describe('基本面量化工作台外壳', () => {
  it('默认选股器页签，可切换到其它页签并写入 tab', () => {
    renderPage()
    expect(screen.getByRole('tab', { name: '选股器' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '排序规则' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '因子证据' }))
    expect(screen.getByTestId('location').textContent).toContain('tab=evidence')
    expect(screen.getByRole('tabpanel', { name: '因子证据' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '方法手册' }))
    expect(screen.getByTestId('location').textContent).toContain('tab=handbook')
    expect(screen.getByRole('heading', { name: '从书籍到研究方法' })).toBeTruthy()
  })

  it('旧 q/category 深链落到方法手册并保持筛选', () => {
    renderPage('?category=质量&q=应计&from=research')
    expect(screen.getByRole('tab', { name: '方法手册' }).getAttribute('aria-selected')).toBe('true')
    expect(within(factorSection()).getByRole('status').textContent).toContain('显示 1 /')
    expect(screen.getByTestId('location').textContent).toContain('category=')
    expect(screen.getByTestId('location').textContent).toContain('from=research')
  })

  it('错误状态显示数据暂不可用，不白屏', () => {
    mockedScreen.mockReturnValue({ state: 'error' })
    renderPage()
    expect(screen.getByRole('heading', { name: '数据暂不可用' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '基本面量化' })).toBeTruthy()
  })

  it('入口、搜索与 SEO 可用', () => {
    renderPage('?tab=handbook')
    expect(findInvestEntry('/invest/fundamental-quant')?.link.label).toBe('基本面量化')
    expect(searchPages('基本面量化').some(page => page.path === '/invest/fundamental-quant')).toBe(true)
    expect(resolveSeo('/invest/fundamental-quant')).toMatchObject({ known: true, title: '基本面量化｜A 股全市场选股器、因子证据与策略回测' })
  })
})

describe('选股器', () => {
  it('切换预设后按分数降序，默认只显示前 20%', () => {
    renderPage()
    // 默认 cn_multi4 前 20%：宁德、茅台
    const statuses = screen.getAllByRole('status')
    expect(statuses.some(el => /显示 2 只/.test(el.textContent ?? ''))).toBe(true)
    const table = within(screen.getByRole('region', { name: '选股结果表' })).getByRole('table')
    const bodyText = within(table).getAllByRole('row').map(r => r.textContent).join('|')
    expect(bodyText).toContain('宁德时代')
    expect(bodyText).toContain('贵州茅台')
    expect(bodyText).not.toContain('浦发银行')

    fireEvent.click(screen.getByText('价值 + 质量 + 惊喜'))
    expect(screen.getByTestId('location').textContent).toContain('preset=cn_vqs')
  })

  it('筛选写入 URL，刷新可恢复', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    fireEvent.change(screen.getByLabelText('按名称或代码搜索'), { target: { value: '茅台' } })
    const loc = screen.getByTestId('location').textContent ?? ''
    expect(loc).toContain('list=all')
    expect(loc).toContain('sq=')
    cleanup()
    renderPage(`?${loc.replace(/^\?/, '')}`)
    expect((screen.getByLabelText('按名称或代码搜索') as HTMLInputElement).value).toBe('茅台')
    expect(screen.getByRole('button', { name: '全部' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('亏损 PE 显示「亏损」，缺失显示「—」', () => {
    renderPage('?list=all&out=1&min30=1')
    const table = within(screen.getByRole('region', { name: '选股结果表' })).getByRole('table')
    expect(table.textContent).toContain('亏损')
    // 池外蛇口市值缺失
    expect(within(table).getByText('招商蛇口').closest('tr')!.textContent).toMatch(/—/)
  })

  it('空结果给出提示', () => {
    renderPage('?sq=不存在的股票代码xyz')
    expect(screen.getByText('没有符合条件的股票')).toBeTruthy()
  })

  it('金融业默认显示，不在排除态', () => {
    renderPage('?list=all')
    const table = within(screen.getByRole('region', { name: '选股结果表' })).getByRole('table')
    expect(table.textContent).toContain('浦发银行')
    expect(screen.getByRole('button', { name: '排除金融业' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('证据/手册页签不调用 useScreen；选股器才加载', () => {
    mockedScreen.mockClear()
    renderPage('?tab=evidence')
    expect(mockedScreen).not.toHaveBeenCalled()
    cleanup()
    mockedScreen.mockClear()
    renderPage('?tab=handbook')
    expect(mockedScreen).not.toHaveBeenCalled()
    cleanup()
    mockedScreen.mockClear()
    renderPage()
    expect(mockedScreen).toHaveBeenCalled()
  })

  it('选市值档最小 30% 时自动打开含最小 30%', () => {
    renderPage('?list=all')
    fireEvent.change(screen.getByLabelText('市值档'), { target: { value: '0' } })
    expect(screen.getByTestId('location').textContent).toContain('tier=0')
    expect(screen.getByTestId('location').textContent).toContain('min30=1')
    expect(screen.getByRole('button', { name: '含最小 30%' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('重叠矩阵用短名，预设分一位小数', () => {
    renderPage()
    const overlap = screen.getByText('八套规则两两重叠（前 20% 只数）').closest('section')!
    expect(overlap.textContent).toContain('惊喜换手价值')
    expect(overlap.textContent).toContain('价值质量惊喜')
    expect(overlap.textContent).not.toMatch(/价值 \+价值 \+/)
    const table = within(screen.getByRole('region', { name: '选股结果表' })).getByRole('table')
    expect(table.textContent).toMatch(/95\.1/)
  })

  it('扣非与归母符号不一致时分别显示', () => {
    renderPage('?list=all&min30=1')
    fireEvent.click(screen.getByText('平安银行'))
    const openDetail = () => screen.getByRole('region', { name: '选股结果表' }).querySelector('.fq-portrait')!
    expect(openDetail().textContent).toMatch(/PE[\s\S]*亏损/)
    expect(openDetail().textContent).toMatch(/扣非PE[\s\S]*8\.5/)

    fireEvent.click(screen.getByText('中芯国际'))
    expect(openDetail().textContent).toMatch(/扣非PE[\s\S]*亏损/)
    expect(openDetail().textContent).toMatch(/PE[\s\S]*42/)
  })
})

describe('方法手册页签', () => {
  it('搜索和类别叠加筛选，空结果可重置', () => {
    renderPage('?tab=handbook')
    const section = factorSection()
    fireEvent.click(within(section).getByRole('button', { name: '质量' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索因子' }), { target: { value: '应计' } })
    expect(within(section).getByRole('status').textContent).toContain('显示 1 /')
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索因子' }), { target: { value: '不存在的因子' } })
    expect(screen.getByRole('heading', { name: '没有匹配的因子' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '显示全部因子' }))
    expect(within(section).getByRole('status').textContent).toContain(`显示 ${FACTORS.length} / ${FACTORS.length}`)
  })

  it('自查不会把策略升级为已验证', () => {
    renderPage('?tab=handbook')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    expect(screen.getAllByRole('status').some(item => item.textContent === '本次自查：1 / 10 项')).toBe(true)
    expect(screen.getAllByText(RESEARCH_STATUS, { exact: true }).length).toBeGreaterThan(0)
  })
})
