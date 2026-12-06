import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import NowPanel from './NowPanel'
import { combinedStrategyFixture, combinedStrategyNoCellFixture } from './fixture'

afterEach(cleanup)

function wrap(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('NowPanel', () => {
  it('指令最醒目，三件事与上限输入', () => {
    localStorage.removeItem('mp-equity-cap')
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    const title = screen.getByTestId('cs-instruction').textContent ?? ''
    expect(title).toContain('美股股票仓位约 85%')
    expect(title).toContain('你的上限 100%')
    expect(title).toContain('当前档位 85%')
    expect(title).toContain('本月不用调')
    expect(screen.getByTestId('mp-equity-cap-recommend').textContent).toBe('上限为什么建议 100%（不设上限）')
    expect(screen.getByTestId('cs-now-scope').textContent).toContain('这是美股总仓位')
    expect(within(screen.getByTestId('cs-now-scope')).getByRole('link', { name: '风险预算阶段' }).getAttribute('href')).toBe('/monitor?tab=method')
    expect(screen.getByTestId('cs-steps').textContent).toContain('10 月底定档为偏进攻')
    expect(screen.getByTestId('cs-step-仓位').querySelector('strong')?.textContent).toBe('仓位')
    expect(screen.getByTestId('cs-step-做法').textContent).toContain('不因为贵提前减仓')
    expect(screen.getByTestId('cs-step-下次定档').textContent).toContain('11 月 30 日')
    expect(screen.getByTestId('mp-equity-cap')).toBeTruthy()
    expect(screen.getByTestId('cs-dates').textContent).toContain('宏观攻守')
    expect(screen.queryByTestId('cs-macro-chip')).toBeNull()
    expect(screen.queryByTestId('cs-now-cell')).toBeNull()
  })

  it('数据日期：取计分项里最旧的一项并逐项列出（TODO 5.6）', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '标普收盘', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', scored: true, status: null },
      { group: '市场冷热', label: '家庭股票占比', observedOn: '2026-06-30', dateText: '2026 年 6 月 30 日', frequency: 'quarterly', frequencyText: '季频', scored: true, status: 'fresh' },
      { group: '市场雷达综合档（诊断）', label: '行业宽度', observedOn: '2026-09-30', dateText: '2026 年 9 月 30 日', frequency: 'monthly', frequencyText: '月频', scored: false, status: 'stale' },
    ]
    data.current.inputsAsOf = { date: '2026-06-30', labels: ['家庭股票占比'] }
    wrap(<NowPanel data={data} />)
    expect(screen.getByTestId('cs-inputs-asof').textContent).toBe('2026 年 6 月 30 日：计分项里最旧的是「家庭股票占比」')
    const box = screen.getByTestId('cs-dates')
    expect(box.textContent).toContain('家庭股票占比：2026 年 6 月 30 日（季频）')
    expect(box.textContent).toContain('市场雷达综合档（诊断）（不进入本页结论）')
    expect(box.textContent).toContain('行业宽度：2026 年 9 月 30 日（月频，读数较旧）')
    expect(screen.queryByTestId('cs-inputs-overdue')).toBeNull()
  })

  it('计分项超过最长沿用期：逐项写「已过期仍沿用」，摘要标项数并链到 L-118', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '标普收盘', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', scored: true, status: null },
      {
        group: '市场冷热', label: '家庭股票占比', observedOn: '2026-04-01', dateText: '2026 年 4 月 1 日',
        frequency: 'quarterly', frequencyText: '季频', scored: true, status: 'stale', ageDays: 220,
      },
      {
        group: '市场雷达综合档（诊断）', label: '行业宽度（10 个月均线）', observedOn: '2026-07-01',
        dateText: '2026 年 7 月 1 日', frequency: 'monthly', frequencyText: '月频', scored: false,
        status: 'stale', ageDays: 130,
      },
    ]
    data.current.inputsAsOf = { date: '2026-04-01', labels: ['家庭股票占比'] }
    wrap(<NowPanel data={data} />)
    expect(screen.getByTestId('cs-inputs-overdue').textContent).toContain('其中 1 项已超过最长沿用期，仍沿用旧值')
    expect(within(screen.getByTestId('cs-inputs-overdue')).getByRole('link', { name: 'L-118' }).getAttribute('href'))
      .toBe('/invest/strategy-lab?tab=late#lab-stale-scoring')
    expect(screen.getByTestId('cs-stale-carry-家庭股票占比').textContent)
      .toContain('已过期仍沿用 220 天（最长沿用 200 天）')
    expect(screen.getByTestId('cs-stale-carry-行业宽度（10 个月均线）').textContent)
      .toContain('已过期仍沿用 130 天（最长沿用 100 天）')
  })

  it('混合分组只给外圈项标不进入结论，不误标整组宏观攻守', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '宏观月度', observedOn: '2026-10-31', dateText: '2026 年 10 月', frequency: 'monthly', frequencyText: '月频', scored: true, status: null },
      { group: '宏观攻守', label: '外圈市场数据', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', frequencyText: '日频', scored: false, status: null },
    ]
    data.current.inputsAsOf = { date: '2026-10-31', labels: ['宏观月度'] }
    wrap(<NowPanel data={data} />)
    const box = screen.getByTestId('cs-dates')
    expect(box.querySelector('.cs-inputs__title')?.textContent).toBe('宏观攻守')
    expect(box.textContent).toContain('外圈市场数据：11 月 27 日（日频，不进入本页结论）')
  })

  it('偏热时显示纪律与损失预期，不偏热时不显示', () => {
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    const box = screen.getByTestId('cs-discipline')
    expect(box.textContent).toContain('美股资金大约跌 17%')
    expect(box.textContent).toContain('不融资')
    expect(within(box).getByRole('link', { name: '说明书第十章' }).getAttribute('href')).toBe('/invest/strategy/spec')
    cleanup()
    const mid = combinedStrategyFixture()
    wrap(<NowPanel data={{ ...mid, current: { ...mid.current, heat: 'mid' } }} />)
    expect(screen.queryByTestId('cs-discipline')).toBeNull()
  })

  it('换算卡：大号显示上限 × 档位，改上限即时更新；标题跟着变；月底提醒可选', () => {
    localStorage.removeItem('mp-equity-cap')
    wrap(<NowPanel data={combinedStrategyFixture()} watch={{ text: '11 月剩下 3 个交易日，标普均价如果低于 6,861 点，月底降一档到中性（上限的 70%）。', gap: -0.047, close: false }} />)
    expect(screen.getByTestId('mp-equity-cap-implied').textContent).toContain('85')
    expect(screen.getByTestId('cs-instruction').textContent).toContain('约 85%')
    // 「为什么」里有 100 / 80 / 70 / 60 对照表，只有 100% 守住护栏
    const why = screen.getByTestId('cap-compare')
    expect(within(why).getAllByRole('row')).toHaveLength(1 + 4 + 1)
    expect(why.querySelector('tr.is-highlight th')?.textContent).toBe('100%')
    expect(within(why).getAllByText('守住')).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('上限'), { target: { value: '70' } })
    expect(screen.getByTestId('mp-equity-cap-implied').textContent).toContain('60')
    expect(screen.getByTestId('cs-instruction').textContent).toContain('约 60%')
    expect(screen.getByTestId('cs-instruction').textContent).toContain('你的上限 70%')
    expect(screen.getByTestId('mp-equity-cap-recommend').textContent).toBe('上限建议 100%（不设上限），为什么')
    expect(screen.getByRole('button', { name: '改回 100%' })).toBeTruthy()
    expect(screen.getByTestId('cs-now-watch').textContent).toContain('月底前留意')
    expect(screen.getByTestId('cs-now-tier').textContent).toBe('偏进攻 · 85%')
    localStorage.removeItem('mp-equity-cap')
    cleanup()
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    expect(screen.queryByTestId('cs-now-watch')).toBeNull()
  })

  it('读数缺失时仍显示 instruction 与 steps', () => {
    wrap(<NowPanel data={combinedStrategyNoCellFixture()} />)
    expect(screen.getByTestId('cs-instruction').textContent).toContain('暂不给出仓位')
    expect(screen.getByTestId('cs-step-做法').textContent).toContain('雷达读数暂缺')
  })

  it('情况 3：大字按官方档，注明月底可能变为读数档', () => {
    localStorage.removeItem('mp-equity-cap')
    const mid = combinedStrategyFixture()
    const data = {
      ...mid,
      current: {
        ...mid.current,
        macroTier: 'lean-offense' as const,
        equityShare: 0.85,
        official: { month: '2026-10', tier: 'neutral' as const, previousTier: 'neutral' as const },
        instruction: '股票仓位先保持在你上限的 70%；按目前数据，月底可能变为 85%，等月底定档再调。',
      },
    }
    wrap(<NowPanel data={data} />)
    const title = screen.getByTestId('cs-instruction').textContent ?? ''
    expect(title).toContain('先保持约 70%')
    expect(title).toContain('官方档位 70%')
    expect(title).toContain('变为约 85%')
    expect(screen.getByTestId('mp-equity-cap-implied').textContent).toContain('70')
    expect(screen.getByTestId('mp-equity-cap-pending').textContent).toContain('月底可能变为约 85%')
    expect(screen.getByTestId('mp-equity-cap').textContent).toContain('官方档位 70%')
  })
})
