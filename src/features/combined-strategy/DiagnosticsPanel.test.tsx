import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compositeFixture } from '../macro-posture/composite/fixture'
import { STAGES } from '../macro/stages'
import DiagnosticsPanel from './DiagnosticsPanel'
import { combinedStrategyFixture, combinedStrategyNoCellFixture } from './fixture'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderPanel(
  data = combinedStrategyFixture(),
  composite: ReturnType<typeof compositeFixture> | null = compositeFixture(),
  loadExtra = vi.fn(async () => ({
    cycle: { state: '趋势防守', weekEnding: '2026-11-28' },
    stage: STAGES[2],
  })),
) {
  return render(
    <MemoryRouter>
      <DiagnosticsPanel data={data} composite={composite} loadExtra={loadExtra} />
    </MemoryRouter>,
  )
}

describe('主结论与诊断', () => {
  it('保留综合策略主结论，列出雷达和 200 日线的显式分歧', () => {
    const composite = compositeFixture()
    composite.outer = [{
      id: 'spx200', name: '标普日线与 200 日均线', grade: 'B', category: '市场趋势',
      status: 'warn', value: '7,297 点，200 日线 7,354 点', observedOn: '2026-11-27',
      uncertainty: { kind: '与核心重复', text: '只作诊断' }, promote: '不改仓位', masters: [],
    }]
    renderPanel(combinedStrategyFixture(), composite)

    expect(screen.getByTestId('cs-diag-primary').textContent).toContain('综合策略 · 偏进攻')
    expect(screen.getByTestId('cs-diag-ten-month').getAttribute('data-agreement')).toBe('included')
    expect(screen.getByTestId('cs-diag-radar').getAttribute('data-agreement')).toBe('disagree')
    expect(screen.getByTestId('cs-diag-two-hundred-day').textContent).toContain('2026-11-27')
    expect(screen.getByTestId('cs-diag-two-hundred-day').getAttribute('data-agreement')).toBe('disagree')
    expect(screen.getByTestId('cs-diag-trend').textContent).toContain('十个月均线（月均价，进入仓位）、20 周线')
  })

  it('点开才读取牛熊周期和阶段灯，并把它们纳入分歧汇总', async () => {
    const loadExtra = vi.fn(async () => ({
      cycle: { state: '趋势防守', weekEnding: '2026-11-28' },
      stage: STAGES[2],
    }))
    renderPanel(combinedStrategyFixture(), compositeFixture(), loadExtra)
    expect(loadExtra).not.toHaveBeenCalled()
    expect(screen.queryByTestId('cs-diag-market-cycle')).toBeNull()

    fireEvent.click(screen.getByText('牛熊周期面板与风险预算阶段（点开读取）'))
    expect(await screen.findByTestId('cs-diag-market-cycle')).toBeTruthy()
    expect(screen.getByTestId('cs-diag-market-cycle').getAttribute('data-agreement')).toBe('disagree')
    expect(screen.getByTestId('cs-diag-risk-stage').textContent).toContain('分歧：阶段防御')
    expect(screen.getByTestId('cs-diag-summary').textContent).toContain('3 项诊断和它不一致')
    expect(loadExtra).toHaveBeenCalledTimes(1)
  })

  it('当前预估与正式档不同：主结论仍是正式档，并标待月末确认', () => {
    const data = combinedStrategyFixture()
    data.current.macroTier = 'offense'
    data.current.official = { month: '2026-10', tier: 'lean-offense', previousTier: 'lean-offense' }
    renderPanel(data)
    expect(screen.getByTestId('cs-diag-primary').textContent).toContain('综合策略 · 偏进攻')
    expect(screen.getByTestId('cs-diag-pending').textContent).toBe('当前预估为进攻，待月末确认；现在仍按上月末正式档偏进攻执行。')
  })

  it('缺读数时保留主结论区域，不把缺数当作一致', () => {
    renderPanel(combinedStrategyNoCellFixture(), null)
    expect(screen.getByTestId('cs-diag-radar').getAttribute('data-agreement')).toBe('na')
    expect(screen.getByTestId('cs-diag-two-hundred-day').getAttribute('data-agreement')).toBe('na')
    expect(screen.getByTestId('cs-diag-summary').textContent).toContain('没有和它相反的')
  })
})
