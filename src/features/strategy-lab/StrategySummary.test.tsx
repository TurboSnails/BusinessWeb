import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import StrategySummary, { VERDICT_ORDER } from './StrategySummary'
import { IDEAS, LESSONS, STRATEGY_SUMMARY } from './data/strategy-summary'
import { LAB_STUDIES } from '../../pages/StrategyLab'

const renderIt = () => render(<MemoryRouter><StrategySummary /></MemoryRouter>)

describe('研究中 · 全部汇总', () => {
  it('数据：编号唯一；L-001～L-060 与因子实验室 15 轮全覆盖；经验与思路引用的编号都存在；研究中锚点都存在', () => {
    const ids = STRATEGY_SUMMARY.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (let n = 1; n <= 60; n++) expect(ids, `L-${String(n).padStart(3, '0')}`).toContain(`L-${String(n).padStart(3, '0')}`)
    for (let n = 1; n <= 15; n++) expect(ids).toContain(`FL-R${n}`)
    for (const ref of [...LESSONS.flatMap(l => l.evidence), ...IDEAS.flatMap(i => i.basis)]) expect(ids, ref).toContain(ref)
    const labIds = new Set([...LAB_STUDIES.map(s => s.id), 'lab-v01'])
    for (const e of STRATEGY_SUMMARY) {
      if (e.link?.path === '/invest/strategy-lab' && e.link.hash?.startsWith('lab-')) expect(labIds.has(e.link.hash), `${e.id} → ${e.link.hash}`).toBe(true)
    }
  })

  it('按结论分组：能用的在前，不通过与撤回默认折叠；每组条数与数据一致', () => {
    renderIt()
    for (const v of VERDICT_ORDER) {
      const n = STRATEGY_SUMMARY.filter(e => e.verdict === v).length
      if (!n) continue
      const group = screen.getByTestId(`sm-group-${v}`)
      expect(group.querySelectorAll('.sm-entry')).toHaveLength(n)
      expect(group.tagName).toBe(v === 'audit' || v === 'unreliable' || v === 'withdrawn' ? 'DETAILS' : 'SECTION')
    }
    expect(screen.getByTestId('sm-lessons').children.length).toBe(LESSONS.length)
    expect(screen.getByTestId('sm-ideas').children.length).toBe(IDEAS.length)
  })

  it('筛选：点「不通过」只剩不通过的条目且展开；搜索编号能定位', () => {
    renderIt()
    fireEvent.click(screen.getByTestId('sm-chip-unreliable'))
    const n = STRATEGY_SUMMARY.filter(e => e.verdict === 'unreliable').length
    expect(screen.getByTestId('sm-count').textContent).toBe(`${n} 项`)
    expect(screen.getByTestId('sm-group-unreliable').tagName).toBe('SECTION')
    expect(screen.queryByTestId('sm-group-adopted')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^全部/ }))
    fireEvent.change(screen.getByTestId('sm-search'), { target: { value: 'L-037' } })
    expect(document.getElementById('sm-L-037')).not.toBeNull()
    expect(document.querySelectorAll('.sm-entry').length).toBeLessThan(5)
  })
})
