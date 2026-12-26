import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NarrativeEngine from './NarrativeEngine'
import { OverviewCard } from '../features/narrative-engine/Panels'
import { parseNarrative } from '../features/narrative-engine/model'
import { resetDataJsonCache } from '../utils/dataJson'

const scores = { potential: 70, heat: 60, support: 72, worry: 20, risk: 30, pricing: 40, gap: 32 }
const theme = (code: string, name: string, state: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  code, name, state, horizon: 'mid', gap: null, opportunity: 66, scores, ex4: 0.05, ex13: 0.12, ex26: 0.2, ex52: 0.1, vr: 1.4, dd: -0.03,
  persist26: 0.62, rank13: 0.9, parent: null, since: '2016-01-08', firstSeen: '2026-12-14', definition: `${name}的定义`, members: [{ code: '600000', name: '样本公司', floatCapYi: 100, pe: 20 }],
  spark: [1, 1.02, 1.05, 1.1], ...extra,
})
const forecast = {
  id: 'f1', week: '2026-12-11', kind: 'theme.excess', horizon: 4, horizonLabel: '1 个月', code: '885001', subject: '算力租赁', state: 'expanding',
  claim: '未来 1 个月跑赢中证全指', basis: '扩张期；相对中证全指 4/13/26 周 +5.0%', invalidation: '相对中证全指回撤超过 12%', confidence: 0.58, calibN: 420,
  verifyDate: '2027-01-08', direction: 1, outcome: null,
}
const fixture = {
  schemaVersion: 1, source: [{ id: 'ths-concepts', url: null, fetchedAt: null }], asOf: '2026-12-11', generatedAt: '2026-12-12T01:00:00Z', frequency: 'daily', expectedLagDays: 10, calendar: 'cn', units: {}, currency: 'CNY', status: 'complete',
  engine: 'narrative-v1', week: '2026-12-11', weekComplete: true, universe: 3, catalogSize: 3, catalogUpdated: '2026-12-14', benchmark: '中证全指', benchWeek: 0.012,
  sources: [{ id: 'ths', label: '同花顺概念指数', url: null, kind: 'fact', reliability: '高', asOf: '2026-12-11' }],
  rules: {
    lifecycle: [{ state: 'expanding', label: '扩张', desc: '近 26 周排前 25%' }],
    gap: {
      underGrowth: { label: '低估增长', outcome: '上涨机会', direction: 1, horizon: 13, desc: '持续性高、定价低' },
      overRisk: { label: '高估风险', outcome: '估值修复机会', direction: 1, horizon: 26, desc: '回撤深' },
      overGrowth: { label: '高估增长', outcome: '估值回撤风险', direction: -1, horizon: 13, desc: '涨得急' },
      underRisk: { label: '低估风险', outcome: '基本面恶化风险', direction: -1, horizon: 13, desc: '裂缝' },
    },
    variants: { A: { potential: 0.25, support: 0.35, gap: 0.2, coolness: 0.2, note: '均衡（默认）' } }, currentVariant: 'A', splitDate: '2021-01-01', horizons: [1, 4, 13, 26, 52],
  },
  overview: {
    headline: ['扩张 1 个、过热 0 个、萌芽 1 个主题（共 3 个同花顺概念）'],
    stateCounts: { emerging: 1, validating: 0, expanding: 1, overheated: 0, declining: 0, ended: 0, dormant: 1 },
    changes: [{ code: '885002', name: '固态电池', from: 'dormant', to: 'emerging', opportunity: 60 }],
    events: [],
  },
  themes: [theme('885001', '算力租赁', 'expanding'), theme('885002', '固态电池', 'emerging', { gap: 'underGrowth' }), theme('885003', '白酒', 'dormant', { spark: null })],
  clusters: [],
  worries: [{
    id: 'volatility', label: '恐慌与波动', scope: '全球风险资产', indicator: 'VIX', intensity: 82, status: 'rising', statusLabel: '增强', change4w: 15,
    history: [40, 50, 60, 82], target: '纳斯达克', threshold: -0.08,
    actualRisk: { probability: 0.31, sample: 120, baseRate: 0.18, episodeMedianWeeks: 6, ongoingWeeks: 2, expectedWeeksLeft: 4 },
    confirm: '未来 3 个月纳斯达克最大回撤超过 8%', falsify: '强度回落到 40 以下', exposure: { hurt: [{ code: '885001', name: '算力租赁', corr: -0.4 }], benefit: [] }, polymarket: [], dataAsOf: '2026-12-11',
  }],
  sectorWorries: [],
  gaps: { underGrowth: ['885002'], overRisk: [], overGrowth: [], underRisk: [] },
  forecasts: [forecast],
  timeline: [{ month: '2026-11', top: ['算力租赁'], emerging: ['固态电池'], worries: [{ id: 'volatility', intensity: 75, status: 'rising' }], counts: {} }],
  backtest: {
    from: '2015-06-05', to: '2026-12-11', weeks: 600, predictions: 50000,
    design: [], oos: [{ kind: 'theme.excess', horizon: 4, direction: 1, n: 3000, distinct: 1000, hitRate: 0.55, brier: 0.24, avgSignedExcess: 0.008, reasons: {} }, { kind: 'gap.underGrowth', horizon: 13, direction: 1, n: 400, distinct: 150, hitRate: 0.57, brier: 0.24, avgSignedExcess: 0.02, reasons: {} }],
    calibration: [], reasons: [{ reason: 'noise', label: '偏差不到 2%（噪音）', n: 10 }],
    lead: { episodes: 100, flagged: 45, coverage: 0.45, baseline: 0.48, lift: 0.95, medianLeadWeeks: 4, beforeStart: 0.33, window: { before: 8, after: 4, top: 0.05 }, recent: [] },
    portfolio: { all: { years: 11, cagr: 0.08, benchCagr: 0.04, excessCagr: 0.04, maxDd: -0.3, benchMaxDd: -0.4 }, oos: { years: 6, cagr: 0.05, benchCagr: 0.02, excessCagr: 0.03, maxDd: -0.25, benchMaxDd: -0.35 } },
    curve: [['2015-06-05', 1, 1], ['2026-12-11', 2, 1.5]], variantLog: [{ from: '2015-06-05', variant: 'A' }], recentMisses: [],
  },
  live: { files: 1, predictions: 1, resolved: 0, hitRate: null, stats: [], recent: [] },
}

