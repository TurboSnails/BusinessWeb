import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildCycleView } from '../features/macro-masters/cycleView'
import { HORIZON_LABELS, MODE_HINTS, MODE_LABELS, TEMPERATURE_LABELS } from '../features/macro-masters/chips'
import { MASTERS } from '../features/macro-masters/masters'
import { READING_LABELS } from '../features/macro-masters/readings'
import type { Reading, ReadingKey } from '../features/macro-masters/types'
import { CAPE_NOTE } from '../features/macro-masters/OverviewNow'
import MacroMasters, { MACRO_MASTERS_FOOTER, MACRO_MASTERS_LEAD } from './MacroMasters'

vi.mock('../features/macro-posture/composite/SummaryCard', () => ({
  default: () => <section aria-label="本站宏观攻守结论"><h2>本站宏观攻守结论</h2></section>,
}))

const composite = vi.hoisted(() => ({ state: { status: 'loading' } as unknown }))
vi.mock('../features/macro-posture/composite/load', async orig => ({
  ...(await orig<typeof import('../features/macro-posture/composite/load')>()),
  useCompositePosture: () => composite.state,
}))

vi.mock('../features/macro-masters/changes', async () => {
  const actual = await vi.importActual<typeof import('../features/macro-masters/changes')>('../features/macro-masters/changes')
  return { ...actual, useMastersHistory: vi.fn(() => ({ status: 'error' })) }
})

vi.mock('../features/macro-masters/readings', async () => {
  const actual = await vi.importActual<typeof import('../features/macro-masters/readings')>('../features/macro-masters/readings')
  return {
    ...actual,
    useReadings: vi.fn(),
  }
})

import { useReadings, type SeriesMap } from '../features/macro-masters/readings'
import { useMastersHistory } from '../features/macro-masters/changes'

const mockedUse = vi.mocked(useReadings)
const mockedHistory = vi.mocked(useMastersHistory)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function reading(key: ReadingKey, value: number, extras: Partial<Reading> = {}): Reading {
  return {
    key,
    label: key,
    value,
    unit: '%',
    date: '2026-11-20',
    source: 'https://fred.stlouisfed.org/series/TEST',
    ...extras,
  }
}

const fixtureReadings: Partial<Record<ReadingKey, Reading | null>> = {
  spxVs200dma: reading('spxVs200dma', -5.96),
  spxDrawdown: reading('spxDrawdown', -11.62),
  spxAbove200: reading('spxAbove200', 48.7),
  netNewHighs: reading('netNewHighs', -5.21),
  hySpread: reading('hySpread', 352, {
    unit: 'bp',
    prior: { value: 340, date: '2026-10-20' },
    direction: 'up',
    percentile: 49,
    percentileYears: 10,
  }),
  baaAaa: reading('baaAaa', 80, { unit: 'bp' }),
  cccSpread: reading('cccSpread', 1354, {
    unit: 'bp', weeklyPosition: { percentile: 96, since: '2023-12', weeks: 157 },
  }),
  policyRate: reading('policyRate', 3.9, {
    unit: '%',
    lastMove: { date: '2026-09-17', from: 3.65, to: 3.9 },
    moveRun: { direction: 'up', count: 1, total: 0.25, startLevel: 3.65, since: '2026-09-17' },
  }),
  realYield10: reading('realYield10', 1.8),
  tenYear: reading('tenYear', 4.2),
  nfci: reading('nfci', -0.478, { unit: '点', frequency: 'weekly', date: '2026-11-13' }),
  netLiquidity: reading('netLiquidity', 5824.5, {
    unit: '十亿美元',
    frequency: 'weekly',
    date: '2026-11-18',
    direction: 'flat',
  }),
  epsRevision: reading('epsRevision', 3.3),
  sahm: reading('sahm', 0, { unit: '个百分点', frequency: 'monthly', date: '2026-10-01' }),
  unrate: reading('unrate', 4.1, { frequency: 'monthly', date: '2026-10-01' }),
  forwardPe: reading('forwardPe', 22, { unit: '倍', percentile: 88, percentileYears: 10, percentileSince: '2016-12' }),
  erpProxy: reading('erpProxy', 2.1, { unit: '个百分点', percentile: 12, percentileYears: 10 }),
  buffett: reading('buffett', 180, {
    frequency: 'quarterly',
    date: '2026-04-01',
    longPercentile: 95.7,
    longPercentileSince: 1947,
  }),
  indpro6m: reading('indpro6m', 1.19, { frequency: 'monthly', date: '2026-10-01' }),
  corePce: reading('corePce', 3.26, { frequency: 'monthly', date: '2026-10-01' }),
  curve10y3m: reading('curve10y3m', 0.85, { unit: '个百分点', frequency: 'monthly', date: '2026-11-01' }),
  fearGreed: reading('fearGreed', 9.67, { unit: '点' }),
  vix: reading('vix', 35.89, { unit: '点' }),
  putCall: reading('putCall', 1.1),
  retailBullBear: reading('retailBullBear', -20),
  fedAssets: reading('fedAssets', 6741, {
    unit: '十亿美元',
    direction: 'up',
    percentile: 70,
  }),
  debtService: reading('debtService', 11, {
    frequency: 'quarterly',
    date: '2026-06-30',
    direction: 'up',
    percentile: 60,
    percentileYears: 10,
  }),
  copper: reading('copper', 4.5, { unit: '美元/磅', direction: 'down' }),
  copperGold: reading('copperGold', 0.12),
  managerCash: reading('managerCash', 4.2, { stale: true, date: '2025-01-01' }),
  mcclellan: reading('mcclellan', 0.1, { unit: '点' }),
}

