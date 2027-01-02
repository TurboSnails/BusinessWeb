// 外壳规则（见 index.mjs）：前推记录与影子记录（只追加的台账，已写入的读数 / 行 / 规则冻结）。
//
// 外壳只在顶层加字段（inline），载荷里的冻结内容（rows、readings、rankings、days……）一个字节都不动；
// 各生产脚本的 frozenViolations 只比较这些行，与外壳无关。
// 频率与允许滞后对齐策略监控面板的同项检查（src/features/strategy-lab/monitor/shadowChecks.ts、records.ts）：
// 日频读数 3 个交易日（FRESHNESS.dailyQuote），月度读数 45 天（FRESHNESS.monthly），asOf 取那项检查所用的观测日。
// 尚未开始记录（起点之前、还没有第一笔读数）的台账，asOf 取「起点前一天」（起点之前没有要记的，不晚于生成日）：
// 起点过后迟迟没有第一笔读数，巡检会按 expectedLagDays 判过期，与面板「第一笔记录应在 … 前后出现」一致。
// 只有生产脚本自己知道本次有来源失败（行情抓取失败、沿用缓存）时才写 partial，由脚本经 overrides 传入。
import { isCalendarDate } from '../dataset-envelope.mjs'
import { isoDay, maxIsoDate, src } from './common.mjs'

function isMonth(v) {
  if (v == null) return false
  if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new Error('前推记录月份无效')
  return true
}
const dayBefore = d => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)
/** 月末日（YYYY-MM → YYYY-MM-DD） */
const monthEnd = ym => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10)
/** 月度读数（只有年月）按「数据截至上月末」当观测日，与 shadowChecks.ts 的 observedForMonth 相同 */
const observedForMonth = ym => (isMonth(ym) ? dayBefore(`${ym}-01`) : null)
const rowsOf = v => (Array.isArray(v) ? v : [])

/** 尚无读数时的数据日：起点（since，YYYY-MM 或 YYYY-MM-DD）前一天，不晚于生成日 */
export function notStartedAsOf(body) {
  const since = body?.since
  const start = isCalendarDate(since) ? since : typeof since === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(since) ? `${since}-01` : null
  if (since != null && !start) throw new Error('前推记录起点无效')
  const before = start ? dayBefore(start) : null
  const generated = isoDay(body?.generatedAt)
  if (!before) return generated
  return generated && generated < before ? generated : before
}

const YAHOO = 'https://query2.finance.yahoo.com/v8/finance/chart/'
const fetched = body => (typeof body?.generatedAt === 'string' ? body.generatedAt : null)

function ledgerSpec({ frequency, calendar, expectedLagDays, currency = null, units = {}, asOf, source, rename }) {
  return {
    shape: 'inline', schemaVersion: 1, frequency, calendar, expectedLagDays, currency, units, indent: 2,
    ...(rename ? { rename } : {}),
    derive: body => ({ asOf: asOf(body) ?? notStartedAsOf(body), source: source(body), status: 'complete' }),
  }
}

// ---------------------------------------------------------------- 美股影子记录（macro-snapshot 工作流每天写）

// 当月读数是美股日线（面板「当月读数 / 当月预估」按 3 个交易日判滞后）
const usDaily = { frequency: 'daily', calendar: 'us', expectedLagDays: 3 }
// 读数按月（风格雷达、牛市后期预警：数据截至上月末，面板按 45 天判滞后）
const monthly = { frequency: 'monthly', calendar: 'days', expectedLagDays: 45 }

const volTargetSpec = ledgerSpec({
  ...usDaily,
  units: {
    'current.sigma': 'ratio（最近 20 日年化波动）', 'current.sigmaStar': 'ratio（1950 年以来 20 日波动中位数）',
    'current.k': 'ratio（缩放系数）', 'current.equityShare': 'ratio（自设股票上限的比例）',
    'rows[].sigma': 'ratio', 'rows[].sigmaStar': 'ratio', 'rows[].k': 'ratio', 'rows[].equityShare': 'ratio',
  },
  asOf: b => maxIsoDate([b?.current?.date, ...rowsOf(b?.rows).map(r => r?.lastDay)]),
  source: () => [src('spx-daily', 'data-raw/macro-posture-daily/spx-daily.json'), src('macro-posture', 'data/macro-posture.json')],
})

