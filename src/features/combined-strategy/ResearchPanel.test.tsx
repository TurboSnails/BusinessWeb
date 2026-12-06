import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compositeFixture } from '../macro-posture/composite/fixture'
import { marketReferenceFixture } from '../market-radar/market/market.fixture'
import { OBJECTIVE } from '../strategy-lab/data/objective-rescore'
import ResearchPanel from './ResearchPanel'
import { combinedStrategyFixture } from './fixture'

vi.mock('../macro-posture/composite/load', () => ({
  useCompositePosture: vi.fn(),
  tierDef: vi.fn(),
}))
vi.mock('../market-radar/market/market', () => ({
  useMarket: vi.fn(),
}))

import { useCompositePosture } from '../macro-posture/composite/load'
import { useMarket } from '../market-radar/market/market'

const mockedComposite = vi.mocked(useCompositePosture)
const mockedMarket = vi.mocked(useMarket)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ResearchPanel', () => {
  it('默认折叠；展开后三块都在', () => {
    mockedComposite.mockReturnValue({ status: 'ready', data: compositeFixture() })
    mockedMarket.mockReturnValue({ status: 'ready', data: marketReferenceFixture() })
    render(
      <MemoryRouter>
        <ResearchPanel data={combinedStrategyFixture()} />
      </MemoryRouter>,
    )
    const details = screen.getByTestId('cs-research-details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(screen.getByTestId('cs-research-summary').textContent).toContain('不影响操作')
    expect(screen.queryByTestId('cs-fusion-table')).toBeNull()

    fireEvent.click(screen.getByTestId('cs-research-summary'))

    expect(screen.getByText('试过的六种融合办法')).toBeTruthy()
    expect(screen.getByTestId('cs-fusion-table')).toBeTruthy()
    expect(screen.getByText('宏观档位与股市冷热的月度对照')).toBeTruthy()
    expect(screen.getByText('更早的一次尝试：把股市指标并入宏观攻守')).toBeTruthy()
    expect(screen.getByTestId('cs-research-market-intro').textContent).toContain('不是操作信号')
    expect(screen.getByTestId('mp-market-research-tag').textContent).toContain('研究读数')
  })

  it('展开后第一项是 2026-12-06 按新目标复算：计数读复算数据，列出前推与判定时间，链到汇总与排名', () => {
    mockedComposite.mockReturnValue({ status: 'ready', data: compositeFixture() })
    mockedMarket.mockReturnValue({ status: 'ready', data: marketReferenceFixture() })
    render(
      <MemoryRouter>
        <ResearchPanel data={combinedStrategyFixture()} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('cs-research-summary').textContent).toContain('按新目标复算')
    fireEvent.click(screen.getByTestId('cs-research-summary'))
    const rec = screen.getByTestId('cs-research-rescore')
    const n = OBJECTIVE.counts
    expect(rec.textContent).toContain(`${n.scorable} 个能和一直持有比的候选里，${n.pass} 个过线`)
    expect(n.scorable).toBe(103)
    expect(n.pass).toBe(59)
    expect(rec.textContent).toContain('原来的结论一条不改')
    const forward = within(screen.getByTestId('cs-research-rescore-forward')).getAllByRole('listitem').map(li => li.textContent)
    expect(forward.map(t => t?.split(' ')[0])).toEqual(['L-141', 'L-086', 'L-093', 'L-039', 'L-138'])
    expect(forward[0]).toContain('2029-12')
    expect(forward[3]).toContain('2029-12')
    const hrefs = within(rec).getAllByRole('link').map(a => a.getAttribute('href'))
    expect(hrefs).toEqual(['/invest/strategy-lab?tab=all', '/invest/strategy-lab?tab=all#lab-ranking'])
    // 复算在融合办法之前
    const heads = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)
    expect(heads[0]).toBe(`${OBJECTIVE.asOf}：按新目标复算已有研究`)
  })
})
