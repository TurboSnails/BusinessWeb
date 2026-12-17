// 仅还原能用存档数据和当前研究逐档交叉验证的两类 2026-10-07 模型。
import { existsSync, readFileSync } from 'node:fs'
import { isPausedScenarioChange, scenarioPoint } from '../../src/data/scenarioPrice.ts'

const publicDir = new URL('../../public/', import.meta.url)
const horizon = '2027-12-31'
const asOf = '2026-10-07'
const keys = ['low', 'base', 'high']
const triple = values => Object.fromEntries(keys.map((key, i) => [key, values[i]]))
const valid = a => Array.isArray(a) && a.length === 3 && a.every(x => Number.isFinite(x) && x > 0)
const eq = (a, b) => Math.abs(a - b) < 1e-9
const cache = new Map()
export function clearCnHorizonAuditCache() { cache.clear() }

function archivedRow(path, code) {
  if (!cache.has(path)) {
    const url = new URL(path, publicDir)
    if (!existsSync(url)) return
    const doc = JSON.parse(readFileSync(url, 'utf8'))
    const index = new Map()
    for (const row of doc.companies ?? doc) index.set(row.code, index.has(row.code) ? null : row)
    cache.set(path, index)
  }
  return cache.get(path).get(code)
}

function reconstruct(row, cases, core) {
  const { model: m, facts } = row
  const multiples = core ? m.mult : m.pe
  const shares = core ? facts?.capYi / facts?.price : m.approxSharesYi
  if (!valid(multiples) || !valid(m.price) || !Number.isFinite(shares) || shares <= 0) return
  if (!cases.every((s, i) => Number(s.multiple?.match(/^([\d.]+)\s*×\s*PE/)?.[1]) === multiples[i])) return

  let eps, basis, formula, inputs
  if (core) {
    const start = facts.coreTTM / 1e8 / shares
    if (!valid(m.eps) || !eq(start, m.eps0)) return
    const growth = cases.map(s => Number(s.assumption?.match(/2027E\s*盈利假设\s*([+-]?\d+)%/)?.[1]))
    eps = growth.map(g => start * Math.max(0.15, 1 + g / 100))
    if (!eps.every((v, i) => eq(v, m.eps[i]))) return
    formula = '扣非滚动每股收益 × max(0.15, 1 + 2027 年增长假设) × 市盈率'
    basis = '原稿按市值和当时股价估算股本，扣非滚动每股收益为 ' + start.toFixed(3) + ' 元，三档增长假设为 ' + growth.join('% / ') + '%'
    inputs = { coreTTM: facts.coreTTM, capYi: facts.capYi, auditPrice: facts.price, koufeiEps0: start, growthPercent: triple(growth) }
  } else {
    if (m.horizon !== horizon || !valid(m.profitYi)) return
    if (!cases.every((s, i) => {
      const match = s.assumption?.match(/2027\s*正常化归母利润\s*([\d.]+)\s*亿元.*?÷参考股数\s*([\d.]+)\s*亿股/)
      return match && Number(match[1]) === m.profitYi[i] && Math.abs(Number(match[2]) - shares) <= 0.00005001
    })) return
    eps = m.profitYi.map(p => p / shares)
    formula = '2027 年正常化归母利润（亿元）÷ 参考股本（亿股）× 市盈率'
    basis = '原稿假设三档正常化归母利润为 ' + m.profitYi.join(' / ') + ' 亿元'
    inputs = { profitYi: triple(m.profitYi) }
  }
  const raw = eps.map((v, i) => v * multiples[i])
  const prices = raw.map(v => Number(v.toFixed(2)))
  if (!valid(prices) || !raw.every((v, i) => eq(v, m.price[i]) && prices[i] === scenarioPoint(cases[i].price))) return
  return {
    prices, formula, basis, multiples, eps,
    inputs: { ...inputs, approxSharesYi: shares, researchHorizon: horizon, eps2027: eps,
      researchMultiples: triple(multiples), researchPricesUnrounded: triple(raw) },
  }
}