const periodEnd = r => (Array.isArray(r?.period) ? r.period[1] : null)
const etfPeriodAsOf = b => isoDay(b?.latestCommonClose) ?? maxIsoDate([periodEnd(b?.current), ...rowsOf(b?.rows).map(periodEnd)])

const defensiveTiltSpec = ledgerSpec({
  ...usDaily,
  units: { 'current.etf.*': 'ratio（当月收益，小数）', 'current.S1': 'ratio', 'current.S2': 'ratio', 'current.S2b': 'ratio', 'rows[]': '收益均为小数（ratio）' },
  asOf: etfPeriodAsOf,
  source: () => [src('yahoo-chart', YAHOO), src('etf-daily-cache', 'data-raw/defensive-tilt-shadow/etf-daily.json'), src('ken-french-49-industry', 'data-raw/market-radar/industry-returns.json')],
})

const sectorRotationSpec = ledgerSpec({
  ...usDaily,
  units: { 'current.ret.*': 'ratio（当月收益，小数）', 'rows[].ret.*': 'ratio（月收益，小数）', 'summary.cumulative.*': 'ratio' },
  asOf: etfPeriodAsOf,
  source: () => [src('yahoo-chart', YAHOO), src('etf-daily-cache', 'data-raw/sector-rotation-shadow/etf-daily.json')],
})

const styleRotationSpec = ledgerSpec({
  ...monthly,
  units: { 'radar.*.mom.*': 'ratio（12 个月复利收益）', 'radar.*.r2.*': 'ratio（权重）', 'rows[].groups.*.ret.*': 'ratio（月收益，小数）', 'summary.*.cumulative.*': 'ratio' },
  asOf: b => maxIsoDate([observedForMonth(b?.radar?.month), ...rowsOf(b?.rows).map(r => (isMonth(r?.month) ? monthEnd(r.month) : null))]),
  source: () => [src('yahoo-chart', YAHOO), src('etf-daily-cache', 'data-raw/style-rotation-shadow/etf-daily.json')],
})

const lateCycleSpec = ledgerSpec({
  ...monthly,
  asOf: b => maxIsoDate([observedForMonth(b?.current?.month), ...rowsOf(b?.rows).map(r => (isMonth(r?.month) ? monthEnd(r.month) : null))]),
  source: () => [
    src('combined-strategy', 'data/combined-strategy.json'), src('market-radar', 'data/market-radar.json'),
    src('macro-posture', 'data/macro-posture.json'), src('spx-daily', 'data-raw/macro-posture-daily/spx-daily.json'),
    src('market-radar-cache', 'data-raw/market-radar/'),
  ],
})

// ---------------------------------------------------------------- 前推台账（各自的工作流写）

// L-086：每月初记上月末读数（面板「月末读数」按 45 天判滞后）
const refillSpec = ledgerSpec({
  ...monthly,
  units: { 'readings[].close': '点（标普 500 收盘）', 'readings[].sma10': '点（十个月均线）', 'months[]': '收益均为小数（ratio）' },
  asOf: b => maxIsoDate(rowsOf(b?.readings).map(r => r?.lastDay)),
  source: b => [src('yahoo-chart', YAHOO, fetched(b)), src('macro-posture', 'data/macro-posture.json')],
})

// L-138：每月初记上月末湍流读数（面板「月末读数」按 45 天判滞后）
const turbMfSpec = ledgerSpec({
  ...monthly,
  units: { 'readings[].d': '马氏距离平方 / 9（金融湍流读数）', 'readings[].threshold': '同上（截至当月全部读数的 80% 分位）', 'months[]': '收益均为小数（ratio）' },
  asOf: b => maxIsoDate(rowsOf(b?.readings).map(r => r?.lastDay)),
  source: b => [src('yahoo-chart', YAHOO, fetched(b)), src('macro-posture', 'data/macro-posture.json')],
})

// L-141：每月初记上月末板块入选（面板「月末读数」按 45 天判滞后）
const l077k2Spec = ledgerSpec({
  ...monthly,
  units: { 'readings[].mom.*': 'ratio（12−1 月动量，小数）', 'months[]': '收益均为小数（ratio）' },
  asOf: b => maxIsoDate(rowsOf(b?.readings).map(r => r?.lastDay)),
  source: b => [src('yahoo-chart', YAHOO, fetched(b)), src('macro-posture', 'data/macro-posture.json')],
})

