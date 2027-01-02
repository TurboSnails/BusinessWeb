import React from 'react'
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import holm from '../../docs/research/factorlab-confirm-2026Q4/holm.json'
import hk from '../../docs/research/factorlab-confirm-2026Q4/confirm-hk_vqs52.json'
import FactorLab, { FACTOR_LAB_LEAD, type Confirmation, type FactorLabData } from './FactorLab'

const sample: FactorLabData = {
  generatedAt: '2026-11-27T00:00:00+00:00',
  datasets: [
    { market: 'cn', label: 'A 股', desc: '日线', rows: 16214954, securities: 5897, coverage: ['2005-01-04', '2026-11-26'], grade: 'A', gradeText: '无幸存者偏差', downloadedAt: '2026-11-26' },
    { market: 'us', label: '美股个股', desc: '日线', rows: 20137031, securities: 5262, coverage: ['1995-01-03', '2026-11-25'], grade: 'B', gradeText: '有幸存者偏差（只含当前上市）', downloadedAt: '2026-11-26' },
  ],
  validation: [{ market: 'cn', check: 'A 股规模 vs SMB', value: 0.93, unit: '同月相关', note: '一致' }],
  ledger: { cn: { records: 5, trials: 5, distinct: 5, byMode: { explore: 5 }, factors: ['size'], last: null } },
  guard: { budget: 24, exploreFrac: 0.7, embargoMonths: 1, markets: { cn: { start: '2023-11-01', end: '2026-11-30', used: 0, batches: 0 }, hk: { start: '2023-11-01', end: '2026-11-30', used: 0, batches: 0 } } },
  rounds: [
    { id: 'R1', file: 'x', status: '已完成', title: '教科书里的因子', plain: '一个都没过第一关。', summary: '研究口径原文 RankIC t 1.2', candidates: { cn: [], us: [] } },
    { id: 'R5', file: 'y', status: '已完成', title: '业绩超预期', plain: '两个进入候选。', summary: '原文，写 L-042 预注册后锁箱确认', candidates: { cn: ['cn_sue', 'cn_sur'] } },
    { id: 'R9', file: 'docs/research/factorlab/rounds/R9-2026-11-28.md', status: '已完成', title: '美国经典因子', summary: '原文', candidates: { us_kf: ['净回购'] } },
    { id: 'R16', file: 'w', status: '进行中', candidates: { cn: ['待测试线索'] } },
  ],
  multipleTesting: {
    totalTrials: 107,
    totalExploreDistinct: 76,
    headline: 'A 股过 t 值 ≥ 2 的写法比纯运气多（8 个对 0–4），说明样本里确有规律；但挑选本身不可靠（A 股过拟合概率 0.64，高于 0.5），三个候选的紧缩夏普 0.66–0.71 都低于常用门槛 0.95；能不能用，只看 12 月锁箱确认和前推。',
    caveat: '有效试验数不是精确的独立次数。',
    markets: [
      { market: 'cn', label: 'A 股', trials: 34, effectiveTrials: 20, pbo: 0.64, tGe2Actual: 8, tGe2Expected: 2.0, tGe2Ci90: [0, 4] },
      { market: 'hk', label: '港股', trials: 22, effectiveTrials: 17, pbo: 0.37, tGe2Actual: 2, tGe2Expected: 1.0, tGe2Ci90: [0, 3] },
    ],
    candidates: [
      { id: 'K1', label: '盈余惊喜', factor: 'cn_sue', dsr: 0.66, nwT: 2.62, srPeriod: 0.16 },
      { id: 'K2', label: '营收惊喜', factor: 'cn_sur', dsr: 0.71, nwT: 2.41, srPeriod: 0.17 },
    ],
  },
}

const cnSUE: Confirmation = {
  market: 'cn', batchId: '2026Q4-cn', factor: 'cn_sue',
  sourceHash: '5e60044b630a', paramsHash: '2f0d6888b739', configHash: 'efc06e526d76',
  status: 'confirmed',
}