function renderPage(path = '/invest/macro-masters') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MacroMasters />
    </MemoryRouter>,
  )
}

function daily(from: string, to: string, start: number, end: number): [string, number][] {
  const out: [string, number][] = []
  const a = Date.parse(`${from}T12:00:00Z`)
  const b = Date.parse(`${to}T12:00:00Z`)
  const days = Math.round((b - a) / 86_400_000)
  for (let i = 0; i <= days; i += 1) {
    out.push([new Date(a + i * 86_400_000).toISOString().slice(0, 10), Math.round((start + ((end - start) * i) / days) * 10_000) / 10_000])
  }
  return out
}

const fixtureSeries: SeriesMap = {
  spx: daily('2026-10-01', '2026-11-20', 6000, 5700),
  hySpread: daily('2026-10-01', '2026-11-20', 320, 352),
  tenYear: daily('2026-10-01', '2026-11-20', 4.2, 4.2),
  dxy: daily('2026-10-01', '2026-11-20', 100, 103),
  copperGold: daily('2026-10-01', '2026-11-20', 0.0016, 0.0015),
  wti: daily('2026-10-01', '2026-11-20', 80, 70),
  corePce: [['2026-07-01', 3.0], ['2026-08-01', 3.05], ['2026-09-01', 3.14], ['2026-10-01', 3.26]],
  curve10y3m: [['2026-10-01', 1.08], ['2026-11-01', 0.85]],
}

function mockOk(extra: Partial<typeof fixtureReadings> = {}, failedSources: string[] = []) {
  mockedUse.mockReturnValue({
    state: 'ok',
    asOf: '2026-11-20',
    readings: { ...fixtureReadings, ...extra },
    failedSources,
    series: fixtureSeries,
  })
}

function openCompare() {
  fireEvent.click(screen.getByRole('button', { name: /展开指标对照表/ }))
}

