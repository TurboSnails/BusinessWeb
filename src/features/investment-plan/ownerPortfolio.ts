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

type OwnerLine = { code: string; name: string; theme: string; shares: string; price: string; costUsd: string; kind?: 'crypto' }

/** 建仓清单：股数、成交价、成本（美元）按 2026-11-30 收盘写死（2026-12-01 作者把白银 SLV 换成比特币、并用现金加了甲骨文 ORCL，都按同一天收盘价计） */
export const OWNER_LINES: readonly OwnerLine[] = [
  { code: 'CB', name: '安达保险', theme: '防守', shares: '13', price: '377.24', costUsd: '4904.12' },
  { code: 'AXP', name: '美国运通', theme: '防守', shares: '15', price: '315.85', costUsd: '4737.75' },
  { code: 'GOOGL', name: '谷歌', theme: 'AI趋势·模型', shares: '37', price: '295.16', costUsd: '10920.92' },
  { code: 'AVGO', name: '博通', theme: 'AI趋势·芯片', shares: '31', price: '324.30', costUsd: '10053.30' },
  { code: 'PANW', name: '派拓网络', theme: 'AI趋势·安全', shares: '18', price: '403.96', costUsd: '7271.28' },
  { code: 'PLTR', name: 'Palantir', theme: 'AI趋势·应用', shares: '24', price: '168.39', costUsd: '4041.36' },
  { code: 'ORCL', name: '甲骨文', theme: 'AI趋势·云算力', shares: '43', price: '110.44', costUsd: '4748.92' },
  { code: 'INTC', name: '英特尔', theme: '美国半导体制造', shares: '76', price: '59.20', costUsd: '4499.20' },
  { code: 'JBHT', name: 'JB亨特', theme: '降油价', shares: '46', price: '232.35', costUsd: '10688.10' },
  { code: 'LEN', name: 'Lennar', theme: '降息周期', shares: '114', price: '82.28', costUsd: '9379.92' },
  { code: 'SOFI', name: 'SoFi', theme: '降息周期', shares: '356', price: '13.48', costUsd: '4798.88' },
  { code: 'PDD', name: '拼多多', theme: '中国供应链+防守', shares: '54', price: '88.16', costUsd: '4760.64' },
  { code: 'RKLB', name: 'Rocket Lab', theme: '航天', shares: '88', price: '54.27', costUsd: '4775.76' },
  { code: 'BTC', name: '比特币', theme: '加密', shares: '0.2194', price: '59535.7', costUsd: '13062.13', kind: 'crypto' },
]
/** 建仓余下的美元现金 */
export const OWNER_CASH_USD = '1357.72'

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

/** 作者持仓 → 研究持仓行（14 条持仓 + 1 条现金） */
export function ownerResearchRows(): ResearchPosition[] {
  const rows: ResearchPosition[] = OWNER_LINES.map(l => ({
    id: `owner-${l.code.toLowerCase()}`,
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
