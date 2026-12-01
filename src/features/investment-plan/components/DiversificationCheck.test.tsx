import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Slice, ValuedRow } from '../composition'
import type { PriceSeries } from '../modelPortfolio'
import type { ResearchPosition } from '../types'
import { DiversificationCheck } from './DiversificationCheck'

// 虚构基金持仓与持仓（ZZ 开头的代码不对应真实公司）
vi.mock('../../../utils/dataJson', () => ({
  loadDataJson: vi.fn(async () => ({
    holdings: {
      QQQ: { count: 100, asOf: '2026-11-27', top: [{ ticker: 'ZZAA', name: 'ZZ Alpha', weight: 0.1 }, { ticker: 'ZZBB', name: 'ZZ Beta', weight: 0.05 }] },
      SPY: { count: 500, asOf: '2026-11-27', top: [{ ticker: 'ZZAA', name: 'ZZ Alpha', weight: 0.06 }] },
    },
  })),
}))

afterEach(() => cleanup())

const research = { riskTags: [] } as unknown as ResearchPosition
const v = (id: string, symbol: string | null, usd: number, cash = false): ValuedRow => ({ id, label: id, usd, basis: 'market', cash, row: research, symbol })
const theme: Slice[] = [
  { key: '科技', label: '科技', usd: 700, share: 0.7, pctText: '70.0', members: ['科技'], tone: '1' },
  { key: '避险', label: '避险', usd: 200, share: 0.2, pctText: '20.0', members: ['避险'], tone: '2' },
]

describe('DiversificationCheck', () => {
  it('给出和 QQQ / SPY 的重合、集中度与「前 N 大，结果偏低」说明；没有价格的相关系数显示暂无', async () => {
    render(
      <DiversificationCheck
        rows={[v('ZZAA 样例', 'ZZAA', 400), v('ZZBB 样例', 'ZZBB', 300), v('黄金', null, 200), v('现金', null, 100, true)]}
        themeSlices={theme}
        book={{} as Record<string, PriceSeries>}
        pricesDone
      />,
    )
    await waitFor(() => expect(screen.getByTestId('ip-diversify-read')).toBeTruthy())
    const read = screen.getByTestId('ip-diversify-read').textContent ?? ''
    // QQQ：min(0.4, 0.1) + min(0.3, 0.05) = 15%；SPY：min(0.4, 0.06) = 6%
    expect(read).toContain('和 QQQ 的持仓重合约 15%')
    expect(read).toContain('和 SPY 的持仓重合约 6%')
    expect(read).toContain('相关系数暂无')
    // 非现金 900：0.444 / 0.333 / 0.222 → 等效 2.8 只
    expect(read).toContain('3 条持仓（不含现金）按权重算相当于 2.8 只等权持仓，最大一条占 44%')
    expect(read).toContain('最大的主题「科技」占研究持仓 70%')
    expect(screen.getByTestId('ip-diversify-QQQ').textContent).toContain('按前 2 大持仓（合计 15%）计算，结果偏低；持仓截至 2026-11-27')
    expect(screen.getByRole('table', { name: '重合来自哪些股票' }).textContent).toContain('ZZAA')
  })
})
