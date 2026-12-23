import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_CAPS_KEY } from '../themeCaps'
import { createEmptyPlan, type Allocation, type PlanDocument, type ResearchPosition } from '../types'
import { ownerMarks } from '../ownerMarks'
import { OWNER_ENTRY, OWNER_LINES, ownerPlanDocument } from '../ownerPortfolio'
import { ThemeRiskView } from './ThemeRiskView'

// 虚构价格：ZZLO 每天 ±0.5%（低波动），ZZHI 每天 ±5%（超高）；ZZNA 不在价格清单里
const series = (step: number) => {
  const adjClose = [100]
  for (let i = 1; i <= 260; i++) adjClose.push(adjClose[i - 1] * (i % 2 ? 1 + step : 1 - step))
  const dates = adjClose.map((_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10))
  return { dates, adjClose }
}
vi.mock('../../portfolio-rebalance/data', () => ({
  loadPriceIndex: vi.fn(async () => ({ schemaVersion: 1, generatedAt: '', items: [{ symbol: 'ZZLO' }, { symbol: 'ZZHI' }] })),
  loadPriceBook: vi.fn(async (symbols: string[]) => {
    const s = symbols[0]
    if (s === 'ZZLO') return { ZZLO: series(0.005) }
    if (s === 'ZZHI') return { ZZHI: series(0.05) }
    throw new Error('missing')
  }),
}))

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

const NOW = '2026-11-14T12:00:00.000Z'
const mark = (amount: string | null) =>
  amount
    ? { value: { currency: 'CNY' as const, amount }, asOf: '2026-11-01', source: 'manual' as const, verifiedAt: NOW }
    : { value: null, asOf: null, source: 'manual' as const, verifiedAt: null }
const r = (id: string, label: string, tags: string[], amount: string | null, code: string | null, market: 'us' | 'hk' = 'us'): ResearchPosition => ({
  id,
  label,
  mark: mark(amount),
  instrument: code ? { market, code } : null,
  candidateRef: null,
  riskTags: tags,
  exposure: { currency: null, market: null, sector: null },
  holding: null,
})
const core: Allocation = {
  id: 'core-1',
  label: '债券类',
  targetBps: null,
  relativeBandBps: null,
  mark: mark('7000.00'),
  riskTags: [],
  exposure: { currency: null, market: null, sector: null },
  holding: null,
}
const doc = (research: ResearchPosition[]): PlanDocument => ({ ...createEmptyPlan(NOW, 'p'), core: [core], research })

