// L-152 总览卡：数字来自 results.json，筛选结论与分档一致，L-151 入口保留。
import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import raw from '../../../docs/research/lowvol-broad-2026-12-16/corrected.json'
import LowvolBroadCard from './LowvolBroadCard'
import { LB, LB_VARIANTS, LOWVOL_CANDIDATE, lbCase } from './data/lowvol-broad'
import { findCandidate } from './data/objective-rescore'
import { RANKING } from './data/strategy-ranking'
import { gradeLabel, letterOf } from './data/grade'
import { BASKET_ENTRIES } from './data/library-baskets'

const judge = (a: { ann: number; dd: number }, b: { ann: number; dd: number }): boolean => {
  const dR = a.ann - b.ann
  return dR > Math.abs(a.dd) - Math.abs(b.dd) && dR >= -1
}

it('研究输出自洽：复现 L-151，筛选四条可从读数重算，年度再平衡与空仓计息合格', () => {
  expect(LB.reproduce).toMatchObject({ ann: 10.004, dd: -12.49 })
  const mains = LB.cases.filter(c => c.role === 'main')
  expect(mains.map(c => `${c.start.slice(0, 4)}@${c.cost}`).sort()).toEqual(['2020@0.001', '2020@0.002', '2023@0.001', '2023@0.002'])
  for (const k of [...LB_VARIANTS, 'yearCash']) {
    const s = LB.screen[k]
    expect(s.vsBase, k).toBe(mains.every(c => judge(c.rows[k], c.rows.base)))
    expect(s.vsRefs, k).toBe(mains.every(c => judge(c.rows[k], c.rows.timing) && judge(c.rows[k], c.rows.hold)))
    expect(s.exStrong, k).toBe(judge(LB.exStrong.rows[k], LB.exStrong.rows.base))
  }
  expect(LB.qualified).toEqual(['yearly', 'cash15'])
  expect(LB.screen.yearCash.qualified).toBe(true)
  expect(raw.exStrong.calendarDays).toBe(1395)
  expect(raw.exStrong.rows.base.ann).toBeCloseTo(10.34, 2)
  expect(raw.current.lvWeight).toBeCloseTo(0.531137, 5)
  expect(raw.spec).toMatch(/^[0-9a-f]{64}$/)
})

it('排名表新增 l152：字母由复算候选机械算出，带减号，进 A 股部分', () => {
  const r = RANKING.find(x => x.id === 'l152')!
  expect(findCandidate('L-152', 'base')).toBe(LOWVOL_CANDIDATE)
  expect(LOWVOL_CANDIDATE.cagr).toBe(Math.round(lbCase(2020).rows.base.ann * 100) / 100)
  expect(letterOf(r)).toBe('A')
  expect(gradeLabel(r)).toBe('A−')
  expect(r.slot).toEqual(['cn'])
  expect(BASKET_ENTRIES.find(e => e.rank.id === 'l152')?.basket).toBe('weak')
})

it('卡片展示主对照、筛选、回测末日模拟持仓，保留分档理由和 L-151 入口', () => {
  const onOpen = vi.fn()
  render(<MemoryRouter><LowvolBroadCard onOpen={onOpen} /></MemoryRouter>)
  const card = screen.getByTestId('lab-lowvol-broad')
  expect(screen.getByTestId('lab-lowvol-grade').textContent).toBe('A−')
  const base = lbCase(2020).rows.base
  expect(screen.getByTestId('lab-lowvol-answer').textContent).toContain(`${base.ann.toFixed(2)}%`)
  expect(screen.getByTestId('lab-lowvol-answer').textContent).toContain('之后不再平衡，空仓资金不计息')
  expect(screen.getByTestId('lab-lowvol-answer').textContent).toContain('空仓资金年化 1.5%')
  expect(within(screen.getByTestId('lab-lowvol-table')).getAllByRole('row')).toHaveLength(8)
  expect(within(screen.getByTestId('lab-lowvol-screen')).getAllByRole('row')).toHaveLength(LB_VARIANTS.length + 1)
  expect(screen.getByTestId('lab-lowvol-variant-cash15').textContent).not.toContain('✗')
  expect(screen.getByTestId('lab-lowvol-current').textContent).toContain(LB.current.asOf)
  expect(screen.getByTestId('lab-lowvol-current').textContent).toContain('回测末日的模拟持仓')
  expect(screen.getByTestId('lab-lowvol-current').textContent).toContain('53.11%')
  expect(card.textContent).toContain('不含 2008')
  fireEvent.click(screen.getByTestId('lab-lowvol-open'))
  expect(onOpen).toHaveBeenCalledWith('l152')
  expect(screen.getByTestId('lab-lowvol-l151').getAttribute('href')).toContain('#lab-optimization')
})
