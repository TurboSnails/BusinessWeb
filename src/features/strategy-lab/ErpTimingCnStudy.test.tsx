import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/erp-timing-cn.json'
import results from '../../../docs/research/erp-timing-cn-2026-11-28/results.json'
import ErpTimingCnStudy from './ErpTimingCnStudy'

describe('研究中 · L-057 A 股股债性价比（ERP）三档仓位', () => {
  it('第一句按预注册口径，结论与数字来自研究结果', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><ErpTimingCnStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-erp-timing-cn')
    expect(article.id).toBe('lab-erp-timing-cn')

    expect(data.verdict).toBe(results.verdict)
    expect(data.verdict).toBe('不稳定')
    expect(data.gates).toEqual(results.gates)
    expect(data.main.sigmaRatio).toBeCloseTo(results.C1.main.sigma_ratio, 4)
    expect(data.E1.noIncrement).toBe(results.E1.rule_7_4_triggered)

    const answer = screen.getByTestId('lab-erp-timing-cn-answer').textContent ?? ''
    expect(answer.startsWith('一句话这是在已公开展示过结果的历史上做的规则核对，只能证伪，不能确认。')).toBe(true)
    expect(answer).toContain('年化波动之比为 0.992（无择时信息时约 1.02），最大回撤浅 2.1 个百分点，并依赖 2015 年这一次下跌')
    expect(answer).toContain('前推确认需要约 10 年，在此之前 ERP 只作展示，不改变综合策略和仓位')
    expect(answer).toContain('减国债没有增量')

    // 6 道门槛 + 4 条降级 + 结论 + 表头
    const gates = screen.getByTestId('lab-erp-timing-cn-gates')
    expect(within(gates).getAllByRole('row')).toHaveLength(12)
    expect(within(gates).getAllByText('不过')).toHaveLength(6)
    expect(within(gates).getAllByText('触发')).toHaveLength(2)
    expect(within(screen.getByTestId('lab-erp-timing-cn-episodes')).getAllByRole('row')).toHaveLength(7)

    const limits = screen.getByTestId('lab-erp-timing-cn-limits').textContent ?? ''
    for (const t of ['降波动只来自前半段', '前半段数据不可核对', '时机不比随机好', '站内页面写法只是探索']) expect(limits).toContain(t)
    expect(limits).toContain('不允许把站内展示规则改写成仓位规则')

    expect(article.textContent).toContain('历史核对不是证据')
    expect(article.textContent).toContain('已建的前推记录在后台自动继续，不影响仓位')
    expect(article.textContent).toContain('不通过（预注册等级「不稳定」）')
    expect(article.textContent).toContain('不改仓位规则')
    expect(article.textContent).toContain('不构成买卖建议')
  })
})
