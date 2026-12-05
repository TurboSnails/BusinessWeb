import type { EvidenceFile, EvidenceItem, ScreenFile } from '../../types'
import { makeItem, makeStats, testSeries } from '../../evidence/__fixtures__/evidence'
import { screenFixture } from '../../forward/__fixtures__/forward'

function preset(key: string, label: string, posthoc = false): EvidenceItem {
  return makeItem(key, label, {
    kind: 'preset', group: undefined, posthoc, verdict: 'reference', verdictNote: '历史对照（round.md）',
    explore: makeStats({ bt: {
      cap: { topCagr: 0.06, topSharpe: 0.4, topMaxdd: -0.7, excessCagr: 0.01, excessIr: 0.2, turnover: 0.2 },
      equal: { topCagr: 0.08, topSharpe: 0.5, topMaxdd: -0.72, excessCagr: 0.02, excessIr: 0.3, turnover: 0.22 },
    } }),
    series: { ...testSeries, univCap: [0.05, -0.2, 0.01], date: ['2016-11-30', '2016-12-31', '2017-01-31'] },
  })
}

export const strategiesFixture: EvidenceFile = {
  schema: 'fq-evidence-cn/1', generatedAt: '2026-12-05T00:00:00Z',
  zone: { explore: '2005-01 至 2023-09，70% 证券', validate: '另 30% 股票', lockbox: '尚未打开' },
  method: ['前 20%，市值加权，对同一股票池。', '次日开盘成交，已扣默认成本。'],
  items: [
    preset('cn_multi4', '惊喜 + 换手稳定 + 价值', true),
    preset('cn_vqs', '价值 + 质量 + 惊喜'),
    preset('cn_pead2', '盈余 + 营收惊喜'),
    preset('cn_quality', '质量'),
    preset('cn_ep_ttm', '盈利收益率'),
    makeItem('factor-only', '单因子对照'),
  ],
}

export const strategyScreenFixture: ScreenFile = {
  ...screenFixture,
  presets: [{
    key: 'cn_multi4', label: '惊喜 + 换手稳定 + 价值', short: '惊喜换手价值',
    components: [{ factor: 'test_a', sign: 1, label: '数据成分甲' }, { factor: 'test_b', sign: -1, label: '数据成分乙' }],
    round: '测试', verdict: 'lockbox_pending', verdictNote: '测试', verdictSource: '测试', verdictMetric: 'tmu_ew', posthoc: true,
  }],
}
