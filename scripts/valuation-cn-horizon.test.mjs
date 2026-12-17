import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { clearCnHorizonAuditCache, restoreCnHorizon } from './lib/valuation-cn-horizon.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ASOF = '2026-12-16'
const HORIZON = '2027-12-31'

const publicFile = rel => join(ROOT, 'public', rel)

function peMethod({ epsForward, multiples, values, researchScenarioEPS = null }) {
  return {
    name: 'PE',
    applicable: true,
    reason: '盈利为正，PE 适用；倍数沿用原研究情景',
    formula: '前瞻 EPS（供应商一致预期）× 研究情景 PE（悲观/基准/乐观）',
    inputs: {
      epsTrailingTwelveMonths: 0.8,
      epsForward,
      researchMultiples: multiples,
      researchScenarioEPS,
      priceUsed: 20,
    },
    values,
    sourceIds: ['yahoo-batch', 'research-cn'],
  }
}

function stubMethods(pe) {
  return [
    pe,
    { name: 'PEG', applicable: false, reason: '缺增速', formula: '', inputs: {}, values: null, sourceIds: [] },
    { name: 'PB', applicable: false, reason: '不以PB定价', formula: '', inputs: {}, values: null, sourceIds: [] },
  ]
}

function baseRecord({ code, name, pe, value }) {
  return {
    key: `cn:${code}`,
    market: 'cn',
    code,
    name,
    sector: '可选消费',
    currency: 'CNY',
    asOf: ASOF,
    price: { value: 20, date: ASOF, currency: 'CNY', source: 'snap-cn' },
    priceRef: { key: `cn:${code}`, closeDate: ASOF },
    status: 'conditional',
    value,
    comparison: {
      label: '期限未定义条件敏感性',
      priceValue: 20,
      priceDate: ASOF,
      low: 0,
      base: 0,
      high: 0,
    },
    methods: stubMethods(pe),
    quality: '夹具',
    pricing: 'undated 夹具',
    expectations: '供应商前瞻夹具',
    risk: '夹具风险',
    assumptions: ['PE 倍数取原研究情景（夹具）', '分母为 Yahoo 前瞻 EPS（未绑定财年）'],
    missing: ['一手财报未逐家重读', 'PE 为期限未定义敏感性：前瞻 EPS 未绑定财年'],
    sources: [
      { id: 'yahoo-batch', title: 'Yahoo', url: 'research/data-refresh-2026-12-16/yahoo-quote-batch.json', asOf: ASOF },
      { id: 'research-cn', title: '研究', url: 'research/comprehensive-valuation-2026-10-22/universe-cn.json', asOf: '2026-10-07' },
      { id: 'snap-cn', title: '快照', url: 'src/data/companyMarketSnapshot.json', asOf: ASOF },
    ],
    review: { mode: 'programmatic', by: 'fixture', note: '夹具' },
  }
}

function scenario(name, assumption, multiple, priceValue) {
  return {
    name,
    assumption,
    multiple,
    price: { status: 'ok', value: priceValue, currency: 'CNY', note: '估值初稿' },
  }
}

