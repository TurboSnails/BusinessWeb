import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import ZhuliFootprintStudy from './ZhuliFootprintStudy'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'

describe('研究中 · L-144 看得见成本和锁定期的主力', () => {
  it('结论、判定表与报告项都在', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><ZhuliFootprintStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-zhuli-footprint')
    expect(article.id).toBe('lab-zhuli-footprint')
    expect(within(article).getByText(/H1、H2 不通过 · H3 无法判定/)).toBeTruthy()
    const answer = screen.getByTestId('lab-zhuli-footprint-answer').textContent ?? ''
    expect(answer).toContain('H1、H2 不通过，H3 无法判定')
    expect(answer).toContain('204 笔')
    expect(answer).toContain('300 笔')
    expect(answer).toContain('少赚 1.01%')
    expect(answer).toContain('−3.55%')
    const v = screen.getByTestId('lab-zhuli-footprint-verdicts')
    expect(within(v).getAllByRole('row')).toHaveLength(7)
    for (const t of ['+0.33%', '−0.08', '−1.01%', '−1.32', '+0.07%', '+2.70%', '无法判定']) expect(v.textContent).toContain(t)
    const extras = screen.getByTestId('lab-zhuli-footprint-extras').textContent ?? ''
    for (const t of ['1453', '−5.62', '互动易', '95 条']) expect(extras).toContain(t)
    expect(article.textContent).toContain('不构成买卖建议')
  })

  it('登记在 A 股页签并保留排序，列表和汇总显示三项各自的判定', () => {
    const ids = LAB_STUDIES.map(x => x.id)
    const s = LAB_STUDIES.find(x => x.id === 'lab-zhuli-footprint')
    expect(s?.tab).toBe('cn')
    expect(s?.group).toBe('select')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('H1、H2 不通过 · H3 无法判定')
    expect(s?.summary).toContain('低于 300 笔门槛，无法判定')
    expect(s?.date).toBe('2026-12-08')
    expect(ids.indexOf('lab-zhuli-footprint')).toBe(ids.indexOf('lab-zhuli-orderflow') - 1)
    const e = STRATEGY_SUMMARY.find(x => x.id === 'L-144')
    expect(e?.market).toBe('cn')
    expect(e?.verdict).toBe('unreliable')
    expect(e?.verdictText).toBe('H1、H2 不通过 · H3 无法判定')
    expect(e?.why).toContain('低于 300 笔门槛，无法判定')
    expect(e?.link).toEqual({ path: '/invest/strategy-lab', hash: 'lab-zhuli-footprint' })
  })
})
