import type { Company, CompanyScenario, Market } from '../companies'
import type { ScenarioCurrency } from '../scenarioPrice'

type Case = { driver: number; multiple: number; assumption: string; trigger: string }
type Narrative = Required<Pick<Company, 'profile' | 'segments' | 'pros' | 'cons' | 'industry' | 'headline' |
  'certainty' | 'duration' | 'metrics' | 'thesis' | 'growth' | 'moat' | 'aiNote' | 'risk' | 'next' | 'bullBear' | 'pitfalls' | 'calendar'>>

export interface Study extends Narrative {
  key: string
  evidenceReview?: Company['evidenceReview']
  period: string
  /** 默认是 12-17 首次覆盖报告；持仓复核另有报告与复核日 */
  report?: string
  reviewedAt?: string
  rating: '观察' | '回避' | '等待证据' | '高质量观察' | '条件关注（好公司，当前价赔率不足）'
  discipline: Required<Omit<NonNullable<Company['discipline']>, 'zone'>>
  sources: { title: string; url: `https://${string}`; asOf: string; locator: string }[]
  model: {
    method: 'PE' | 'PS' | 'PB'
    currency: ScenarioCurrency
    /** 报表币换交易币的汇率。只有新一批港股复核会写；不写时人民币换港元沿用旧研究的 1.10 */
    fx?: number
    unit: string
    /** 每股驱动值不是盈利、净资产、收入本身时，页面上怎么叫：{ unit: '每股项目分红', multiple: '' }；换叫法不改算法 */
    words?: { unit: string; multiple: string }
    bridge: string
    rationale: string
    cases: [Case, Case, Case]
  }
}

export const reportPath = 'research/coverage-2026-12-17/index.html'
export const horizon = '2027-12-31'
const names = ['悲观', '基准', '乐观']

// 先用报表币计算每股价值，只在这里转换一次。汇率是研究假设，不能用来换算供应商已折算的倍数。
export function priceStudy({ key, model }: Study) {
  const currency = key.startsWith('hk:') ? 'HKD' : key.startsWith('cn:') ? 'CNY' : 'USD'
  const fx = currency === model.currency ? 1 : model.fx ?? (currency === 'HKD' && model.currency === 'CNY' ? 1.10 : null)
  if (!fx) throw new Error(`缺少汇率假设 ${key} ${model.currency}/${currency}`)
  const unit = (model.words ?? MODEL_WORDS[model.method]).unit
  const fxNote = fx === 1 ? `报表和报价均用 ${currency}。`
    : model.fx ? `按 2026-12-24 的汇率，1 ${model.currency === 'USD' ? '美元' : '元人民币'}约合 ${fx.toFixed(2)} ${MONEY_UNIT[currency]}。汇率变动 5%，其余条件不变时情景价同比例变动。`
      : '按研究假设 1 元人民币折合 1.10 港元。汇率变动 5%，其余条件不变时情景价同比例变动。'
  const values = model.cases.map(c => Math.round(c.driver * c.multiple * fx * 100) / 100)
  if (values.length !== 3 || values.some((v, i) => !Number.isFinite(v) || v <= 0 || (i > 0 && v <= values[i - 1]))) {
    throw new Error(`情景价或顺序有误 ${key}`)
  }
  return { currency, values, fx, fxNote, unit } as const
}

/** 三种算法各乘什么；PB 用在盈利忽高忽低、只能看家底的公司 */
const MODEL_WORDS: Record<Study['model']['method'], { unit: string; multiple: string }> = {
  PE: { unit: '每股盈利', multiple: '市盈率' }, PS: { unit: '每股收入', multiple: '市销率' }, PB: { unit: '每股净资产', multiple: '市净率' },
}

/** 币种的中文单位；页面上不写 CNY、USD */
export const MONEY_UNIT: Record<string, string> = { CNY: '元', USD: '美元', HKD: '港元' }
/** 「每股盈利 0.78 元 × 17.5 倍市盈率」 */
export const caseText = (unit: string, c: { driver: number; multiple: number }, model: Pick<Study['model'], 'currency' | 'method' | 'words'>): string =>
  `${unit} ${c.driver} ${MONEY_UNIT[model.currency] ?? model.currency} × ${c.multiple} 倍${(model.words ?? MODEL_WORDS[model.method]).multiple}`

export function applyCoverage(company: Company, study?: Study): Company {
  // 只接管该证券的名单占位行。后续写入的实质研究优先，不覆盖别的市场或人工模型。
  if (!study || study.report || study.key !== `${company.market}:${company.code}` || company.thesis.length !== 1 ||
      company.thesis[0] !== '程序化初筛占位，尚未形成投资论点' || company.scenarios?.length) return company
  const { key, period, sources, model, discipline, metrics, pitfalls, ...body } = study
  const { currency, values, fxNote, unit } = priceStudy(study)
  const scenarios: CompanyScenario[] = model.cases.map((c, i) => ({
    name: names[i], assumption: c.assumption, trigger: c.trigger,
    multiple: caseText(unit, c, model),
    price: { status: 'ok', value: values[i], currency, note: '估值初稿' }, change: '等待同币种报价',
  }))
  const threshold = ((values[1] + 2 * values[0]) / 3).toFixed(2)
  const source = sources[0]
  return {
    ...company, ...body, auto: false, scenarios,
    asOf: `2026-12-17 首次深度研究，材料截至 2026-12-16。${period}`,
    researchReport: `${reportPath}#${key.replace(':', '-')}`,
    thesisSource: { title: source.title, url: source.url },
    metrics: [...metrics, ['预测依据', model.bridge], ['股本及货币', model.unit + '。' + fxNote],
      ['估值方法', model.rationale], ...company.metrics.filter(([k]) => /^(成分|板块)来源$/.test(k))],
    discipline: { ...discipline, zone: `按（基准价 + 2 × 悲观价）÷ 3，未折现的 2∶1 研究门槛约为 ${threshold} ${MONEY_UNIT[currency] ?? currency}。仅在悲观价与基准价之间比较，另须验证经营条件。低于悲观价时应重做压力测试。` },
    pitfalls: [...pitfalls, '情景价对应 2027 年底，未计股息、税费和交易成本。倍数和盈利预测属于研究假设，未分配情景概率。悲观情景仍可能高估实际回收价值。'],
    ratioNote: '等待同币种行情，再用悲观价和基准价计算价差比。',
  }
}

/** 12-17 首次覆盖的原稿。后来又复核过的公司也在内：先套原稿，再套复核，旧结论才能进存档 */
export async function loadCoverage(market: Market): Promise<Map<string, Study>> {
  const rows: Study[] = market === 'hk' ? (await import('./hk.ts')).default
    : market === 'us' ? (await import('./us.ts')).default
    : market === 'cn' ? (await import('./cn.ts')).default : []
  return new Map(rows.map(s => [s.key, s]))
}

/** 每家公司现行的一份：复核过的用复核，没有的用首次覆盖 */
export async function loadStudies(market: Market): Promise<Map<string, Study>> {
  const { reviewedStudies } = await import('./holdings.ts')
  return new Map([...(await loadCoverage(market)).values(), ...reviewedStudies(market)].map(s => [s.key, s]))
}