// L-140：每个 A 股交易日一行（2026-12-07 基点行起；面板「逐日记账」按 3 个交易日判滞后）
const erpRsrsSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3,
  rename: { source: 'sourceStudy' },
  units: {
    'days[][1]': '点（000300 最高）', 'days[][2]': '点（000300 最低）', 'days[][3]': '点（000300 收盘）', 'days[][4]': '点（H00300）',
    'days[][7]': 'RSRS 标准分', 'days[][10]': '倍标准差（股债性价比 z）', 'erp[].erp': '百分点（股债性价比）', 'nav.*': '净值（基点 = 1）',
  },
  asOf: b => maxIsoDate(rowsOf(b?.days).map(r => (Array.isArray(r) ? r[0] : null))),
  source: b => [
    src('csindex', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
    src('erp-forward-l057', 'data/erp-forward/l057.jsonl'),
    src('erp-rsrs-warmup', 'scripts/research/erp-rsrs-forward/warmup.json'),
  ],
})

// L-087：每个 A 股交易日一行跌停读数（面板「逐日读数」按 3 个交易日判滞后）
const limitdownSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3,
  units: {
    'readings[][1]': 'ratio（跌停占比）', 'readings[][2]': '家', 'readings[][3]': '家', 'readings[][5]': '家',
    'closes[][1]': '点（沪深 300 全收益 H00300）', 'params.threshold': 'ratio', 'params.cut': 'ratio', 'params.cost': 'ratio', 'params.cashAnnual': 'ratio',
  },
  asOf: b => maxIsoDate(rowsOf(b?.readings).map(r => (Array.isArray(r) ? r[0] : null))),
  source: b => [
    src('eastmoney-push2-clist', 'https://push2.eastmoney.com/api/qt/clist/get', fetched(b)),
    src('eastmoney-push2ex-dtpool', 'https://push2ex.eastmoney.com/getTopicDTPool', fetched(b)),
    src('eastmoney-push2his-kline', 'https://push2his.eastmoney.com/api/qt/stock/kline/get', fetched(b)),
    src('csindex-H00300', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
    // CLARIFY-4：东财快照取不到的日子改用新浪全市场行情
    ...(b?.readingSources && Object.keys(b.readingSources).length ? [src('sina-hq-node', 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData', fetched(b))] : []),
  ],
})

// 转债收盘和中证转债指数分两处取，指数常晚几小时。账算到哪天就写哪天，免得「数据日」跑到净值末日前面，被当成记录中断
const cbondAsOf = b => rowsOf(b?.daily).at(-1)?.[0]
  ?? maxIsoDate([...rowsOf(b?.prices).map(r => (Array.isArray(r) ? r[0] : null)), ...rowsOf(b?.rankings).map(r => r?.rankDate)])

// L-093：月末名单 + 逐日持有转债收盘（面板「逐日记账」按 3 个交易日判滞后；名单日在逐日收盘开始前充当数据日）
const cbondSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY',
  units: {
    'rankings[].picks[][2]': 'CNY（转债收盘）', 'rankings[].picks[][3]': '%（转股溢价率）', 'rankings[].picks[][4]': '双低值（收盘 + 溢价率 %）',
    'prices[][1].*': 'CNY（转债收盘）', 'index[][1]': '点（中证转债 000832）', 'params.cost': 'ratio', 'params.cashAnnual': 'ratio',
  },
  asOf: cbondAsOf,
  source: b => [
    src('eastmoney-datacenter', 'https://datacenter-web.eastmoney.com/api/data', fetched(b)),
    src('eastmoney-push2his-kline', 'https://push2his.eastmoney.com/api/qt/stock/kline/get', fetched(b)),
    src('csindex-000832', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
  ],
})

// L-139：月末名单 + 逐日持有转债收盘（同 L-093；排序另用个股估值表正股收盘与 Shibor 3M）
const cbondBsdlSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY',
  units: {
    'rankings[].picks[][2]': 'CNY（转债收盘）', 'rankings[].picks[][3]': '%（转股溢价率）', 'rankings[].picks[][4]': '双低值（收盘 + 溢价率 %）',
    'rankings[].picks[][5]': 'CNY（BS 理论价，每 100 元面值）', 'rankings[].picks[][6]': '%（收盘 ÷ 理论价 − 1）', 'rankings[].picks[][7]': '名次（两排名平均）',
    'rankings[].picks[][8]': 'ratio（年化波动率）', 'rankings[].shibor[1]': 'ratio（Shibor 3M）',
    'prices[][1].*': 'CNY（转债收盘）', 'index[][1]': '点（中证转债 000832）', 'params.cost': 'ratio', 'params.cashAnnual': 'ratio',
  },
  asOf: cbondAsOf,
  source: b => [
    src('eastmoney-datacenter', 'https://datacenter-web.eastmoney.com/api/data', fetched(b)),
    src('eastmoney-push2his-kline', 'https://push2his.eastmoney.com/api/qt/stock/kline/get', fetched(b)),
    src('csindex-000832', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
  ],
})

