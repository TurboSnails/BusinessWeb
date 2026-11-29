import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/divergent-rotation.json'
import DivergentRotationStudy from './DivergentRotationStudy'
import { fmtPct } from './LabTable'

describe('研究中 · L-073 轮动族发散再研究', () => {
  function setup(): void {
    render(
      <MemoryRouter>
        <DivergentRotationStudy />
      </MemoryRouter>,
    )
  }

  it('一句话直接回答没有找到更好的，数字来自回测结果', () => {
    setup()
    const card = screen.getByTestId('lab-divergent-rotation')
    expect(card.id).toBe('lab-divergent-rotation')
    expect(card.textContent).toContain('L-073')
    const answer = screen.getByTestId('lab-divergent-rotation-answer').textContent ?? ''
    expect(answer).toContain('没有找到更好的')
    expect(answer).toContain(fmtPct(data.main.C1.cagr, 2))
    expect(answer).toContain(fmtPct(data.main.S1.cagr, 2))
    expect(answer).toContain(data.verdict.C1)
    expect(within(screen.getByTestId('lab-divergent-rotation-answer')).getByRole('link').getAttribute('href')).toContain('lab-sector-rotation')
  })

  it('主表五行、门槛表六道门槛与结论一致', () => {
    setup()
    const rows = within(screen.getByTestId('lab-divergent-rotation-table')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    expect(rows[2].textContent).toContain(data.main.S1.sharpe.toFixed(3))
    expect(rows[3].textContent).toContain(fmtPct(data.main.C1.maxDd))
    expect(rows[4].textContent).toContain(fmtPct(data.etf.C2.cagr, 2))

    const gates = within(screen.getByTestId('lab-divergent-rotation-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(7)
    expect(gates[0].textContent).toContain('✓') // C2 的 G1 过
    expect(gates[6].textContent).toContain(data.failed.C2.join('、'))
    expect(data.verdict.C1.startsWith('证伪')).toBe(true)
    expect(data.verdict.C2.startsWith('证伪')).toBe(true)
  })

  it('探索网格逐行列出并标明只能探索', () => {
    setup()
    const rows = within(screen.getByTestId('lab-divergent-rotation-explore')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(data.explore.length)
    expect(screen.getByTestId('lab-divergent-rotation').textContent).toContain('只报告，不能当结论')
    expect(screen.getByTestId('lab-divergent-rotation-findings').textContent).toContain('只能算探索发现')
  })
})
