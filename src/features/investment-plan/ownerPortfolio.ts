// 公开的模拟持仓。周样本与建仓报价在调仓时冻结，日常行情只改变跟踪净值。
import snapshot from './ownerAllocation.json'
import { allocateTargets, TIER_TARGET_PCT, type OwnerTier } from './ownerKelly'
import { NON_SECURITY_EXPOSURE } from './researchImport'
import { fenToYuan, yuanToFen } from './money'
import { CASH_LABEL } from './tracking'
import { createEmptyPlan, type HoldingFx, type PlanDocument, type ResearchPosition } from './types'

export const OWNER_START = snapshot.start
export const OWNER_CAPITAL_USD = 160000
export const OWNER_FX: HoldingFx = { rate: snapshot.fx, asOf: OWNER_START, source: 'cfets-ccpr' }
const VERIFIED_AT = snapshot.verifiedAt
export type { OwnerTier } from './ownerKelly'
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
  kind?: 'crypto' | 'silver'
  slot: string
}

export const OWNER_CUTOFF = snapshot.cutoff
const targets = allocateTargets(snapshot.groups)
export const OWNER_SLOTS = snapshot.groups.flatMap((group, i) => {
  const estimate = targets[i]
  const { tier } = estimate
  if (tier == null) return []
  const lines = group.members.map((m): OwnerLine => {
    const target = Math.round(estimate.target * m.portion) / 100
    const priceCents = Math.round(m.price * 100)
    const shares = Math.floor(Math.round(OWNER_CAPITAL_USD * target) / priceCents)
    return {
      code: m.code, name: m.name, slot: group.label, theme: group.theme, target, tier,
      ...('kind' in m && m.kind === 'silver' ? { kind: 'silver' as const } : {}),
      shares: String(shares), price: m.price.toFixed(2), costUsd: (shares * priceCents / 100).toFixed(2),
    }
  })
  return [{ ...group, ...estimate, tier, lines }]
})
export const OWNER_LINES: readonly OwnerLine[] = OWNER_SLOTS.flatMap(s => s.lines).filter(l => Number(l.shares) > 0)
export const OWNER_ENTRY = {
  asOf: snapshot.asOf,
  prices: { ...snapshot.benchmarks, ...Object.fromEntries(OWNER_LINES.map(l => [l.code, Number(l.price)])) },
}
export const OWNER_CASH_USD = ((OWNER_CAPITAL_USD * 100 - OWNER_LINES.reduce((sum, l) => sum + Math.round(Number(l.costUsd) * 100), 0)) / 100).toFixed(2)

// 未选定标的前按第二档标准预留，仍属于现金，不生成持仓、交易或收益。
const chinaTier: OwnerTier = 2
export const CHINA_RESERVE = {
  label: '中概股',
  tier: chinaTier,
  target: TIER_TARGET_PCT[chinaTier],
  budgetUsd: OWNER_CAPITAL_USD * TIER_TARGET_PCT[chinaTier] / 100,
} as const
if (targets.reduce((sum, s) => sum + Math.round(s.target * 100), CHINA_RESERVE.target * 100) > 10000) {
  throw new Error('已配置仓位与中概股预留合计超出本金')
}

export const CHINA_OPTIONS = [
  { code: '00700', market: 'hk', name: '腾讯' },
  { code: '00981', market: 'hk', name: '中芯国际' },
  { code: '02382', market: 'hk', name: '舜宇光学' },
  { code: 'PDD', market: 'adr', name: '拼多多' },
] as const

// 保留原仓历史，绝不将旧股数当作本次模拟的交易。
const PREVIOUS_POSITIONS = [
  { code: 'CB', name: '安达保险', theme: '相对防守', tier: 3, target: 6, shares: '26', price: '366.38', costUsd: '9525.88' },
  { code: 'CAI', name: 'Caris', theme: '精准医疗', tier: 3, target: 5, shares: '476', price: '16.80', costUsd: '7996.80' },
  { code: 'INTC', name: '英特尔', theme: '美国半导体制造', tier: 4, target: 4, shares: '120', price: '53.28', costUsd: '6393.60' },
  { code: 'LEN', name: 'Lennar', theme: '利率周期', tier: 5, target: 3, shares: '63', price: '75.83', costUsd: '4777.29' },
  { code: 'SOFI', name: 'SoFi', theme: '利率周期', tier: 5, target: 3, shares: '379', price: '12.65', costUsd: '4794.35' },
  { code: 'TCEHY', name: '腾讯', theme: '中国互联网', tier: 3, target: 6, shares: '218', price: '43.99', costUsd: '9589.82', research: { market: 'hk', code: '00700' } },
  { code: 'SOTGY', name: '舜宇光学', theme: '中国供应链', tier: 5, target: 3, shares: '61', price: '78.316', costUsd: '4777.28', research: { market: 'hk', code: '02382' } },
]
export const OBSERVATION_ROOM = PREVIOUS_POSITIONS.filter(l => !l.research && !OWNER_LINES.some(p => p.code === l.code))

export type OwnerTierInfo = { tier: OwnerTier; label: string; target: number; slot: string }
/** 研究持仓行 id → 档位与目标占比（给持仓表的「档位」列和档位概览用；现金不在里面） */
export function ownerTiers(): Record<string, OwnerTierInfo> {
  const out: Record<string, OwnerTierInfo> = {}
  for (const l of OWNER_LINES) out[ownerRowId(l.code)] = { tier: l.tier, label: OWNER_TIER_LABEL[l.tier], target: l.target, slot: l.slot }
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

/** 作者持仓 → 研究持仓行（已启用席位的证券明细与现金） */
export function ownerResearchRows(): ResearchPosition[] {
  const rows: ResearchPosition[] = OWNER_LINES.map(l => ({
    id: ownerRowId(l.code),
    label: `${l.code} ${l.name}`,
    mark: markOf(l.costUsd),
    instrument: l.kind === 'crypto' ? null : { market: 'us', code: l.code },
    candidateRef: null,
    riskTags: [l.theme],
    // 白银按美元报价。无 SLV 历史的窗口保留缺口，避免自动采用标普 500。
    exposure: l.kind === 'silver'
      ? { currency: 'USD', market: 'other', sector: '贵金属' }
      : l.kind === 'crypto' ? { ...NON_SECURITY_EXPOSURE.crypto } : { currency: null, market: null, sector: null },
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
