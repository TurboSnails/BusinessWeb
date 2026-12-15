import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/shibor-rotation-cn.json'
import ShiborRotationCnStudy from './ShiborRotationCnStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-145 Shibor 成长 / 红利轮动', () => {
  it('状态与结论来自回测结果：C1、C2 都不通过，标超预算、不改仓位规则', () => {
    render(<ShiborRotationCnStudy />)
    const card = screen.getByTestId('lab-shibor-rotation-cn')
    expect(card.id).toBe('lab-shibor-rotation-cn')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('超预算 · 用户要求')
    expect(card.textContent).toContain('不改仓位规则')

    const answer = screen.getByTestId('lab-shibor-rotation-cn-answer').textContent ?? ''
    for (const k of ['C1', 'C2', 'H']) {
      expect(answer).toContain(pct(row(k).cagr))
      expect(answer).toContain(pct(row(k).mdd))
    }
    expect(answer).toContain(String(data.video.claim.rotation))
    expect(answer).toContain(`${Math.round(data.gates.C2.p * 100)}%`)
  })

  it('两个候选都没过时机安慰剂与前后两半；Holm 校正后 p 大于 0.10', () => {
    for (const c of ['C1', 'C2'] as const) {
      const g = data.gates[c]
      expect(g.rows.find(r => r.id === 'G3')!.pass).toBe(false)
      expect(g.rows.find(r => r.id === 'R1')!.pass).toBe(false)
      expect(g.pHolm).toBeGreaterThan(0.1)
    }
    render(<ShiborRotationCnStudy />)
    const gateRows = within(screen.getByTestId('lab-shibor-rotation-cn-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
  })

  it('当前读数、视频复现、逐年、危机与探索表都完整列出', () => {
    render(<ShiborRotationCnStudy />)
    const cur = screen.getByTestId('lab-shibor-rotation-cn-current').textContent ?? ''
    expect(cur).toContain(data.current.m)
    expect(cur).toContain(data.current.leg)
    expect(within(screen.getByTestId('lab-shibor-rotation-cn-video')).getAllByRole('row')).toHaveLength(data.video.rows.length + 1)
    expect(within(screen.getByTestId('lab-shibor-rotation-cn-yearly')).getAllByRole('row')).toHaveLength(data.yearly.length + 1)
    expect(within(screen.getByTestId('lab-shibor-rotation-cn-crisis')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-shibor-rotation-cn-explore')).getAllByRole('row')).toHaveLength(9)
    expect(within(screen.getByTestId('lab-shibor-rotation-cn-signals')).getAllByRole('row')).toHaveLength(13)
  })
})
