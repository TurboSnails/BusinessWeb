import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import raw from '../../../docs/research/dividend-lowvol-standalone-2026-12-16/results.json'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'
import DividendLowvolStudy, { LV, pct } from './DividendLowvolStudy'

describe('研究中 · L-149 红利低波单独持有', () => {
  it('导出数字与 results.json 一致；每段都过线，但去掉 2021–24 那一段后 2014 年起不如沪深 300', () => {
    for (const [i, w] of LV.windows.entries()) {
      expect(w.LV.cagr).toBeCloseTo(raw.windows[i].LV.cagr * 100, 2)
      expect(w.H.mdd).toBeCloseTo(raw.windows[i].H.mdd * 100, 2)
      expect(w.pass, w.name).toBe(true)
    }
    const c = LV.concentration['指数发布后']
    expect(c.lvSwapped).toBeLessThan(c.h)
    // L-053 核对：差别在 0.15 个百分点以内（L-053 扣费扣税）
    expect(Math.abs(raw.recon053.LV[0] - raw.recon053.pub.LV[0])).toBeLessThan(0.15)
    // ETF：2022 年起跑输指数（费用与跟踪），早年的超额集中在 2019–2021
    expect(LV.etf.gap2022).toBeLessThan(0)
    for (const y of LV.etf.yearly) if (y.year >= '2022') expect(y.diff, y.year).toBeLessThan(0)
  })

  it('卡片写出结论与各张表', () => {
    render(<DividendLowvolStudy />)
    const answer = screen.getByTestId('lab-dividend-lowvol-answer').textContent ?? ''
    expect(answer).toContain(pct(LV.concentration['指数发布后'].lvSwapped))
    expect(answer).toContain('回填')
    expect(within(screen.getByTestId('lab-dividend-lowvol-windows')).getAllByRole('row')).toHaveLength(LV.windows.length + 1)
    expect(within(screen.getByTestId('lab-dividend-lowvol-yearly')).getAllByRole('row')).toHaveLength(LV.yearly.length + 1)
    expect(within(screen.getByTestId('lab-dividend-lowvol-episodes')).getAllByRole('row')).toHaveLength(6)
    expect(screen.getByTestId('lab-dividend-lowvol-etf').textContent).toContain('推测')
  })

  it('登记在「A 股 / 港股」，汇总里是 L-149 描述', () => {
    const s = LAB_STUDIES.find(x => x.id === 'lab-dividend-lowvol')!
    expect([s.tab, s.status]).toEqual(['cn', 'note'])
    const e = STRATEGY_SUMMARY.find(x => x.id === 'L-149')!
    expect([e.verdict, e.link?.hash]).toEqual(['audit', 'lab-dividend-lowvol'])
  })
})