function renderPage(data: FactorLabData = sample): void {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(data) })))
  render(<MemoryRouter><FactorLab /></MemoryRouter>)
}

afterEach(() => vi.unstubAllGlobals())

describe('因子实验室', () => {
  it('页头、过关步骤；数据加载后显示各表', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('因子实验室')
    expect(screen.getByTestId('fl-lead').textContent).toBe(FACTOR_LAB_LEAD)
    expect(FACTOR_LAB_LEAD).toContain('选股规则')
    expect(within(screen.getByTestId('fl-steps')).getAllByRole('listitem')).toHaveLength(5)
    const data = await screen.findByTestId('fl-data')
    expect(within(data).getAllByRole('row')).toHaveLength(3)
    const guard = screen.getByTestId('fl-guard')
    expect(within(guard).getAllByRole('row')).toHaveLength(3)
    expect(guard.textContent).toContain('0 / 24')
    expect(guard.textContent).toContain('探索 5')
    const rounds = screen.getByTestId('fl-rounds')
    expect(within(rounds).getAllByRole('listitem')).toHaveLength(4)
    expect(rounds.textContent).toContain('第 1 轮')
    expect(rounds.textContent).toContain('教科书里的因子')
    expect(rounds.textContent).toContain('没有候选')
    expect(rounds.textContent).toContain('历史线索 2 个')
    expect(rounds.textContent).toContain('计划尝试：待测试线索')
    expect(rounds.textContent).toContain('部分泄露')
    expect(within(rounds).getByRole('link', { name: '查看本轮原件', hidden: true }).getAttribute('href'))
      .toContain('/docs/research/factorlab/rounds/R9-2026-11-28.md')
    expect(rounds.textContent).toContain('研究口径原文')
    expect(rounds.textContent).toContain('进行中')
    expect(rounds.textContent).toContain('当时的记录：原文，写 L-042 预注册后锁箱确认')
    const bottom = screen.getByTestId('fl-bottom-line')
    expect(bottom.textContent).toContain('3 / 4轮研究已完成')
    expect(bottom.textContent).toContain('5次成功评估')
    expect(bottom.textContent).toContain('这份快照未附锁箱冻结身份和确认记录')
    expect(screen.queryByTestId('fl-candidates')).toBeNull()
    expect(screen.getByRole('link', { name: 'A 股判定' }).getAttribute('href')).toContain('/RESULTS-cn.md')
    expect(screen.getByTestId('fl-generated').textContent).toContain('页面快照生成于')
    expect(within(screen.getByTestId('fl-glossary')).getAllByRole('term').length).toBeGreaterThanOrEqual(4)
    expect(screen.getByTestId('fl-more').hasAttribute('open')).toBe(false)
    const luck = screen.getByTestId('fl-luck')
    expect(luck.textContent).toContain('会不会是运气')
    expect(luck.textContent).toContain('紧缩夏普')
    expect(within(screen.getByTestId('fl-luck-markets')).getAllByRole('row')).toHaveLength(3)
    expect(luck.textContent).toContain('历史统计快照（旧口径）')
    expect(luck.textContent).not.toContain(sample.multipleTesting!.headline)
    expect(luck.textContent).toContain('若真实效应为零')
    expect(luck.textContent).toContain('在探索区的收益序列')
    expect(luck.textContent).not.toContain('纯属偶然的概率')
    const markets = screen.getByTestId('fl-luck-markets')
    expect(markets.textContent).toContain('t 值 ≥ 2 的写法')
    expect(markets.textContent).not.toContain('实际 t≥2')
    const cands = screen.getByTestId('fl-luck-candidates')
    expect(cands.textContent).toContain('盈余惊喜')
    expect(cands.textContent).toContain('t 值')
    expect(cands.textContent).not.toContain('NW t')
    expect(cands.textContent).not.toContain('cn_sue')
    expect(cands.textContent).not.toContain('K1')
  })

  it('仅给身份完全一致且核验成功的记录展示原判', async () => {
    const confirmations: Confirmation[] = [
      cnSUE,
      { ...cnSUE, market: 'us' },
      { ...cnSUE, batchId: '2027Q1-cn' },
      { ...cnSUE, factor: 'cn_sur', sourceHash: 'e4013d23f458', paramsHash: '8f32cce74a31', status: 'pending' },
      { ...cnSUE, factor: 'turnover_vol_20d', sourceHash: '864ea3375908', paramsHash: 'ba71e90221ca', configHash: '97643c4fdcb6', status: 'invalid' },
      { market: 'hk', batchId: '2026Q4-hk', factor: 'hk_vqs52', sourceHash: '7663e476652b', paramsHash: '7a42a11f2fa5', configHash: '14a984b84f02', status: 'confirmed' },
    ]
    renderPage({ ...sample, guard: { ...sample.guard, confirmations } })
    const cards = await screen.findByTestId('fl-candidates')
    expect(within(cards).getAllByText('确认记录已核对，暂无匹配的公开判定')).toHaveLength(2)
    expect(within(cards).getByText('已冻结，等待确认')).toBeTruthy()
    expect(within(cards).getByText('确认记录待核对')).toBeTruthy()
    expect(within(cards).getByText('方向对，证据不够')).toBeTruthy()
    expect(cards.textContent).toContain(`${(holm['L-038'].cn_sue.mean * 100).toFixed(2)}%`)
    expect(within(cards).getByText('通过（数据受限）')).toBeTruthy()
    expect(cards.textContent).toContain(`${(hk.summary.tmu_ew_mean * 100).toFixed(2)}%`)
    expect(cards.textContent).toContain('退市')
    expect(screen.getByTestId('fl-bottom-line').textContent).toContain('2条已核对原判：1 条通过、1 条证据不够、0 条没通过')
  })

  it.each(['sourceHash', 'paramsHash', 'configHash'] as const)('%s 变化不能继承原判', async field => {
    const confirmations = [{ ...cnSUE, [field]: 'ffffffffffff' }]
    renderPage({ ...sample, guard: { ...sample.guard, confirmations } })
    const cards = await screen.findByTestId('fl-candidates')
    expect(within(cards).getByText('确认记录已核对，暂无匹配的公开判定')).toBeTruthy()
    expect(within(cards).queryByText('方向对，证据不够')).toBeNull()
  })

  it('同批同市场同名的不同写法冲突时，不能只挑出原判匹配的那一条', async () => {
    const confirmations = [cnSUE, { ...cnSUE, sourceHash: 'ffffffffffff' }]
    renderPage({ ...sample, guard: { ...sample.guard, confirmations } })
    const cards = await screen.findByTestId('fl-candidates')
    expect(within(cards).getByText('确认记录待核对')).toBeTruthy()
    expect(within(cards).queryByText('方向对，证据不够')).toBeNull()
  })

  it('网站实际快照的五个 2026Q4 冻结身份能逐项查到原判', async () => {
    const published: FactorLabData = JSON.parse(readFileSync('public/data/factorlab.json', 'utf8'))
    renderPage(published)
    const cards = await screen.findByTestId('fl-candidates')
    const original = within(cards).getAllByRole('listitem').filter(card =>
      /2026Q4-(cn|hk)/.test(card.textContent ?? ''))
    expect(original).toHaveLength(5)
    expect(original.filter(card => card.textContent?.includes('方向对，证据不够'))).toHaveLength(3)
    expect(original.filter(card => card.textContent?.includes('没通过'))).toHaveLength(1)
    expect(original.filter(card => card.textContent?.includes('通过（数据受限）'))).toHaveLength(1)
    for (const card of original) expect(within(card).getByRole('link', { name: '判定原件' })).toBeTruthy()
  })

  it('重复身份不能继承原判', async () => {
    renderPage({ ...sample, guard: { ...sample.guard, confirmations: [cnSUE, cnSUE] } })
    const cards = await screen.findByTestId('fl-candidates')
    expect(within(cards).getByText('确认记录待核对')).toBeTruthy()
    expect(within(cards).queryByText('方向对，证据不够')).toBeNull()
  })

  it('登记缺档时停用确认分类，专用批次只显示预算记录', async () => {
    renderPage({
      ...sample,
      guard: {
        ...sample.guard,
        confirmations: [cnSUE],
        confirmationsUnavailable: true,
        customBatches: [{ market: 'us_kf', batchId: 'L042-2026Q4' }],
      },
    })
    await screen.findByText('这份快照缺少核对确认所需的登记记录，判定暂不显示。')
    expect(screen.queryByTestId('fl-candidates')).toBeNull()
    expect(screen.getByTestId('fl-bottom-line').textContent).not.toContain('已核对原判')
    expect(screen.getByTestId('fl-more').textContent).toContain('美股 L042-2026Q4。这里仅计入预算。')
  })

  it('显示新多重检验口径的覆盖、缺失与方差近似', async () => {
    const mt = sample.multipleTesting!
    const market = { ...mt.markets![0], commonPeriods: 0, tGe2Tested: 0, missingTrials: 1, effectiveTrials: null, tGe2Actual: null, tGe2Ci90: null }
    renderPage({
      ...sample,
      datasets: sample.datasets.map(d => ({ ...d, retained: d.market === 'cn' })),
      multipleTesting: {
        scope: 'explore-monthly-v1',
        partial: true,
        markets: [market],
        candidates: [
          { ...mt.candidates![0], issue: 'missing', dsr: null },
          { ...mt.candidates![1], varianceFallback: true },
        ],
        headline: '探索区样本不足。',
      },
    })
    const luck = await screen.findByTestId('fl-luck')
    expect(luck.textContent).toContain('探索区样本不足。')
    expect(luck.textContent).toContain('0 个共同月份 · 0 个已计算 · 1 个缺序列')
    expect(luck.textContent).toContain('数据不足')
    expect(luck.textContent).toContain('方差使用理论近似')
    expect(luck.textContent).not.toContain('历史统计快照')
    expect(screen.getByTestId('fl-data').textContent).toContain('沿用上次清单')
  })

  it('快照生成日与各市场清单时效分别显示', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const data = {
      ...sample,
      schemaVersion: 1,
      source: [{ id: 'factorlab', url: null, fetchedAt: null }],
      frequency: 'irregular',
      calendar: 'days',
      expectedLagDays: 45,
      units: {},
      currency: null,
      status: 'complete',
      asOf: today,
      generatedAt: today + 'T00:00:00Z',
      datasets: [
        { ...sample.datasets[0], downloadedAt: '2020-01-01', retained: true },
        { ...sample.datasets[1], downloadedAt: today },
      ],
    }
    renderPage(data)
    const table = await screen.findByTestId('fl-data')
    const [, cn, us] = within(table).getAllByRole('row')
    expect(cn.textContent).toContain('2020-01-01')
    expect(cn.textContent).toContain('算过期')
    expect(us.textContent).toContain(today)
    expect(us.textContent).not.toContain('算过期')
    expect(screen.getByTestId('fl-generated').textContent).toContain(today)
  })

  it('缺多重检验数据时隐藏「会不会是运气」一节', async () => {
    const { multipleTesting: _drop, ...rest } = sample
    renderPage(rest)
    await screen.findByTestId('fl-data')
    expect(screen.queryByTestId('fl-luck')).toBeNull()
  })

  it('读数加载失败有提示', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    render(<MemoryRouter><FactorLab /></MemoryRouter>)
    expect(await screen.findByText('读数暂时加载不了')).toBeTruthy()
  })
})
