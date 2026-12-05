import type { EvidenceFile, EvidenceItem, EvidenceStats, EvidenceSeries } from '../../types'

export function makeStats(overrides: Partial<EvidenceStats> = {}): EvidenceStats {
  return {
    trialId: 'test-trial', mode: 'explore', sourceHash: 'a', paramsHash: 'b', configHash: 'c', dataSnapshot: '测试快照',
    firstPeriod: '2016-11', lastPeriodEnd: '2017-01-31', nPeriods: 3, universeMean: 1000, coverageMean: 0.8,
    rankIcMean: 0.04, rankIcT: 4.5, rankIcPos: 0.67, rankIcIr: 0.8,
    tmuCapMean: 0.001, tmuCapT: 0.8, pTmu: 0.2, tmuEwMean: 0.003, tmuEwT: 2.1, tmbEwMean: 0.002,
    topTurnoverMean: 0.15, capacityMedianPosAdv: 0.01,
    bt: {
      cap: { topCagr: 0.08, topSharpe: 0.5, topMaxdd: -0.7, excessCagr: 0.01, excessIr: 0.2, turnover: 0.15 },
      equal: { topCagr: 0.1, topSharpe: 0.6, topMaxdd: -0.68, excessCagr: 0.03, excessIr: 0.4, turnover: 0.18 },
    },
    ...overrides,
  }
}

export const testSeries: EvidenceSeries = {
  date: ['2016-11-30', '2016-12-31', '2017-01-31'],
  topCap: [0.1, -0.05, 0.02], univCap: [0.05, 0.02, 0.01],
  topEw: [0.08, -0.03, 0.01], univEw: [0.04, 0.01, 0.02],
  tmbEw: [0.01, 0.02, -0.01], rankIc: [0.02, 0.04, 0.03],
}

export function makeItem(key: string, label: string, overrides: Partial<EvidenceItem> = {}): EvidenceItem {
  return {
    key, kind: 'factor', label, group: '价值', direction: 1, verdict: 'gate1_failed',
    verdictNote: '第 1 关未过（round.md）', verdictSource: 'test', verdictMetric: 'tmu_cap',
    explore: makeStats(), series: testSeries, ...overrides,
  }
}

export const evidenceFixture: EvidenceFile = {
  schema: 'fq-evidence-cn/1', generatedAt: '2026-12-05T00:00:00Z',
  zone: { explore: '2005-01 至 2023-09，70% 证券', validate: '另 30% 股票', lockbox: '2023-11 起，尚未打开' },
  method: ['剔除流通市值最小 30% 后选前 20%。', '次日开盘成交，结果已扣默认成本。'],
  items: [
    makeItem('cn_ep_ttm', '盈利收益率'),
    makeItem('cn_bp', '账面市值比', {
      explore: makeStats({ rankIcT: null, tmuEwMean: null }),
      validate: makeStats({ mode: 'validate', rankIcT: 3.2 }),
    }),
    makeItem('cn_bp', '账面市值比行业中性对照', { kind: 'neutral_ref', group: '质量', explore: makeStats({ rankIcT: 8.035 }) }),
    makeItem('cn_multi4', '惊喜 + 换手稳定 + 价值', { kind: 'preset', group: undefined, verdict: 'lockbox_pending' }),
    makeItem('cn_sue', '盈余惊喜', { group: '盈余惊喜', verdict: 'lockbox_pending' }),
  ],
}