// L-069：每个美股交易日一行（面板「逐日读数」按 3 个交易日判滞后）
const gsrSilverSpec = ledgerSpec({
  ...usDaily,
  units: { 'readings[][1]': '点（VIX）', 'readings[][2]': '倍（金银比）', 'readings[][3]': 'ratio（金银比分位）', 'trades[].slvReturn': 'ratio', 'trades[].spyReturn': 'ratio' },
  asOf: b => maxIsoDate(rowsOf(b?.readings).map(r => (Array.isArray(r) ? r[0] : null))),
  source: b => [src('yahoo-chart', YAHOO, fetched(b))],
})

// L-110：每个 A 股交易日一行（含 2026-11-30 基点行；面板「逐日记账」按 3 个交易日判滞后）
const lvTimingSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3,
  units: {
    'days[][1]': '点（H00300）', 'days[][2]': '点（H20269）', 'days[][4]': '%（股债息差）',
    'days[][10]': 'ratio', 'days[][11]': 'ratio', 'days[][12]': 'ratio', 'days[][13]': 'ratio', 'days[][14]': 'ratio', 'nav.*': '净值（基点 = 1）',
  },
  asOf: b => maxIsoDate(rowsOf(b?.days).map(r => (Array.isArray(r) ? r[0] : null))),
  source: b => [
    src('csindex', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
    src('equity-bond-spread', 'data/equity-bond-spread.json'),
  ],
})

// L-117：每月末冻结 A 股 / 港股四张票（面板「月末读数」按 45 天判滞后）
const threeMarketSpec = ledgerSpec({
  frequency: 'monthly', calendar: 'cn', expectedLagDays: 45,
  units: {
    'rows[].markets.*.share': 'ratio（有利票数 ÷ 4）',
    'rows[].markets.*.favorable': '张',
    'rows[].markets.*.inputs.pe.value': '倍（PE）',
    'rows[].markets.*.inputs.price.value': '点',
    'rows[].markets.*.inputs.rate.value': '%（短端利率）',
  },
  asOf: b => maxIsoDate([
    ...rowsOf(b?.rows).map(r => (isMonth(r?.month) ? monthEnd(r.month) : null)),
    observedForMonth(b?.current?.month),
  ]),
  source: b => [
    src('legulegu-index-basic-pe', 'https://legulegu.com/api/stockdata/index-basic-pe', fetched(b)),
    src('eniu-hsi-pe', 'https://eniu.com/chart/peindex/hkhsi/t/all', fetched(b)),
    src('hkma-hibor-daily', 'https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity', fetched(b)),
    src('index-history', 'data/index-history.json'),
    src('cn-market-data', 'data/cn-market-data.json'),
    src('macro-posture', 'data/macro-posture.json'),
  ],
})

// L-125：每月末冻结 A 股 / 港股牛熊周期面板多维投票（冻结副本计算；面板「月末读数」按 45 天判滞后）
const ahRadarSpec = ledgerSpec({
  frequency: 'monthly', calendar: 'cn', expectedLagDays: 45,
  units: {
    'rows[].valid': '维（有效维数）', 'rows[].risk': '票', 'rows[].positive': '票', 'rows[].bottom': '票',
    'rows[].outcomeFrom': '日期（主指标窗口起点：冻结后第一个本地交易日收盘）',
  },
  asOf: b => maxIsoDate(rowsOf(b?.rows).map(r => (isMonth(r?.month) ? monthEnd(r.month) : null))),
  source: () => [
    src('market-cycle', 'data/market-cycle.json'), src('market-cycle-auto', 'data/market-cycle-auto.json'),
    src('market-cycle-breadth', 'data/market-cycle-breadth.json'), src('macro-cn', 'data/macro-cn.json'), src('macro-us', 'data/macro-us.json'),
  ],
})

// ---------------------------------------------------------------- 前推月度小结

const DIGEST_SOURCE = [src('strategy-monitor-records', 'src/features/strategy-lab/monitor/records.ts')]

