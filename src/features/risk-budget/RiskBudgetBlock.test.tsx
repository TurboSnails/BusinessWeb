// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MacroSnapshot } from '../macro/indicators'
import { combinedStrategyFixture } from '../combined-strategy/fixture'
import { resetCombinedStrategyCache } from '../combined-strategy/load'
import { createPlanRepository, type StorageLike } from '../investment-plan/repository'
import { createEmptyPlan, type PlanDocument } from '../investment-plan/types'
import { selectEquityShare } from '../investment-plan/equityShare'
import RiskBudgetBlock, { RiskBudgetView, SLICES_URL } from './RiskBudgetBlock'
import {
  RATIOS,
  cashReading,
  freshnessOf,
  lossReading,
  macroReading,
  ratioReading,
  type SlicesFile,
} from './readings'

afterEach(() => {
  cleanup()
  resetCombinedStrategyCache()
  localStorage.clear()
})

const NOW = new Date('2026-11-29T04:00:00Z')

/** 截至 end 的 n 个工作日（升序） */
function weekdays(n: number, end = '2026-11-27'): string[] {
  const out: string[] = []
  const d = new Date(`${end}T00:00:00Z`)
  while (out.length < n) {
    const wd = d.getUTCDay()
    if (wd !== 0 && wd !== 6) out.unshift(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() - 1)
  }
  return out
}

/** 分子恒为 2、最后一天 2.2，分母恒为 1：比值 20 日均值 2.01、200 日均值 2.001 */
function slicesFixture(end = '2026-11-27', ids = ['h30184', 'h30269', '399006', '000300', '000922']): SlicesFile {
  const dates = weekdays(250, end)
  const dens = new Set(['h30269', '000922'])
  return {
    generatedAt: `${end}T19:00:00Z`,
    slices: ids.map(id => ({
      id,
      name: id,
      history: dates.map((d, i) => [d, dens.has(id) ? 1 : i === dates.length - 1 ? 2.2 : 2] as [string, number]),
    })),
  }
}

const macroSnap = (date = '2026-11-26'): MacroSnapshot => ({
  generatedAt: '2026-11-27',
  source: 'test',
  series: {
    hy: { unit: 'bp', latest: { date, value: 377 }, history: [] },
    vix: { unit: '', latest: { date, value: 26.8 }, history: [] },
  },
} as unknown as MacroSnapshot)

function planWithCash(over: Partial<PlanDocument['funding']['reserveActual']> = {}): PlanDocument {
  const doc = createEmptyPlan('2026-11-20T08:00:00.000Z', 'p1')
  doc.funding.monthlyNecessaryExpense = { currency: 'CNY', amount: '10000.00' }
  doc.funding.emergencyMonths = 6
  doc.funding.reserveActual = {
    value: { currency: 'CNY', amount: '65000.00' },
    asOf: '2026-11-20',
    source: 'manual',
    verifiedAt: '2026-11-20T08:00:00.000Z',
    ...over,
  }
  return doc
}

function memoryStorage(): StorageLike {
  const data: Record<string, string> = {}
  return {
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = v },
    removeItem: k => { delete data[k] },
  }
}

describe('风险预算读数 · 纯函数', () => {
  it('标普再跌 30%：上限 × 当前档位 × 30%', () => {
    const r = lossReading(80, 0.85, '当前档位')
    expect(r.kind).toBe('ok')
    if (r.kind !== 'ok') return
    expect(r.exposure).toBeCloseTo(0.68, 10)
    expect(r.loss).toBeCloseTo(0.204, 10)
    expect(lossReading(80, null, null).kind).toBe('na')
  })

  it('比值：最新值对 20 日、200 日均值；超过 10 天未更新标过期', () => {
    const fresh = ratioReading(RATIOS[0], slicesFixture(), NOW)
    expect(fresh.kind).toBe('ok')
    if (fresh.kind !== 'ok') return
    expect(fresh.value).toBeCloseTo(2.2, 10)
    expect(fresh.ma20).toBeCloseTo(2.01, 10)
    expect(fresh.ma200).toBeCloseTo(2.001, 10)
    expect(fresh.date).toBe('2026-11-27')
    expect(fresh.freshness.stale).toBe(false)

    const old = ratioReading(RATIOS[0], slicesFixture('2026-11-10'), NOW)
    expect(old.kind === 'ok' && old.freshness).toEqual({ stale: true, label: '过期 · 滞后 19 天' })
  })

  it('比值缺序列、只有周线或文件没取到时给出原因，不编数', () => {
    const noSemi = ratioReading(RATIOS[0], slicesFixture(undefined, ['h30269']), NOW)
    expect(noSemi).toMatchObject({ kind: 'na', reason: '本站没有 H30184 的价格序列。' })
    const weekly: SlicesFile = {
      slices: ['h30184', 'h30269'].map(id => ({
        id, name: id,
        history: Array.from({ length: 260 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + 7 * i)).toISOString().slice(0, 10), 1] as [string, number]),
      })),
    }
    expect(ratioReading(RATIOS[0], weekly, NOW).kind).toBe('na')
    expect(ratioReading(RATIOS[0], null, NOW)).toMatchObject({ kind: 'na', reason: 'A 股指数日线文件没取到。' })
  })

  it('可用现金：备用金 ÷ 每月必要开支；没有计划或缺开支时不给数', () => {
    expect(cashReading(planWithCash(), '2026-11-29')).toMatchObject({ kind: 'ok', months: 6.5, targetMonths: 6, asOf: '2026-11-20' })
    expect(cashReading(null, '2026-11-29').kind).toBe('empty')
    const noExpense = planWithCash()
    noExpense.funding.monthlyNecessaryExpense = null
    expect(cashReading(noExpense, '2026-11-29').kind).toBe('empty')
    const legacy = cashReading(planWithCash({ source: 'legacy' }), '2026-11-29')
    expect(legacy.kind === 'ok' && legacy.freshness.stale).toBe(true)
  })

  it('信用利差与 VIX 沿用宏观体检的 7 天上限', () => {
    expect(macroReading('vix', macroSnap(), NOW)).toMatchObject({ kind: 'ok', value: 26.8, freshness: { stale: false } })
    expect(macroReading('hy', macroSnap('2026-11-10'), NOW)).toMatchObject({ freshness: { stale: true, label: '过期 · 滞后 19 天' } })
    expect(macroReading('hy', null, NOW).kind).toBe('na')
    expect(freshnessOf(null, 7, NOW)).toEqual({ stale: true, label: '缺日期' })
  })
})

