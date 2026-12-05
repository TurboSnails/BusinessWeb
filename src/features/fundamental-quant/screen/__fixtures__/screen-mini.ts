import type { FactorKey, PresetKey, ScreenFile } from '../../types'

const FACTOR_KEYS: FactorKey[] = [
  'cn_ep_ttm', 'cn_ep_ded_ttm', 'cn_bp', 'cn_sp_ttm', 'cn_cfp_ttm', 'cn_dy_ttm',
  'cn_roe_ttm', 'cn_gpa_ttm', 'cn_accruals', 'cn_asset_growth', 'cn_np_growth_yoy',
  'cn_sue', 'cn_sur',
]

const PRESET_KEYS: PresetKey[] = [
  'cn_multi4', 'cn_vqs', 'cn_pead2', 'cn_quality', 'cn_value_rev_lowvol',
  'cn_fscore_cheap', 'cn_dy_ttm', 'cn_ep_ttm', 'cn_ep_ttm_neutral',
]

function col<T>(values: T[]): Record<FactorKey, T[]> {
  const out = {} as Record<FactorKey, T[]>
  for (const key of FACTOR_KEYS) out[key] = values
  return out
}

function presetCol<T>(values: T[]): Record<PresetKey, T[]> {
  const out = {} as Record<PresetKey, T[]>
  for (const key of PRESET_KEYS) out[key] = values
  return out
}