describe('NarrativeEngine', () => {
  beforeEach(() => {
    resetDataJsonCache()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(fixture), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  })
  afterEach(() => { vi.unstubAllGlobals(); resetDataJsonCache() })

  it('总览：一句话读数、核心主题、担忧与本周变化', async () => {
    render(<MemoryRouter initialEntries={['/invest/narrative']}><NarrativeEngine /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText(/扩张 1 个、过热 0 个/)).toBeTruthy())
    expect(screen.getByRole('heading', { name: '当前核心主题' })).toBeTruthy()
    expect(screen.getAllByText(/算力租赁/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/恐慌与波动/).length).toBeGreaterThan(0)
    const card = screen.getByTestId('ne-card')
    expect(card.textContent).toMatch(/(现在|12 月 11 日时) 1 个题材在涨势里，过热的 0 个/)
    expect(card.textContent).toContain('不能，和瞎猜差不多')
    expect(card.textContent).toContain('今天不用据此买卖。')
    expect(card.textContent).toContain('恐慌与波动。本站给这项担忧打了 82 分，满分 100。分数越高，表示担忧越强。')
    expect(document.querySelector('#ne-core details')).toHaveProperty('open', false)
    expect(screen.getAllByText('固态电池').length).toBeGreaterThan(0)
  })

  it('抓取停了好几天：写明数据停在哪天，不说「这周还没走完」', () => {
    const data = parseNarrative({ ...fixture, week: '2026-12-23', weekComplete: false, benchWeek: -0.018 })
    const at = (iso: string) => { const { container, unmount } = render(<OverviewCard data={data} now={new Date(iso)} />); const text = container.textContent!; unmount(); return text }
    // 12-24 白天：昨晚的数据是最新的
    expect(at('2026-12-24T04:00:00Z')).toContain('这周大盘跌 1.8%（这周还没走完）')
    const late = at('2026-12-26T04:00:00Z')
    expect(late).toContain('12 月 23 日时 1 个题材在涨势里')
    expect(late).toContain('12 月 23 日那周大盘跌 1.8%（只算到 12 月 23 日）')
    expect(late).toContain('数据停在 12 月 23 日，之后 2 个交易日没拿到新的。')
    expect(late).not.toContain('还没走完')
  })

  it('数据没到、读取失败时不出结论', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })))
    render(<MemoryRouter initialEntries={['/invest/narrative']}><NarrativeEngine /></MemoryRouter>)
    expect(screen.queryByTestId('ne-card')).toBeNull()
    await screen.findByRole('button', { name: /重试|重新/ })
    expect(screen.queryByTestId('ne-card')).toBeNull()
  })

  it('未来预测：每条带依据、置信度、验证时间与失效条件', async () => {
    render(<MemoryRouter initialEntries={['/invest/narrative?tab=forecast']}><NarrativeEngine /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText('未来 1 个月跑赢中证全指')).toBeTruthy())
    expect(screen.getByText(/置信度 58%/)).toBeTruthy()
    expect(screen.getByText(/2027-01-08/)).toBeTruthy()
    expect(screen.getByText(/相对中证全指回撤超过 12%/)).toBeTruthy()
  })

  it('主题中心可展开看定义；预期差给样本外命中率；回测中心有提前量', async () => {
    render(<MemoryRouter initialEntries={['/invest/narrative?tab=themes']}><NarrativeEngine /></MemoryRouter>)
    const btn = await screen.findByRole('button', { name: '算力租赁' })
    fireEvent.click(btn)
    expect(screen.getByText('算力租赁的定义')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '预期差' }))
    await waitFor(() => expect(screen.getByText(/样本外：400 次判断/)).toBeTruthy())
    fireEvent.click(screen.getByRole('tab', { name: '回测中心' }))
    await waitFor(() => expect(screen.getAllByText(/没有好于随机/).length).toBeGreaterThan(0))
  })
})
