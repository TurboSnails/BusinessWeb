// 供每日估值构建使用。只替换仍使用该研究的公司，报价变化不改变盈利预测。
import type { Company } from '../companies'
import type { CompanyValuation } from '../../features/company-valuation/model'
import { horizon, priceStudy, reportPath, type Study } from './model.ts'

export function studyValuation(c: Company, study: Study, asOf: string): CompanyValuation | undefined {
  const quote = c.marketRefresh
  if (asOf < '2026-12-16' || asOf >= horizon || !quote || quote.priceDate > asOf ||
      c.researchReport !== (study.report ?? reportPath) + '#' + study.key.replace(':', '-') || study.key !== c.market + ':' + c.code) return
  const { key, model, sources } = study
  const { values, currency, fx, fxNote, unit } = priceStudy(study)
  if (quote.currency !== currency) throw new Error(`${key} 报价币种不一致`)
  const [low, base, high] = values
  const evidence = sources.map((s, i) => ({ id: 'filing-' + (i + 1), title: s.title, url: s.url, asOf: s.asOf }))
  const basis = model.cases[1]
  const implied = quote.price / fx / basis.multiple
  // 在同一报价下换一组市盈率做反推。亏损企业固定假设收入，求出需要的净利率。
  let hurdle = ''
  if (study.evidenceReview) {
    const earnings = [20, 30].map(pe => quote.price / fx / pe)
    const requirement = model.method === 'PS'
      ? `按基准每股收入计算，所需净利率分别为 ${earnings.map(eps => (eps / basis.driver * 100).toFixed(1) + '%').join('、')}`
      : `所需每股盈利分别为 ${earnings.map(eps => eps.toFixed(2)).join('、')} ${model.currency}`
    hurdle = ` 若改用 20 倍和 30 倍市盈率检验同一报价，${requirement}。两档倍数只用于压力测试，均假设届时已盈利。`
  }
  const alternatives = {
    PE: '尚无稳定的正常化盈利，市盈率不能说明经营价值。',
    PEG: '缺少可持续且口径一致的多年每股盈利增速，不用单年增速外推。',
    PB: '未单独建立净资产回报与资本成本模型，不从账面价值推导目标价。',
  }
  const excluded = Object.entries(alternatives).filter(([name]) => name !== model.method)
  return {
    key, market: c.market, code: c.code, name: c.name, asOf, currency, status: 'conditional',
    price: { value: quote.price, currency, date: quote.priceDate, source: 'quote' }, priceRef: quote.priceRef,
    value: { low, base, high, kind: 'future', date: horizon, primaryMethod: model.method },
    methods: [{
      name: model.method, applicable: true, reason: model.rationale,
      formula: `${unit} × ${model.words ? '倍数' : model.method} × 汇率。${fxNote}`,
      inputs: {
        fiscalYear: ['us:OKTA', 'us:MRVL', 'us:NVDA', 'us:MDT', 'us:CRM', 'us:ADSK', 'us:WDAY', 'us:ORCL', 'us:WMT', 'adr:INFY', 'adr:TAL'].includes(key) ? 'FY2028' : 'FY2027',
        currency: model.currency, fx, perShare: model.cases.map(r => r.driver), multiples: model.cases.map(r => r.multiple),
      },
      sourceIds: evidence.map(s => s.id), values,
    }, ...excluded.map(([name, reason]) => ({ name, applicable: false, reason, formula: '', inputs: {}, values: null, sourceIds: [] }))],
    quality: study.bullBear.verdict, pricing: model.bridge,
    expectations: `若期末股价与报价相同，按基准 ${basis.multiple} 倍${model.words ? '' : ' ' + model.method} 反推，${unit}需达到 ${implied.toFixed(3)} ${model.currency}。基准假设为 ${basis.driver}，均非市场一致预期。${hurdle}`,
    risk: study.risk.join(' '), assumptions: [model.unit, fxNote, ...model.cases.map(s => s.assumption)],
    missing: [...(study.evidenceReview ? [study.evidenceReview.up] : []), '未做独立现金流折现，缺少可比的多年一致盈利预测。'],
    sources: [...evidence, { id: 'quote', title: '腾讯延迟行情，供应商最后报价', url: quote.source, asOf: quote.priceDate }],
    review: { mode: 'company', by: '公司研究', note: (study.reviewedAt ? `${study.reviewedAt} 按最新已披露财报复核建模。` : '2026-12-17 按公司披露逐家建模，材料截至 12 月 16 日。') + '后续报价刷新仅重算价差，不重新核准模型。' },
  }
}