/** 手写小 fixture：覆盖亏损 / 缺失 / 金融业 / 池外 / 最小 30% / 前 20% */
export const SCREEN_MINI: ScreenFile = {
  schema: 'fq-screen-cn/1',
  asof: '2026-11-28',
  asofNote: '测试夹具，非真实快照',
  generatedAt: '2026-12-05T00:00:00.000Z',
  dataSnapshot: { prices: 'fixture', fin: 'fixture', latestReportPeriod: '2026-09-30' },
  universe: {
    listed: 6,
    inUniverse: 4,
    afterSizeCut: 3,
    rules: ['上市满 120 个交易日', '未退市', '当日非停牌', '流动性门槛'],
  },
  selectionRules: ['主口径剔除流通市值最小 30%', '前 20% = round(有效值数 × 0.2)'],
  factors: [
    { key: 'cn_ep_ttm', label: '盈利收益率', short: 'PE', group: '价值', direction: 1, unit: 'x', doc: 'TTM 归母净利润对应的市盈率倒数展示为 PE', financialsApplicable: true },
    { key: 'cn_ep_ded_ttm', label: '扣非盈利收益率', short: '扣非PE', group: '价值', direction: 1, unit: 'x', doc: '扣非口径', financialsApplicable: true },
    { key: 'cn_bp', label: '账面市值比', short: 'PB', group: '价值', direction: 1, unit: 'x', doc: '账面权益 / 市值的倒数展示为 PB', financialsApplicable: true },
    { key: 'cn_sp_ttm', label: '营收收益率', short: 'PS', group: '价值', direction: 1, unit: 'x', doc: '营收 / 市值', financialsApplicable: true },
    { key: 'cn_cfp_ttm', label: '经营现金流收益率', short: 'CFP', group: '价值', direction: 1, unit: 'pct', doc: '经营现金流 / 市值', financialsApplicable: true },
    { key: 'cn_dy_ttm', label: '股息率', short: '股息率', group: '股东回报', direction: 1, unit: 'pct', doc: 'TTM 股息率', financialsApplicable: true },
    { key: 'cn_roe_ttm', label: '净资产回报率', short: 'ROE', group: '盈利', direction: 1, unit: 'pct', doc: 'TTM ROE', financialsApplicable: true },
    { key: 'cn_gpa_ttm', label: '毛利 / 总资产', short: 'GPA', group: '盈利', direction: 1, unit: 'pct', doc: '毛利 / 总资产', financialsApplicable: false },
    { key: 'cn_accruals', label: '应计', short: '应计', group: '质量', direction: -1, unit: 'pct', doc: '应计 / 平均总资产', financialsApplicable: false },
    { key: 'cn_asset_growth', label: '总资产增长', short: '资产增速', group: '投资', direction: -1, unit: 'pct', doc: '总资产同比', financialsApplicable: true },
    { key: 'cn_np_growth_yoy', label: '扣非单季同比', short: '扣非同比', group: '成长', direction: 1, unit: 'pct', doc: '扣非单季同比', financialsApplicable: true },
    { key: 'cn_sue', label: '盈余惊喜', short: 'SUE', group: '盈余惊喜', direction: 1, unit: 'sd', doc: '标准化意外盈余', financialsApplicable: true },
    { key: 'cn_sur', label: '营收惊喜', short: 'SUR', group: '盈余惊喜', direction: 1, unit: 'sd', doc: '标准化营收惊喜', financialsApplicable: true },
  ],
  presets: [
    {
      key: 'cn_multi4', label: '惊喜 + 换手稳定 + 价值', short: '惊喜换手价值',
      components: [
        { factor: 'cn_sue', sign: 1, label: '盈余惊喜' },
        { factor: 'cn_sur', sign: 1, label: '营收惊喜' },
        { factor: 'turnover_vol_20d', sign: -1, label: '换手稳定' },
        { factor: 'cn_ep_ttm', sign: 1, label: '盈利收益率' },
      ],
      round: 'R8', verdict: 'lockbox_pending',
      verdictNote: 'L-043 预注册候选，锁箱确认待做',
      verdictSource: 'docs/research/factorlab-confirm-2026Q4/PREREG-L043.md',
      verdictMetric: 'tmu_ew', posthoc: true,
    },
    {
      key: 'cn_vqs', label: '价值 + 质量 + 惊喜', short: '价值质量惊喜',
      components: [
        { factor: 'cn_ep_ttm', sign: 1, label: '盈利收益率' },
        { factor: 'cn_roe_ttm', sign: 1, label: 'ROE' },
        { factor: 'cn_sue', sign: 1, label: '盈余惊喜' },
      ],
      round: 'R10', verdict: 'reference',
      verdictNote: 'R10 A 股对照，未进锁箱',
      verdictSource: 'docs/research/factorlab/rounds/R10.md',
      verdictMetric: 'tmu_cap', posthoc: false,
    },
    {
      key: 'cn_pead2', label: '盈余 + 营收惊喜', short: '双惊喜',
      components: [
        { factor: 'cn_sue', sign: 1, label: '盈余惊喜' },
        { factor: 'cn_sur', sign: 1, label: '营收惊喜' },
      ],
      round: 'R8', verdict: 'gate2_failed',
      verdictNote: '截面验证未过',
      verdictSource: 'docs/research/factorlab/rounds/R8.md',
      verdictMetric: 'tmu_cap', posthoc: false,
    },
    {
      key: 'cn_quality', label: '质量（简化）', short: '质量',
      components: [
        { factor: 'cn_roe_ttm', sign: 1, label: 'ROE' },
        { factor: 'cn_gpa_ttm', sign: 1, label: '毛利/资产' },
        { factor: 'cn_accruals', sign: -1, label: '应计' },
      ],
      round: 'R3', verdict: 'gate1_failed',
      verdictNote: '第 1 关（探索区）未过',
      verdictSource: 'docs/research/factorlab/rounds/R3.md',
      verdictMetric: 'tmu_cap', posthoc: false,
    },
    {
      key: 'cn_value_rev_lowvol', label: '价值 + 反转 + 低波 + 低换手', short: '价值反转低波',
      components: [
        { factor: 'cn_ep_ttm', sign: 1, label: '盈利收益率' },
        { factor: 'rev_1m', sign: 1, label: '反转' },
        { factor: 'vol_60d', sign: -1, label: '低波' },
        { factor: 'turnover_20d', sign: -1, label: '低换手' },
      ],
      round: 'R4', verdict: 'gate2_failed',
      verdictNote: '第 1 关（等权）过，第 2 关不过',
      verdictSource: 'docs/research/factorlab/rounds/R4.md',
      verdictMetric: 'tmu_cap', posthoc: false,
    },
    {
      key: 'cn_fscore_cheap', label: '便宜 + 基本面改善', short: '便宜改善',
      components: [{ factor: 'cn_fscore_cheap', sign: 1, label: 'BP 前 40% 内按 F8' }],
      round: 'R15', verdict: 'not_incremental',
      verdictNote: '被已有因子解释',
      verdictSource: 'docs/research/factorlab/rounds/R15.md',
      verdictMetric: 'tmu_cap', posthoc: false,
      selectionNote: 'BP 前 40% 在全市场排名（探索区在 70% 证券内）',
    },
    {
      key: 'cn_dy_ttm', label: '高股息', short: '高股息',
      components: [{ factor: 'cn_dy_ttm', sign: 1, label: '股息率' }],
      round: 'R12', verdict: 'gate1_failed',
      verdictNote: '第 1 关未过',
      verdictSource: 'docs/research/factorlab/rounds/R12.md',
      verdictMetric: 'tmu_cap', posthoc: false,
    },
    {
      key: 'cn_ep_ttm', label: '盈利收益率（低 PE）', short: '低 PE',
      components: [{ factor: 'cn_ep_ttm', sign: 1, label: '盈利收益率' }],
      round: 'R2', verdict: 'gate1_failed',
      verdictNote: '第 1 关未过',
      verdictSource: 'docs/research/factorlab/rounds/R2.md',
      verdictMetric: 'tmu_cap', posthoc: false,
    },
    {
      key: 'cn_ep_ttm_neutral', label: '盈利收益率（行业市值中性）', short: 'EP中性',
      components: [{ factor: 'cn_ep_ttm', sign: 1, label: '盈利收益率（行业与市值中性）' }],
      round: 'R6', verdict: 'reference',
      verdictNote: '行业与市值中性对照',
      verdictSource: 'docs/research/factorlab/rounds/R6.md',
      verdictMetric: 'tmu_cap', posthoc: false,
      since: '2026-12-31',
    },
  ],
  industries: ['银行', '电子', '食品饮料', '非银金融'],
  rows: {
    code: ['600000', '000001', '300750', '600519', '688981', '001979'],
    name: ['浦发银行', '平安银行', '宁德时代', '贵州茅台', '中芯国际', '招商蛇口'],
    ind: [0, 0, 1, 2, 1, 3],
    mcap: [2800, 2200, 9000, 21000, 4500, null],
    mcapFloat: [2800, 2200, 7000, 21000, 2000, 800],
    amt20: [12, 10, 40, 30, 15, 2],
    sizeTier: [2, 2, 2, 2, 0, null],
    // ST=1 FINANCIAL=2 LOSS=16 OUT_OF_UNIVERSE=128 SIZE_CUT=512
    flags: [
      2, // 浦发：金融业
      2 + 16, // 平安：金融业 + 亏损
      0, // 宁德：主口径
      0, // 茅台：主口径
      512, // 中芯：最小 30%
      128, // 蛇口：池外
    ],
    reportPeriod: ['2026-09-30', '2026-09-30', '2026-09-30', '2026-09-30', '2026-06-30', null],
    f8: [5, 3, 7, 6, 4, null],
    display: {
      ...col([10, null, 25, 30, 40, null]),
      // 平安(1)：归母亏损 FLAG.LOSS，但扣非仍有正值；中芯(4)：归母有值，扣非空且有百分位 → 扣非亏损
      cn_ep_ttm: [5.2, null, 18.5, 28.0, 42.0, null],
      cn_ep_ded_ttm: [6.1, 8.5, 20.0, 25.0, null, null],
      cn_bp: [0.55, 0.60, 4.2, 9.5, 3.1, null],
      cn_dy_ttm: [4.5, 3.2, 0.8, 1.6, 0.2, null],
      cn_roe_ttm: [11, 8, 22, 30, 9, null],
      cn_gpa_ttm: [null, null, 18, 45, 12, null],
      cn_np_growth_yoy: [2.1, -5.0, 15.0, 8.0, null, null],
      cn_sue: [0.4, -0.2, 1.8, 0.9, 0.1, null],
    },
    pct: {
      ...col([50, 40, 80, 70, 30, null]),
      cn_ep_ttm: [88, null, 55, 40, 20, null],
      cn_ep_ded_ttm: [70, 55, 60, 50, 30, null],
      cn_bp: [90, 85, 30, 10, 45, null],
      cn_dy_ttm: [95, 80, 20, 35, 5, null],
      cn_roe_ttm: [60, 40, 85, 95, 35, null],
      cn_gpa_ttm: [null, null, 70, 98, 40, null],
      cn_np_growth_yoy: [45, 20, 90, 65, null, null],
      cn_sue: [55, 30, 92, 70, 25, null],
    },
    pctScope: {
      ...col([0, 0, 0, 0, 0, 0]),
      cn_sue: [0, 0, 0, 0, 1, 0], // 中芯该因子用全市场
    },
    scores: {
      ...presetCol([50, 40, 90, 80, 20, null]),
      cn_multi4: [70.4, 55.2, 95.1, 85.6, 15.3, null],
      cn_vqs: [60, 50, 88, 92, 25, null],
    },
    rank: {
      ...presetCol([3, 4, 1, 2, 5, null]),
      cn_multi4: [3, 4, 1, 2, 5, null],
      cn_vqs: [3, 4, 2, 1, 5, null],
    },
    top: {
      ...presetCol([0, 0, 1, 1, 0, 0]),
      cn_multi4: [0, 0, 1, 1, 0, 0],
      cn_vqs: [0, 0, 1, 1, 0, 0],
      cn_pead2: [0, 0, 1, 0, 0, 0],
      cn_ep_ttm_neutral: [0, 0, 1, 0, 0, 0],
    },
  },
}