// 每月一份存档：写成后不再改（当月重跑除外），按冻结快照处理（巡检不判过期）；整个系列是否按月更新看 index.json
const digestMonthSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'static', calendar: 'days', expectedLagDays: 0, currency: null, units: {}, indent: 2,
  derive: body => ({ asOf: isoDay(body?.asOf), source: DIGEST_SOURCE, status: 'complete' }),
}

const beijingDay = iso => (typeof iso === 'string' && !Number.isNaN(Date.parse(iso)) ? new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10) : null)

// 操作指南 CONTRACT §3 的载荷含 calendar 对象，用 wrapped 保留该字段和站内巡检所需的 cn 日历。
const cbondGuideAlertsSpec = {
  shape: 'wrapped', schemaVersion: 1, frequency: 'intraday', calendar: 'cn', expectedLagDays: 2, currency: 'CNY', indent: 2,
  units: { 'bonds.*.redeemPrice': 'CNY（每张）' },
  derive: body => ({
    asOf: beijingDay(body?.checkedAt),
    source: body?.source,
    status: rowsOf(body?.coverage?.failed).length || Object.values(body?.bonds ?? {}).some(bond => bond?.status === 'unknown')
      ? 'partial' : 'complete',
  }),
}

const cbondGuideMarketSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 2, currency: 'CNY', indent: 0,
  units: { 'latest.medPrice': 'CNY（每张）', 'latest.medPremium': '%', 'latest.medDoubleLow': '双低值', 'latest.pctPrice': '%', 'latest.pctPremium': '%', 'latest.pctDoubleLow': '%' },
  // 生产脚本（cbond-guide-market.mjs）以 overrides 传入来源；这里给出同样的规则来源，供 migrate-dataset-envelope --check 等不带 overrides 的调用
  derive: body => ({
    asOf: body.asOf,
    source: [src('cbond-double-low-snapshot', 'docs/research/cbond-double-low-2026-11-30/inputs.json.gz'), src('eastmoney-datacenter', 'https://data.eastmoney.com/kzz/', body.generatedAt ?? null)],
    status: 'complete',
  }),
}

// 索引：最新一份小结的生成日（北京时间，与小结里的 asOf 同一口径）；每月初生成，45 天没有新一期算过期
const digestIndexSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'monthly', calendar: 'days', expectedLagDays: 45, currency: null, units: {}, indent: 2,
  derive(body) {
    const months = rowsOf(body?.months)
    const latest = months.find(m => m?.month === body?.latest) ?? months[0]
    const generatedAt = typeof latest?.generatedAt === 'string' && /T.*(Z|[+-]\d{2}:\d{2})$/.test(latest.generatedAt) ? latest.generatedAt : null
    return {
      asOf: beijingDay(latest?.generatedAt),
      source: DIGEST_SOURCE,
      status: 'complete',
      // 索引本身没有生成时间字段：沿用最新一份小结的生成时间（内容只在新一期写入时变）
      ...(generatedAt ? { generatedAt } : {}),
    }
  },
}

export const exact = {
  'vol-target-shadow.json': volTargetSpec,
  'defensive-tilt-shadow.json': defensiveTiltSpec,
  'sector-rotation-shadow.json': sectorRotationSpec,
  'style-rotation-shadow.json': styleRotationSpec,
  'late-cycle-shadow.json': lateCycleSpec,
  'refill-shadow/l086.json': refillSpec,
  'turbulence-mf-forward/l138.json': turbMfSpec,
  'l077k2-forward/l141.json': l077k2Spec,
  'erp-rsrs-forward/l140.json': erpRsrsSpec,
  'limitdown-forward/l087.json': limitdownSpec,
  'cbond-forward/l093.json': cbondSpec,
  'cbond-guide/alerts.json': cbondGuideAlertsSpec,
  'cbond-guide/market.json': cbondGuideMarketSpec,
  'cbond-bsdl-forward/l139.json': cbondBsdlSpec,
  'gsr-silver-forward/l069.json': gsrSilverSpec,
  'lv-timing-forward/l110.json': lvTimingSpec,
  'three-market-votes.json': threeMarketSpec,
  'ah-radar-forward/l125.json': ahRadarSpec,
  'forward-digest/index.json': digestIndexSpec,
}

export const patterns = [
  [/^forward-digest\/\d{4}-\d{2}\.json$/, digestMonthSpec],
]

/** 测试用：内部小工具 */
export const _internal = { observedForMonth, monthEnd, beijingDay }
