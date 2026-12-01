import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StressSignalCard, { STRESS_CONCLUSION, STRESS_NOTE, StressSignalView, rowsFor, type StressSignalData } from './StressSignalCard'
import { resetDataJsonCache } from '../../utils/dataJson'
import type { DatasetFreshness } from '../../utils/datasetEnvelope'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  resetDataJsonCache()
})

const sample = (patch: Partial<StressSignalData['latest']> = {}): StressSignalData => ({
  since: '2026-12-01',
  rule: { threshold: 0.4, components: 23 },
  latest: {
    date: '2026-11-27', share: 0.381, hits: 8, n: 21, triggered: false, on: false,
    hitNames: ['VIX', 'DAX 已实现波动', '黄金波动'], missingNames: ['TED 利差', '货币基金流入'], ...patch,
  },
  lastTrigger: { date: '2025-04-21', start: '2025-04-04', share: 0.4545 },
  ofr: { date: '2026-11-27', ratio: 0.77, triggered: false, on: false, k: 1.5 },
  recent: [['2026-11-24', 0.381, 0], ['2026-11-25', null, 0], ['2026-11-27', 0.381, 0]],
  episodes: [['1990-01-24', '1990-02-09'], ['2025-04-04', '2025-05-02']],
  forward: [],
  sources: [{ id: 'fred:DGS10', ok: true, last: '2026-11-27' }],
})

const view = (props: Parameters<typeof StressSignalView>[0]) => render(<MemoryRouter><StressSignalView {...props} /></MemoryRouter>)

describe('StressSignalCard', () => {
  it('显示占比、项数、状态、上升分项、上次触发、OFR 对照与研究结论；明确不改仓位', () => {
    view({ data: sample() })
    const region = screen.getByRole('region', { name: '美银临界压力信号（复刻）' })
    expect(within(region).getByText(/21 项里 8 项在上升/)).toBeTruthy()
    expect(within(region).getAllByText('40% 算触发', { exact: false }).length).toBeGreaterThan(0)
    expect(within(region).getAllByText('未触发').length).toBeGreaterThan(0)
    expect(within(region).getAllByRole('listitem').map(li => li.textContent)).toEqual(['VIX', 'DAX 已实现波动', '黄金波动'])
    expect(within(region).getByText(/暂缺 TED 利差、货币基金流入/)).toBeTruthy()
    expect(within(region).getByText('2025-04-21')).toBeTruthy()
    expect(within(region).getByText(/0\.77 倍标准差/)).toBeTruthy()
    expect(within(region).getByText(STRESS_NOTE, { exact: false })).toBeTruthy()
    expect(within(region).getByText(STRESS_CONCLUSION, { exact: false })).toBeTruthy()
    expect(STRESS_NOTE).toContain('不进综合策略')
    expect(within(region).getByRole('link', { name: '查看研究卡片' }).getAttribute('href')).toBe('/invest/strategy-lab?tab=vol#lab-bofa-css')
    expect(within(region).getByText('距触发线还差 2 个百分点')).toBeTruthy()
    expect(within(region).getByRole('meter', { name: '上升分项占比' }).getAttribute('aria-valuenow')).toBe('38')
    expect(within(region).getByText('触发 2 次')).toBeTruthy()
    // 旧文件没有周度长历史：只有近一年日度，不显示时间范围切换
    expect(within(region).queryByRole('group', { name: '压力信号时间范围' })).toBeNull()
    expect(within(region).getByRole('img', { name: /上升分项占比近一年走势：2026-11-24 至 2026-11-27，最高 38%/ })).toBeTruthy()
    expect(within(region).getByText(/历史信号 2 次/)).toBeTruthy()
    expect(within(region).getByText(/目前还没有新信号/)).toBeTruthy()
  })

  it('触发中、来源失败、数据过期都写明', () => {
    const data = { ...sample({ share: 0.45, hits: 9, n: 20, triggered: true, on: true }), sources: [{ id: 'fred:DTB3', ok: false, last: null, error: 'HTTP 500' }] }
    data.forward = [{ start: '2026-12-04', seenOn: '2026-12-04', share: 0.45, n: 20, hits: [], entry: '2026-12-07', trendOk: false, r21: 0.0312, r63: null }]
    const freshness: DatasetFreshness = { asOf: '2026-11-27', expected: '2026-12-08', lag: 6, unit: 'trading', stale: true, detail: '数据日 2026-11-27，落后 6 个交易日（超过 3 个交易日算过期）' }
    view({ data, freshness })
    expect(screen.getByText(/20 项里 9 项在上升/)).toBeTruthy()
    expect(screen.getByText('已越过触发线')).toBeTruthy()
    expect(document.querySelector('.us-stress__chip')?.getAttribute('data-on')).toBe('true')
    expect(screen.getByText(/本次没取到：fred:DTB3/)).toBeTruthy()
    expect(screen.getByText(/数据已过期/)).toBeTruthy()
    expect(screen.getByText(/2026-12-04 开始（趋势已坏），1 个月 \+3\.1%，3 个月 未满期/)).toBeTruthy()
  })

  it('有周度长历史时可切换时间范围：默认近十年，1990 起显示全部并标出区间内触发次数', () => {
    const data = sample()
    data.recent = [['2026-11-24', 0.381, 0, 1070], ['2026-11-27', 0.381, 0, 1075]]
    data.history = [
      ['1990-01-26', 0.45, 140, 1], ['2008-10-10', 0.8, 200, 1], ['2020-03-13', 0.7, 500, 1], ['2025-04-04', 0.5, 900, 1], ['2026-11-27', 0.381, 1075, 0],
    ]
    data.episodes = [['1990-01-24', '1990-02-09'], ['2008-10-06', '2008-10-24'], ['2020-03-09', '2020-03-27'], ['2025-04-04', '2025-05-02']]
    view({ data })
    const group = screen.getByRole('group', { name: '压力信号时间范围' })
    expect(within(group).getByRole('button', { name: '10 年' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('img', { name: /近十年走势：2020-03-13 至 2026-11-27，最高 70%（2020-03-13）.*区间内触发 2 次/ })).toBeTruthy()
    fireEvent.click(within(group).getByRole('button', { name: '1990 起' }))
    expect(screen.getByRole('img', { name: /1990 年以来走势：1990-01-26 至 2026-11-27，最高 80%（2008-10-10）.*区间内触发 4 次/ })).toBeTruthy()
    fireEvent.click(within(group).getByRole('button', { name: '1 年' }))
    expect(screen.getByRole('img', { name: /近一年走势：2026-11-24 至 2026-11-27/ })).toBeTruthy()
    expect(rowsFor(data, '1y')[0]).toEqual({ d: '2026-11-24', s: 0.381, a: 1070, on: false })
    expect(rowsFor(data, '5y').map(r => r.d)).toEqual(['2025-04-04', '2026-11-27'])
  })

  it('读取失败时显示原因，不显示读数', () => {
    view({ data: null, error: '数据文件缺失' })
    expect(screen.getByText(/压力信号读数暂时拿不到：数据文件缺失/)).toBeTruthy()
  })

  it('自己读取 data/stress-signal.json（带外壳）', async () => {
    const body = {
      schemaVersion: 1, source: [{ id: 'fred', url: null, fetchedAt: null }], asOf: '2026-11-27', generatedAt: '2026-11-28T00:00:00.000Z',
      frequency: 'daily', expectedLagDays: 3, calendar: 'us', units: {}, currency: null, status: 'complete', ...sample(),
    }
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><StressSignalCard /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText(/21 项里 8 项在上升/)).toBeTruthy())
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/stress-signal\.json$/)
  })
})
