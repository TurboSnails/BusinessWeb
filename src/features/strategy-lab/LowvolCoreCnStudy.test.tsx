import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/lowvol-core-cn.json'
import results from '../../../docs/research/lowvol-core-cn-2026-11-28/results.json'
import LowvolCoreCnStudy from './LowvolCoreCnStudy'

describe('研究中 · L-053 A 股防守核心（红利低波）', () => {
  it('第一句按预注册口径，数字与等级来自研究结果，处理为不通过、不建立前推', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><LowvolCoreCnStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-lowvol-core-cn')
    expect(article.id).toBe('lab-lowvol-core-cn')

    expect(data.C1.level).toBe(results.verdict.C1.level)
    expect(data.C2.level).toBe(results.verdict.C2.level)
    expect(data.C1.level).toBe('不稳定')
    expect(data.C1.gates).toEqual(results.verdict.C1.gates)
    expect(data.C1.volRatio).toBeCloseTo(results.W1.C1.volRatio, 4)
    expect(data.C1.Lbeta).toBeCloseTo(results.W1.C1.Lbeta, 4)
    expect(data.disposition.forwardRecord).toBe(false)

    const answer = screen.getByTestId('lab-lowvol-core-cn-answer').textContent ?? ''
    expect(answer.startsWith('一句话这是在已公开展示过、而且方向众所周知（2021–2024 年红利低波大幅跑赢）的历史上做的规则核对，只能证伪，不能确认。')).toBe(true)
    expect(answer).toContain('年化波动之比为 0.942，最大回撤浅 3.5 个百分点')
    expect(answer).toContain('大跌段损失比 Lβ 为 0.461，大跌段 β 比 βr 为 0.939')
    expect(answer).toContain('按用户 2026-11-28 要求归「不通过」，不建立前推记录')
    expect(answer).toContain('预注册等级照实为「不稳定」')

    // 7 道门槛 + 单一事件 + 结论 + 表头
    const gates = screen.getByTestId('lab-lowvol-core-cn-gates')
    expect(within(gates).getAllByRole('row')).toHaveLength(10)
    expect(within(gates).getAllByText('不过')).toHaveLength(6)
    expect(within(gates).getAllByText('触发')).toHaveLength(2)
    expect(within(screen.getByTestId('lab-lowvol-core-cn-segments')).getAllByRole('row')).toHaveLength(5)

    const limits = screen.getByTestId('lab-lowvol-core-cn-limits').textContent ?? ''
    for (const t of ['少跌几乎全部来自 2021–2023 一段', '降波动不够', '只能证伪', '一部分来自多配银行']) expect(limits).toContain(t)

    expect(article.textContent).toContain('不建立前推记录')
    expect(article.textContent).toContain('不构成买卖建议')
  })
})
