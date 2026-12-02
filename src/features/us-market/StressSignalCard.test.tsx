import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StressSignalCard, { STRESS_CONCLUSION, STRESS_NOTE, StressSignalView, rowsFor, type StressSignalData } from './StressSignalCard'
import { resetDataJsonCache } from '../../utils/dataJson'
import { BOFA_COUNTS, BOFA_ITEMS, EXTRA_PROXIES } from './stressComponents'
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
    expect(Array.from(region.querySelectorAll('.us-stress__hits li')).map(li => li.textContent)).toEqual(['VIX', 'DAX 已实现波动', '黄金波动'])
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

  it('旧文件没有 v2：不显示扩充版那一行，41 项对照照常显示（今天上升按 v1 标）', () => {
    view({ data: sample() })
    expect(document.querySelector('.us-stress__v2')).toBeNull()
    expect(screen.getByText(`美银 41 个分项对照：复刻 19 项 · 扩充版新增 5 项 · 拿不到 17 项`)).toBeTruthy()
    expect(document.querySelectorAll('[data-status="hit"]').length).toBe(0)
  })

  it('有 v2 时：主读数下方显示扩充版参考读数，41 项对照默认折叠、按三类列出并标出今天上升的分项', () => {
    const data = sample()
    data.components = [{ id: 'R1', name: 'VIX', status: 'ok', hit: true }]
    data.v2 = {
      rule: { threshold: 0.4, components: 28 },
      latest: { date: '2026-11-27', share: 0.3333, hits: 9, n: 27, triggered: false, on: false, hitNames: ['VIX', '恒指波动'], missingNames: ['TED 利差'] },
      components: [
        { id: 'R1', name: 'VIX', status: 'ok', hit: true, implied: null, impliedLabel: null },
        { id: 'R3', name: '恒指波动', status: 'ok', hit: true, implied: true, impliedLabel: 'VXFXI' },
        { id: 'C4', name: '欧元区主权利差', status: 'ok', hit: false, implied: null, impliedLabel: null },
        { id: 'F2', name: '商业票据与国债利差', status: 'ok', hit: true, implied: null, impliedLabel: null },
      ],
      episodes: [['2025-04-04', '2025-04-30']],
    }
    view({ data })
    const region = screen.getByRole('region', { name: '美银临界压力信号（复刻）' })
    const line = region.querySelector('.us-stress__v2')!
    expect(line.textContent).toMatch(/扩充版（28 项）33%· 未触发27 项里 9 项在上升/)
    expect(line.textContent).toContain('记录与判断以上面的 23 项复刻为准')
    // 主读数不变
    expect(within(region).getByText(/21 项里 8 项在上升/)).toBeTruthy()
    const details = within(region).getByText(/美银 41 个分项对照/).closest('details')!
    expect(details.open).toBe(false)
    expect(within(details).getByRole('region', { name: '风险分项' }).querySelectorAll('li').length).toBe(29)
    expect(within(details).getByRole('region', { name: '偏斜（对冲需求）分项' }).querySelectorAll('li').length).toBe(8)
    expect(within(details).getByRole('region', { name: '资金流向分项' }).querySelectorAll('li').length).toBe(4)
    expect(within(details).getByRole('region', { name: '不与美银一一对应的代用' }).querySelectorAll('li').length).toBe(4)
    const hsi = within(details).getByText('HSI Imp Vol').closest('li')!
    expect(hsi.textContent).toContain('今天上升')
    expect(hsi.textContent).toContain('VXFXI')
    expect(within(details).getByText('Euro member Bond Spread').closest('li')!.textContent).toMatch(/扩充版新增.*ECB/)
    expect(within(details).getByText('Tibor-OIS').closest('li')!.textContent).toMatch(/拿不到.*付费终端/)
    expect(within(details).getByText('Bond Basis USD').closest('li')!.textContent).toMatch(/已停发/)
    expect(within(details).getByText('商业票据与国债利差').closest('li')!.textContent).toContain('今天上升')
  })

  it('分项明细默认折叠：每项写 10 日前 → 现在、标准化变化与门槛、为什么算压力；按类别分组，说明 41 / 23 / 21 / 28', () => {
    const data = sample()
    data.rule = { threshold: 0.4, components: 23, delta: 0.5 }
    data.components = [
      { id: 'R11', name: '黄金波动', status: 'ok', hit: true, lastObs: '2026-11-27', v: 34.6552, v10: 24.719, z: 2.54, dz: 1.39 },
      { id: 'R1', name: 'VIX', status: 'ok', hit: false, lastObs: '2026-11-27', v: 19.26, v10: 22.91, z: -0.02, dz: -0.48 },
      { id: 'C1', name: 'Baa 与国债利差', status: 'ok', hit: false, lastObs: '2026-11-20', v: 1.56, v10: 1.5, z: -0.98, dz: 0.09 },
      { id: 'F1', name: 'TED 利差', status: 'missing', hit: false, lastObs: '2022-01-21', v: null, v10: null, z: null, dz: null },
    ]
    view({ data })
    const region = screen.getByRole('region', { name: '美银临界压力信号（复刻）' })
    const details = within(region).getByText(/4 个分项怎么变：1 项明显上升 · 2 项没到门槛 · 1 项暂缺/).closest('details')!
    expect(details.open).toBe(false)
    expect(details.textContent).toContain('今天是 8 ÷ 21 = 38%')
    const vol = within(details).getByRole('region', { name: '波动分项' })
    const rows = Array.from(vol.querySelectorAll('li'))
    expect(rows.map(li => li.querySelector('.us-stress__map-name')!.textContent)).toEqual(['黄金波动', 'VIX']) // 按变化从大到小
    expect(rows[0].textContent).toMatch(/10 日前 24\.7 → 现在 34\.7 %/)
    expect(rows[0].textContent).toMatch(/明显上升.*标准化变化 \+1\.39，超过 \+0\.5 算一票 · 现在高于常态 2\.5 个标准差/)
    expect(rows[1].textContent).toMatch(/回落.*标准化变化 −0\.48，还差 0\.98 才算一票 · 现在接近常态/)
    expect(rows[1].textContent).toContain('大家愿意花更多钱买保护')
    const credit = within(details).getByRole('region', { name: '信用分项' })
    expect(credit.textContent).toMatch(/10 日前 1\.50 → 现在 1\.56 个百分点（读数截至 2026-11-20）/)
    expect(within(details).getByRole('region', { name: '资金市场分项' }).textContent).toMatch(/暂缺.*最后一笔读数在 2022-01-21/)
    expect(details.textContent).toMatch(/今天上升的分项集中在：波动 1\/2；信用都没有上升。压力还停在价格波动和避险层面/)
    const counts = within(details).getByRole('region', { name: '分项个数说明' }).textContent!
    expect(counts).toMatch(/41：美银自己的/)
    expect(counts).toMatch(/21：今天有读数/)
  })

  it('41 项对照数据：三类 29 / 8 / 4，ids 都是载荷里的分项 id，拿不到的都写了原因', () => {
    expect(BOFA_COUNTS).toEqual({ total: 41, replicated: 19, added: 5, unavailable: 17, implied: 6 })
    expect(BOFA_ITEMS.filter(i => i.group === 'risk').length).toBe(29)
    expect(BOFA_ITEMS.filter(i => i.group === 'skew').length).toBe(8)
    expect(BOFA_ITEMS.filter(i => i.group === 'flow').length).toBe(4)
    expect(new Set(BOFA_ITEMS.map(i => i.bofa)).size).toBe(41)
    const v2Ids = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'C1', 'C2', 'C3', 'F1', 'F2', 'F3', 'S1', 'S2', 'S3', 'W1', 'R14', 'C4', 'F4', 'S4', 'S5']
    const used = [...BOFA_ITEMS.flatMap(i => i.ids), ...EXTRA_PROXIES.map(x => x.id)]
    expect([...used].sort()).toEqual([...v2Ids].sort()) // 28 个分项各出现一次
    for (const i of BOFA_ITEMS) {
      if (i.status === 'unavailable') expect(i.reason && i.note && i.ids.length === 0).toBeTruthy()
      else expect(i.ids.length).toBe(1)
    }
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
