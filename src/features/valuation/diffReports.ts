import type { FinancialFact, ScenarioAssumptions, ValuationReport } from './types'

const metrics: Record<string, string> = {
  revenue: '营业收入', netIncome: '净利润', eps: '每股收益', shares: '股数', equity: '股东权益',
  cash: '现金', debt: '债务', operatingCashflow: '经营现金流', capex: '资本支出', price: '现价',
}
const assumptions = {
  eps: 'EPS', revenue: '收入', bvps: '每股净资产', shares: '股数', growth: '增长率',
  pe: 'PE', peg: 'PEG', ps: 'PS', pb: 'PB', requiredReturn: '要求回报率',
} as const
const scenarios = { bear: '悲观', base: '基准', bull: '乐观' }
type Scalar = string | number | null | undefined
const value = (v: Scalar) => v == null ? '缺失' : typeof v === 'number'
  ? v.toLocaleString('zh-CN', { maximumSignificantDigits: 12 }) : v
const percent = (v: Scalar) => typeof v === 'number' ? value(v * 100) + '%' : value(v)

function period(f: FinancialFact) {
  const start = f.periodStart || '日期缺失'
  const end = f.periodEnd || '日期缺失'
  return (start === end ? end : start + ' 至 ' + end) + ' / ' + f.basis
}

function obstacle(a?: FinancialFact, b?: FinancialFact) {
  if (a?.status === 'conflict' || b?.status === 'conflict') return '来源冲突'
  if (!a || !b || a.status !== 'available' || b.status !== 'available' || !Number.isFinite(a.value) || !Number.isFinite(b.value)) return '缺少可用读数'
  if (a.currency !== b.currency || a.unit !== b.unit) return '币种或单位不同'
  if (!a.periodEnd || !b.periodEnd || (!a.periodStart && ['ttm', 'annual', 'quarter'].includes(a.basis)) || a.periodEnd !== b.periodEnd || a.periodStart !== b.periodStart || a.basis !== b.basis)
    return `期间或口径不一致（${period(a)} → ${period(b)}）`
  return null
}

function assumptionChanges(a: ScenarioAssumptions, b: ScenarioAssumptions) {
  const changes: string[] = []
  const add = (label: string, x: Scalar, y: Scalar, rate = false) => {
    if (x === y || (x == null && y == null)) return
    const fmt = rate ? percent : value
    changes.push(`${label} ${fmt(x)} → ${fmt(y)}`)
  }
  for (const key of Object.keys(assumptions) as (keyof typeof assumptions)[])
    add(assumptions[key], a[key], b[key], key === 'growth' || key === 'requiredReturn')
  for (const key of ['dcf', 'multistage'] as const) {
    const x = a[key], y = b[key]
    const label = key === 'dcf' ? 'DCF' : '多阶段'
    add(label + ' 现金流口径', x?.kind, y?.kind)
    if (!x || !y || x.kind !== y.kind) continue
    add(label + ' 股数', x.shares, y.shares)
    add(label + ' 现金', x.cash, y.cash)
    add(label + ' 债务', x.debt, y.debt)
    add(label + ' 优先股', x.preferred, y.preferred)
    add(label + ' 少数股东权益', x.minority, y.minority)
    add(label + ' 非经营资产', x.nonOperating, y.nonOperating)
    add(label + ' 非经营资产折扣', x.nonOperatingDiscount, y.nonOperatingDiscount, true)
    add(label + ' 折现率', x.discountRate, y.discountRate, true)
    add(label + ' 永续增长率', x.terminalGrowth, y.terminalGrowth, true)
    if (x.cashflows.length !== y.cashflows.length || x.cashflows.some((v, i) => v !== y.cashflows[i]))
      changes.push(label + ' 逐年现金流有变化')
  }
  return changes
}

/** 只列出两份报告能直接核对的差异，不对模型输出做归因。 */
export function diffReports(previous: ValuationReport, current: ValuationReport) {
  const a = previous.snapshot, b = current.snapshot
  const facts: string[] = [], estimates: string[] = [], skipped: string[] = []
  if (a.security.market !== b.security.market || a.security.code !== b.security.code)
    return { facts, estimates, skipped: ['不是同一证券'] }
  for (const key of new Set([...Object.keys(a.facts), ...Object.keys(b.facts)])) {
    const x = a.facts[key], y = b.facts[key]
    const label = metrics[key] ?? key
    const reason = obstacle(x, y)
    if (reason) { skipped.push(label + ' · ' + reason); continue }
    const oldSource = a.sources.find(s => s.id === x.sourceId)
    const newSource = b.sources.find(s => s.id === y.sourceId)
    const source = x.sourceId !== y.sourceId ? `来源 ${x.sourceId} → ${y.sourceId}`
      : oldSource?.url !== newSource?.url || oldSource?.title !== newSource?.title ? '来源链接或标题变更' : ''
    if (x.value !== y.value || source)
      facts.push([`${label} ${value(x.value)} → ${value(y.value)} ${y.currency} ${y.unit}`, source].filter(Boolean).join(' · '))
  }
  if (a.security.quoteCurrency !== b.security.quoteCurrency) skipped.push('报价币种不同，跳过情景对比')
  else for (const key of Object.keys(scenarios) as (keyof typeof scenarios)[]) {
    const x = previous.assumptions.scenarios[key], y = current.assumptions.scenarios[key]
    const label = scenarios[key]
    if (x.year !== y.year) { skipped.push(`${label}预测年度不同（${x.year} → ${y.year}）`); continue }
    for (const change of assumptionChanges(x, y)) estimates.push(label + ' · ' + change)
  }
  return { facts, estimates, skipped }
}
