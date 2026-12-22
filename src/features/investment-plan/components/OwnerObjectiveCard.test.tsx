// 作者持仓按目标的评估卡：先给现组合结论与美元亏损，旧组合折叠但仍可查；数字都读自复算数据，不给买卖指令。
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { OBJECTIVE, OBJ_STATUS_LABEL } from '../../strategy-lab/data/objective-rescore'
import { OWNER_CAPITAL_USD } from '../ownerPortfolio'
import { OWNER_RESCORE, rescoreMatches } from '../ownerRescore'
import { OwnerObjectiveCard } from './OwnerObjectiveCard'

afterEach(cleanup)
const dd = (n: number): string => `−${Math.abs(n).toFixed(1)}%`
const text = (id: string): string => screen.getByTestId(id).textContent ?? ''

describe('OwnerObjectiveCard', () => {
  it('先显示现组合结论：两种算法各自过没过线、差多少，写明快照日期', () => {
    render(<OwnerObjectiveCard />)
    const o = OWNER_RESCORE
    const verdict = text('ip-objective-verdict')
    for (const v of [o.real, o.pureBeta]) {
      expect(verdict).toContain(OBJ_STATUS_LABEL[v.status])
      expect(verdict).toContain(`${Math.abs(v.dR).toFixed(1)} 个百分点`)
      expect(verdict).toContain(`${Math.abs(v.dD).toFixed(1)} 个百分点`)
    }
    expect(text('ip-owner-objective')).toContain(o.pricesAsOf)
    const status = within(screen.getByTestId('ip-objective-table')).getAllByTestId('ip-objective-status')
    expect(status.map(td => td.textContent)).toEqual([o.real, o.pureBeta].map(v => OBJ_STATUS_LABEL[v.status]))
    const verdictEl = screen.getByTestId('ip-objective-verdict')
    expect(verdictEl.compareDocumentPosition(screen.getByTestId('ip-objective-legacy')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([
    ['pass', 'pass', '两种算法都过线'],
    ['fail', 'guard', '两种算法都不过线'],
    ['pass', 'fail', '结论不一样'],
  ] as const)('结论随数据变：%s + %s', (a, b, want) => {
    render(<OwnerObjectiveCard owner={{ ...OWNER_RESCORE, real: { ...OWNER_RESCORE.real, status: a }, pureBeta: { ...OWNER_RESCORE.pureBeta, status: b } }} />)
    expect(text('ip-objective-verdict')).toContain(want)
  })

  it('最坏亏多少：2008 级别与同时最深都给百分比和按本金折算的美元', () => {
    render(<OwnerObjectiveCard />)
    const worst = text('ip-objective-worst')
    for (const n of [OWNER_RESCORE.crises.find(c => c.id === 'gfc2008')!.mdd, OWNER_RESCORE.simultaneousWorst]) {
      expect(worst).toContain(dd(n))
      expect(worst).toContain(`$${(Math.round((OWNER_CAPITAL_USD * Math.abs(n)) / 10000) * 100).toLocaleString('en-US')}`)
    }
  })

  it('真实价格共同窗口太短：写「不足以判断」，不给年化', () => {
    render(<OwnerObjectiveCard />)
    const row = within(screen.getByTestId('ip-objective-table')).getByText('全部用真实价格').closest('tr')!
    expect(row.textContent).toContain('不足以判断')
    expect(row.textContent).toContain('累计')
  })

  it('旧组合折叠保留，数字仍是 L-142 的结果', () => {
    render(<OwnerObjectiveCard />)
    const legacy = screen.getByTestId('ip-objective-legacy') as HTMLDetailsElement
    expect(legacy.open).toBe(false)
    expect(text('ip-objective-legacy-verdict')).toContain('两种算法都不过线')
    expect(text('ip-objective-legacy-verdict')).toContain('快照')
    const table = text('ip-objective-legacy-table')
    for (const v of ['28.3% / −43.6%', '11.0% / −24.5%', '11.8% / −66.4%']) expect(table).toContain(v)
    const crises = within(screen.getByTestId('ip-objective-legacy-crises')).getAllByRole('row').slice(1)
    expect(crises).toHaveLength(OBJECTIVE.owner.crises.length + 1)
    const all = crises.map(r => r.textContent).join('|')
    for (const v of ['−59.8%', '−54.9%', '−43.8%', '−43.4%', '−69.1%']) expect(all).toContain(v)
  })

  it('危机表与读数表：现组合与数据一致；只是读数、不是建议；没有 25% 回撤线', () => {
    render(<OwnerObjectiveCard />)
    const crises = text('ip-objective-crises')
    for (const c of OWNER_RESCORE.crises) expect(crises).toContain(dd(c.mdd))
    const rows = within(screen.getByTestId('ip-objective-sizing')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(OWNER_RESCORE.sizing.length)
    const s80 = OWNER_RESCORE.sizing.find(r => r.share === 0.8)!
    expect(rows.find(r => r.textContent?.startsWith('80%'))!.textContent).toContain(dd(s80.dd2008))
    expect(text('ip-owner-objective')).toContain('不是建议')
    expect(text('ip-owner-objective')).not.toContain('25%')
  })

  it('持仓和计算时不同就提示待重算', () => {
    expect(rescoreMatches([{ code: 'A', shares: '3' }], { A: 3 })).toBe(true)
    expect(rescoreMatches([{ code: 'A', shares: '4' }], { A: 3 })).toBe(false)
    expect(rescoreMatches([{ code: 'A', shares: '3' }, { code: 'B', shares: '1' }], { A: 3 })).toBe(false)
    render(<OwnerObjectiveCard owner={{ ...OWNER_RESCORE, holdings: { AVGO: 1 } }} />)
    expect(text('ip-objective-stale')).toContain('待重算')
  })
})
