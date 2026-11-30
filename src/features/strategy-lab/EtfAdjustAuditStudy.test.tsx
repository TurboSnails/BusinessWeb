import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/etf-adjust-audit.json'
import EtfAdjustAuditStudy from './EtfAdjustAuditStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`

describe('研究中 · L-095 ETF 复权口径审计', () => {
  it('描述性、0 次试验，不改原结论；一句话结论引用重算前后的数字', () => {
    render(<EtfAdjustAuditStudy />)
    const card = screen.getByTestId('lab-etf-adjust-audit')
    expect(card.id).toBe('lab-etf-adjust-audit')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何原结论')
    expect(data.trials).toBe(0)
    const answer = screen.getByTestId('lab-etf-adjust-audit-answer').textContent ?? ''
    expect(answer).toContain('没有任何一条已公布的结论翻转')
    expect(answer).toContain(pct(data.t1[0].ruleQ))
    expect(answer).toContain(pct(data.t1[0].ruleP))
    const hs = data.t3.find(r => r.window === '2021 年起' && r.plan === '沪深 300 择时')!
    expect(answer).toContain(pct(hs.annH))
    expect(answer).toContain(pct(hs.annP))
  })

  it('已知核对结果：分红表逐笔一致、L-063 方向不变、影子实时 0 处不同', () => {
    expect(data.events.divMatched).toBe(data.events.divs)
    const all = data.t1[0]
    expect(all.ruleP).toBeLessThan(all.ruleQ)
    expect(all.ruleP).toBeGreaterThan(all.holdP)
    expect(all.shallowerP).toBe(all.n)
    expect(data.t4.pVsSnap).toBe(0)
    expect(data.t4.qVsP).toBe(0)
    expect(data.verdicts.map(v => v.verdict)).not.toContain('翻转')
    // 前复权 β 早年明显大于 1，比例复权接近 1
    const b2013 = data.beta510300.find(x => x.year === '2013')!
    expect(b2013.Q).toBeGreaterThan(1.4)
    expect(Math.abs(b2013.P - 1)).toBeLessThan(0.1)
  })

  it('表格行数与数据一致', () => {
    render(<EtfAdjustAuditStudy />)
    expect(within(screen.getByTestId('lab-etf-adjust-audit-verdicts')).getAllByRole('row')).toHaveLength(data.verdicts.length + 1)
    expect(within(screen.getByTestId('lab-etf-adjust-audit-t1')).getAllByRole('row')).toHaveLength(data.t1.length + 1)
    expect(within(screen.getByTestId('lab-etf-adjust-audit-t2')).getAllByRole('row')).toHaveLength(data.t2.length + 1)
    expect(within(screen.getByTestId('lab-etf-adjust-audit-beta')).getAllByRole('row')).toHaveLength(7)
    expect(screen.getByTestId('lab-etf-adjust-audit-t4').textContent).toContain(`${data.t4.pVsSnap} 处不同`)
    const findings = screen.getByTestId('lab-etf-adjust-audit-findings').textContent ?? ''
    expect(findings).toContain(`${data.hfqPages.hs.length} 天`)
  })
})