describe('MacroMasters 总览页', () => {
  it('加载中：合并大师节、指标表加载态；不出当前位置结论', () => {
    mockedUse.mockReturnValue({ state: 'loading' })
    renderPage()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('宏观大师怎么看周期')
    expect(screen.getByText(MACRO_MASTERS_LEAD)).toBeTruthy()
    expect(screen.getByText(MACRO_MASTERS_FOOTER)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '现在的位置' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '八个方面，一个一个看' })).toBeNull()
    const mastersSection = screen.getByRole('heading', { name: '九位大师：现在怎么看，靠不靠谱' }).closest('section')!
    expect(screen.queryByRole('heading', { name: '这九位靠不靠谱' })).toBeNull()
    for (const master of MASTERS) {
      expect(within(mastersSection).getByText(master.name)).toBeTruthy()
      expect(within(mastersSection).getByText(new RegExp(`适合回答：${master.track.bestFor}`))).toBeTruthy()
    }
    expect(screen.getAllByText(/加载中/).length).toBeGreaterThan(0)
  })

  it('全部失败：错误提示、不出结论，大师节仍可展开靠不靠谱', () => {
    mockedUse.mockReturnValue({ state: 'error', message: '网络中断' })
    renderPage()
    expect(screen.getByRole('alert').textContent).toBe(
      '读数加载失败（网络中断）。本站暂不出当前位置结论，下方仍可看各位的方法与可靠性。',
    )
    expect(screen.queryByRole('heading', { name: '现在的位置' })).toBeNull()
    const mastersSection = screen.getByRole('heading', { name: '九位大师：现在怎么看，靠不靠谱' }).closest('section')!
    const row = within(mastersSection).getByText(MASTERS[0].name).closest('li')!
    fireEvent.click(within(row).getByRole('button'))
    expect(within(row).getByText(MASTERS[0].track.testability)).toBeTruthy()
    expect(within(row).getAllByRole('link', { name: /看他的完整方法/ })[0].getAttribute('href'))
      .toBe(`/invest/macro-masters/${MASTERS[0].slug}`)
  })

  it('成功：档位、维度展开、合并大师节、指标筛选与历史位置', () => {
    mockOk()
    const expected = buildCycleView(fixtureReadings)
    renderPage()

    const now = screen.getByRole('heading', { name: '现在的位置' })
    const summary = screen.getByRole('heading', { name: '本站宏观攻守结论' })
    expect(summary.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: '查看本站综合攻守结论与回测' }).getAttribute('href')).toBe('/invest/macro-posture')
    expect(screen.getByText(`大师规则映射：${expected.posture.label}`)).toBeTruthy()
    expect(screen.queryByText('短线攻守：按大师规则映射，非本站综合结论。')).toBeNull()
    expect(screen.getByText(`美股市场状态：${expected.phase.name}`)).toBeTruthy()
    expect(screen.getByText(expected.posture.meaning)).toBeTruthy()
    expect(screen.getByText(expected.phase.summary)).toBeTruthy()
    expect(screen.getByText('置信度低')).toBeTruthy()
    expect(screen.getByText(/数据快照 2026-11-20/)).toBeTruthy()
    expect(screen.getByRole('navigation', { name: '页内导航' })).toBeTruthy()

    const dimRoot = screen.getByRole('heading', { name: '八个方面，一个一个看' }).closest('section')!
    const dimTable = within(dimRoot).getByRole('region', { name: '分维度证据表' })
    for (const dim of expected.dimensions) {
      expect(within(dimTable).getByText(dim.name)).toBeTruthy()
      expect(within(dimTable).getByText(dim.summary)).toBeTruthy()
    }
    for (const horizon of ['short', 'medium', 'long', 'contrarian'] as const) {
      expect(within(dimTable).getByText(HORIZON_LABELS[horizon])).toBeTruthy()
    }
    expect(dimTable.querySelectorAll('tbody')).toHaveLength(4)

    const trendRow = within(dimTable).getByText('趋势').closest('tr')!
    fireEvent.click(trendRow)
    expect(trendRow.getAttribute('aria-expanded')).toBe('true')
    const trendPanel = document.getElementById('mm-dim-panel-trend')!
    expect(trendPanel.textContent).toContain('判定口径')
    expect(within(trendPanel).getAllByRole('button', { name: '在指标表里看' }).length).toBeGreaterThan(0)
    fireEvent.keyDown(trendRow, { key: 'Enter' })
    expect(trendRow.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trendRow)
    fireEvent.click(within(dimRoot).getByRole('button', { name: '全部收起' }))
    expect(trendRow.getAttribute('aria-expanded')).toBe('false')

    const mastersSection = screen.getByRole('heading', { name: '九位大师：现在怎么看，靠不靠谱' }).closest('section')!
    expect(within(mastersSection).getByText(/不打分、不排名/)).toBeTruthy()
    expect(within(mastersSection).getAllByText(MODE_LABELS.rule).length).toBeGreaterThan(0)
    expect(within(mastersSection).getByText(MODE_HINTS.checklist)).toBeTruthy()
    expect(within(mastersSection).getAllByText(/线索：/).length).toBe(3)
    const marksMaster = MASTERS.find(m => m.slug === 'marks')!
    const marksRow = within(mastersSection).getByText(marksMaster.name).closest('li')!
    fireEvent.click(within(marksRow).getByRole('button'))
    expect(within(marksRow).getAllByText(TEMPERATURE_LABELS.caution).length).toBeGreaterThan(0)
    expect(within(marksRow).getByText(marksMaster.track.bestFor)).toBeTruthy()
    // 部分展开时按钮仍是「全部展开」
    fireEvent.click(within(mastersSection).getByRole('button', { name: '全部展开' }))
    expect(within(mastersSection).getAllByText('对照明细').length).toBe(9)
    fireEvent.click(within(mastersSection).getByRole('button', { name: '全部收起' }))

    expect(screen.queryByRole('region', { name: '指标对照表' })).toBeNull()
    openCompare()
    const table = screen.getByRole('region', { name: '指标对照表' })
    expect(within(table).getByText(/第 95\.7 百分位/)).toBeTruthy()
    expect(within(table).getByRole('img', { name: /1947 年以来第 95\.7 百分位/ })).toBeTruthy()
    expect(within(table).getByRole('img', { name: '2016-12 起样本第 88 百分位' })).toBeTruthy()
    expect(within(table).getByRole('img', { name: '2023-12 起，157 周样本，第 96 百分位' })).toBeTruthy()
    const mcclellanRow = within(table).getByText('McClellan 振荡（比例调整）').closest('tr')!
    expect(within(mcclellanRow).getByText('历史不足')).toBeTruthy()
    expect(within(table).getByText('已过期')).toBeTruthy()

    const copperRow = within(table).getByText('COMEX 铜价').closest('tr')!
    expect(within(copperRow).getByText(/同口径 1/)).toBeTruthy()
    fireEvent.click(copperRow)
    const copperPanel = document.getElementById('mm-compare-panel-copper')!
    expect(within(copperPanel).getByRole('link', { name: /德鲁肯米勒/ })).toBeTruthy()

    const debtRow = within(table).getByText('家庭偿债比').closest('tr')!
    expect(within(debtRow).getByText(/↑ 较上季上升/)).toBeTruthy()

    const policyRow = within(table).getByText('准备金余额利率').closest('tr')!
    fireEvent.click(policyRow)
    expect(document.getElementById('mm-compare-panel-policyRate')!.textContent)
      .toMatch(/最近一次调整：2026-09-17，由 3\.65% 上调到 3\.9%/)

    fireEvent.click(screen.getByRole('button', { name: /用于判定/ }))
    expect(within(table).queryByText(READING_LABELS.copper)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /全部\s*\d+/ }))

    fireEvent.change(screen.getByLabelText('谁在看'), { target: { value: 'druckenmiller' } })
    expect(within(screen.getByRole('region', { name: '指标对照表' })).getByText('COMEX 铜价')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '指标对照表' })).queryByText('股权风险溢价代理')).toBeNull()

    fireEvent.change(screen.getByLabelText('谁在看'), { target: { value: 'templeton' } })
    fireEvent.click(screen.getByRole('button', { name: /商品与美元\s*\d+/ }))
    expect(screen.getByText(/没有符合当前筛选的读数/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(within(screen.getByRole('region', { name: '指标对照表' })).getByText('股权风险溢价代理')).toBeTruthy()
    // 席勒 CAPE 只出现在「这是怎么判的」的方法说明里
    expect(document.body.textContent!.replace(CAPE_NOTE, '')).not.toContain('CAPE')
  }, 15_000)

  it('网址参数 theme/who 可恢复筛选；跳转后目标行展开', () => {
    mockOk()
    renderPage('/invest/macro-masters?theme=commodities&who=druckenmiller')
    const table = screen.getByRole('region', { name: '指标对照表' })
    expect(within(table).getByText('COMEX 铜价')).toBeTruthy()
    expect(within(table).queryByText('股权风险溢价代理')).toBeNull()
    expect(screen.getByRole('button', { name: /商品与美元\s*\d+/ }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: /全部\s*\d+/ }))
    fireEvent.change(screen.getByLabelText('谁在看'), { target: { value: 'all' } })
    const supportBtn = screen.getAllByRole('button').find(el => el.className.includes('mm-now__evidence-link') && el.textContent?.includes('趋势：'))
    expect(supportBtn).toBeTruthy()
    const fold = document.querySelector<HTMLDetailsElement>('#mm-dim > details')!
    expect(fold.open).toBe(false)
    fireEvent.click(supportBtn!)
    expect(fold.open).toBe(true)
    expect(document.getElementById('mm-dim-row-trend')?.getAttribute('aria-expanded')).toBe('true')
  })

  it('网址里认不出的 theme / who 按「全部」处理，不显示空结果', () => {
    mockOk()
    renderPage('/invest/macro-masters?theme=no-such-theme&who=nobody')
    const table = screen.getByRole('region', { name: '指标对照表' })
    expect(within(table).getByText('COMEX 铜价')).toBeTruthy()
    expect(within(table).getByText('股权风险溢价代理')).toBeTruthy()
    expect(screen.getByRole('button', { name: /全部\s*\d+/ }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByLabelText('谁在看') as HTMLSelectElement).value).toBe('all')
    expect(screen.queryByRole('button', { name: '清除筛选' })).toBeNull()
  })

  it('部分来源失败时在「现在的位置」下与指标表都提示', () => {
    mockOk({ copper: null }, ['美股切片'])
    renderPage()
    const tips = screen.getAllByText(/部分数据来源暂时不可用（美股切片）/)
    expect(tips.length).toBeGreaterThanOrEqual(2)
    openCompare()
    expect(document.body.textContent).toMatch(/6\.74\s*万亿美元/)
  })

  it('各块默认收起，先给一句大白话；点页内导航会打开对应的一块', () => {
    mockOk()
    renderPage()
    const folds = ['mm-now', 'mm-changes', 'mm-macro', 'mm-cross', 'mm-scen', 'mm-dim'].map(id => document.querySelector<HTMLDetailsElement>(`#${id} > details`)!)
    expect(folds.map(d => d.open)).toEqual(folds.map(() => false))
    for (const d of folds) expect(d.querySelector('.pf-plain')!.textContent, d.textContent!.slice(0, 20)).toMatch(/。$/)
    fireEvent.click(within(screen.getByRole('navigation', { name: '页内导航' })).getByRole('link', { name: '经济和物价' }))
    expect(folds.map(d => d.open)).toEqual([false, false, true, false, false, false])
  })

  it('这是怎么判的展开为三栏面板', () => {
    mockOk()
    renderPage()
    fireEvent.click(screen.getByText('这是怎么判的'))
    const method = screen.getByText('这是怎么判的').closest('details')!
    expect(within(method).getByText('攻守档怎么定')).toBeTruthy()
    expect(within(method).getByText('美股市场状态怎么分')).toBeTruthy()
    expect(within(method).getByText(/为什么不再用席勒 CAPE/)).toBeTruthy()
    expect(within(method).getByText('回测说明了什么')).toBeTruthy()
  })
})


