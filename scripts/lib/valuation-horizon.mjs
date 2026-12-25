// 每次重建在独立专题覆盖后审查主方法。报价的日期、EPS 的所属期和计价终点是三个不同字段。
import { readFileSync } from 'node:fs'
import { isPausedScenarioChange } from '../../src/data/scenarioPrice.ts'
import { restoreCnHorizon } from './valuation-cn-horizon.mjs'

const notes = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('../../src/data/noteOverrides.json', import.meta.url), 'utf8')).items).filter(([, n]) => !n.superseded))
const order = ['low', 'base', 'high']
function checkSensitivity(r, method) {
  const i = method.inputs
  const dividend = method.name === 'Dividend'
  const driver = dividend ? i.dividendRate : i.epsForward
  const factors = dividend ? i.targetYields : i.multiples ?? order.map(k => i.researchMultiples?.[k])
  if (!(driver > 0) || factors?.length !== 3 || !order.every((k, n) => {
    const implied = dividend ? driver * 100 / factors[n] : driver * factors[n]
    return factors[n] > 0 && Number.isFinite(implied) && Math.abs(r.value[k] - implied) <= 0.00500001
      && method.values?.[n] === r.value[k]
  })) throw new Error(`${r.key} 未定期限三档与披露输入不符`)
  return driver
}

function suspend(r, why, horizonHold = false) {
  const reason = why + '。旧参数仅供追溯，需重新核定盈利口径、倍数依据和兑现日。'
  return {
    ...r, status: 'insufficient', value: null, comparison: null,
    pricing: reason, missing: [why, ...r.missing.filter(s => !/相对现价|前瞻 EPS 预测财年|期限未定义敏感性/.test(s))],
    expectations: '旧研究的假设与验证节点只供回看。更新模型后再比较报价。',
    risk: r.risk.split('；压力：悲观价')[0],
    assumptions: ['原模型留档，旧三档与价差均不再参与定价。'],
    methods: r.methods.map(m => m.values
      ? { ...m, applicable: false, values: null, reason, inputs: { ...m.inputs, archivedValues: m.values, retiredResearchAnchor: true, ...(horizonHold ? { horizonHold } : {}) } }
      : m),
    review: { ...r.review, note: reason },
  }
}

export function reviewHorizon(r, company) {
  if (r.value?.kind !== 'undated' || !['PE', 'Dividend'].includes(r.value.primaryMethod)) return r
  if (!company || company.market !== r.market || company.code !== r.code) throw new Error(`底稿身份不符 ${r.key}`)
  const primary = r.methods.find(m => m.name === r.value.primaryMethod)
  const driver = checkSensitivity(r, primary)
  const quote = r.sources.find(s => s.id === 'yahoo-batch')
  if (!quote?.asOf || quote.asOf > r.asOf) throw new Error(`${r.key} 缺少同期报价底稿`)
  const base = company.scenarios?.find(s => s.name === '基准')
  // 保存重建时实际使用的文本，防止行情刷新后读者误认历史导出就是本次输入。
  const sources = r.sources.map(s => s.url.includes('comprehensive-valuation-2026-10-22/')
    ? { ...s, asOf: '2026-10-22', title: '历史导出，仅供对照。本次取值见方法输入与当期研究情景' } : s)
  const dividend = primary.name === 'Dividend'
  const inputs = {
    ...primary.inputs, researchBase: base?.assumption, researchMultiple: base?.multiple,
    quoteAsOf: quote.asOf, forecastPeriod: null, targetDate: null,
  }
  const methods = r.methods.map(m => m === primary ? { ...m, inputs } : m)
  const traced = { ...r, sources, methods }
  if (company.scenarios?.some(s => isPausedScenarioChange(s.change))) {
    return suspend(traced, '原模型已暂停，更新供应商盈利不能重新启用原研究倍数')
  }
  // 有独立笔记三档时，旧研究模型不得重新占据公司页。评级备注或其他市场的笔记不触发。
  const note = notes[r.key]
  if (note?.rating && note.scenarios?.length === 3 && note.currency === r.currency && note.noteDate <= r.asOf) {
    const why = note.noteDate + ' 的《' + note.noteTitle + '》已替换原研究三档。请见公司页专题情景，笔记未单独核定综合估值兑现日'
    return suspend({ ...traced, sources: [...sources, { id: 'note-override', title: note.noteTitle, url: note.note, asOf: note.noteDate }] }, why)
  }
  if (r.market === 'cn') {
    const restored = restoreCnHorizon(traced, company)
    if (restored.value?.kind === 'future') {
      const holds = restored.methods.find(m => m.name === 'PE').inputs.horizonChecks
      return holds.length ? suspend(restored, '原稿期限为 ' + restored.value.date + '，暂缓使用。' + holds.join('。'), true) : restored
    }
  }
  const raw = inputs.rawEpsForward
  const derived = !dividend && !(raw > 0 && Math.abs(raw - driver) < 1e-7)
  const driverText = dividend ? '年化股息' : derived ? '由报价与前瞻市盈率反推的每股收益' : '前瞻每股收益'
  const gap = dividend ? '未标明股息所属期间及是否含特别股息' : '未标明预测财年与财季范围'
  const need = dividend ? '核对分红公告、每股单位、除息期和目标股息率适用日' : '核对同一证券的预测期、每股盈利口径及倍数适用日'
  // 财年标签仅用于解释原稿，绝不映射为供应商的预测期或目标日。
  const label = base?.assumption?.match(/(?:FY\s*)?(?:20)?2[6-9]E?\s*EPS\b/i)?.[0]
  if (label) inputs.researchPeriodLabel = label
  const detail = `${quote.asOf} 快照的${driverText}为 ${driver} ${r.currency}，${gap}。${label ? '原稿写有 ' + label + '，只说明盈利期间。' : ''}原研究的观察期不能确定该组价格的兑现日。`
  const fx = r.market === 'ndx' && /€|EUR/.test(base?.assumption ?? '') ? '原稿使用欧元，须核对美元换算日及汇率。' : ''
  return {
    ...traced,
    expectations: '原研究存档（验证节点可能已过）' + r.expectations,
    pricing: `${detail}仅作未定期限敏感性对照，三档为 ${primary.values.join(' / ')} ${r.currency}，不计算年化回报。`,
    missing: [fx + need + '。', ...r.missing.filter(s => !s.startsWith('前瞻 EPS 预测财年未绑定'))],
    review: { ...r.review, note: '已按快照分母和原研究倍数或股息率复算三档。未核定兑现日，未重新认证财务预测。' },
    ...(derived && {
      methods: methods.map(m => m.name !== 'PE' ? m : { ...m, formula: '报价 ÷ 前瞻市盈率 × 研究倍数', reason: '报价反推的盈利只用于敏感性测算，缺少独立盈利证据。' }),
      assumptions: r.assumptions.filter(s => !/非价格|非现价|原始字段|非由|非用/.test(s)),
    }),
  }
}
