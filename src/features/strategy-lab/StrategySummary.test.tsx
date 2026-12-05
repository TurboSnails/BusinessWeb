import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import StrategySummary, { TIER_LABEL, TIER_OF, TIER_ORDER, VERDICT_ORDER } from './StrategySummary'
import { IDEAS, LESSONS, STRATEGY_SUMMARY, VERDICT_LABEL } from './data/strategy-summary'
import { LAB_STUDIES } from '../../pages/StrategyLab'

const renderIt = () => render(<MemoryRouter><StrategySummary /></MemoryRouter>)
const renderDetail = () => {
  const r = renderIt()
  fireEvent.click(screen.getByTestId('sm-view-detail'))
  return r
}
const tierCount = (t: string) => STRATEGY_SUMMARY.filter(e => TIER_OF[e.verdict] === t).length

describe('研究中 · 全部汇总', () => {
  beforeEach(() => {
    try { window.localStorage.clear() } catch { /* ignore */ }
  })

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

  it('三档归类：已采用→能用；通过检验 / 有条件可行 / 待定→观察；不通过 / 撤回→不用；审计→体检记录', () => {
    expect(TIER_OF).toEqual({
      adopted: 'use', works: 'watch', conditional: 'watch', pending: 'watch',
      unreliable: 'skip', withdrawn: 'skip', audit: 'checkup',
    })
    expect(TIER_ORDER.reduce((sum, t) => sum + tierCount(t), 0)).toBe(STRATEGY_SUMMARY.length)
  })

  it('默认简单视图：档位计数与数据一致，每档条数一致，原标签留在条目上', () => {
    renderIt()
    expect(screen.getByTestId('sm-view-simple').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByTestId('sm-chip-adopted')).toBeNull()
    for (const t of TIER_ORDER) {
      const n = tierCount(t)
      expect(screen.getByTestId(`sm-tier-${t}`).textContent).toBe(`${TIER_LABEL[t]} ${n}`)
      if (!n) continue
      const group = screen.getByTestId(`sm-tiergroup-${t}`)
      expect(group.querySelectorAll('.sm-entry')).toHaveLength(n)
      expect(group.tagName).toBe(t === 'skip' || t === 'checkup' ? 'DETAILS' : 'SECTION')
    }
    const watch = screen.getByTestId('sm-tiergroup-watch')
    const pills = [...watch.querySelectorAll('.sm-entry .sm-pill')].map(p => p.textContent)
    for (const v of ['works', 'conditional', 'pending'] as const) {
      const n = STRATEGY_SUMMARY.filter(e => e.verdict === v).length
      expect(pills.filter(p => p === VERDICT_LABEL[v])).toHaveLength(n)
    }
  })

  it('点档位筛选：只剩该档条目；切到细分视图并记住', () => {
    const { unmount } = renderIt()
    fireEvent.click(screen.getByTestId('sm-tier-watch'))
    expect(screen.getByTestId('sm-count').textContent).toBe(`${tierCount('watch')} 项`)
    expect(screen.queryByTestId('sm-tiergroup-use')).toBeNull()
    fireEvent.click(screen.getByTestId('sm-tier-skip'))
    expect(screen.getByTestId('sm-tiergroup-skip').tagName).toBe('SECTION')

    fireEvent.click(screen.getByTestId('sm-view-detail'))
    expect(screen.getByTestId('sm-view-detail').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByTestId('sm-tier-use')).toBeNull()
    expect(screen.getByTestId('sm-chip-adopted')).toBeTruthy()
    expect(window.localStorage.getItem('strategy-summary:view')).toBe('detail')
    unmount()
    renderIt()
    expect(screen.getByTestId('sm-view-detail').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByTestId('sm-view-simple'))
    expect(screen.getByTestId('sm-tier-use')).toBeTruthy()
  })

  it('说明区：默认展开，讲清三档、为什么要等几年、为什么体检记录不是策略；折叠后记住', () => {
    const { unmount } = renderIt()
    const box = screen.getByTestId('sm-explain') as HTMLDetailsElement
    expect(box.open).toBe(true)
    const text = box.textContent ?? ''
    for (const kw of ['能用', '观察', '不用', '体检记录', '为什么「待定」「前推中」要等好几年', '12 个数据点', '53 年', '为什么「体检记录」不是策略']) {
      expect(text, kw).toContain(kw)
    }
    for (const id of ['L-095', 'L-028', 'L-094']) expect(box.querySelector(`a[href="#sm-${id}"]`), id).not.toBeNull()
    box.open = false
    fireEvent(box, new Event('toggle'))
    expect(window.localStorage.getItem('strategy-summary:explain')).toBe('closed')
    unmount()
    renderIt()
    expect((screen.getByTestId('sm-explain') as HTMLDetailsElement).open).toBe(false)
  })

  it('细分视图 · 按结论分组：能用的在前，不通过直接显示，每组条数与数据一致', () => {
    renderDetail()
    for (const v of VERDICT_ORDER) {
      const n = STRATEGY_SUMMARY.filter(e => e.verdict === v).length
      if (!n) continue
      const group = screen.getByTestId(`sm-group-${v}`)
      expect(group.querySelectorAll('.sm-entry')).toHaveLength(n)
      expect(group.tagName).toBe(v === 'audit' || v === 'withdrawn' ? 'DETAILS' : 'SECTION')
    }
    expect(screen.getByTestId('sm-lessons').children.length).toBe(LESSONS.length)
    expect(screen.getByTestId('sm-ideas').children.length).toBe(IDEAS.length)
  })

  it('细分视图 · 筛选：点「不通过」只剩不通过的条目且展开；搜索编号能定位', () => {
    renderDetail()
    fireEvent.click(screen.getByTestId('sm-chip-unreliable'))
    const n = STRATEGY_SUMMARY.filter(e => e.verdict === 'unreliable').length
    expect(screen.getByTestId('sm-count').textContent).toBe(`${n} 项`)
    expect(screen.getByTestId('sm-group-unreliable').tagName).toBe('SECTION')
    expect(screen.queryByTestId('sm-group-adopted')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^全部/ }))
    fireEvent.change(screen.getByTestId('sm-search'), { target: { value: 'L-037' } })
    expect(document.getElementById('sm-L-037')).not.toBeNull()
    expect(document.querySelectorAll('.sm-entry').length).toBeLessThan(10)
  })
})
