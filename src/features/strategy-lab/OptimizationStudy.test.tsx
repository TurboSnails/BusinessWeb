import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import raw from '../../../docs/research/strategy-optimization-2026-12-16/corrected.json'
import { LAB_STUDIES } from '../../pages/StrategyLab.data'
import { STRATEGY_SUMMARY } from './data/strategy-summary'
import OptimizationStudy, { optimizationCases } from './OptimizationStudy'

it('L-151 的主题和全部研究指向同一张卡，探索结果不算确认', () => {
  expect(LAB_STUDIES.find(s => s.id === 'lab-optimization')).toMatchObject({ tab: 'vol', group: 'assets', status: 'note' })
  expect(STRATEGY_SUMMARY.find(s => s.id === 'L-151')).toMatchObject({ verdict: 'audit', link: { hash: 'lab-optimization' } })
})

it('逐项核对 24 个主场景和两个追加诊断，切换方向时回到主窗口', () => {
  render(<OptimizationStudy />)
  expect(screen.getByTestId('lab-optimization').textContent).toContain('1.160')
  expect(within(screen.getByTestId('optimization-main')).getAllByRole('row')).toHaveLength(6)
  const buttons = within(screen.getByRole('group', { name: '选择优化方向' })).getAllByRole('button')
  const select = screen.getByRole('combobox') as HTMLSelectElement
  let n = 0
  for (const [i, group] of (['lowvol', 'etf', 'macro', 'bonds', 'refill'] as const).entries()) {
    fireEvent.click(buttons[i])
    expect(select.value).toBe('0')
    const cases = optimizationCases.filter(c => c.group === group)
    const { refs, key, passes, cases: count } = raw.screen[group]
    expect(select.options.length).toBe(cases.length)
    expect(cases.filter(c => !c.start.startsWith('2025'))).toHaveLength(count)
    let passed = 0
    for (const [j, c] of cases.entries()) {
      fireEvent.change(select, { target: { value: j } })
      const rows = c.rows
      const ok = refs.every(k => {
        const dr = rows[key].ann - rows[k].ann
        return dr >= -1 && dr > rows[k].dd - rows[key].dd
      })
      if (ok && !c.start.startsWith('2025')) passed++
      const verdict = screen.getByTestId('optimization-verdict').textContent!
      expect(verdict).toContain(c.start)
      expect(verdict.includes('未能全部过线')).toBe(!ok)
      expect(verdict.includes('追加诊断')).toBe(c.start.startsWith('2025'))
      const table = screen.getByTestId('optimization-detail')
      for (const r of Object.values(rows)) {
        expect(table.textContent).toContain(r.ann.toFixed(2).replace('-', '−') + '%')
        expect(table.textContent).toContain(r.dd.toFixed(2).replace('-', '−') + '%')
      }
      n++
    }
    expect(passed).toBe(passes)
  }
  expect(n).toBe(26)
})