/** horizon 明文样本：对齐 public/research/cn-sectors-2026-10-07/{603596.md,audit.json} */
function fixture603596() {
  const code = '603596'
  const report = `research/cn-sectors-2026-10-07/${code}.md`
  assert.ok(existsSync(publicFile(report)), report)
  assert.ok(existsSync(publicFile('research/cn-sectors-2026-10-07/audit.json')))
  const company = {
    code,
    name: '伯特利',
    market: 'cn',
    currency: 'CNY',
    researchReport: report,
    duration: '研究期限至2027-12-31；增长持续性取决于公司专属产品收入、单位利润和现金回报，不把本期同比增速外推至2027年底。',
    calendar: ['2027-12-31研究终点：比较正常化利润及可分配现金与本轮假设；不保证实现。'],
    ratioNote: '',
    scenarios: [
      scenario('悲观', '2027 正常化归母利润 12 亿元（研究假设）÷参考股数 8.9765 亿股×15倍PE；不是公司指引', '15× PE（研究假设，未校准历史分位）', 20.05),
      scenario('基准', '2027 正常化归母利润 15 亿元（研究假设）÷参考股数 8.9765 亿股×20倍PE；不是公司指引', '20× PE（研究假设，未校准历史分位）', 33.42),
      scenario('乐观', '2027 正常化归母利润 19 亿元（研究假设）÷参考股数 8.9765 亿股×25倍PE；不是公司指引', '25× PE（研究假设，未校准历史分位）', 52.92),
    ],
  }
  const pe = peMethod({
    epsForward: 1.50217,
    multiples: { low: 15, base: 20, high: 25 },
    values: [22.53, 30.04, 37.55],
    researchScenarioEPS: { low: 1.34, base: 1.67, high: 2.12 },
  })
  const record = baseRecord({
    code,
    name: '伯特利',
    pe,
    value: { low: 22.53, base: 30.04, high: 37.55, kind: 'undated', date: null, primaryMethod: 'PE' },
  })
  return { record, company }
}

/** itucd 样本：对齐 public/research/cn-itucd-2026-10-07/{000021.md,audit.json} */
function fixture000021() {
  const code = '000021'
  const report = `research/cn-itucd-2026-10-07/${code}.md`
  assert.ok(existsSync(publicFile(report)), report)
  assert.ok(existsSync(publicFile('research/cn-itucd-2026-10-07/audit.json')))
  const company = {
    code,
    name: '深科技',
    market: 'cn',
    currency: 'CNY',
    researchReport: report,
    duration: '研究期限至 2027-12-31；增长持续性取决于业务收入、利润率与现金回报，不把本期同比增速外推至 2027 年底。',
    calendar: ['2027-12-31 研究终点：比较正常化利润与本轮假设；不保证实现。'],
    ratioNote: '',
    scenarios: [
      scenario('悲观', '扣非 TTM 每股 0.729 元（11.55 亿元 ÷ 15.85 亿股），2027E 盈利假设 -15%（研究假设，非公司指引）→ EPS 0.619 元', '10× PE（电子制造 / ODM类假设，未校准历史分位）', 6.19),
      scenario('基准', '扣非 TTM 每股 0.729 元（11.55 亿元 ÷ 15.85 亿股），2027E 盈利假设 +15%（研究假设，非公司指引）→ EPS 0.838 元', '14× PE（电子制造 / ODM类假设，未校准历史分位）', 11.73),
      scenario('乐观', '扣非 TTM 每股 0.729 元（11.55 亿元 ÷ 15.85 亿股），2027E 盈利假设 +35%（研究假设，非公司指引）→ EPS 0.984 元', '19× PE（电子制造 / ODM类假设，未校准历史分位）', 18.69),
    ],
  }
  const pe = peMethod({
    epsForward: 0.7,
    multiples: { low: 10, base: 14, high: 19 },
    values: [7, 9.8, 13.3],
  })
  const record = baseRecord({
    code,
    name: '深科技',
    pe,
    value: { low: 7, base: 9.8, high: 13.3, kind: 'undated', date: null, primaryMethod: 'PE' },
  })
  return { record, company }
}

test('market 非 cn：record 或 company 非 cn 均返回原引用', () => {
  clearCnHorizonAuditCache()
  const { record, company } = fixture603596()
  const hkRecord = { ...record, market: 'hk' }
  assert.equal(restoreCnHorizon(hkRecord, company), hkRecord)
  const hkCompany = { ...company, market: 'hk' }
  assert.equal(restoreCnHorizon(record, hkCompany), record)
})

test('暂停：ratioNote 撤回/暂停时返回原引用', () => {
  clearCnHorizonAuditCache()
  const { record, company } = fixture603596()
  const paused = {
    ...company,
    ratioNote: '旧盈利模型已撤回／暂停使用，本轮不认证赔率，刷新行情不恢复原模型。',
  }
  assert.equal(restoreCnHorizon(record, paused), record)
})