export function restoreCnHorizon(r, c) {
  if (r?.market !== 'cn' || c?.market !== 'cn' || r.code !== c.code || r.currency !== 'CNY'
    || r.value?.kind !== 'undated' || r.value.primaryMethod !== 'PE' || r.status !== 'conditional'
    || !(r.asOf >= asOf && r.asOf < horizon) || !c.duration?.includes(horizon)
    || /已撤回|暂停使用|不恢复原模型/.test(c.ratioNote)) return r
  const method = r.methods.find(m => m.name === 'PE' && m.applicable)
  const cases = ['悲观', '基准', '乐观'].map(name => c.scenarios?.find(s => s.name === name))
  if (!valid(method?.values) || c.scenarios?.length !== 3 || !cases.every(s => s?.price?.currency === 'CNY'
    && scenarioPoint(s.price) > 0 && !isPausedScenarioChange(s.change))) return r

  const match = c.researchReport?.match(/^research\/(cn-(?:sectors|four-sectors|chem-goldman|itucd)-2026-10-07)\/(\d{6})\.md$/)
  if (!match || match[2] !== r.code) return r
  const report = new URL(c.researchReport, publicDir)
  if (!existsSync(report)) return r
  const text = readFileSync(report, 'utf8')
  const core = match[1].startsWith('cn-itucd-')
  if (!text.includes(horizon) || !text.split('\n')[0].includes(c.code) || (core && !/估值（至\s*2027\s*年底/.test(text))) return r
  const audit = 'research/' + match[1] + '/audit.json'
  const row = archivedRow(audit, r.code)
  const model = row?.model && reconstruct(row, cases, core)
  if (!model) return r

  const { prices, formula, basis, multiples, eps, inputs } = model
  const vendorSensitivity = { ...method.inputs, kind: 'undated', values: method.values, formula: method.formula }
  const quoted = method.inputs.quotedShares / 1e8
  const ratio = method.inputs.epsForward / eps[1]
  const warnings = []
  const holds = []
  // 单一上市地股数可能小于 A+H 合计数。差异是核对线索，不能用报价股数直接替换总股本。
  if (quoted > 0 && (quoted > inputs.approxSharesYi * 1.03 || quoted < inputs.approxSharesYi * 0.9)) {
    const msg = '快照股数 ' + quoted.toFixed(4) + ' 亿股，原稿参考股本 ' + inputs.approxSharesYi.toFixed(4) + ' 亿股，需核对转增、增发及跨市场总股本'
    if (quoted > inputs.approxSharesYi * 1.03) holds.push(msg)
    else warnings.push(msg)
  }
  if (ratio > 3 || ratio < 1 / 3) holds.push('供应商前瞻盈利与原稿基准每股收益相差超过三倍，需复核盈利期间和口径')
  if (core && (inputs.koufeiEps0 < 0.1 || Math.abs(row.facts.coreYoy) > 300 || row.flags?.some(f => f.includes('符号翻转')))) {
    holds.push('扣非盈利基数过薄或变动剧烈，需核实滚动盈利能否作为增长起点')
  }
  if (row.flags?.length) warnings.push('原稿提示' + row.flags.join('、'))
  const reason = '按原研究的盈利和市盈率逐档复算，目标日为 ' + horizon + '，未折现。'
  const comparison = r.price?.value > 0 ? {
    label: horizon + ' 未折现情景相对报价的差额比例', priceValue: r.price.value, priceDate: r.price.date,
    ...triple(prices.map(v => Number((v / r.price.value - 1).toFixed(4)))),
  } : null
  return {
    ...r, value: { ...triple(prices), kind: 'future', date: horizon, primaryMethod: 'PE' }, comparison,
    methods: r.methods.map(m => m !== method ? m : {
      ...m, values: prices, formula, reason, inputs: { ...inputs, vendorSensitivity, retiredResearchAnchor: true, horizonChecks: holds },
      sourceIds: ['research-report', 'research-audit', 'yahoo-batch'],
    }),
    pricing: reason + '三档分别为 ' + prices.join(' / ') + ' 元。原稿写于 ' + asOf + '，仅作条件情景参考。',
    expectations: basis + '。参考股本为 ' + inputs.approxSharesYi.toFixed(4) + ' 亿股，基准每股收益约 ' + eps[1].toFixed(3) + ' 元。',
    assumptions: ['三档市盈率为 ' + multiples.join(' / ') + ' 倍，沿用研究假设。',
      '供应商前瞻 EPS 为 ' + method.inputs.epsForward + ' 元，约为原稿基准的 ' + ratio.toFixed(2) + ' 倍。预测财年未明确，旧测算仅留作对照。'],
    missing: [...warnings, ...r.missing.filter(s => !s.includes('期限未定义')), '需用最新财报及摊薄股本复核原稿的盈利和倍数。'],
    risk: r.risk.split('；压力：悲观价')[0].replaceAll('。；', '。'),
    sources: [...r.sources,
      { id: 'research-report', title: '原研究及三档假设', url: c.researchReport, asOf },
      { id: 'research-audit', title: '原始计算底稿（按代码查找）', url: audit, asOf }],
    review: { mode: 'programmatic', by: 'scripts/lib/valuation-cn-horizon.mjs', note: '已核原稿期限和三档算术，未重新认证盈利预测及当前价值。' },
  }
}
