// 作者（站长）的真实持仓，故意公开：/invest/my-plan 顶部「我的持仓与收益」「仓位分布与风险」对所有访客都按这份写死的清单显示。
// 调仓时直接改这个文件（股数、成本、建仓日、汇率都写死，不按运行时价格重算——复权收盘价会随分红回溯变动）。
// 2026-11-30 收盘建仓，本金 100,000 美元；人民币市值按 1 美元 = 6.708 元（cfets-ccpr 2026-11-30）折算。
// 每行的形状和「批量粘贴清单」导入生成的研究持仓一致（见 researchImport.ts buildResearchRows），组合跟踪与构成图按同样方式计价。
import { NON_SECURITY_EXPOSURE } from './researchImport'
import { fenToYuan, yuanToFen } from './money'
import { CASH_LABEL } from './tracking'
import { createEmptyPlan, type HoldingFx, type PlanDocument, type ResearchPosition } from './types'

export const OWNER_START = '2026-11-30'
export const OWNER_CAPITAL_USD = 100000
export const OWNER_FX: HoldingFx = { rate: '6.708', asOf: OWNER_START, source: 'cfets-ccpr' }
const VERIFIED_AT = '2026-11-30T21:00:00.000Z'
/** 每个主题的建议上限（占组合）：20% */
export const OWNER_THEME_CAP_BPS = 2000

/** 仓位档位：1 最高 … 5 最低（作者按档分配，同档目标比例相同；个别持仓可另定目标，如 LEN 在第五档但只配 3%） */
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
 * 建仓清单：股数、成交价、成本（美元）按 2026-11-30 收盘写死。
 * 2026-12-01 作者按五档重配（同一天收盘价计）：AVGO、CBRS 第一档 14%；BTC 第二档 12%；RKLB、JBHT 第三档 9%；
 * CB、AXP、META 第四档 6%；PANW、PLTR、INTC、SOFI 第五档 5%；LEN 降到 3%；去掉 ORCL、PDD、GOOGL；余下现金。
 * 股数按「目标 × 本金 ÷ 收盘价」取最近的整数（BTC 取 4 位小数），实际占比和目标差一点。
 */
export const OWNER_LINES: readonly OwnerLine[] = [
  { code: 'AVGO', name: '博通', theme: 'AI趋势·芯片', tier: 1, target: 14, shares: '43', price: '324.30', costUsd: '13944.90' },
  { code: 'CBRS', name: 'Cerebras', theme: 'AI趋势·算力', tier: 1, target: 14, shares: '141', price: '99.56', costUsd: '14037.96' },
  { code: 'BTC', name: '比特币', theme: '加密', tier: 2, target: 12, shares: '0.2016', price: '59535.7', costUsd: '12002.40', kind: 'crypto' },
  { code: 'RKLB', name: 'Rocket Lab', theme: '航天', tier: 3, target: 9, shares: '166', price: '54.27', costUsd: '9008.82' },
  { code: 'JBHT', name: 'JB亨特', theme: '降油价', tier: 3, target: 9, shares: '39', price: '232.35', costUsd: '9061.65' },
  { code: 'CB', name: '安达保险', theme: '防守', tier: 4, target: 6, shares: '16', price: '377.24', costUsd: '6035.84' },
  { code: 'AXP', name: '美国运通', theme: '防守', tier: 4, target: 6, shares: '19', price: '315.85', costUsd: '6001.15' },
  { code: 'META', name: 'Meta', theme: 'AI趋势·应用', tier: 4, target: 6, shares: '9', price: '633.47', costUsd: '5701.23' },
  { code: 'PANW', name: '派拓网络', theme: 'AI趋势·安全', tier: 5, target: 5, shares: '12', price: '403.96', costUsd: '4847.52' },
  { code: 'PLTR', name: 'Palantir', theme: 'AI趋势·应用', tier: 5, target: 5, shares: '30', price: '168.39', costUsd: '5051.70' },
  { code: 'INTC', name: '英特尔', theme: '美国半导体制造', tier: 5, target: 5, shares: '84', price: '59.20', costUsd: '4972.80' },
  { code: 'SOFI', name: 'SoFi', theme: '降息周期', tier: 5, target: 5, shares: '371', price: '13.48', costUsd: '5001.08' },
  { code: 'LEN', name: 'Lennar', theme: '降息周期', tier: 5, target: 3, shares: '36', price: '82.28', costUsd: '2962.08' },
]
/** 建仓余下的美元现金 */
export const OWNER_CASH_USD = '1370.87'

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

/** 作者持仓 → 研究持仓行（13 条持仓 + 1 条现金） */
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