test('过期：asOf >= 2027-12-31 返回原引用', () => {
  clearCnHorizonAuditCache()
  const { record, company } = fixture603596()
  for (const asOf of [HORIZON, '2028-01-01']) {
    const expired = { ...record, asOf }
    assert.equal(restoreCnHorizon(expired, company), expired, asOf)
  }
})

test('研究原价不匹配：三档展示价偏离复算则不还原', () => {
  clearCnHorizonAuditCache()
  const { record, company } = fixture603596()
  const bad = {
    ...company,
    scenarios: company.scenarios.map((s, i) => ({
      ...s,
      price: { ...s.price, value: [1, 2, 3][i] },
    })),
  }
  assert.equal(restoreCnHorizon(record, bad), record)
})

test('成功：603596 horizon 还原数值与未折现，保留供应商敏感性', () => {
  clearCnHorizonAuditCache()
  const { record, company } = fixture603596()
  assert.equal(company.market, 'cn')
  assert.equal(company.currency, 'CNY')
  assert.equal(record.asOf, ASOF)
  assert.ok(company.scenarios.every(s => s.price.status === 'ok'))
  const before = JSON.stringify(record)
  const out = restoreCnHorizon(record, company)
  assert.notEqual(out, record)
  assert.equal(JSON.stringify(record), before)
  assert.equal(out.status, 'conditional')
  assert.equal(out.review.mode, 'programmatic')
  assert.deepEqual(out.value, {
    low: 20.05, base: 33.42, high: 52.92, kind: 'future', date: HORIZON, primaryMethod: 'PE',
  })
  const pe = out.methods.find(m => m.name === 'PE')
  assert.deepEqual(pe.values, [20.05, 33.42, 52.92])
  assert.equal(pe.inputs.researchHorizon, HORIZON)
  assert.deepEqual(pe.inputs.profitYi, { low: 12, base: 15, high: 19 })
  assert.ok(pe.inputs.approxSharesYi > 8)
  assert.equal(pe.inputs.vendorSensitivity.kind, 'undated')
  assert.equal(pe.inputs.vendorSensitivity.epsForward, 1.50217)
  assert.deepEqual(pe.inputs.vendorSensitivity.values, [22.53, 30.04, 37.55])
  assert.equal(pe.inputs.fiscalYear, undefined)
  assert.match(out.pricing, /未折现/)
  assert.ok(out.sources.some(s => s.id === 'research-audit'))
  assert.ok(out.sources.some(s => s.id === 'research-report'))
  for (const m of out.methods.filter(x => x.name !== 'PE')) {
    assert.equal(m.inputs.researchHorizon, undefined)
  }
})

test('成功：000021 itucd 还原数值与增速', () => {
  clearCnHorizonAuditCache()
  const { record, company } = fixture000021()
  assert.equal(company.market, 'cn')
  assert.equal(company.currency, 'CNY')
  assert.equal(record.asOf, ASOF)
  const out = restoreCnHorizon(record, company)
  assert.notEqual(out, record)
  assert.deepEqual(out.value, {
    low: 6.19, base: 11.73, high: 18.69, kind: 'future', date: HORIZON, primaryMethod: 'PE',
  })
  const pe = out.methods.find(m => m.name === 'PE')
  assert.deepEqual(pe.values, [6.19, 11.73, 18.69])
  assert.equal(pe.inputs.researchHorizon, HORIZON)
  assert.ok(pe.inputs.koufeiEps0 > 0)
  assert.ok(pe.inputs.coreTTM > 0)
  assert.deepEqual(pe.inputs.growthPercent, { low: -15, base: 15, high: 35 })
  assert.deepEqual(pe.inputs.vendorSensitivity.values, [7, 9.8, 13.3])
  assert.match(out.pricing, /未折现/)
})
