import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StressSignalCard, {
  STRESS_CONCLUSION,
  STRESS_MIN_COMPONENTS,
  STRESS_NOTE,
  STRESS_PHASE_LABEL,
  StressSignalView,
  rowsFor,
  stressObsLabel,
  stressPhase,
  type StressSignalData,
} from './StressSignalCard'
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
  rule: { threshold: 0.4, components: 23, delta: 0.5, lookback: 10, onWindow: 10, minComponents: 8 },
  latest: {
    date: '2026-11-27', share: 0.381, hits: 8, n: 21, triggered: false, on: false,
    hitNames: ['VIX', 'DAX 已实现波动', '黄金波动'], missingNames: ['TED 利差', '货币基金流入'], ...patch,
  },
  lastTrigger: { date: '2025-04-21', start: '2025-04-04', share: 0.4545 },
  ofr: { date: '2026-11-25', ratio: 0.77, triggered: false, on: false, k: 1.5 },
  recent: [['2026-11-24', 0.381, 0], ['2026-11-25', null, 0], ['2026-11-27', 0.381, 0]],
  episodes: [['1990-01-24', '1990-02-09'], ['2025-04-04', '2025-05-02']],
  forward: [],
  sources: [{ id: 'fred:DGS10', ok: true, last: '2026-11-27' }],
})

const view = (props: Parameters<typeof StressSignalView>[0]) => render(<MemoryRouter><StressSignalView {...props} /></MemoryRouter>)

describe('stressPhase', () => {
  it('分项不足优先于触线与过期，不能当未触发', () => {
    expect(stressPhase({ share: null, n: 5, triggered: false, on: false })).toBe('insufficient')
    expect(stressPhase({ share: null, n: 21, triggered: true, on: true }, { stale: true })).toBe('insufficient')
    expect(stressPhase({ share: 0.5, n: 7, triggered: false, on: false }, { minComponents: 8 })).toBe('insufficient')
    expect(stressPhase({ share: 0.5, n: 8, triggered: true, on: true })).toBe('cross')
    expect(stressPhase({ share: 0.3, n: 20, triggered: false, on: true })).toBe('carry')
    expect(stressPhase({ share: 0.3, n: 20, triggered: false, on: false }, { stale: true })).toBe('stale')
    expect(stressObsLabel({ share: 0.3, n: 20, triggered: false, on: true })).toBe('延续期内')
  })
})