describe('ThemeRiskView', () => {
  it('没有研究持仓时给出指引', () => {
    render(<ThemeRiskView doc={createEmptyPlan(NOW, 'p')} />)
    expect(screen.getByRole('status').textContent).toContain('还没有持仓')
  })

  it('按主题汇总，并按价格数据给出波动分档；没有价格的显示「暂无」', async () => {
    render(
      <ThemeRiskView
        doc={doc([
          r('a', 'ZZLO 样例低', ['稳健'], '1000.00', 'ZZLO'),
          r('b', 'ZZHI 样例高', ['成长', '稳健'], '2000.00', 'ZZHI'),
          r('c', 'ZZNA 无数据', ['成长'], null, 'ZZNA'),
          r('d', '09999 港股样例', [], '0.00', '09999', 'hk'),
          r('e', '比特币', ['加密'], null, null),
        ])}
      />,
    )
    const themes = screen.getByRole('table', { name: '按主题' })
    const steady = within(themes).getByTestId('ip-theme-稳健')
    // 稳健：a + b = 3000 / 投资资产 10000 = 30%；占研究持仓 3000 / 3000 = 100%
    expect(steady.textContent).toContain('3,000.00')
    expect(steady.textContent).toContain('30%')
    expect(steady.textContent).toContain('100%')
    const growth = within(themes).getByTestId('ip-theme-成长')
    expect(growth.textContent).toContain('1 条没填金额')
    expect(within(themes).getByTestId('ip-theme-untagged').textContent).toContain('未标主题')
    expect(screen.getByText(/各主题占比相加会超过 100%/)).toBeTruthy()

    const vol = screen.getByRole('table', { name: '每条持仓的历史波动' })
    await waitFor(() => expect(within(vol).queryByText('载入中…')).toBeNull())
    const rowOf = (label: string) => within(vol).getByText(label).closest('tr')!
    expect(rowOf('ZZLO 样例低').textContent).toContain('低')
    expect(rowOf('ZZHI 样例高').textContent).toContain('超高')
    expect(rowOf('ZZNA 无数据').textContent).toContain('暂无')
    expect(rowOf('09999 港股样例').textContent).toContain('暂无')
    expect(rowOf('比特币').textContent).toContain('暂无')
    expect(screen.getByText(/不预测未来，也不是买卖建议/)).toBeTruthy()
  })

  it('主题上限：输入后存在本机、超过的高亮并提示', async () => {
    render(<ThemeRiskView doc={doc([r('a', 'ZZLO 样例低', ['稳健'], '1000.00', 'ZZLO'), r('b', 'ZZHI 样例高', ['成长'], '2000.00', 'ZZHI')])} />)
    const input = screen.getByLabelText('「成长」上限（占投资资产 %）')
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.blur(input)
    const growth = screen.getByTestId('ip-theme-成长')
    expect(growth.className).toContain('is-over')
    expect(growth.textContent).toContain('超上限 5 个百分点')
    expect(screen.getByText(/有 1 个主题超过你设的上限/)).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(THEME_CAPS_KEY)!)).toEqual({ 成长: 1500 })
    expect(screen.getByTestId('ip-theme-稳健').className).not.toContain('is-over')

    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    expect(screen.getByRole('alert').textContent).toContain('上限须为')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(screen.getByTestId('ip-theme-成长').className).not.toContain('is-over')
    expect(JSON.parse(localStorage.getItem(THEME_CAPS_KEY)!)).toEqual({})
    await waitFor(() => expect(screen.queryByText('载入中…')).toBeNull())
  })

  it('作者持仓：AI 芯片和 AI 云合并显示，并跟 40% 比；本机计划不显示', async () => {
    // 把芯片股的现价翻倍，合计一定过线；期望值在这里另算
    const chips = OWNER_LINES.filter(l => l.theme === 'AI趋势·芯片').map(l => l.code)
    const cloud = OWNER_LINES.filter(l => l.theme === 'AI趋势·云').map(l => l.code)
    const entry: Record<string, number> = OWNER_ENTRY.prices
    const prices = Object.fromEntries(Object.entries(entry).map(([c, p]) => [c, chips.includes(c) ? p * 2 : p]))
    const marks = ownerMarks(OWNER_ENTRY, {}, { asOf: '2026-12-17 10:00:00', prices, previousClose: OWNER_ENTRY.prices })
    const { unmount } = render(<ThemeRiskView marks={marks} doc={ownerPlanDocument()} allowThemeCaps={false} currency="USD" />)
    const value = (codes: string[]) => OWNER_LINES.filter(l => codes.includes(l.code)).reduce((s, l) => s + Number(l.shares) * prices[l.code], 0)
    const all = value(OWNER_LINES.map(l => l.code))
    const invested = OWNER_LINES.reduce((s, l) => s + Number(l.shares) * entry[l.code], 0)
    const share = value([...chips, ...cloud]) / (160000 - invested + all) * 100
    const text = screen.getByTestId('ip-comove').textContent!
    expect(Math.abs(Number(text.match(/合起来占 ([\d.]+)%/)![1]) - share)).toBeLessThan(0.11)
    expect(text).toContain('已经超过 40% 这条线，先不再加；不用因此卖出')
    unmount()
    render(<ThemeRiskView doc={doc([r('a', 'ZZLO', ['AI趋势·芯片'], '1000.00', 'ZZLO'), r('b', 'ZZHI', ['AI趋势·云'], '2000.00', 'ZZHI')])} />)
    expect(screen.queryByTestId('ip-comove')).toBeNull()
    await waitFor(() => expect(screen.queryByText('载入中…')).toBeNull())
  })
})
