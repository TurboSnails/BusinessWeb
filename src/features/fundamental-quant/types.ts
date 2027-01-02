/**
 * 基本面量化 v2 数据契约（docs/fundamental-quant-v2.md 第 4 节）。
 * 由 research-py/factorlab/fq_site.py 生成 public/data/fundamental-quant/*.json。
 * 改动须同步导出脚本与本文件；执行者改动前先问 manager。
 */

/** 单因子 key（已注册的 factorlab 因子名） */
export type FactorKey =
  | 'cn_ep_ttm' | 'cn_ep_ded_ttm' | 'cn_bp' | 'cn_sp_ttm' | 'cn_cfp_ttm' | 'cn_dy_ttm'
  | 'cn_roe_ttm' | 'cn_gpa_ttm' | 'cn_accruals' | 'cn_asset_growth' | 'cn_np_growth_yoy'
  | 'cn_sue' | 'cn_sur'

/** 预设 key（已注册的组合因子或单因子名） */
export const PRESET_KEYS = [
  'cn_multi4', 'cn_vqs', 'cn_pead2', 'cn_quality', 'cn_value_rev_lowvol',
  'cn_fscore_cheap', 'cn_dy_ttm', 'cn_ep_ttm',
  'cn_ep_ttm_neutral',   // 注册因子 cn_ep_ttm + 行业与市值中性化预处理（R6 N1 口径；不是新因子）
] as const
export type PresetKey = typeof PRESET_KEYS[number]

export type FactorGroup = '价值' | '股东回报' | '盈利' | '质量' | '投资' | '成长' | '盈余惊喜'

/** 人读的原始量单位：x = 倍数（PE/PB/PS），pct = 百分数（已 ×100），sd = 标准差倍数 */
export type DisplayUnit = 'x' | 'pct' | 'sd'

export interface FactorMeta {
  key: FactorKey
  label: string          // 例：盈利收益率
  short: string          // 表头短名，例：PE
  group: FactorGroup
  direction: 1 | -1      // 注册方向；pct 已按方向取号
  unit: DisplayUnit
  doc: string            // 一句话定义（来自注册表 doc）
  financialsApplicable: boolean  // false = 金融业为空
}

export type Verdict =
  | 'gate1_failed'       // 第 1 关（探索区）未过
  | 'gate2_failed'       // 截面验证未过
  | 'not_incremental'    // 被已有因子解释
  | 'lockbox_pending'    // 已预注册，锁箱确认待做
  | 'lockbox_weak'       // 锁箱里方向一致、证据不足，继续前推
  | 'lockbox_passed'
  | 'lockbox_failed'
  | 'reference'          // 对照，不参与判定

export interface PresetMeta {
  key: PresetKey
  label: string                  // 例：惊喜 + 换手稳定 + 价值
  short: string                  // 表头短名（≤ 5 个汉字），例：惊喜换手价值
  components: { factor: string; sign: 1 | -1; label: string }[]
  round: string                  // 例：R8
  verdict: Verdict
  verdictNote: string            // 一句话，读者可见，不写内部编号，例：已在预注册中写定，等待锁箱数据确认
  verdictSource: string          // 仓库内相对路径
  verdictMetric: 'tmu_cap' | 'tmu_ew'   // 该规则判定所看的口径（cn_multi4 看等权）
  posthoc: boolean               // 成分是否看过数据后挑选
  since?: string                 // 加入前推跟踪的首期 asof（之前的快照没有它）
  selectionNote?: string         // 与回测选股口径的已知差别，例：BP 前 40% 在全市场排名（探索区在 70% 证券内）
}

/** flags 位掩码 */
export const FLAG = {
  ST: 1,
  FINANCIAL: 2,
  NEW_LISTING: 4,      // 上市不满 120 个交易日
  SUSPENDED: 8,
  LOSS: 16,            // 归母净利润 TTM ≤ 0
  NEG_EQUITY: 32,
  STALE_REPORT: 64,    // 最新可用报告期早于 asof 超过 15 个月
  OUT_OF_UNIVERSE: 128, // 不在 factorlab 默认股票池（汇总位：上市天数、停牌、流动性等任一原因）
  ILLIQUID: 256,        // 未过流动性门槛
  SIZE_CUT: 512         // 在股票池内，但属流通市值最小 30%（主口径剔除）
} as const

