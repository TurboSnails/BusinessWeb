import type { Company } from '../companies'
import type { CompanyValuation } from '../../features/company-valuation/model'
import { reviews } from './records.ts'

type Method = 'PE' | 'PB' | 'PS'
type Triple = [number, number, number]
type Model = { method: Method; totals: Triple; multiples: Triple; reason: string }
type Profit = { net: number; core: number }
export interface Review {
  code: string
  name: string
  /** 复核日；缺省为首批 24 家的 2026-12-17。报告放在 research/cn-valuation-<复核日>/ */
  reviewedAt?: string
  shares: number // 亿股，估值股本，不以股本会计科目推算无面值股份
  shareNote: string
  revenue: number
  ocf: number
  equity: number
  annual: Profit // 2025 全年，以下金额均为人民币亿元
  prior: Profit // 2025 前三季
  latest: Profit // 2026 前三季
  nonComparable?: string
  sources: CompanyValuation['sources']
  diagnosis: string
  quality: string
  primary: Model
  check: Model
  bridge: string
  triggers: [string, string, string]
  risk: string
  watch: string
  missing: string
}

const reviewedAt = (r: Review) => r.reviewedAt ?? '2026-12-17'
export const reportPath = (r: Review) => `research/cn-valuation-${reviewedAt(r)}/index.html#cn-${r.code}`
export const byCode = new Map(reviews.map(r => [r.code, r]))
const horizon = '2027-12-31'
const units = { PE: '正常化归母利润', PB: '普通股权益', PS: '营业收入' }
const names = ['悲观', '基准', '乐观']

// 用总额计算到最后一步再取整，避免微利股每股先舍入到一分钱。
export function prices(m: Model, shares: number) {
  const values = m.totals.map((total, i) => Math.round(total * m.multiples[i] / shares * 100) / 100)
  if (!(shares > 0) || values.length !== 3 || values.some((n, i) => !Number.isFinite(n) || n <= 0 || (i > 0 && n <= values[i - 1]))) {
    throw new Error('每股情景输入或顺序异常')
  }
  return values
}

export function rolling(r: Review) {
  if (r.nonComparable) return null
  const net = r.annual.net - r.prior.net + r.latest.net
  const core = r.annual.core - r.prior.core + r.latest.core
  return { net, core, perShare: net / r.shares, corePerShare: core / r.shares }
}

function earningsText(r: Review) {
  const t = rolling(r)
  if (!t) return r.nonComparable!
  return `2025 全年减去同期前三季，再加 2026 前三季，滚动归母 ${t.net.toFixed(3)} 亿元，扣非 ${t.core.toFixed(3)} 亿元。按估值股本折合每股 ${t.perShare.toFixed(4)} 元和 ${t.corePerShare.toFixed(4)} 元，区别于财报加权每股收益。`
}

function crossCheck(r: Review) {
  const other = prices(r.check, r.shares)
  return `${r.check.method} 交叉测算为 ${other.join(' / ')} 元。${r.check.reason}`
}