describe('宏观背景、跨资产、情景与周 / 月变化（2026-12-02）', () => {
  it('四象限、衰退概率、跨资产同截止日、情景表都用页面读数；不给仓位', () => {
    mockOk()
    renderPage()
    const macro = screen.getByRole('heading', { name: '经济和物价' }).closest('section')!
    expect(within(macro).getByText(/仓位只按上方的宏观攻守 v2\.2/)).toBeTruthy()
    expect(within(macro).getByText('过热', { selector: '.mm-ctx__state' })).toBeTruthy()
    expect(within(macro).getByText(/工业生产半年年化增速 1\.19%（2026 年 10 月），增长向上/)).toBeTruthy()
    expect(within(macro).getByText(/核心 PCE 同比 3\.26%.*\+0\.26 个百分点，通胀回升/)).toBeTruthy()
    expect(within(macro).getByText(/2027 年 11 月处于衰退的概率约 14\.2%，上月 11\.18%/)).toBeTruthy()
    expect(within(macro).getByRole('link', { name: '纽约联储说明' }).getAttribute('href')).toContain('newyorkfed.org')

    const cross = screen.getByRole('heading', { name: '其他市场怎么看' }).closest('section')!
    expect(within(cross).getByText(/同一截止日 2026-11-20，对比一个月前（2026-10-20）/)).toBeTruthy()
    const rows = within(cross).getByRole('list', { name: '跨资产一个月变化' })
    expect(within(rows).getAllByText('避险').length).toBeGreaterThanOrEqual(4)
    expect(within(rows).getByText('持平')).toBeTruthy()

    const scen = screen.getByRole('heading', { name: '接下来的三种可能' }).closest('section')!
    for (const name of ['软着陆', '再通胀', '衰退']) expect(within(scen).getByRole('heading', { name: new RegExp(`^${name}`) })).toBeTruthy()
    expect(within(scen).getByText(/不给概率/)).toBeTruthy()
    expect(within(scen).queryByText(/概率为|可能性 \d/)).toBeNull()
  })

  it('周 / 月变化：快照不足一周时写「自 YYYY-MM-DD 起积累」；满一周后区分新发布与修订', () => {
    mockOk()
    mockedHistory.mockReturnValue({ status: 'ok', file: { startedOn: '2026-11-18', rows: [['2026-11-18', { hySpread: ['2026-11-17', 350] }]] } })
    renderPage()
    const changes = screen.getByRole('heading', { name: '这周、这个月变了什么' }).closest('section')!
    expect(within(changes).getByText(/自 2026-11-18 起积累，满一周后显示/)).toBeTruthy()
    cleanup()

    mockedHistory.mockReturnValue({
      status: 'ok',
      file: {
        startedOn: '2026-10-15',
        rows: [
          ['2026-10-15', { hySpread: ['2026-10-14', 330], corePce: ['2026-09-01', 3.14], indpro6m: ['2026-10-01', 1.5] }],
          ['2026-11-12', { indpro6m: ['2026-10-01', 1.5] }],
        ],
      },
    })
    renderPage()
    const changes2 = () => screen.getByRole('heading', { name: '这周、这个月变了什么' }).closest('section')!
    const table = screen.getByRole('table', { name: '关键读数的周 / 月变化' })
    const hyRow = within(table).getByText('高收益债利差').closest('[role="row"]')!
    expect(hyRow.textContent).toContain('周：新发布')
    const indproRow = within(table).getByText('工业生产半年年化增速').closest('[role="row"]')!
    expect(indproRow.textContent).toMatch(/周：修订（原 1\.5%）/)
    const pceRow = within(table).getByText('核心 PCE 同比').closest('[role="row"]')!
    expect(pceRow.textContent).toContain('月：新发布')
    expect(within(changes2()).getByText(/读数快照自 2026-10-15 起积累/)).toBeTruthy()
  })
})

