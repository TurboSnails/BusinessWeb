// @ts-ignore 测试在 Node 中运行
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import Monitor, { mergeSnapshot } from '../../pages/Monitor'
import { INDICATORS, toneOf } from './indicators'
import { computeStage } from './stages'
import { OverviewView, StagesView } from './MacroViews'
import { buildDigest } from './digest'
import type { MacroSnapshot } from './indicators'
import { CN_INDICATORS, type CnKey } from './china'

const snapshot = JSON.parse(readFileSync(resolve('public/data/macro-us.json'), 'utf8')) as MacroSnapshot
const cnSnapshot = JSON.parse(readFileSync(resolve('public/data/macro-cn.json'), 'utf8')) as MacroSnapshot<CnKey>
beforeAll(() => {
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('macro-cn') ? cnSnapshot : snapshot) }) as Response))
})
afterEach(() => { cleanup(); vi.useRealTimers() })
const renderAt = (path = '/monitor') => render(<MemoryRouter initialEntries={[path]}><Monitor /></MemoryRouter>)

describe('宏观指标规则', () => {
  it('越高越差与越低越差都能正确打灯，背景指标不打分', () => {
    const vix = INDICATORS.find(i => i.key === 'vix')!
    const gdp = INDICATORS.find(i => i.key === 'gdp')!
    const unrate = INDICATORS.find(i => i.key === 'unrate')!
    expect([toneOf(vix, 15), toneOf(vix, 22), toneOf(vix, 35)]).toEqual(['green', 'yellow', 'red'])
    expect([toneOf(gdp, 2.5), toneOf(gdp, 1), toneOf(gdp, -0.5)]).toEqual(['green', 'yellow', 'red'])
    expect(toneOf(unrate, 4.2)).toBe('gray')
  })

  it('阶段分数：多项红灯进入危机', () => {
    expect(computeStage({ sahm: 0.1, claims: 20, hy: 300, vix: 15, dd: 2 }).stage.name).toBe('常态')
    expect(computeStage({ sahm: 0.6, claims: 32, hy: 550, vix: 35, dd: 25 }).stage.name).toBe('危机')
  })

  it('实时刷新返回较短历史时保留原长历史，不降低分位样本', () => {
    const old = { ...snapshot, series: { putCall: { ...snapshot.series.vix, long: [['2020-01-01', 1], ['2020-02-01', 1.2]] as [string, number][] } } }
    const fresh = { ...snapshot, series: { putCall: { ...snapshot.series.vix, long: [['2020-02-01', 1.2]] as [string, number][] } } }
    expect(mergeSnapshot(old, fresh)?.series.putCall.long).toEqual(old.series.putCall.long)
  })

  it('旧观测不能覆盖较新的已知读数，缺项不能保留上次实时标记', () => {
    const old = { ...snapshot, series: { ...snapshot.series, vix: { ...snapshot.series.vix, live: true } } }
    const vix = { ...old.series.vix, latest: { date: '2000-01-01', value: 99 } }
    const next = mergeSnapshot(old, { ...snapshot, series: { ...snapshot.series, vix } })!
    expect(next.series.vix.latest).toEqual(old.series.vix.latest)
    expect(next.series.vix.live).toBe(false)
    const partial = { ...snapshot, series: { ...snapshot.series } }
    Reflect.deleteProperty(partial.series, 'vix')
    expect(mergeSnapshot(old, partial)?.series.vix.live).toBe(false)
  })

  it('中美快照覆盖所有指标且每项都有日期和走势', () => {
    for (const [set, snap] of [[INDICATORS, snapshot], [CN_INDICATORS, cnSnapshot]] as const) {
      for (const i of set) {
        const s = (snap.series as Record<string, MacroSnapshot['series']['gdp']>)[i.key]
        expect(s.latest.date, i.key).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(s.history.length, i.key).toBeGreaterThan(4)
      }
    }
  })

  it('HY 利差 320bp 附近不再亮黄灯；KRE 计入阶段信号', () => {
    const hy = INDICATORS.find(i => i.key === 'hy')!
    expect(toneOf(hy, 324)).toBe('green')
    expect(toneOf(hy, 450)).toBe('yellow')
    expect(computeStage({ sahm: 0, claims: 20, hy: 324, vix: 16, dd: 1, kre: 4 }).score).toBe(2)
  })
})