describe('风险预算读数 · 渲染', () => {
  const view = (props: Partial<React.ComponentProps<typeof RiskBudgetView>> = {}) => render(
    <MemoryRouter>
      <RiskBudgetView
        loss={lossReading(80, 0.85, '当前档位')}
        lossMeta={{ date: '2026-11-28', officialMonth: '2026-10', freshness: { stale: false, label: null } }}
        cash={cashReading(planWithCash(), '2026-11-29')}
        ratios={RATIOS.map(d => ratioReading(d, slicesFixture(), NOW))}
        macro={[macroReading('hy', macroSnap(), NOW), macroReading('vix', macroSnap(), NOW)]}
        {...props}
      />
    </MemoryRouter>,
  )

  it('显示公式、可撑月数、三个比值与证据，标明「描述，不是买卖建议」', () => {
    view()
    const block = screen.getByRole('region', { name: '风险预算读数' })
    expect(within(block).getByText('描述，不是买卖建议')).toBeTruthy()
    expect(within(block).getByTestId('rb-loss-formula').textContent).toContain('上限 80% × 当前档位 85% = 股票约占 68%')
    expect(within(block).getByTestId('rb-loss-formula').textContent).toContain('68% × 30% ≈ 20.4%')
    expect(within(block).getByText('6.5')).toBeTruthy()
    const ratios = within(block).getByRole('list', { name: '风险偏好比值' })
    expect(within(ratios).getAllByRole('listitem')).toHaveLength(3)
    expect(within(ratios).getAllByText('+9.5%')).toHaveLength(3)
    expect(within(ratios).getAllByText('+9.9%')).toHaveLength(3)
    expect(block.textContent).toMatch(/L-005.*L-056.*L-032/)
    expect(within(block).queryAllByTestId('rb-stale')).toHaveLength(0)
  })

  it('过期读数打上过期标记', () => {
    view({
      ratios: RATIOS.map(d => ratioReading(d, slicesFixture('2026-11-10'), NOW)),
      lossMeta: { date: '2026-11-28', officialMonth: '2026-09', freshness: { stale: true, label: '过期 · 2026 年 10 月底定档未生成' } },
    })
    const stale = screen.getAllByTestId('rb-stale').map(n => n.textContent)
    expect(stale).toContain('过期 · 2026 年 10 月底定档未生成')
    expect(stale.filter(t => t === '过期 · 滞后 19 天')).toHaveLength(3)
  })

  it('没有现金数据时给出填写计划的链接', () => {
    view({ cash: cashReading(null, '2026-11-29') })
    const card = screen.getByTestId('rb-cash')
    expect(within(card).getByRole('link', { name: /去填写「我的计划与持仓」/ }).getAttribute('href')).toBe('/invest/my-plan?view=local')
    expect(card.textContent).not.toMatch(/个月必要开支/)
  })

  it('比值算不出时显示「暂无数据」与原因', () => {
    view({ ratios: RATIOS.map(d => ratioReading(d, slicesFixture(undefined, ['h30269', '399006', '000300', '000922']), NOW)) })
    expect(screen.getByText('暂无数据：本站没有 H30184 的价格序列。')).toBeTruthy()
  })
})

/** 展开比值区（jsdom 不会因点 summary 改 open，直接设并派发 toggle） */
function openRatios(): void {
  const details = screen.getByTestId('rb-ratios-summary').closest('details')!
  act(() => {
    details.open = true
    fireEvent(details, new Event('toggle'))
  })
}