describe('StressSignalCard', () => {
  it('显示占比、项数、状态、上升分项、上次触线、OFR 独立观测日与研究结论', () => {
    view({ data: sample() })
    const region = screen.getByRole('region', { name: '全球市场有没有突然一起变差' })
    expect(within(region).getByText(/21 项里 8 项在上升/)).toBeTruthy()
    expect(within(region).getByText(/复刻观测日/)).toBeTruthy()
    expect(within(region).getAllByText('40% 算触线', { exact: false }).length).toBeGreaterThan(0)
    expect(within(region).getAllByText(STRESS_PHASE_LABEL.off).length).toBeGreaterThan(0)
    expect(Array.from(region.querySelectorAll('.us-stress__hits li')).map(li => li.textContent)).toEqual(['VIX', 'DAX 已实现波动', '黄金波动'])
    expect(within(region).getByText(/暂缺 TED 利差、货币基金流入/)).toBeTruthy()
    expect(within(region).getByText('2025-04-21')).toBeTruthy()
    expect(within(region).getByText('2026-11-25')).toBeTruthy()
    expect(within(region).getByText(/OFR 观测日，独立于复刻/)).toBeTruthy()
    expect(within(region).getByText(/0\.77 倍标准差/)).toBeTruthy()
    expect(within(region).getByText(STRESS_NOTE, { exact: false })).toBeTruthy()
    expect(within(region).getByText(STRESS_CONCLUSION, { exact: false })).toBeTruthy()
    expect(STRESS_NOTE).toContain('不进综合策略')
    expect(within(region).getByRole('link', { name: '查看研究卡片' }).getAttribute('href')).toBe('/invest/strategy-lab?tab=vol#lab-bofa-css')
    expect(within(region).getByText('距触发线还差 1.9 个百分点')).toBeTruthy()
    expect(within(region).getByRole('meter', { name: '上升分项占比' }).getAttribute('aria-valuenow')).toBe('38.1')
    expect(within(region).getByText('触线段 2 次')).toBeTruthy()
    expect(within(region).queryByRole('group', { name: '压力信号时间范围' })).toBeNull()
    expect(within(region).getByRole('img', { name: /上升分项占比近一年走势：2026-11-24 至 2026-11-27，最高 38%/ })).toBeTruthy()
    expect(within(region).getByText(/历史信号 2 次/)).toBeTruthy()
    expect(within(region).getByText(/目前还没有新信号/)).toBeTruthy()
  })

  it('当日触线与延续期分开标注', () => {
    view({ data: sample({ share: 0.45, hits: 9, n: 20, triggered: true, on: true }) })
    expect(screen.getByText(STRESS_PHASE_LABEL.cross)).toBeTruthy()
    expect(screen.getByText('已达到触发线（当日触线）')).toBeTruthy()
    expect(document.querySelector('.us-stress__chip')?.getAttribute('data-phase')).toBe('cross')

    cleanup()
    view({ data: sample({ share: 0.3, hits: 6, n: 20, triggered: false, on: true }) })
    expect(screen.getByText(STRESS_PHASE_LABEL.carry)).toBeTruthy()
    expect(screen.getByText(/仍处延续期/)).toBeTruthy()
    expect(document.querySelector('.us-stress__chip')?.getAttribute('data-phase')).toBe('carry')
  })

  it('过期不作当前判断；来源失败仍写明', () => {
    const data = { ...sample({ share: 0.45, hits: 9, n: 20, triggered: true, on: true }), sources: [{ id: 'fred:DTB3', ok: false, last: null, error: 'HTTP 500' }] }
    data.forward = [{ start: '2026-12-04', seenOn: '2026-12-04', share: 0.45, n: 20, hits: [], entry: '2026-12-07', trendOk: false, r21: 0.0312, r63: null }]
    const freshness: DatasetFreshness = { asOf: '2026-11-27', expected: '2026-12-08', lag: 6, unit: 'trading', stale: true, detail: '数据日 2026-11-27，落后 6 个交易日（超过 3 个交易日算过期）' }
    view({ data, freshness })
    expect(screen.getByText(/20 项里 9 项在上升/)).toBeTruthy()
    expect(screen.getByText(STRESS_PHASE_LABEL.stale)).toBeTruthy()
    expect(screen.getAllByText(/不作当前判断/).length).toBeGreaterThan(0)
    expect(document.querySelector('.us-stress__chip')?.getAttribute('data-on')).toBe('false')
    expect(document.querySelector('.us-stress__chip')?.getAttribute('data-phase')).toBe('stale')
    expect(screen.getByText(/本次没取到：fred:DTB3/)).toBeTruthy()
    expect(screen.getByText(/2026-12-04 开始（趋势已坏），1 个月 \+3\.1%，3 个月 未满期/)).toBeTruthy()
  })

  it('主读数空缺或有效分项少于8：不显示0%、不标未触发', () => {
    view({ data: sample({ share: null, hits: 0, n: 5, triggered: false, on: false, hitNames: [] }) })
    const region = screen.getByRole('region', { name: '全球市场有没有突然一起变差' })
    expect(within(region).getByText(STRESS_PHASE_LABEL.insufficient)).toBeTruthy()
    expect(within(region).getAllByText(new RegExp(`不足 ${STRESS_MIN_COMPONENTS}`)).length).toBeGreaterThan(0)
    expect(within(region).getAllByText(/不能按 0% 或未触发解读/).length).toBeGreaterThan(0)
    expect(within(region).getByText('—')).toBeTruthy()
    const meter = within(region).getByRole('meter', { name: '上升分项占比' })
    expect(meter.getAttribute('aria-valuenow')).toBeNull()
    expect(meter.getAttribute('aria-valuetext')).toMatch(/分项不足/)
    expect(document.querySelector('.us-stress__chip')?.textContent).not.toBe(STRESS_PHASE_LABEL.off)
    // 即便 on=true，缺主读数仍为分项不足
    cleanup()
    view({ data: sample({ share: null, hits: 0, n: 3, triggered: false, on: true, hitNames: [] }) })
    expect(screen.getByText(STRESS_PHASE_LABEL.insufficient)).toBeTruthy()
    expect(document.querySelector('[data-phase="insufficient"]')).toBeTruthy()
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

  it('旧文件没有 v2：不显示扩充版那一行，41 项对照照常显示（观测日上升按 v1 标）', () => {
    view({ data: sample() })
    expect(document.querySelector('.us-stress__v2')).toBeNull()
    expect(screen.getByText(`美银 41 个分项对照：复刻 19 项 · 扩充版新增 5 项 · 仅供观察 4 项 · 尚未覆盖 13 项`)).toBeTruthy()
    expect(document.querySelectorAll('[data-status="hit"]').length).toBe(0)
  })

  it('有 v2 时：主读数下方显示扩充版参考读数，41 项对照默认折叠、按三类列出并标出观测日上升的分项', () => {
    const data = sample()
    data.components = [{ id: 'R1', name: 'VIX', status: 'ok', hit: true }]
    data.v2 = {
      rule: { threshold: 0.4, components: 28, minComponents: 8, onWindow: 10 },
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
    const region = screen.getByRole('region', { name: '全球市场有没有突然一起变差' })
    const line = region.querySelector('.us-stress__v2')!
    expect(line.textContent).toMatch(/扩充版（28 项）33\.3%· 未触发/)
    expect(line.textContent).toMatch(/延续期/)
    expect(line.textContent).toContain('记录与判断以上面的 23 项复刻为准')
    expect(within(region).getByText(/21 项里 8 项在上升/)).toBeTruthy()
    const details = within(region).getByText(/美银 41 个分项对照/).closest('details')!
    expect(details.open).toBe(false)
    expect(within(details).getByRole('region', { name: '风险分项' }).querySelectorAll('li').length).toBe(29)
    expect(within(details).getByRole('region', { name: '偏斜（对冲需求）分项' }).querySelectorAll('li').length).toBe(8)
    expect(within(details).getByRole('region', { name: '资金流向分项' }).querySelectorAll('li').length).toBe(4)
    expect(within(details).getByRole('region', { name: '不与美银一一对应的代用' }).querySelectorAll('li').length).toBe(4)
    const hsi = within(details).getByText('HSI Imp Vol').closest('li')!
    expect(hsi.textContent).toContain('观测日上升')
    expect(hsi.textContent).toContain('VXFXI')
    expect(within(details).getByText('Euro member Bond Spread').closest('li')!.textContent).toMatch(/扩充版新增.*ECB/)
    expect(within(details).getByText('Tibor-OIS').closest('li')!.textContent).toMatch(/尚未覆盖.*付费终端/)
    expect(within(details).getByText('Bond Basis USD').closest('li')!.textContent).toMatch(/已停发/)
    expect(within(details).getByText('商业票据与国债利差').closest('li')!.textContent).toContain('观测日上升')
  })

  it('v2 分项不足时也不按未触发或0%', () => {
    const data = sample()
    data.v2 = {
      rule: { threshold: 0.4, components: 28, minComponents: 8 },
      latest: { date: '2026-11-27', share: null, hits: 0, n: 4, triggered: false, on: false, hitNames: [], missingNames: ['TED 利差'] },
      components: [],
      episodes: [],
    }
    view({ data })
    const line = document.querySelector('.us-stress__v2')!
    expect(line.getAttribute('data-phase')).toBe('insufficient')
    expect(line.textContent).toMatch(/分项不足/)
    expect(line.textContent).toMatch(/不能按 0% 或未触发解读/)
    expect(line.textContent).not.toMatch(/· 未触发\d/)
  })

  it('分项明细默认折叠：每项写 10 个交易日前 → 当日、标准化变化与门槛、为什么算压力；按类别分组，说明 41 / 23 / 21 / 28', () => {
    const data = sample()
    data.rule = { threshold: 0.4, components: 23, delta: 0.5, minComponents: 8 }
    data.components = [
      { id: 'R11', name: '黄金波动', status: 'ok', hit: true, lastObs: '2026-11-27', v: 34.6552, v10: 24.719, z: 2.54, dz: 1.39 },
      { id: 'R1', name: 'VIX', status: 'ok', hit: false, lastObs: '2026-11-27', v: 19.26, v10: 22.91, z: -0.02, dz: -0.48 },
      { id: 'C1', name: 'Baa 与国债利差', status: 'ok', hit: false, lastObs: '2026-11-20', v: 1.56, v10: 1.5, z: -0.98, dz: 0.09 },
      { id: 'F1', name: 'TED 利差', status: 'missing', hit: false, lastObs: '2022-01-21', v: null, v10: null, z: null, dz: null },
    ]
    view({ data })
    const region = screen.getByRole('region', { name: '全球市场有没有突然一起变差' })
    const details = within(region).getByText(/4 个分项怎么变：1 项明显上升 · 2 项没到门槛 · 1 项暂缺/).closest('details')!
    expect(details.open).toBe(false)
    expect(details.textContent).toContain('观测日是 8 ÷ 21 = 38.1%')
    const vol = within(details).getByRole('region', { name: '波动分项' })
    const rows = Array.from(vol.querySelectorAll('li'))
    expect(rows.map(li => li.querySelector('.us-stress__map-name')!.textContent)).toEqual(['黄金波动', 'VIX'])
    expect(rows[0].textContent).toMatch(/10 个交易日前 24\.7 → 当日 34\.7 %/)
    expect(rows[0].textContent).toMatch(/明显上升.*标准化变化 \+1\.39，超过 \+0\.5 算一票 · 当日高于常态 2\.5 个标准差/)
    expect(rows[1].textContent).toMatch(/回落.*标准化变化 −0\.48，还差 0\.98 才算一票 · 当日接近常态/)
    expect(rows[1].textContent).toContain('大家愿意花更多钱买保护')
    const credit = within(details).getByRole('region', { name: '信用分项' })
    expect(credit.textContent).toMatch(/10 个交易日前 1\.50 → 当日 1\.56 个百分点（读数截至 2026-11-20）/)
    expect(within(details).getByRole('region', { name: '资金市场分项' }).textContent).toMatch(/暂缺.*最后一笔读数在 2022-01-21/)
    expect(details.textContent).toMatch(/观测日上升的分项集中在：波动 1\/2；信用都没有上升。有读数的信用或资金分项中/)
    const counts = within(details).getByRole('region', { name: '分项个数说明' }).textContent!
    expect(counts).toMatch(/41：美银自己的/)
    expect(counts).toMatch(/21：观测日有读数/)
  })

  it('41 项对照数据：三类 29 / 8 / 4，ids 都是载荷里的分项 id，拿不到的都写了原因', () => {
    expect(BOFA_COUNTS).toEqual({ total: 41, replicated: 19, added: 5, reference: 4, unavailable: 13, implied: 6 })
    expect(BOFA_ITEMS.filter(i => i.group === 'risk').length).toBe(29)
    expect(BOFA_ITEMS.filter(i => i.group === 'skew').length).toBe(8)
    expect(BOFA_ITEMS.filter(i => i.group === 'flow').length).toBe(4)
    expect(new Set(BOFA_ITEMS.map(i => i.bofa)).size).toBe(41)
    const v2Ids = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'C1', 'C2', 'C3', 'F1', 'F2', 'F3', 'S1', 'S2', 'S3', 'W1', 'R14', 'C4', 'F4', 'S4', 'S5']
    const used = [...BOFA_ITEMS.flatMap(i => i.ids), ...EXTRA_PROXIES.map(x => x.id)]
    expect([...used].sort()).toEqual([...v2Ids].sort())
    for (const i of BOFA_ITEMS) {
      if (i.status === 'unavailable') expect(i.reason && i.note && i.ids.length === 0).toBeTruthy()
      else if (i.status === 'reference') {
        expect(i.ids).toEqual([])
        expect(i.reference && i.proxy).toBeTruthy()
      } else expect(i.ids.length).toBe(1)
    }
  })

  it('读取失败时显示原因，不显示读数', () => {
    view({ data: null, error: '数据文件缺失' })
    expect(screen.getByText(/压力信号读数暂时拿不到：数据文件缺失/)).toBeTruthy()
  })

  it.each(['日期错位','比例错位','缺少分项'])('损坏快照不呈现触发判断 · %s',async issue=>{
    const body = {
      schemaVersion: 1, source: [{ id: 'fred', url: null, fetchedAt: null }], asOf: '2026-11-27', generatedAt: '2026-11-28T00:00:00.000Z',
      frequency: 'daily', expectedLagDays: 3, calendar: 'us', units: {}, currency: null, status: 'complete', ...sample(),
    }
    if (issue === '日期错位') body.asOf = '2026-11-26'
    if (issue === '比例错位') body.latest.share = 0.02
    if (issue === '缺少分项') Reflect.deleteProperty(body.latest, 'hitNames')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body)))
    render(<MemoryRouter><StressSignalCard /></MemoryRouter>)
    expect(await screen.findByText(/压力信号读数暂时拿不到：数据结构异常/)).toBeTruthy()
    expect(screen.queryByRole('meter')).toBeNull()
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
