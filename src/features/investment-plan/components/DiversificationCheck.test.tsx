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
      SPY: { count: 500, asOf: '2026-10-31', top: [{ ticker: 'ZZAA', name: 'ZZ Alpha', weight: 0.06 }] },
      ZZETF: { count: 60, asOf: '2026-10-31', top: [{ ticker: 'ZZAA', name: 'ZZ Alpha', weight: 0.5 }, { ticker: 'ZZYY', name: 'Y', weight: 0.2 }] },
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

  it('持有只有前 N 大的 ETF：显示持仓日、覆盖数/合计占基金权重、未展开占组合权重，KPI 说明已知重合', async () => {
    render(
      <DiversificationCheck
        rows={[v('ETF 一', 'ZZETF', 300), v('ETF 二', 'ZZETF', 100), v('现金', null, 100, true)]}
        themeSlices={theme}
        book={{} as Record<string, PriceSeries>}
        pricesDone
      />,
    )
    await waitFor(() => expect(screen.getByTestId('ip-diversify-coverage')).toBeTruthy())
    const items = screen.getByTestId('ip-diversify-coverage').querySelectorAll('li')
    expect(items).toHaveLength(1)
    // 合并后占组合 400/500 = 80.0%；覆盖 70.0%；未展开 80% × 30% = 24.0%
    expect(items[0].textContent).toBe('ZZETF（持仓日 2026-10-31，占组合 80.0%）：已展开 2/60 只，合计占该基金权重 70.0%；未展开部分约占组合 24.0%；QQQ 持仓日 2026-11-27，和 ZZETF 异日；SPY 持仓日 2026-10-31，同日')
    expect(screen.getByTestId('ip-diversify-QQQ').textContent).toContain('重合为已知下限（未展开约占组合 24.0%）')
    expect(screen.getByTestId('ip-diversify-read').textContent).toContain('已知重合至少约')
  })

  it('说明不再写「0% 完全不同 / 100% 等于直接持有」，只有前几大的基金才称前几大', async () => {
    render(
      <DiversificationCheck rows={[v('ETF', 'ZZETF', 300), v('QQQ', 'QQQ', 100)]} themeSlices={theme} book={{} as Record<string, PriceSeries>} pricesDone />,
    )
    await waitFor(() => expect(screen.getByTestId('ip-diversify-coverage')).toBeTruthy())
    const note = document.querySelector('.ip-note p')?.textContent ?? ''
    expect(note).not.toContain('完全不同，100%')
    expect(note).toContain('0% 也不能说明和该基金完全不同')
    // 本测试里的 QQQ 数据只有前 N 大（对 SPY 基准是穿透），所以同属「只按公布的前几大」；完整持仓的基金不出现在这句里
    expect(note).toContain('ZZETF、QQQ 只按公布的前几大持仓穿透')
    expect(note).not.toContain('按全部持仓穿透')
  })
})