describe('风险预算读数 · 取数', () => {
  function fetcher(slices: SlicesFile | null = slicesFixture()) {
    return vi.fn(async (url: string) => {
      if (url === SLICES_URL) return slices ? new Response(JSON.stringify(slices), { status: 200 }) : new Response('', { status: 404 })
      return new Response(JSON.stringify(combinedStrategyFixture()), { status: 200 })
    }) as unknown as typeof fetch
  }

  it.each(['2027-01-02T12:00:00+08:00', '2027-01-04T00:01:00+08:00'])('跨年等定档时不沿用旧目标算损失 %s', async clock => {
    const data = combinedStrategyFixture()
    data.current.official = { month: '2026-11', tier: 'lean-offense', previousTier: 'lean-offense' }
    render(<MemoryRouter><RiskBudgetBlock macro={macroSnap()} now={new Date(clock)} fetcher={async () => Response.json(data)} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId('rb-loss').textContent).toContain('暂不换算'))
    expect(screen.queryByTestId('rb-loss-formula')).toBeNull()
    expect(screen.getByTestId('rb-loss').textContent?.includes('定档未生成')).toBe(clock.startsWith('2027-01-04'))
  })

  it('读综合策略档位与本地上限，本机没有计划时给链接；只读、不写计划存储', async () => {
    localStorage.setItem('mp-equity-cap', '60')
    const storage = memoryStorage()
    const setItem = vi.spyOn(storage, 'setItem')
    const repo = createPlanRepository({ storage, clock: () => '2026-11-29T04:00:00.000Z', idFactory: () => 'p1' })
    const f = fetcher()
    render(<MemoryRouter><RiskBudgetBlock macro={macroSnap()} now={NOW} fetcher={f} planRepo={repo} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId('rb-loss-formula').textContent).toContain('上限 60% × 当前档位 85% = 股票约占 51%'))
    expect(screen.getByTestId('rb-loss-formula').textContent).toContain('≈ 15.3%')
    expect(screen.getByRole('link', { name: /去填写「我的计划与持仓」/ })).toBeTruthy()
    // 首屏不取 1.2 MB 的日线文件，展开比值区才取
    expect((f as unknown as ReturnType<typeof vi.fn>).mock.calls.some(c => c[0] === SLICES_URL)).toBe(false)
    expect(screen.queryByRole('list', { name: '风险偏好比值' })).toBeNull()
    openRatios()
    await waitFor(() => expect(screen.getAllByText('+9.5%')).toHaveLength(3))
    expect(setItem).not.toHaveBeenCalled()
  })

  it('本机有计划时显示可撑月数；日线文件取不到时三个比值都显示暂无数据', async () => {
    const repo = createPlanRepository({ storage: memoryStorage(), clock: () => '2026-11-29T04:00:00.000Z', idFactory: () => 'p1' })
    const created = await repo.create(planWithCash())
    expect(created.ok).toBe(true)
    render(<MemoryRouter><RiskBudgetBlock macro={macroSnap()} now={NOW} fetcher={fetcher(null)} planRepo={repo} /></MemoryRouter>)
    expect(await screen.findByText('6.5')).toBeTruthy()
    openRatios()
    await waitFor(() => expect(screen.getAllByText(/暂无数据：A 股指数日线文件没取到/)).toHaveLength(3))
  })
})

describe('风险预算读数 · 三地股票合计', () => {
  it('只报告占比与 2008 级别危机的估算回撤，不标红；没有计划时给链接', () => {
    const doc = createEmptyPlan('2026-11-30T00:00:00.000Z', 'p')
    const m = (amount: string) => ({ value: { currency: 'CNY' as const, amount }, asOf: '2026-11-28', source: 'manual' as const, verifiedAt: '2026-11-28T00:00:00.000Z' })
    doc.core = [
      { id: 's', label: '股票类', targetBps: null, relativeBandBps: null, mark: m('50.00'), riskTags: [], exposure: { currency: null, market: null, sector: null }, holding: null },
      { id: 'b', label: '债券类', targetBps: null, relativeBandBps: null, mark: m('50.00'), riskTags: [], exposure: { currency: null, market: null, sector: null }, holding: null },
    ]
    const base = { loss: null, lossMeta: null, cash: { kind: 'empty' as const, reason: '无' }, ratios: [], macro: [] }
    const { unmount } = render(<MemoryRouter><RiskBudgetView {...base} equityShare={selectEquityShare(doc)} /></MemoryRouter>)
    const card = screen.getByTestId('rb-equity-share')
    expect(card.className).not.toContain('is-alert')
    expect(card.textContent).toContain('50%')
    // L-113：股票 50% 时 −33.3%
    expect(card.textContent).toContain('2008 级别危机回撤约 −33%')
    expect(card.textContent).not.toContain('检查线')
    unmount()
    render(<MemoryRouter><RiskBudgetView {...base} equityShare={null} /></MemoryRouter>)
    expect(within(screen.getByTestId('rb-equity-share')).getByRole('link', { name: /去记录各类持仓金额/ })).toBeTruthy()
  })
})
