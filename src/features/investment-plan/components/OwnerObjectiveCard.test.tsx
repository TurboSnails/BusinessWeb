// 作者持仓按新目标的评估卡：数字读自复算数据，两种算法都不过线，危机表与读数表齐全，不出现 25% 回撤线、不给买卖指令。
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { OBJECTIVE } from '../../strategy-lab/data/objective-rescore'
import { OwnerObjectiveCard } from './OwnerObjectiveCard'

afterEach(cleanup)

describe('OwnerObjectiveCard', () => {
  it('两种算法都不过线，Δ年化 / Δ回撤与数据一致，写明快照日期', () => {
    render(<OwnerObjectiveCard />)
    const o = OBJECTIVE.owner
    const verdict = screen.getByTestId('ip-objective-verdict').textContent ?? ''
    expect(verdict).toContain('两种算法都不过线')
    expect(verdict).toContain(`+${o.real.dR.toFixed(1)}`)
    expect(verdict).toContain(`+${o.real.dD.toFixed(1)}`)
    expect(verdict).toContain(`+${o.pureBeta.dD.toFixed(1)}`)
    const table = screen.getByTestId('ip-objective-table')
    expect(within(table).getAllByTestId('ip-objective-status').map(td => td.textContent)).toEqual(['不过线', '不过线'])
    expect(table.textContent).toContain('28.3% / −43.6%')
    expect(table.textContent).toContain('11.0% / −24.5%')
    expect(table.textContent).toContain('11.8% / −66.4%')
    expect(screen.getByTestId('ip-owner-objective').textContent).toContain('2026-12-04')
    expect(screen.getByTestId('ip-owner-objective').textContent).toContain('快照')
  })

  it('危机表：2008 / 2000–02 / 2020 / 2022 与同时最深', () => {
    render(<OwnerObjectiveCard />)
    const rows = within(screen.getByTestId('ip-objective-crises')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(OBJECTIVE.owner.crises.length + 1)
    const text = rows.map(r => r.textContent).join('|')
    for (const v of ['−59.8%', '−54.9%', '−43.8%', '−43.4%', '−69.1%']) expect(text).toContain(v)
  })

  it('读数表：股票 + 加密合计 → 2008 级别估计回撤，只是读数、不是建议；没有 25% 回撤线', () => {
    render(<OwnerObjectiveCard />)
    const rows = within(screen.getByTestId('ip-objective-sizing')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(OBJECTIVE.owner.sizing.length)
    const s80 = OBJECTIVE.owner.sizing.find(r => r.share === 0.8)!
    expect(rows.find(r => r.textContent?.startsWith('80%'))!.textContent).toContain(`−${Math.abs(s80.dd2008).toFixed(1)}%`)
    const all = screen.getByTestId('ip-owner-objective').textContent ?? ''
    expect(all).toContain('不是建议')
    expect(all).not.toContain('25%')
  })
})
