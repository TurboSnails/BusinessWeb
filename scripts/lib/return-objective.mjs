// 按收益目标（美股 × 1.3）页面数据：从 RETURN-OBJECTIVE 2026-11-28 的 results.json 摘出页面要用的数字。
// 只摘录、不重算；不改宏观攻守模型与 macro-posture.json。
import { createHash } from 'node:crypto'

export const RESULTS_PATH = 'docs/research/return-objective-2026-11-28/results.json'
export const OUTPUT_PATH = 'src/data/return-objective.json'

export const TIER_LABELS = {
  offense: '进攻',
  'lean-offense': '偏进攻',
  neutral: '中性',
  'lean-defense': '偏防守',
  defense: '防守',
}

const ROW_LABELS = {
  M13: '按收益目标（美股 × 1.3）',
  v22: '现行宏观攻守 v2.2',
  buyhold: '全程持有标普',
}

const round = (x, digits = 10) => (x == null ? null : Number(x.toFixed(digits)))

function period(p, keys) {
  return Object.fromEntries(keys.map(k => [k, round(p[k])]))
}

/** results.json（原始文本）→ 页面 JSON 对象 */
export function buildReturnObjective(rawText) {
  const results = JSON.parse(rawText)
  const { meta, us } = results
  const gross = us.monthly.gross
  const pick = (mode, scenario, id, key) => us[mode][scenario][id].periods[key]

  for (const id of ['M13', 'v22', 'buyhold']) {
    if (gross[id].liquidated != null) throw new Error(`${id} 在主口径下触发强平，页面口径失效`)
  }

  const order = ['offense', 'lean-offense', 'neutral', 'lean-defense', 'defense']
  const mapping = order.map(tier => ({
    tier,
    label: TIER_LABELS[tier],
    v22: round(meta.mapping.v22[tier]),
    m13: round(meta.mapping.M13[tier]),
  }))

  const rows = ['M13', 'v22', 'buyhold'].map(id => {
    const p = gross[id].periods
    return {
      id,
      label: ROW_LABELS[id],
      full: period(p.full, ['cagr', 'maxDd', 'sharpe', 'avgExposure']),
      early: period(p['1973_1999'], ['cagr', 'maxDd']),
      late: period(p['2000_2026'], ['cagr', 'maxDd']),
    }
  })

  const m13Full = gross.M13.periods.full
  const bhFull = gross.buyhold.periods.full
  const diff = us.monthlyDiffVsBuyhold.M13
  const facts = {
    excessFull: round(m13Full.cagr - bhFull.cagr),
    excessEarly: round(gross.M13.periods['1973_1999'].cagr - gross.buyhold.periods['1973_1999'].cagr),
    excessLate: round(gross.M13.periods['2000_2026'].cagr - gross.buyhold.periods['2000_2026'].cagr),
    tFull: round(diff.full.t),
    leveredShare: round(m13Full.leveredShare),
    financingCostPerYear: round(m13Full.financingCostPerYear),
    spreadHighExcess: round(pick('monthly', 'spread3%', 'M13', 'full').cagr - bhFull.cagr),
    dailyExcess: round(pick('daily', 'gross', 'M13', 'full').cagr - pick('daily', 'gross', 'buyhold', 'full').cagr),
    dailyCostExcess: round(pick('daily', 'cost0.1%', 'M13', 'full').cagr - pick('daily', 'gross', 'buyhold', 'full').cagr),
    crash2020DailyDd: round(pick('daily', 'gross', 'M13', '2020').maxDd),
    crash2020BuyholdDailyDd: round(pick('daily', 'gross', 'buyhold', '2020').maxDd),
  }

  return {
    study: meta.study,
    cn: buildCn(results.cn),
    source: {
      path: RESULTS_PATH,
      sha256: createHash('sha256').update(rawText).digest('hex'),
    },
    macroGeneratedAt: meta.macroGeneratedAt,
    ruleVersion: meta.ruleVersion,
    range: { from: meta.monthly.from, to: meta.monthly.to, months: meta.monthly.months },
    multiplier: 1.3,
    cap: 1.3,
    spreadMain: meta.spreadMain,
    spreadHigh: meta.spreadSensitivity,
    mapping,
    rows,
    facts,
  }
}

/**
 * A 股部分（不加杠杆）：只摘录已有研究在已看过窗口上的数字，按「年化高于沪深 300 且回撤更浅」字面对照。
 * 这些规则都没有采用；页面只作描述，不改原结论。
 */
function buildCn(cn) {
  if (!cn) return null
  const main = cn.L053.rows.filter(r => r.window.startsWith('2014-01-02 至 2023-10-31'))
  const l053 = main.map(r => ({
    id: `L053-${r.rule.slice(0, 2)}`,
    study: 'L-053',
    rule: r.rule.startsWith('C1') ? '红利低波替代宽基（股票部分 100% 换成红利低波）' : '70% 沪深 300 + 30% 红利低波',
    window: '2014-01 至 2023-10',
    ann: round(r.ann / 100),
    maxDd: round(r.maxDd / 100),
    benchAnn: round(r.benchAnn / 100),
    benchMaxDd: round(r.benchMaxDd / 100),
    meets: r.meets,
    verdict: '不通过',
  }))
  const h = cn.L056.summary.H00300
  const l056 = {
    id: 'L056-H00300',
    study: 'L-056',
    rule: '朋友 ETF「择时 + 只认金叉」（沪深 300）',
    window: '2005-07 至 2010-12',
    ann: round(h.ruleAnn / 100),
    maxDd: round(h.ruleDd / 100),
    benchAnn: round(h.holdAnn / 100),
    benchMaxDd: round(h.holdDd / 100),
    meets: !!h.meetsVsOwnHold,
    verdict: '不通过',
  }
  const key = Object.keys(cn.L004.perIndex[0]).find(k => k.startsWith('全期'))
  const p4 = cn.L004.perIndex.find(r => r.code === 'H00300')[key]
  const l004 = {
    id: 'L004-H00300',
    study: 'L-004',
    rule: 'ETF 择时影子规则（沪深 300 择时 + 金叉）',
    window: `2011-01 至 ${cn.L004.end.slice(0, 7)}`,
    ann: round(p4.hs.ann / 100),
    maxDd: round(p4.hs.dd / 100),
    benchAnn: round(p4.hold.ann / 100),
    benchMaxDd: round(p4.hold.dd / 100),
    meets: p4.hs.ann > p4.hold.ann && p4.hs.dd > p4.hold.dd,
    verdict: '部分通过（影子运行）',
  }
  const s15 = cn.L056.summary
  const all4 = cn.L004.summary[key].hs
  return {
    rows: [...l053, l056, l004],
    indexCounts: {
      l056: { n: s15.n, meets: s15.meetsVsOwnHold },
      l004: { n: cn.L004.perIndex.length, meets: all4.meetsVsOwnHold },
    },
  }
}

export function serialize(obj) {
  return `${JSON.stringify(obj, null, 2)}\n`
}