export interface ScreenFile {
  schema: 'fq-screen-cn/1'
  asof: string                   // YYYY-MM-DD
  asofNote?: string
  generatedAt: string            // ISO
  dataSnapshot: { prices: string; fin: string; latestReportPeriod: string }
  universe: { listed: number; inUniverse: number; afterSizeCut: number; rules: string[] }
  /** 与回测选股一致性的说明（逐条，读者可见）：标准化范围、名额 = round(有效值数 × 0.2)、并列规则等 */
  selectionRules: string[]
  factors: FactorMeta[]
  presets: PresetMeta[]
  industries: string[]           // 申万一级（点时），rows.ind 为下标；-1 = 未知
  rows: {
    code: string[]
    name: string[]
    ind: number[]
    mcap: (number | null)[]      // 总市值，亿元
    mcapFloat: (number | null)[] // 流通市值，亿元（主口径剔除与加权都按它）
    amt20: (number | null)[]     // as-of 前 20 个交易日成交额中位数，亿元
    sizeTier: (0 | 1 | 2 | null)[]   // 股票池内按流通市值：0 = 最小 30%（主口径剔除），1 = 中间 40%，2 = 最大 30%；池外 null
    flags: number[]
    reportPeriod: (string | null)[]   // 最新已公告报告期 YYYY-MM-DD
    f8: (number | null)[]        // Piotroski F 分 8 项版，0–8
    display: Record<FactorKey, (number | null)[]>  // 人读原始量，单位见 FactorMeta.unit；亏损 PE 为 null 且 flags 含 LOSS
    pct: Record<FactorKey, (number | null)[]>      // 行业内百分位 0–100，越高越好
    pctScope: Record<FactorKey, (0 | 1)[]>   // 0 = 行业内，1 = 该因子行业内有效样本 < 5，改用全市场
    scores: Record<PresetKey, (number | null)[]>   // 预设分在主口径股票池（剔除最小 30% 后）内的百分位 0–100；池外 null
    rank: Record<PresetKey, (number | null)[]>     // 主口径股票池内名次，1 = 最好（与 select_top 同一排序与并列规则）
    top: Record<PresetKey, (0 | 1)[]>              // 是否进入该预设前 20%（主口径实际会买的一组）
  }
}

type Num = number | null

export interface EvidenceStats {
  trialId: string
  mode: 'explore' | 'validate'
  sourceHash: string; paramsHash: string; configHash: string; dataSnapshot: string
  firstPeriod: string
  lastPeriodEnd: string
  nPeriods: number
  universeMean: Num
  coverageMean: Num
  rankIcMean: Num; rankIcT: Num; rankIcPos: Num; rankIcIr: Num
  tmuCapMean: Num; tmuCapT: Num; pTmu: Num   // 主口径月超额（小数）、NW t、单边 p
  tmuEwMean: Num; tmuEwT: Num                // 等权口径月超额与 NW t（登记簿早期记录 t 缺失 → null，不要当 0）
  tmbEwMean: Num                             // 前减后（等权）
  topTurnoverMean: Num
  capacityMedianPosAdv: Num                  // 持仓占日均成交额比例的中位数
  bt: {
    cap: { topCagr: Num; topSharpe: Num; topMaxdd: Num; excessCagr: Num; excessIr: Num; turnover: Num }
    equal: { topCagr: Num; topSharpe: Num; topMaxdd: Num; excessCagr: Num; excessIr: Num; turnover: Num }
  }
}

/** 月度序列，列式；date 为月末，收益为小数 */
export interface EvidenceSeries {
  date: string[]
  topCap: number[]; univCap: number[]
  topEw: number[]; univEw: number[]
  tmbEw: number[]
  rankIc: (number | null)[]      // 个别月份登记簿缺 RankIC → null（收益列不缺，月份不得删除）
}

export interface EvidenceItem {
  key: string                    // FactorKey 或 PresetKey（cn_ep_ttm、cn_dy_ttm 两者都是）
  kind: 'factor' | 'preset' | 'neutral_ref'
  label: string
  group?: FactorGroup
  direction: 1 | -1
  verdict: Verdict
  verdictNote: string
  verdictSource: string
  verdictMetric: 'tmu_cap' | 'tmu_ew'
  posthoc?: boolean
  explore: EvidenceStats
  validate?: EvidenceStats
  series: EvidenceSeries         // 探索区
}

export interface EvidenceFile {
  schema: 'fq-evidence-cn/1'
  generatedAt: string
  zone: { explore: string; validate: string; lockbox: string }   // 人读说明，例：2005-01 至 2023-09，70% 证券
  method: string[]               // 主口径、执行、成本说明（逐条）
  items: EvidenceItem[]
}

export interface ForwardSnapshot {
  asof: string
  frozenAt: string
  holdings: Partial<Record<PresetKey, { code: string[]; wCap: number[] }>>   // 预设加入前的快照没有该键  // 前 20%，流通市值权重（和为 1）
  realized?: {
    periodEnd: string
    netOfCost: boolean           // 收益是否已扣成本
    byPreset: Partial<Record<PresetKey, { topCap: number; topEw: number }>>
    univCap: number
    univEw: number
  }
}

export interface ForwardFile {
  schema: 'fq-forward-cn/1'
  generatedAt: string
  note: string                   // 例：页面快照跟踪，不是预注册确认
  /** 已预注册规则的正式前推（目前 cn_multi4 = L-043 K4），数字原样取自 docs/research/factorlab-confirm-2026Q4/forward.json */
  official: {
    preset: PresetKey
    label: string                // 例：预注册候选（读者可见，不写内部编号）
    source: string               // 仓库内相对路径
    metric: 'tmu_cap' | 'tmu_ew'
    months: { period: string; value: number }[]   // 已记账月份的判定口径月超额（小数）；尚无则空数组
  }[]
  snapshots: ForwardSnapshot[]
}
