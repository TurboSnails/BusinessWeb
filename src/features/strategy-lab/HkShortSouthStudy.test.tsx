import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/hk-short-south.json'
import results from '../../../docs/research/hk-short-south-2026-11-28/results.json'
import HkShortSouthStudy from './HkShortSouthStudy'

describe('研究中 · L-058 港股卖空持仓急升时降仓', () => {
  it('第一句按预注册口径，结论与数字来自研究结果，页面标不通过', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><HkShortSouthStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-hk-short-south')
    expect(article.id).toBe('lab-hk-short-south')

    expect(data.verdict).toBe(results.verdict.tier)
    expect(data.verdict).toBe('不稳定')
    expect(data.gates).toEqual(results.verdict.G)
    expect(data.main.sigmaRatio).toBeCloseTo(results.summaries.C1.main.sigma_ratio, 4)
    expect(data.holdoutVeto).toBe(results.verdict.holdout_veto)
    expect(data.concentration.triggered).toBe(results.verdict.downgrade_concentration)

    const answer = screen.getByTestId('lab-hk-short-south-answer').textContent ?? ''
    expect(answer.startsWith('一句话这是在已用过、而且结果大体可预判的历史上做的规则核对，只能证伪，不能确认。')).toBe(true)
    expect(answer).toContain('年化波动之比为 0.947（无择时信息时约 1.04），最大回撤浅 6.4 个百分点，并依赖 2022 年这一次下跌')
    expect(answer).toContain('长期七成仓位加择时')
    expect(answer).toContain('不建立前推记录')

    // 6 道门槛 + 3 条降级 + 预注册等级 + 表头
    const gates = screen.getByTestId('lab-hk-short-south-gates')
    expect(within(gates).getAllByRole('row')).toHaveLength(11)
    expect(within(gates).getAllByText('不过')).toHaveLength(4)
    expect(within(gates).getAllByText('触发')).toHaveLength(2)
    expect(within(screen.getByTestId('lab-hk-short-south-episodes')).getAllByRole('row')).toHaveLength(data.episodes.length + 1)

    const limits = screen.getByTestId('lab-hk-short-south-limits').textContent ?? ''
    for (const t of ['2023-11 以后失效', '对写法敏感', '信号与股价机械相关', '只有一个价格来源']) expect(limits).toContain(t)

    expect(article.textContent).toContain('不通过（预注册等级「不稳定」）')
    expect(article.textContent).toContain('不改仓位规则')
    expect(article.textContent).toContain('2027-02-26 前不在同一份淡仓数据上试')
    expect(article.textContent).toContain('不构成买卖建议')
    const f2 = screen.getByTestId('lab-hk-south-holdings').textContent
    expect(f2).toMatch(/只适用于 C1。F2.*每日持股全表.*首次实时写入/)
    expect(f2).toMatch(/两所名单及生效公告.*缺失比例不能按零.*另行预注册判定/)
  })
})