describe('指标对照的大师覆盖与缺口', () => {
  it('未选大师时保持原样；选择后显示覆盖摘要、详情链接与外部来源', () => {
    mockOk()
    renderPage()
    const compare = screen.getByRole('heading', { name: '指标对照' }).closest('section')!
    expect(within(compare).queryByText(/项可量化指标/)).toBeNull()
    expect(within(compare).queryByRole('region', { name: '本站暂无的指标' })).toBeNull()

    openCompare()
    fireEvent.change(screen.getByLabelText('谁在看'), { target: { value: 'druckenmiller' } })
    expect(within(compare).getByText(/德鲁肯米勒关注 10 项可量化指标：同口径 7 · 本站近似 2 · 本站暂无 1/)).toBeTruthy()
    expect(within(compare).getByRole('link', { name: '查看他的全部指标 →' }).getAttribute('href'))
      .toBe('/invest/macro-masters/druckenmiller#mm-master-readings')
    const gaps = within(compare).getByRole('region', { name: '本站暂无的指标' })
    expect(within(gaps).getByText('AI 资本开支')).toBeTruthy()
    expect(within(gaps).getByText('SEC EDGAR：超大型科技公司的资本开支披露。')).toBeTruthy()
  })

  it('方法说明不进入缺口列表，主题无读数时摘要与缺口仍保留', () => {
    mockOk()
    renderPage('/invest/macro-masters?who=grantham')
    const compare = screen.getByRole('heading', { name: '指标对照' }).closest('section')!
    expect(within(compare).getByText(/格兰瑟姆关注 8 项可量化指标：同口径 0 · 本站近似 4 · 本站暂无 4/)).toBeTruthy()
    const gaps = within(compare).getByRole('region', { name: '本站暂无的指标' })
    expect(within(gaps).queryByText('GMO 7 年预测：二手方法说明')).toBeNull()
    expect(within(gaps).queryByText(/The Economist/)).toBeNull()
    expect(within(gaps).getByText('GMO 7 年预测：图表读数')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /商品与美元\s*\d+/ }))
    expect(screen.getByText(/没有符合当前筛选的读数/)).toBeTruthy()
    expect(within(compare).getByText(/格兰瑟姆关注 8 项可量化指标/)).toBeTruthy()
    expect(within(compare).getByRole('region', { name: '本站暂无的指标' })).toBeTruthy()
  })
})

