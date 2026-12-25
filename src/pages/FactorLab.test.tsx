import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import holm from '../../docs/research/factorlab-confirm-2026Q4/holm.json'
import hk from '../../docs/research/factorlab-confirm-2026Q4/confirm-hk_vqs52.json'
import FactorLab, { FACTOR_LAB_LEAD, OUTCOMES, type FactorLabData } from './FactorLab'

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
    { id: 'R9', file: 'z', status: '已完成', title: '美国经典因子', summary: '原文', candidates: { us_kf: ['净回购'] } },
    { id: 'R16', file: 'w', status: '进行中' },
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

function renderPage(): void {
  render(<MemoryRouter><FactorLab /></MemoryRouter>)
}

afterEach(() => vi.unstubAllGlobals())

describe('因子实验室', () => {
  it('页头、过关步骤；数据加载后显示各表', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(sample) })))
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
    expect(rounds.textContent).toContain('候选 2 个')
    expect(rounds.textContent).toContain('研究口径原文')
    expect(rounds.textContent).toContain('进行中')
    expect(rounds.textContent).toContain('原文，当时的计划：写 L-042 预注册后锁箱确认')
    const bottom = screen.getByTestId('fl-bottom-line')
    expect(bottom.textContent).toContain('现在一条都不用')
    expect(bottom.textContent).toContain('4轮找规则')
    expect(bottom.textContent).toContain('5次尝试')
    expect(bottom.textContent).toContain('2条做完最后确认：0 条通过、2 条证据不够、0 条没通过')
    expect(bottom.textContent).toContain('1条还没确认，排在 2027 年')
    const cards = screen.getByTestId('fl-candidates')
    expect(cards.querySelectorAll(':scope > li')).toHaveLength(3)
    expect(cards.textContent).toContain('盈余惊喜')
    expect(cards.textContent).toContain('业绩超预期')
    expect(cards.textContent).toContain('方向对，证据不够')
    expect(cards.textContent).toContain('2027 年 1 月')
    expect(cards.textContent).not.toContain('cn_sue')
    expect(within(screen.getByTestId('fl-glossary')).getAllByRole('term').length).toBeGreaterThanOrEqual(4)
    expect(screen.getByTestId('fl-more').hasAttribute('open')).toBe(false)
    const luck = screen.getByTestId('fl-luck')
    expect(luck.textContent).toContain('会不会是运气')
    expect(luck.textContent).toContain('紧缩夏普')
    expect(within(screen.getByTestId('fl-luck-markets')).getAllByRole('row')).toHaveLength(3)
    expect(luck.textContent).toContain('过拟合概率 0.64')
    expect(luck.textContent).toContain('纯属偶然的概率不到 2.5%')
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

  it('最后一关的结果与判定记录一致', () => {
    const word = { 通过: 'pass', '方向一致、证据不足': 'weak', 不通过: 'fail' } as const
    for (const [factor, r] of Object.entries({ ...holm['L-038'], ...holm['L-043'] })) {
      expect(OUTCOMES[factor].result, factor).toBe(word[r.verdict as keyof typeof word])
      expect(OUTCOMES[factor].text, factor).toContain(`${(r.mean * 100).toFixed(2)}%`)
    }
    expect(OUTCOMES.hk_vqs52.text).toContain(`${(hk.summary.tmu_ew_mean * 100).toFixed(2)}%`)
  })

  it('缺多重检验数据时隐藏「会不会是运气」一节', async () => {
    const { multipleTesting: _drop, ...rest } = sample
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(rest) })))
    renderPage()
    await screen.findByTestId('fl-data')
    expect(screen.queryByTestId('fl-luck')).toBeNull()
  })

  it('读数加载失败有提示', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderPage()
    expect(await screen.findByText('读数暂时加载不了')).toBeTruthy()
  })
})
