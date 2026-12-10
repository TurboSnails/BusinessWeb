// 作者（站长）的真实持仓，故意公开：/invest/my-plan 顶部「我的持仓与收益」「仓位分布与风险」对所有访客都按这份写死的清单显示。
// 调仓时直接改这个文件（股数、成本、建仓日、汇率都写死，不按运行时价格重算——复权收盘价会随分红回溯变动）。
// 2026-12-11 按作者「16万美元美股投资组合 V3.0」重配：本金 160,000 美元，15 只股票目标 80%，现金及短债 20%；
// 成交价取 2026-12-10 收盘，人民币市值按 1 美元 = 6.7053 元（cfets-ccpr 2026-12-10）折算。12-10 前的盈亏不再计入。
// 每行的形状和「批量粘贴清单」导入生成的研究持仓一致（见 researchImport.ts buildResearchRows），组合跟踪与构成图按同样方式计价。
import { NON_SECURITY_EXPOSURE } from './researchImport'
import { fenToYuan, yuanToFen } from './money'
import { CASH_LABEL } from './tracking'
import { createEmptyPlan, type HoldingFx, type PlanDocument, type ResearchPosition } from './types'

export const OWNER_START = '2026-12-10'
export const OWNER_CAPITAL_USD = 160000
export const OWNER_FX: HoldingFx = { rate: '6.7053', asOf: OWNER_START, source: 'cfets-ccpr' }
const VERIFIED_AT = '2026-12-10T21:00:00.000Z'
/** 每个主题的建议上限（占组合）：20% */
export const OWNER_THEME_CAP_BPS = 2000

/** 仓位档位：1 最高 … 5 最低。V3.0 只给每只的目标比例，档位按目标大小分组（12–13% / 8% / 5–6% / 4% / 2–3%），给持仓表的档位列和档位概览用 */
export type OwnerTier = 1 | 2 | 3 | 4 | 5
export const OWNER_TIER_LABEL: Record<OwnerTier, string> = { 1: '第一档', 2: '第二档', 3: '第三档', 4: '第四档', 5: '第五档' }

type OwnerLine = {
  code: string
  name: string
  theme: string
  tier: OwnerTier
  /** 目标占比（%，占本金） */
  target: number
  shares: string
  price: string
  costUsd: string
  kind?: 'crypto'
}

/**
 * 建仓清单：股数、成交价、成本（美元）按 2026-12-10 收盘写死（2026-12-11 按 V3.0 重配）。
 * 目标（占本金 160,000 美元）：AVGO 13%、GOOG 12%、NTRA 8%、PANW 6%、CB 6%、CAI 5%、CBRS / INTC / AXP / PDD 各 4%、
 * PLTR / LEN / SOFI / JBHT 各 3%、RKLB 2%，合计 80%；其余 20% 现金及短债，不用杠杆。
 * 和上一版（2026-12-02）比：去掉 BTC、META；加 GOOG、NTRA、CAI、PDD；PANW 恢复到 6%。
 * 股数按「目标 × 本金 ÷ 收盘价」取最近的整数，实际占比和目标差一点；现金 = 本金 − 股票成本。
 * 主题按 V3.0 的投资方向；AI产业趋势（合计 38%）沿用站内细分：芯片（AVGO、CBRS）、模型（GOOG）、安全（PANW）、应用（PLTR）。
 * V3.0 的分批建仓（阶段一 35% → 阶段二 60% → 阶段三 80%）和价格参考不在这里，这里按满目标仓位记。
 */
