import type { FactorKey, ForwardFile, ForwardSnapshot, PresetKey, ScreenFile } from '../../types'

const factorKeys: FactorKey[] = ['cn_ep_ttm', 'cn_ep_ded_ttm', 'cn_bp', 'cn_sp_ttm', 'cn_cfp_ttm', 'cn_dy_ttm', 'cn_roe_ttm', 'cn_gpa_ttm', 'cn_accruals', 'cn_asset_growth', 'cn_np_growth_yoy', 'cn_sue', 'cn_sur']
const presetKeys: PresetKey[] = [
  'cn_multi4', 'cn_vqs', 'cn_pead2', 'cn_quality', 'cn_value_rev_lowvol',
  'cn_fscore_cheap', 'cn_dy_ttm', 'cn_ep_ttm', 'cn_ep_ttm_neutral',
]

function factorColumn<T>(value: T): Record<FactorKey, T> {
  return Object.fromEntries(factorKeys.map(key => [key, value])) as Record<FactorKey, T>
}
function presetColumn<T>(value: T): Record<PresetKey, T> {
  return Object.fromEntries(presetKeys.map(key => [key, value])) as Record<PresetKey, T>
}

const fixtureLabels: Record<PresetKey, string> = {
  cn_multi4: '惊喜 + 换手稳定 + 价值', cn_vqs: '价值 + 质量 + 惊喜', cn_pead2: '盈余 + 营收惊喜',
  cn_quality: '质量（简化）', cn_value_rev_lowvol: '价值 + 反转 + 低波 + 低换手',
  cn_fscore_cheap: '便宜 + 基本面改善', cn_dy_ttm: '高股息', cn_ep_ttm: '盈利收益率（低 PE）',
  cn_ep_ttm_neutral: '盈利收益率（行业市值中性）',
}

export const screenFixture: ScreenFile = {
  schema: 'fq-screen-cn/1', asof: '2026-11-26', generatedAt: '2026-12-05T00:00:00Z',
  dataSnapshot: { prices: '测试', fin: '测试', latestReportPeriod: '2026-09-30' },
  universe: { listed: 3, inUniverse: 3, afterSizeCut: 3, rules: [] }, selectionRules: [], factors: [], industries: [],
  presets: presetKeys.map(key => ({
    key, label: fixtureLabels[key], short: fixtureLabels[key], components: [], round: '测试', verdict: 'reference' as const,
    verdictNote: '测试', verdictSource: '测试', verdictMetric: 'tmu_cap' as const, posthoc: false,
    ...(key === 'cn_ep_ttm_neutral' ? { since: '2026-12-31' } : {}),
  })),
  rows: {
    code: ['000001', '000002', '000003'], name: ['平安银行', '万科', '新增公司'], ind: [0, 0, 0],
    mcap: [100, 90, 80], mcapFloat: [90, 80, 70], amt20: [1, 1, 1], sizeTier: [1, 1, 1], flags: [0, 0, 0],
    reportPeriod: ['2026-09-30', '2026-09-30', '2026-09-30'], f8: [5, 4, 3],
    display: factorColumn([null]), pct: factorColumn([null]), pctScope: factorColumn([0]),
    scores: presetColumn([null]), rank: presetColumn([null]), top: presetColumn([0]),
  },
}

function holdings(multiCodes: string[], otherCodes: string[]): ForwardSnapshot['holdings'] {
  const empty = { code: [], wCap: [] }
  // Partial：新预设首期之前没有持仓键
  return {
    cn_multi4: { code: multiCodes, wCap: multiCodes.map(() => 1 / multiCodes.length) },
    cn_vqs: { code: otherCodes, wCap: otherCodes.map(() => 1 / otherCodes.length) },
    cn_pead2: empty, cn_quality: empty, cn_value_rev_lowvol: empty,
    cn_fscore_cheap: empty, cn_dy_ttm: empty, cn_ep_ttm: empty,
  }
}

function realized(multiCap: number, multiEqual: number): NonNullable<ForwardSnapshot['realized']> {
  return {
    periodEnd: '2026-12-31', netOfCost: true,
    byPreset: { cn_multi4: { topCap: multiCap, topEw: multiEqual } },
    univCap: 0.01, univEw: 0.02,
  }
}

export const firstSnapshot: ForwardSnapshot = {
  asof: '2026-11-26', frozenAt: '2026-11-30T07:00:00Z',
  holdings: holdings(['000001', '000002'], ['000001']),
}

export const forwardFirstFixture: ForwardFile = {
  schema: 'fq-forward-cn/1', generatedAt: '2026-12-05T00:00:00Z', note: '页面快照跟踪，不是预注册确认',
  official: [{ preset: 'cn_multi4', label: 'L-043 预注册候选', source: '正式记录', metric: 'tmu_ew', months: [{ period: '2026-12', value: 0.0123 }] }],
  snapshots: [firstSnapshot],
}

export const forwardTwoFixture: ForwardFile = {
  ...forwardFirstFixture,
  generatedAt: '2027-02-01T00:00:00Z',
  snapshots: [
    { ...firstSnapshot, realized: realized(0.1, 0.05) },
    {
      asof: '2026-12-31', frozenAt: '2026-12-31T07:00:00Z',
      holdings: { ...holdings(['000002', '000003'], ['000001']), cn_ep_ttm_neutral: { code: ['000003'], wCap: [1] } },
      realized: { ...realized(-0.05, 0.02), periodEnd: '2027-01-31' },
    },
  ],
}
