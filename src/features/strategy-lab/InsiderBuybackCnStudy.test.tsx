import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/insider-buyback-cn.json'
import results from '../../../docs/research/insider-buyback-cn-2026-11-28/results.json'
import InsiderBuybackCnStudy from './InsiderBuybackCnStudy'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'
import { RESEARCH_QUEUE } from './data/research-map'

describe('研究中 · L-054 A 股高管集体买入与回购完成', () => {
  it('页面数字与研究结果一致：两个候选都不通过，门槛逐条相同', () => {
    for (const x of ['E1', 'E2'] as const) {
      expect(data[x].verdict).toBe(results[x].verdict)
      expect(data[x].verdict).toBe('不通过')
      expect(data[x].gates).toEqual(results[x].gates)
      expect(data[x].portfolio.S20.ann).toBeCloseTo(results[x].portfolio.S20.ann, 6)
      expect(data[x].portfolio.S20.mdd).toBeCloseTo(results[x].portfolio.S20.mdd, 6)
      expect(data[x].portfolio.M.ann).toBeCloseTo(results[x].portfolio.M.ann, 6)
      expect(data[x].portfolio.M.mdd).toBeCloseTo(results[x].portfolio.M.mdd, 6)
      expect(data[x].ct.validate.mean).toBeCloseTo(results[x].ct.validate.mean, 6)
      expect(data[x].holmP).toBeCloseTo(results[x].holm_p_validate, 4)
      expect(data[x].events.used).toBe(results[x].events.used)
      expect(data[x].events.outOfUniverse).toBe(results[x].events.out_of_universe)
    }
    expect(data.sanity.mVsH00985Corr).toBeCloseTo(results.sanity.M_vs_H00985_corr, 4)
    expect(data.forwardRecord).toBe(false)
  })

  it('第一句按预注册「结论口径」，随后用白话解释；门槛表、对比表、局限与数据来源都在', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><InsiderBuybackCnStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-insider-buyback-cn')
    expect(article.id).toBe('lab-insider-buyback-cn')

    const answer = screen.getByTestId('lab-insider-buyback-cn-answer').textContent ?? ''
    expect(answer.startsWith('一句话L-054 在 2010–2023 年（E2 为 2019–2023 年）的 A 股上检验了「董监高聚集买入后买入持有 6 个月」（E1）与「回购完成后买入持有 12 个月」（E2），')).toBe(true)
    expect(answer).toContain('扣费后的组合年化 E1 7.79% 对市场 3.16%、E2 10.69% 对市场 8.61%')
    expect(answer).toContain('最大回撤 E1 −59.99% 对 −51.49%、E2 −27.95% 对 −25.14%')
    expect(answer).toContain('每月超额 E1 +0.25%（Holm 后 p = 0.27）、E2 −0.19%（Holm 后 p = 0.83）')
    expect(answer).toContain('结论：E1 不通过，E2 不通过。这是用过的价格数据上的样本内加截面留出证据，通过也要前推 3 年才能谈采用。')
    expect(answer).toContain('「没看到」，不是「证明无效」')
    expect(answer).toContain('合称「董监高」')

    // 表头 + 6 道门槛 + 结论；E1 三道没过、E2 五道没过
    const gates = screen.getByTestId('lab-insider-buyback-cn-gates')
    expect(within(gates).getAllByRole('row')).toHaveLength(8)
    expect(within(gates).getAllByText('没过')).toHaveLength(8)
    expect(within(gates).getAllByText('过')).toHaveLength(4)
    expect(gates.textContent).toContain('−59.99%、−54.75%，市场 −51.49%')

    // 表头 + 两个组合 + 市场 + 两个参照
    expect(within(screen.getByTestId('lab-insider-buyback-cn-perf')).getAllByRole('row')).toHaveLength(6)

    const read = screen.getByTestId('lab-insider-buyback-cn-read').textContent ?? ''
    for (const t of ['方向对，证据不够', '这项检验本来就不容易过', '回撤这一条是实打实没过', '回购完成：没看到效应']) expect(read).toContain(t)
    const limits = screen.getByTestId('lab-insider-buyback-cn-limits').textContent ?? ''
    for (const t of ['约四分之一的事件没算进去', '市值是估算的', '换手高、成本不低', '用过的数据']) expect(limits).toContain(t)
    expect(screen.getByTestId('lab-insider-buyback-cn-sources').textContent).toContain('含后来退市的公司')

    expect(article.textContent).toContain('不建立前推记录')
    expect(article.textContent).toContain('2027-02-27 前不在同一批数据上试这道题的变体')
    expect(article.textContent).toContain('不构成买卖建议')
  })

  it('登记在「A 股 / 港股 · 选股、行业与防守资产」，全部汇总与研究地图同步为不通过', () => {
    const s = LAB_STUDIES.find(x => x.id === 'lab-insider-buyback-cn')
    expect(s?.tab).toBe('cn')
    expect(s?.group).toBe('select')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    expect(s?.date).toBe('2026-11-29')
    const e = STRATEGY_SUMMARY.find(x => x.id === 'L-054')
    expect(e?.verdict).toBe('unreliable')
    expect(e?.verdictText).toBe('不通过')
    expect(e?.link).toEqual({ path: '/invest/strategy-lab', hash: 'lab-insider-buyback-cn' })
    const q = RESEARCH_QUEUE.find(x => x.id === 'L-054')
    expect(q?.stateKind).toBe('fail')
    expect(q?.state).toContain('不通过')
  })
})
