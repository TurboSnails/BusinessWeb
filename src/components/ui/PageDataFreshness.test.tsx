import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PageDataFreshness } from './index'
import { datasetFreshness } from '../../utils/datasetEnvelope'

afterEach(cleanup)

const now = new Date('2026-11-30T18:00:00Z')

describe('PageDataFreshness datasets', () => {
  it('逐项显示数据日；过期的标「已过期」并写明落后多少', () => {
    render(<PageDataFreshness datasets={[
      { label: '美股行情', freshness: datasetFreshness({ asOf: '2026-11-27', calendar: 'us', expectedLagDays: 3 }, now) },
      { label: '林奇分类 PE', freshness: datasetFreshness({ asOf: '2026-11-18', calendar: 'us', expectedLagDays: 3 }, now) },
    ]} />)
    const note = screen.getByRole('note', { name: '数据更新时间' })
    expect(note.textContent).toContain('美股行情 2026-11-27')
    expect(note.textContent).toContain('林奇分类 PE 2026-11-18')
    expect(screen.getAllByText('已过期')).toHaveLength(1)
    expect(note.textContent).toContain('落后 6 个交易日（超过 3 个交易日算过期）')
    expect(note.querySelector('[data-stale="true"]')?.textContent).toContain('林奇分类 PE')
  })

  it('读取失败显示原因（如文件缺失），还没读到的不占位；全空时不渲染', () => {
    const { container, rerender } = render(<PageDataFreshness datasets={[{ label: 'DCF 预填库价格', freshness: null }]} />)
    expect(container.innerHTML).toBe('')
    rerender(<PageDataFreshness datasets={[{ label: 'DCF 预填库价格', freshness: null, error: '数据文件缺失' }]} />)
    expect(screen.getByRole('note').textContent).toContain('DCF 预填库价格 数据文件缺失')
  })

  it('status=partial 或任一市场过期时显示「部分数据未更新」', () => {
    const { unmount } = render(<PageDataFreshness datasets={[{
      label: 'DCF 预填库价格',
      freshness: datasetFreshness({ asOf: '2026-11-27', calendar: 'us', expectedLagDays: 3, status: 'partial' }, now),
    }]} />)
    expect(screen.getByText('部分数据未更新')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('部分数据未更新，其余是最新的（数据日 2026-11-27）')
    unmount()

    render(<PageDataFreshness datasets={[{
      label: '林奇分类 PE',
      freshness: datasetFreshness({ asOf: '2026-11-27', calendar: 'us', expectedLagDays: 3, asOfByMarket: { us: '2026-11-27', cn: '2026-11-20', hk: '2026-11-27' } }, now),
    }]} />)
    expect(screen.getByText('部分数据未更新')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toContain('A 股：数据日 2026-11-20')
    expect(screen.queryByText('已过期')).toBeNull()
    expect(document.querySelector('[data-stale="true"]')?.textContent).toContain('林奇分类 PE')
  })
})