export const OWNER_LINES: readonly OwnerLine[] = [
  { code: 'AVGO', name: '博通', theme: 'AI趋势·芯片', tier: 1, target: 13, shares: '64', price: '322.66', costUsd: '20650.24' },
  { code: 'GOOG', name: '谷歌', theme: 'AI趋势·模型', tier: 1, target: 12, shares: '72', price: '268.34', costUsd: '19320.48' },
  { code: 'NTRA', name: 'Natera', theme: '精准医疗', tier: 2, target: 8, shares: '45', price: '283.33', costUsd: '12749.85' },
  { code: 'PANW', name: '派拓网络', theme: 'AI趋势·安全', tier: 3, target: 6, shares: '22', price: '439.12', costUsd: '9660.64' },
  { code: 'CB', name: '安达保险', theme: '相对防守', tier: 3, target: 6, shares: '26', price: '366.38', costUsd: '9525.88' },
  { code: 'CAI', name: 'Caris', theme: '精准医疗', tier: 3, target: 5, shares: '476', price: '16.80', costUsd: '7996.80' },
  { code: 'CBRS', name: 'Cerebras', theme: 'AI趋势·芯片', tier: 4, target: 4, shares: '64', price: '100.69', costUsd: '6444.16' },
  { code: 'INTC', name: '英特尔', theme: '美国半导体制造', tier: 4, target: 4, shares: '120', price: '53.28', costUsd: '6393.60' },
  { code: 'AXP', name: '美国运通', theme: '相对防守', tier: 4, target: 4, shares: '21', price: '302.22', costUsd: '6346.62' },
  { code: 'PDD', name: '拼多多', theme: '中国供应链', tier: 4, target: 4, shares: '73', price: '87.46', costUsd: '6384.58' },
  { code: 'PLTR', name: 'Palantir', theme: 'AI趋势·应用', tier: 5, target: 3, shares: '27', price: '180.87', costUsd: '4883.49' },
  { code: 'LEN', name: 'Lennar', theme: '利率周期', tier: 5, target: 3, shares: '63', price: '75.83', costUsd: '4777.29' },
  { code: 'SOFI', name: 'SoFi', theme: '利率周期', tier: 5, target: 3, shares: '379', price: '12.65', costUsd: '4794.35' },
  { code: 'JBHT', name: 'JB亨特', theme: '运输周期', tier: 5, target: 3, shares: '21', price: '223.45', costUsd: '4692.45' },
  { code: 'RKLB', name: 'Rocket Lab', theme: '商业航天', tier: 5, target: 2, shares: '56', price: '56.67', costUsd: '3173.52' },
]
/** 建仓余下的美元现金 */
export const OWNER_CASH_USD = '32206.05'

export type OwnerTierInfo = { tier: OwnerTier; label: string; target: number }
/** 研究持仓行 id → 档位与目标占比（给持仓表的「档位」列和档位概览用；现金不在里面） */
export function ownerTiers(): Record<string, OwnerTierInfo> {
  const out: Record<string, OwnerTierInfo> = {}
  for (const l of OWNER_LINES) out[ownerRowId(l.code)] = { tier: l.tier, label: OWNER_TIER_LABEL[l.tier], target: l.target }
  return out
}
const ownerRowId = (code: string): string => `owner-${code.toLowerCase()}`

/** 美元 × 汇率 → 人民币，half-up 到分（和「保存并折算」同一舍入） */
function toCny(usd: string): string {
  const fen = yuanToFen(usd)
  if (fen === null) throw new Error(`bad usd ${usd}`)
  const [i, f = ''] = OWNER_FX.rate.split('.')
  const scale = 10n ** BigInt(f.length)
  const rate = BigInt(i) * scale + BigInt(f || '0')
  return fenToYuan((fen * rate + scale / 2n) / scale)
}

const markOf = (usd: string): ResearchPosition['mark'] => ({
  value: { currency: 'CNY', amount: toCny(usd) },
  asOf: OWNER_START,
  source: 'manual',
  verifiedAt: VERIFIED_AT,
})

/** 作者持仓 → 研究持仓行（15 条持仓 + 1 条现金） */
export function ownerResearchRows(): ResearchPosition[] {
  const rows: ResearchPosition[] = OWNER_LINES.map(l => ({
    id: ownerRowId(l.code),
    label: `${l.code} ${l.name}`,
    mark: markOf(l.costUsd),
    instrument: l.kind === 'crypto' ? null : { market: 'us', code: l.code },
    candidateRef: null,
    riskTags: [l.theme],
    exposure: l.kind === 'crypto' ? { ...NON_SECURITY_EXPOSURE.crypto } : { currency: null, market: null, sector: null },
    holding: { currency: 'USD', amount: l.costUsd, cost: l.costUsd, shares: l.shares, fx: { ...OWNER_FX } },
  }))
  rows.push({
    id: 'owner-cash',
    label: CASH_LABEL,
    mark: markOf(OWNER_CASH_USD),
    instrument: null,
    candidateRef: null,
    riskTags: ['现金'],
    exposure: { currency: 'USD', market: 'other', sector: '现金' },
    holding: { currency: 'USD', amount: OWNER_CASH_USD, cost: OWNER_CASH_USD, shares: null, fx: { ...OWNER_FX } },
  })
  return rows
}

/** 只读的计划文档：只有作者的研究持仓，给 ModelTrackingView / ThemeRiskView 用，不写进本机存储 */
export function ownerPlanDocument(): PlanDocument {
  return {
    ...createEmptyPlan(VERIFIED_AT, 'owner-portfolio'),
    wizard: { nextStep: 4, completed: true, skippedSteps: [] },
    research: ownerResearchRows(),
  }
}

/** 作者的主题上限：每个主题 20%（现金不设） */
export function ownerThemeCaps(rows: readonly ResearchPosition[] = ownerResearchRows()): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) for (const t of r.riskTags) if (t !== '现金') out[t] = OWNER_THEME_CAP_BPS
  return out
}
