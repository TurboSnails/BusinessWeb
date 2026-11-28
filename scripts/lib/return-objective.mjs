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

export function serialize(obj) {
  return `${JSON.stringify(obj, null, 2)}\n`
}
