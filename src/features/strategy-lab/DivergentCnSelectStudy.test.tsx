import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/divergent-cn-select.json'
import results from '../../../docs/research/divergent-cn-select-2026-11-30/results.json'
import DivergentCnSelectStudy from './DivergentCnSelectStudy'

describe('研究中 · L-076 A 股选股 / 防守资产族发散再研究', () => {
  it('结论与数字来自研究结果，两个确认候选都不通过', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><DivergentCnSelectStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-divergent-cn-select')
    expect(article.id).toBe('lab-divergent-cn-select')

    const [c1, c2] = data.candidates
    expect(c1.level).toBe(results.C1.verdict.level)
    expect(c2.level).toBe(results.C2.verdict.level)
    expect(c1.level).toBe('不通过')
    expect(c2.level).toBe('不通过')
    expect(c1.gates).toEqual(results.C1.verdict.gates)
    expect(c1.dSharpe).toBeCloseTo(results.C1.dSharpe, 3)
    expect(c2.S.mdd).toBeCloseTo(results.C2.S.mdd, 5)
    expect(data.crosscheck.mismatches).toBe(0)

    const answer = screen.getByTestId('lab-divergent-cn-select-answer').textContent ?? ''
    expect(answer).toContain('没有找到更好的')
    expect(answer).toContain('夏普 0.164 对 0.198')
    expect(answer).toContain('最大回撤 −36.13% 对 −34.72%')
    expect(answer).toContain('两个都「不通过」')
    expect(answer).toContain('买得太早')

    // 表头 + 7 道门槛；两个候选全部不过
    const gates = screen.getByTestId('lab-divergent-cn-select-gates')
    expect(within(gates).getAllByRole('row')).toHaveLength(8)
    expect(within(gates).getAllByText('不过')).toHaveLength(14)
    // 表头 + 2 个候选 + 满仓参考
    expect(within(screen.getByTestId('lab-divergent-cn-select-candidates')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-divergent-cn-select-lowvol')).getAllByRole('row')).toHaveLength(7)

    const explore = screen.getByTestId('lab-divergent-cn-select-explore').textContent ?? ''
    for (const t of ['红利低波择时', '分工合成', '高管买入股 + 大盘趋势', '主线行业 + 趋势', '参数网格', '死猫跳']) expect(explore).toContain(t)

    expect(article.textContent).toContain('不建前推记录')
    expect(article.textContent).toContain('不构成买卖建议')
  })
})