export function applyReview(c: Company): Company {
  const r = c.market === 'cn' && byCode.get(c.code)
  if (!r || c.name !== r.name || !c.researchReport?.includes('-2026-10-07/')) return c
  const m = r.primary
  const values = prices(m, r.shares)
  const brief = `前三季营收 ${r.revenue.toFixed(2)} 亿元，归母 ${r.latest.net.toFixed(2)} 亿元，扣非 ${r.latest.core.toFixed(2)} 亿元，经营现金净额 ${r.ocf.toFixed(2)} 亿元。`
  const zone = `2027 年底条件情景为 ${values.join(' / ')} 元。悲观价不保底，旧价格门槛已停用。`
  return {
    ...c,
    asOf: `${reviewedAt(r)} 估值复核，财报截至 2026-09-30，原研究评级保留。`,
    researchReport: reportPath(r),
    headline: r.diagnosis,
    thesis: [r.quality, r.bridge],
    growth: [r.triggers[1], r.triggers[2]],
    next: [r.watch, r.missing],
    risk: [r.risk, r.triggers[0], '增发、转股、回购注销或股权激励改变每股分母时须重新计算。'],
    calendar: ['2026 年报及随后季度跟踪。' + r.watch, '2027 年底核对情景假设是否兑现。'],
    metrics: [
      ['研究复核', `${reviewedAt(r)} 逐家复核。供应商倍数仅供对照，未用于情景定价。`],
      ['2026 年前三季', brief],
      ['滚动盈利复算', earningsText(r)],
      ['估值股本', `${r.shares} 亿股。${r.shareNote}`],
      ['估值依据', m.reason], ['交叉检验', crossCheck(r)],
    ],
    discipline: { ...c.discipline, zone, add: r.watch, invalid: r.risk, trim: '盈利或资产质量未达情景要求时重新估值。' },
    pitfalls: [r.missing, r.shareNote, '情景假设未经历史分位校准。公司评级沿用原研究，未据此自动调整。'],
    bullBear: { bull: r.triggers[2], bear: r.triggers[0], verdict: r.diagnosis },
    evidenceReview: {
      question: '原估值的每股分母还能沿用吗？', finding: r.diagnosis,
      reconciliation: earningsText(r) + r.shareNote, stress: crossCheck(r), up: r.watch, down: r.risk,
    },
    scenarios: values.map((value, i) => ({
      name: names[i], assumption: `2027 年${units[m.method]} ${m.totals[i]} 亿元`,
      multiple: `÷ ${r.shares} 亿股 × ${m.multiples[i]} 倍 ${m.method}`,
      price: { status: 'ok', value, currency: 'CNY', note: '估值初稿' },
      change: '等待同币种报价', trigger: r.triggers[i],
    })),
    ratioNote: '等待同币种报价，按新情景重算价差。',
  }
}

export function reviewValuation(c: Company, asOf: string): CompanyValuation | undefined {
  const r = c.market === 'cn' && byCode.get(c.code)
  const q = c.marketRefresh
  if (!r || c.researchReport !== reportPath(r)) return
  if (!q || q.currency !== 'CNY' || q.priceDate > asOf || asOf < '2026-12-16') throw new Error(`${r.code} 缺少同日或更早的人民币行情`)
  const m = r.primary
  const [low, base, high] = prices(m, r.shares)
  const methods: CompanyValuation['methods'] = [m, r.check].map(model => ({
    name: model.method, applicable: true, reason: model.reason,
    formula: `2027 年${units[model.method]}（亿元）÷ 估值股本（亿股）× ${model.method}，单位为元。`,
    inputs: { fiscalYear: 2027, totals: model.totals, shares: r.shares, multiples: model.multiples },
    values: prices(model, r.shares), sourceIds: r.sources.map(s => s.id),
  }))
  for (const [name, reason] of Object.entries({
    PE: '利润微薄或波动大，缺少可靠的正常化盈利。', PB: '净资产不能单独说明盈利能力，缺少稳定的净资产回报假设。',
    PEG: '没有可比的多年每股收益增长路径，不使用单年增速。',
  })) {
    if (!methods.some(x => x.name === name)) methods.push({ name, applicable: false, reason, formula: '', inputs: {}, values: null, sourceIds: [] })
  }
  const required = q.price * r.shares / m.multiples[1]
  const expired = asOf >= horizon
  return {
    key: 'cn:' + r.code, code: r.code, market: 'cn', name: r.name, currency: 'CNY', asOf,
    price: { value: q.price, date: q.priceDate, currency: q.currency, source: 'quote' }, priceRef: q.priceRef,
    status: expired ? 'insufficient' : 'conditional',
    value: expired ? null : { low, base, high, kind: 'future', date: horizon, primaryMethod: m.method },
    methods: expired ? methods.map(x => ({ ...x, values: null })) : methods,
    quality: r.quality, pricing: r.bridge,
    expectations: `若期末股价等于 ${q.priceDate} 报价，按基准 ${m.multiples[1]} 倍 ${m.method} 反推，${units[m.method]}需达到 ${required.toFixed(2)} 亿元。基准假设为 ${m.totals[1]} 亿元。${r.watch}`,
    risk: r.risk,
    assumptions: [r.shareNote, earningsText(r), crossCheck(r), ...r.triggers.map((s, i) => names[i] + '情景下，' + s)],
    missing: [...(expired ? ['2027 年情景已到期，需重新估值。'] : []), r.missing],
    sources: [...r.sources, { id: 'quote', title: '腾讯延迟行情', url: q.source, asOf: q.priceDate }],
    review: { mode: 'company', by: '公司研究', note: `${reviewedAt(r)} 核对三期披露。倍数是研究假设，报价刷新仅更新比较结果` },
  }
}
