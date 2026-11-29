import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/divergent-vol.json'
import DivergentVolStudy from './DivergentVolStudy'

const pct = (value: number): string => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`
const row = (id: string) => data.rows.find(r => r.id === id)!

describe('研究中 · L-074 恐慌消退后加仓（波动 / 杠杆族发散再研究）', () => {
  it('第一段直接回答没找到更好的，主数字来自回测结果', () => {
    render(<DivergentVolStudy />)
    const answer = screen.getByTestId('lab-divergent-vol-answer').textContent ?? ''
    expect(answer).toContain('没有找到能确认的更好写法')
    for (const id of ['C1', 'C2', 'V22', 'BH']) {
      expect(answer).toContain(pct(row(id).cagr))
      expect(answer).toContain(pct(row(id).mdd))
    }
    expect(screen.getByTestId('lab-divergent-vol-scope').textContent).toContain('不是样本外确认')
    expect(screen.getByTestId('lab-divergent-vol-scope').textContent).toContain(data.spec)

    const rows = within(screen.getByTestId('lab-divergent-vol-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    expect(rows[0].textContent).toContain(pct(row('C1').dailyMdd))
    expect(rows[4].textContent).toContain(pct(row('BH').cagr))
  })

  it('两个候选都只因回撤约束不通过，结论与门槛一致', () => {
    expect(data.verdict.C1).toEqual({ label: '不通过', failed: ['G3'], pageStatus: 'fail' })
    expect(data.verdict.C2).toEqual({ label: '不通过', failed: ['G3'], pageStatus: 'fail' })
    for (const c of ['C1', 'C2'] as const) {
      expect(data.gates[c].G3).toBe(false)
      expect(data.gates[c].G1 && data.gates[c].G2 && data.gates[c].G4 && data.gates[c].G6).toBe(true)
      // 满足用户目标：年化高于持有、回撤更浅
      expect(row(c).cagr).toBeGreaterThan(row('BH').cagr)
      expect(row(c).mdd).toBeGreaterThan(row('BH').mdd)
      // 但回撤比现行深超过 2 个百分点
      expect(row(c).mdd).toBeLessThan(row('V22').mdd - 2)
    }
    render(<DivergentVolStudy />)
    const gates = within(screen.getByTestId('lab-divergent-vol-gates')).getAllByRole('row')
    const g3 = gates.find(r => r.textContent?.includes('不比 v2.2 深超过 2 个百分点'))!
    expect(g3.textContent).toContain('不过')
    expect(gates.at(-1)!.textContent).toContain('不通过（G3）')
  })

  it('逐段窗口、关键对照与探索网格都完整展示', () => {
    render(<DivergentVolStudy />)
    const windows = within(screen.getByTestId('lab-divergent-vol-windows')).getAllByRole('row').slice(1)
    expect(windows).toHaveLength(data.windowWins.n)
    expect(windows.find(r => r.textContent?.startsWith('2002-05'))!.textContent).toContain('−22.5%')
    expect(data.windows.filter(w => w.c1VsV22 > 0)).toHaveLength(data.windowWins.C1)

    const key = within(screen.getByTestId('lab-divergent-vol-key')).getAllByRole('row').slice(1)
    expect(key).toHaveLength(3)
    expect(key[0].textContent).toContain(pct(data.key.PD.mdd))

    const grid = within(screen.getByTestId('lab-divergent-vol-grid')).getAllByRole('row').slice(1)
    expect(grid).toHaveLength(data.explore.length)
    const x5 = data.explore.find(x => x.id === 'X5')!
    expect(x5.beatsBH && x5.withinV22Mdd2).toBe(true)
    expect(screen.getByTestId('lab-divergent-vol-explore').textContent).toContain(pct(x5.cagr))
  })
})