describe('六位精简版（原顶级投资人页）并入宏观大师', () => {
  it('?view=top 显示六位精简版，页签可切回九位全览', () => {
    mockOk()
    renderPage('/invest/macro-masters?view=top')
    const tabs = screen.getByRole('tablist', { name: '宏观大师视图' })
    expect(within(tabs).getByRole('tab', { name: '六位精简版' }).getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('.tm-page')).toBeTruthy()
    fireEvent.click(within(tabs).getByRole('tab', { name: '九位全览' }))
    expect(screen.getByRole('heading', { level: 1, name: '宏观大师怎么看周期' })).toBeTruthy()
    expect(document.querySelector('.tm-page')).toBeNull()
  })

  it('默认是九位全览', () => {
    mockOk()
    renderPage()
    expect(screen.getByRole('tab', { name: '九位全览' }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('收起的长内容', () => {
  const plain = (id: string) => document.querySelector(`#${id} > details:not([open]) > summary`)!.textContent

  it('攻守结论和九位大师默认收起，各有一句结果', () => {
    mockOk()
    composite.state = { status: 'ready', data: { tiers: [{ id: 'neutral', label: '中性' }], current: { final: { tier: 'neutral', equityShare: 0.7 } } } }
    renderPage()
    expect(plain('mm-composite')).toContain('本站另算的结果是「中性」：股票放到你自己上限的 70%。')
    expect(plain('mm-masters')).toMatch(/9 位里，\d+ 位有写明的规则/)
  })

  it.each([
    [{ status: 'loading' }, '正在读取…'], [{ status: 'error', message: 'x' }, '这份结论暂时读不到。'],
  ])('攻守结论没读到时不给比例 %#', (state, text) => {
    mockedUse.mockReturnValue({ state: 'loading' })
    composite.state = state
    renderPage()
    expect(plain('mm-composite')).toContain(text)
    expect(plain('mm-composite')).not.toContain('%')
    expect(plain('mm-masters')).toContain('数据还没到')
  })
})
