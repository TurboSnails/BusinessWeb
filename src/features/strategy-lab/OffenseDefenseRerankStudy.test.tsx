import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/offense-defense-rerank.json'
import OffenseDefenseRerankStudy from './OffenseDefenseRerankStudy'

const QUALIFIED = ['进攻型够格', '防守型够格', '攻守都够格']
const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const byId = (id: string) => data.rows.find(r => r.id === id)!

describe('研究中 · L-084 攻守二选一口径重排', () => {
  it('明确是描述、不是检验，不改原判定', () => {
    render(<OffenseDefenseRerankStudy />)
    const card = screen.getByTestId('lab-offense-defense-rerank')
    expect(card.id).toBe('lab-offense-defense-rerank')
    expect(card.textContent).toContain('0 次新试验')
    expect(card.textContent).toContain('不改任何原判定')
    const answer = screen.getByTestId('lab-offense-defense-rerank-answer').textContent ?? ''
    expect(answer).toContain('不是检验')
    expect(answer).toContain(`${data.rows.length} 行`)
  })

  it('分类与门槛一致：美股进攻型 O1 ≥ +1、回撤不深于 3；单一市场防守型 D1 ≥ 10、D2 ≥ −1', () => {
    for (const r of data.rows) {
      if (r.cls === '无法判断') {
        expect(r.dAnn === null || r.dMdd === null).toBe(true)
        continue
      }
      const o1 = r.scope === 'us' ? 1 : 2
      const d1 = r.scope === 'us' ? 3 : 10
      const d2 = r.scope === 'us' ? -0.5 : -1
      const off = r.dAnn! >= o1 - 0.005 && r.dMdd! >= -3.005 && (r.dSharpe === null || r.dSharpe >= -0.0005)
      const def = r.dMdd! >= d1 - 0.005 && r.dAnn! >= d2 - 0.005
      if (r.cls === '进攻型够格' || r.cls === '攻守都够格') expect(off).toBe(true)
      if (r.cls === '防守型够格' || r.cls === '攻守都够格') expect(def).toBe(true)
    }
    // 原判定没有被改写
    expect(byId('L-077-K1').orig).toBe('不通过')
    expect(byId('L-077-K1').cls).toBe('进攻型够格')
    expect(byId('L-078-R2').orig).toBe('历史未证伪')
  })

  it('够格表只列不借钱的够格行；全表列出全部行', () => {
    render(<OffenseDefenseRerankStudy />)
    const leads = data.rows.filter(r => QUALIFIED.includes(r.cls) && !r.lev)
    const rows = within(screen.getByTestId('lab-offense-defense-rerank-leads')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(leads.length)
    expect(leads.every(r => (r.flags as string[]).includes('事后'))).toBe(true)
    const all = within(screen.getByTestId('lab-offense-defense-rerank-all-rows')).getAllByRole('row').slice(1)
    expect(all).toHaveLength(data.rows.length)
    const levRow = all.find(tr => tr.textContent?.includes('C1 趋势管杠杆'))!
    expect(levRow.textContent).toContain('借钱，不适用')
  })

  it('最多 3 条前推线索，数字来自对应行', () => {
    render(<OffenseDefenseRerankStudy />)
    expect(data.picks.length).toBeLessThanOrEqual(3)
    const picks = within(screen.getByTestId('lab-offense-defense-rerank-picks')).getAllByRole('listitem')
    expect(picks).toHaveLength(data.picks.length)
    const nums = screen.getByTestId('lab-offense-defense-rerank-pick-numbers').textContent ?? ''
    expect(nums).toContain(pct(byId('L-078-E1').cand.ann!))
    expect(nums).toContain(pct(byId('L-075-R1').cand.mdd!))
    expect(nums).toContain(pct(byId('L-053-C1').ctrl.ann!))
    for (const p of data.picks) for (const id of p.ids) expect(byId(id)).toBeTruthy()
  })
})