describe('宏观温度页面', () => {
  it('总览：异常的信号露在外面，正常的收起；参照价格等各块默认收起', () => {
    const { container } = render(<MemoryRouter><OverviewView snap={snapshot} cn={null} /></MemoryRouter>)
    const signals = screen.getByRole('region', { name: '六项风险信号' })
    const normal = signals.querySelector<HTMLDetailsElement>('details.risk-normal')
    if (normal) {
      expect(normal.open).toBe(false)
      expect(normal.querySelector('.risk-tag--red, .risk-tag--yellow, .risk-tag--gray')).toBeNull()
    }
    for (const tag of signals.querySelectorAll('.risk-tag--red, .risk-tag--yellow, .risk-tag--gray')) {
      expect(tag.closest('.risk-normal')).toBeNull()
    }
    const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds.length).toBeGreaterThanOrEqual(3)
    expect(folds.some(f => f.open)).toBe(false)
    expect(container.querySelector('#macro-assets .pf-plain')?.textContent).toContain('只作参考')
  })

  it('四个主入口兼容原市场链接，切换后恢复上次选择的地区', async () => {
    renderAt('/monitor?tab=cn')
    const nav = within(screen.getByRole('tablist', { name: '宏观温度栏目' }))
    expect(nav.getAllByRole('tab').map(t => t.textContent)).toEqual(['风险总览', '地区数据', '经济周期', '方法'])
    expect(screen.getByRole('button', { name: '中国宏观' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(nav.getByRole('tab', { name: '风险总览' }))
    const signals = await screen.findByRole('region', { name: '六项风险信号' })
    expect(signals.querySelectorAll('details:not(.risk-normal)')).toHaveLength(6)
    fireEvent.click(nav.getByRole('tab', { name: '地区数据' }))
    expect(screen.getByRole('button', { name: '中国宏观' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('默认显示温度总览：风险预算阶段、数据日期与使用原则', async () => {
    // 按快照生成那天看：过几天没更新时会改成「数据要先核对」，那条在别处测
    vi.useFakeTimers({ toFake: ['Date'], now: new Date((snapshot as unknown as { generatedAt: string }).generatedAt) })
    renderAt()
    const hero = await screen.findByRole('region', { name: '风险预算阶段' })
    const title = within(hero).getByRole('heading', { level: 2 }).textContent
    if (within(hero).queryByText(/阶段：预警/)) expect(title).toBe('美国市场出现预警，先暂停新买个股')
    else expect(title).toMatch(/出事/)
    expect(hero.textContent).toMatch(/阶段：(常态|预警|防御|危机)/)
    expect(hero.textContent).toContain('要做什么：')
    expect(screen.getByText(/美国数据更新于/)).toBeTruthy()
    expect(screen.getByText(/不做空、不加杠杆/)).toBeTruthy()
  })

  it('缺项时总览、阶段说明与模型输入一致保留有效信号，暂缓判断', () => {
    const partial = { ...snapshot, series: { ...snapshot.series } }
    Reflect.deleteProperty(partial.series, 'vix')
    const overview = render(<MemoryRouter><OverviewView snap={partial} cn={null} /></MemoryRouter>)
    const hero = within(screen.getByRole('region', { name: '风险预算阶段' }))
    expect(hero.getByText('信号还没到齐')).toBeTruthy()
    expect(hero.getByText('5/6 个信号有数据')).toBeTruthy()
    expect(hero.queryByText('这个阶段做什么')).toBeNull()
    overview.unmount()
    render(<MemoryRouter><StagesView snap={partial} /></MemoryRouter>)
    expect(screen.getByText(/信号待补全，已取得 5\/6 项/)).toBeTruthy()
    expect(screen.queryByText('当前', { selector: 'span' })).toBeNull()
    expect(buildDigest(partial, null).stage).toMatchObject({ name: '信号待补全', score: null, thisStageDoes: [], thisStageDoesNot: [] })
    expect(buildDigest(snapshot, null).stage.thisStageDoes.length).toBeGreaterThan(0)
  })

  it('美国、中国宏观每项指标都有走势图和数据日期', async () => {
    renderAt('/monitor?tab=us')
    expect((await screen.findAllByRole('img', { name: /走势/ })).length).toBe(INDICATORS.length)
    cleanup()
    renderAt('/monitor?tab=cn')
    expect((await screen.findAllByRole('img', { name: /走势/ })).length).toBe(CN_INDICATORS.length)
    expect(screen.getByText(/中国数据更新于/)).toBeTruthy()
  })

  it('刷新最新数据：实时结果覆盖快照，没拉到的项沿用快照', async () => {
    const fresh = { ...snapshot, fetchedAt: '2026-10-05T11:00:00.000Z', series: { vix: { ...snapshot.series.vix, latest: { date: snapshot.series.vix.latest.date, value: 33.3 } } } }
    const fetcher = vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('/api/macro') ? { us: fresh, cn: { ...cnSnapshot, series: {} }, warnings: ['gdp：超时'] } : String(url).includes('macro-cn') ? cnSnapshot : snapshot) }) as Response)
    vi.stubGlobal('fetch', fetcher)
    renderAt('/monitor?tab=us')
    await screen.findAllByRole('img', { name: /走势/ })
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    expect(await screen.findByText(/已刷新：实时数据拉取于/)).toBeTruthy()
    expect(screen.getByText('33.3')).toBeTruthy()
    expect(screen.getAllByRole('img', { name: /走势/ }).length).toBe(INDICATORS.length)
    expect(screen.getByText(/1 项没拉到，沿用快照/)).toBeTruthy()
  })

  it('方法页签只有阶段与动作、指标说明，旧版存档已删除', async () => {
    renderAt('/monitor')
    fireEvent.click(screen.getByRole('tab', { name: '方法' }))
    const group = await screen.findByRole('group', { name: '方法子栏目' })
    expect(Array.from(group.querySelectorAll('button')).map(b => b.textContent)).toEqual(['阶段与动作', '指标说明'])
    expect(screen.queryByRole('button', { name: '旧版存档' })).toBeNull()
  })

  it('旧地址 valuation / spread 跳到指数估值页', () => {
    function Loc(): JSX.Element {
      const loc = useLocation()
      return <p data-testid="dest">{loc.pathname}{loc.search}</p>
    }
    render(
      <MemoryRouter initialEntries={['/monitor?tab=valuation']}>
        <Routes>
          <Route path="/monitor" element={<Monitor />} />
          <Route path="/invest/index-valuation" element={<Loc />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('dest').textContent).toBe('/invest/index-valuation')
    cleanup()
    render(
      <MemoryRouter initialEntries={['/monitor?tab=spread&mkt=us']}>
        <Routes>
          <Route path="/monitor" element={<Monitor />} />
          <Route path="/invest/index-valuation" element={<Loc />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('dest').textContent).toBe('/invest/index-valuation?tab=spread&mkt=us')
  })

  it('旧方法地址 stages / guide 落到方法子项，archive 与 m=archive 落到阶段与动作', async () => {
    renderAt('/monitor?tab=stages')
    expect(screen.getByRole('tab', { name: '方法' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: '阶段与动作' }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByRole('group', { name: '方法子栏目' })).toBeTruthy()
    expect(await screen.findByRole('region', { name: '阶段信号' })).toBeTruthy()
    cleanup()
    renderAt('/monitor?tab=guide')
    expect(screen.getByRole('tab', { name: '方法' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: '指标说明' }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByText('为什么只看这些')).toBeTruthy()
    cleanup()
    for (const url of ['/monitor?tab=archive', '/monitor?tab=method&m=archive&old=execution']) {
      renderAt(url)
      expect(screen.getByRole('tab', { name: '方法' }).getAttribute('aria-selected')).toBe('true')
      expect(screen.getByRole('button', { name: '阶段与动作' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.queryByRole('button', { name: '旧版存档' })).toBeNull()
      expect(await screen.findByRole('region', { name: '阶段信号' })).toBeTruthy()
      cleanup()
    }
  })
})
