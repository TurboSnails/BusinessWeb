// 外壳规则（见 index.mjs）：宏观与指数家族。
// macro-{us,cn,hk}、大师 FRED 序列、指数历史、两份股债利差、宏观攻守（含每日档位与两份研究输出）、市场雷达。
//
// 载荷原有的字符串 source（来源说明）统一改名 sourceNote；原来只写日期的 generatedAt 改由生产脚本写带时区的 ISO 时间
// （一次性迁移时取原日期的 UTC 零点，页面显示的日期不变）。
// 数据日 asOf 一律取载荷里的真实观测日期；宏观快照混合日、周、月、季频序列，取所有序列里最新的观测日，
// 允许滞后与 src/features/macro/quality.ts 里日频序列的新鲜度上限一致（美国 7 天，中国、港股 10 天）。
import { isoDay, lastDate, maxIsoDate, src } from './common.mjs'

const FRED = src('fred', 'https://fred.stlouisfed.org')
const YAHOO = src('yahoo-finance', 'https://finance.yahoo.com')
const EASTMONEY = src('eastmoney-datacenter', 'https://datacenter-web.eastmoney.com')
const RENAME_SOURCE = { source: 'sourceNote' }
const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v)
const seriesOf = body => Object.entries(isRecord(body?.series) ? body.series : {}).filter(([, s]) => isRecord(s))

/** 每个序列的单位（空单位不写） */
const seriesUnits = (body, fields) => Object.fromEntries(seriesOf(body).flatMap(([key, s]) =>
  typeof s.unit === 'string' && s.unit ? [...fields, ...(s.recent ? ['recent[][1]'] : [])].map(f => [`series.${key}.${f}`, s.unit]) : []))

// ---------------------------------------------------------------- 宏观快照 macro-{us,cn,hk}

const MACRO_SOURCES = {
  us: [
    FRED, YAHOO,
    src('cboe-put-call', 'https://www.cboe.com/us/options/market_statistics/'),
    src('ofr-hedge-fund-monitor', 'https://www.financialresearch.gov/hedge-fund-monitor/'),
    src('finra-margin', 'https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics'),
  ],
  cn: [EASTMONEY],
  hk: [YAHOO, FRED, EASTMONEY],
}
const MACRO_LAG = { us: 7, cn: 10, hk: 10 }

function macroSpec(market) {
  return {
    shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: MACRO_LAG[market],
    currency: null, indent: 0, rename: RENAME_SOURCE,
    derive(body) {
      const series = seriesOf(body)
      return {
        asOf: maxIsoDate(series.map(([, s]) => s.latest?.date)),
        source: MACRO_SOURCES[market],
        units: seriesUnits(body, ['latest.value', 'history[][1]', 'long[][1]']),
        // 本次读数没拉到、沿用旧值（macro-snapshot.mjs 按 live=false 传入；normalize-market-refresh.py 写 refreshStatus）
        status: series.some(([, s]) => s.refreshStatus === 'fetch-failed-preserved' || s.refreshError) ? 'partial' : 'complete',
      }
    },
  }
}

// ---------------------------------------------------------------- 大师 FRED 序列

/** 与 scripts/macro-masters-fred.mjs 原有排版一致：每个观测点一行 */
const fredSerialize = env => `${JSON.stringify(env, null, 2).replace(/\[\n {10}("\d{4}-\d{2}-\d{2}"),\n {10}([^\n]+)\n {8}\]/g, '[$1, $2]')}\n`

const mastersFredSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 7, currency: null,
  rename: RENAME_SOURCE, serialize: fredSerialize,
  derive(body) {
    const series = seriesOf(body)
    return {
      // SEP 点阵图（dotMedian）history 的日期是预测目标年份，数据日取它的发布日 updated
      asOf: maxIsoDate(series.map(([key, s]) => (key === 'dotMedian' ? isoDay(s.updated) : lastDate(s.history)))),
      source: [FRED],
      units: seriesUnits(body, ['history[][1]']),
      status: series.some(([, s]) => s.refreshError) ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 大师页读数快照（scripts/macro-masters-snapshot.mjs）

/** 每行快照占一行，追加时 diff 只多一行 */
const mastersHistorySerialize = env => {
  const { rows, ...rest } = env
  const head = JSON.stringify(rest, null, 2).replace(/\n}$/, '')
  const body = Array.isArray(rows) && rows.length ? `[\n${rows.map(row => `    ${JSON.stringify(row)}`).join(',\n')}\n  ]` : '[]'
  return `${head},\n  "rows": ${body}\n}\n`
}

const mastersHistorySpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 7, currency: null,
  serialize: mastersHistorySerialize,
  units: { 'rows[][1].*[0]': 'YYYY-MM-DD（该读数的观测日）', 'rows[][1].*[1]': '各读数原单位（见 keys）' },
  derive(body) {
    const rows = Array.isArray(body?.rows) ? body.rows : []
    const state = Object.assign({}, ...rows.map(row => (isRecord(row?.[1]) ? row[1] : {})))
    return {
      // 数据日取快照里最新的观测日（不是运行日）
      asOf: maxIsoDate(Object.values(state).map(obs => (Array.isArray(obs) ? obs[0] : null))),
      source: ['macro-us', 'us-market-data', 'us-market-slices', 'us-equity-bond-spread', 'macro-posture'].map(name => src(`local-${name}`, `data/${name}.json`)),
      status: 'complete',
    }
  },
}

// ---------------------------------------------------------------- 指数历史

const indexHistorySpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 5, currency: null, indent: 0,
  rename: RENAME_SOURCE,
  units: {
    'indexes.*.latest.value': '点', 'indexes.*.monthly[][1]': '点（月收盘，不含分红）',
    'indexes.*.fpe[][1]': '倍（Forward PE，来源见 fpeSource）', 'indexes.*.ref.points[][1]': '倍（PE，口径见 ref.kind / ref.source）',
    'indexes.*.refOwn.points[][1]': '倍（History of Market 自算 FY1/FY2 Forward PE，周度末值）',
    'indexes.*.refTrailing.points[][1]': '倍（History of Market 纳指 100 成分滚动 PE，周度末值）', 'indexes.*.refTrailing.coverage': 'ratio',
    'indexes.*.fpeYearEnd.points[][1]': '倍（History of Market 纳指 100 年末 12 个月远期 PE，日期标在当年 12-31）',
    'indexes.*.members[].mcap': '十亿（上市地币种）', 'indexes.*.members[].fwd': '倍', 'indexes.*.members[].ttm': '倍',
    'indexes.*.agg.fwdCovered': 'ratio', 'maps.*.members[].mcap': '十亿（见 maps.*.currency）',
  },
  derive(body) {
    const indexes = Object.values(isRecord(body?.indexes) ? body.indexes : {})
    return {
      // 各指数最新价的观测日（成分股 PE 汇总日 agg.date 是抓取日，不算）
      asOf: maxIsoDate(indexes.map(ix => ix?.latest?.date)),
      source: [
        YAHOO, src('tencent-index-monthly', 'https://web.ifzq.gtimg.cn'),
        src('history-of-market', 'https://historyofmarket.com'), src('csindex', 'https://www.csindex.com.cn'),
        src('siblis-research', 'https://siblisresearch.com'),
      ],
      // warnings 由 normalize-market-refresh.py 写入；index-snapshot.mjs 按本次取数警告传入
      status: Array.isArray(body?.warnings) && body.warnings.length ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 股债利差

const cnSpreadSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: null, indent: 0,
  rename: RENAME_SOURCE,
  units: {
    'rows[][1]': '百分点（沪深300 盈利收益率减 10 年期国债收益率）', 'rows[][2]': '点（沪深300 收盘）',
    'extra[].rows[][1]': '百分点', 'extra[].rows[][2]': '点（指数收盘）', window: '交易日', k: '倍标准差',
  },
  derive: body => ({
    asOf: lastDate(body?.rows),
    source: [src('legulegu-akshare', 'https://legulegu.com/stockdata/equity-bond-spread')],
    status: 'complete',
  }),
}

const usSpreadSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 0,
  rename: RENAME_SOURCE,
  units: {
    'rows[][1]': '百分点（100 / Forward PE − 10 年期美债收益率）', 'rows[][2]': '点（标普 500 周收盘，不含分红）',
    'rows[][3]': '倍（Forward PE，口径见 rows[][5]）', 'rows[][4]': '%（10 年期美债收益率）', 'rows[][5]': '口径标记（own=HoM forwardOwn）',
    'real[][1]': '%（10 年期 TIPS 实际利率）',
    'latestYield.value': '%', 'latestReal.value': '%', window: '周', k: '倍标准差',
  },
  // 自 2026-08-05 起用可再分发的 forwardOwn；数据日取文件最新观测（PE 行或 FRED）
  derive: body => ({
    asOf: maxIsoDate([lastDate(body?.rows), lastDate(body?.real), body?.latestYield?.date, body?.latestReal?.date]),
    source: [src('history-of-market', 'https://historyofmarket.com'), FRED, YAHOO],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 宏观攻守

const POSTURE_SOURCE = [FRED, src('alfred', 'https://alfred.stlouisfed.org'), YAHOO, src('local-data', 'data/us-market-data.json', null)]

const postureSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 5, currency: null, indent: 0,
  units: {
    'tiers[].equityShare': 'ratio（自设股票上限的比例）', 'current.final.equityShare': 'ratio（自设股票上限的比例）',
    'backtest.variants[].cagr': 'ratio', 'backtest.variants[].vol': 'ratio', 'backtest.variants[].maxDd': 'ratio',
    'backtest.live.rows[].spxReturn': 'ratio', 'backtest.live.rows[].portfolioReturn': 'ratio',
  },
  derive: body => ({
    asOf: isoDay(body?.current?.asOf),
    source: POSTURE_SOURCE,
    status: Array.isArray(body?.failedSources) && body.failedSources.length ? 'partial' : 'complete',
  }),
}

const postureDailySpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 5, currency: null, indent: 0,
  units: { 'rows[][1]': '点（标普 500 日收盘）', 'rows[][2..5]': '档位编码与标记（见 src/features/macro-posture/composite/types.ts）' },
  derive: body => ({
    asOf: maxIsoDate([isoDay(body?.end), lastDate(body?.rows)]),
    source: POSTURE_SOURCE,
    status: 'complete',
  }),
}

// 两份研究输出（候选指标检验、市场综合）：随宏观任务重算，但内容只在数据或规则变化时才变，按不定期处理
const postureCandidatesSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 45, currency: null, indent: 0,
  units: { 'candidates[].baseline.*.cagr': 'ratio', 'candidates[].baseline.*.maxDd': 'ratio', 'candidates[].historyYears': '年' },
  derive: body => ({
    asOf: maxIsoDate((Array.isArray(body?.candidates) ? body.candidates : []).map(c => c?.current?.observedOn)),
    source: POSTURE_SOURCE,
    status: 'complete',
  }),
}

const postureMarketSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 45, currency: null, indent: 0,
  units: { 'stage1.configs[].train.cagr': 'ratio', 'stage2.weights[].w': 'ratio（第五支柱权重）' },
  derive: body => ({
    asOf: maxIsoDate((Array.isArray(body?.stage1?.current?.components) ? body.stage1.current.components : []).map(c => c?.observedOn)),
    source: [...POSTURE_SOURCE, src('ken-french-data-library', 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html'), src('factset-earnings-insight', 'https://insight.factset.com')],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 市场雷达

const RADAR_SOURCE = [FRED, YAHOO, src('cboe', 'https://www.cboe.com'), src('ken-french-data-library', 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html'), src('local-data', 'data/us-market-data.json')]

/** 雷达读数的数据日：各指标里最新的观测日（计分项里最旧的数据日见 TODO 5.6，这里不改） */
export const radarAsOf = body => maxIsoDate((Array.isArray(body?.indicators) ? body.indicators : []).map(i => i?.observedOn))

const radarSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 5, currency: null, indent: 0,
  units: { 'indicators[].history[][1]': '见 indicators[].unit', 'backtest.rows[].*.cagr': 'ratio', 'backtest.rows[].*.maxDd': 'ratio' },
  derive: body => ({ asOf: radarAsOf(body), source: RADAR_SOURCE, status: 'complete' }),
}

// 摘要不带各指标观测日，数据日由 market-radar.mjs 按完整文件传入（重包已迁移文件时沿用上一版外壳的 asOf）
const radarSummarySpec = {
  ...radarSpec, units: {},
  derive: body => ({ asOf: isoDay(body?.asOf), source: [src('market-radar', 'data/market-radar.json')], status: 'complete' }),
}

// ---------------------------------------------------------------- 美银临界压力信号复刻（L-119，只作提示）

// 每个美股交易日收盘后重算（macro-snapshot 工作流），数据日取 MSCI ACWI 主轴最后一天；某个来源没取到时 partial
const stressSignalSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 0,
  units: {
    'latest.share': 'ratio（Δ10 > 0.5 的分项数 ÷ 有读数的分项数）', 'recent[][1]': 'ratio（同 latest.share）', 'recent[][2]': '0 / 1（开启）', 'recent[][3]': '点（MSCI ACWI 收盘）',
    'history[][1]': 'ratio（该周 share 最高值）', 'history[][2]': '点（该周最后一个交易日 MSCI ACWI 收盘）', 'history[][3]': '0 / 1（该周开启过）',
    'ofr.ratio': '倍（OFR 金融压力指数 10 日变化 ÷ 其扩张标准差）', 'latest.acwi': '点（MSCI ACWI 价格指数）',
    'forward[].r21': 'ratio（t+1 收盘买入持有 21 个交易日的 ACWI 收益）', 'forward[].r63': 'ratio（同上，63 个交易日）',
    'evidence.rows[].value': 'eem/hyg 份额变化率（%），ieac/ihyg 相对 IBGX 的总回报差（百分点），de 基点，cash 指数贡献值，swap 百万美元。仅供对照',
    'v3.rows[].close': 'MSCI ACWI 价格指数收盘点位',
    'v3.rows[].extra': 'EEM、HYG、IEAC、IHYG、德国利差、ECB 货币市场贡献、SWPT，1 为急升，0 为未急升，- 为缺失',
    'v3.rows[].tally.share|peak|weights': 'ratio（当日命中比例、十日峰值、下一收盘模拟目标仓位）',
    'v3.events[].r21|r63': 'ratio（次日收盘起 21 或 63 个轴日 ACWI 价格回报）',
    'v3.paths.*.total|maxDD|weight': 'ratio（累计回报、最大回撤、模拟持仓）',
    'v2.latest.share': 'ratio（扩充版 v2，L-124：28 项里 Δ10 > 0.5 的分项数 ÷ 有读数的分项数；只作参考）',
    'v2.history[][1]': 'ratio（扩充版该周 share 最高值）', 'v2.history[][2]': '0 / 1（扩充版该周开启过）',
  },
  derive: body => ({
    asOf: isoDay(body?.latest?.date),
    source: [src('yahoo-chart', 'https://query1.finance.yahoo.com/v8/finance/chart/'), src('fred', 'https://fred.stlouisfed.org/graph/fredgraph.csv'), src('cboe-index-history', 'https://cdn.cboe.com/api/global/us_indices/daily_prices/'), src('ofr-fsi', 'https://www.financialresearch.gov/financial-stress-index/data/fsi.csv'), src('stoxx-vstoxx', 'https://www.stoxx.com/document/Indices/Current/HistoricalData/h_v2tx.txt'), src('bundesbank-bbsis', 'https://api.statistiken.bundesbank.de/rest/download/'), src('ecb-data-portal', 'https://data-api.ecb.europa.eu/service/data/'), src('ici-mmf-weekly', 'https://www.ici.org/weekly-money-market-mutual-fund-assets')],
    status: (Array.isArray(body?.sources) ? body.sources : []).some(s => s?.ok === false) ? 'partial' : 'complete',
  }),
}

/** Polymarket 预测市场情绪（scripts/polymarket-sentiment.mjs）；概率是 0–1 小数 */
const polymarketSentimentSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'intraday', calendar: 'days', expectedLagDays: 2,
  currency: 'USD', indent: 0,
  units: {
    'groups[].events[].markets[].history': '[YYYY-MM-DD, ratio]（Yes 隐含概率，每周最后一个日度观测 + 最新一点）',
    'groups[].events[].price': 'ratio（Yes 隐含概率 0–1；ladder/deadline 事件级为 null）',
    'groups[].events[].change1d|change1w|change1m': 'ratio（概率点变化；仅 binary/exclusive）',
    'groups[].events[].shape': 'binary|exclusive|ladder|deadline',
    'groups[].events[].yesSum': 'ratio（分档 Yes 之和，约 1 多为互斥）',
    'groups[].events[].volume|volume24hr|liquidity': 'USD',
    'movers[].price|change1d': 'ratio',
    'movers[].volume24hr|liquidity': 'USD',
  },
  derive(body) {
    const fetchedAt = typeof body?.fetchedAt === 'string' ? body.fetchedAt : null
    const missing = Array.isArray(body?.missing) ? body.missing.length : 0
    const events = (Array.isArray(body?.groups) ? body.groups : []).flatMap(g => Array.isArray(g?.events) ? g.events : [])
    return {
      asOf: isoDay(fetchedAt),
      source: [src('polymarket-gamma', 'https://gamma-api.polymarket.com', fetchedAt)],
      status: events.length === 0 || missing > 0 ? 'partial' : 'complete',
    }
  },
}

export const exact = {
  'silver-physical.json': {
    shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 3,
    currency: 'USD', indent: 0,
    units: { 'premium.rows[][1,2]': 'USD/oz', 'premium.rows[][3]': 'CNY per USD', 'premium.rows[][4,5]': '%', 'lease.rows[][1]': 'USD/oz', 'lease.rows[][2,3,4]': '%', 'lease.rows[][7]': '自然日' },
    derive(body) {
      const dates = [lastDate(body?.premium?.rows), lastDate(body?.lease?.rows)].filter(Boolean).sort()
      return {
        asOf: dates[0] ?? null,
        source: [
          src('sge-eastmoney', 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=118.AGTD'), YAHOO,
          src('ecb-frankfurter', 'https://api.frankfurter.dev/v1/'), src('nyfed-sofr', 'https://markets.newyorkfed.org/api/rates/secured/sofr/search.json'),
          src('cme-silver-calendar', 'https://www.cmegroup.com/markets/metals/precious/silver/calendar'),
        ],
        status: body?.status === 'partial' || dates.length < 2 ? 'partial' : 'complete',
      }
    },
  },
  'macro-us.json': macroSpec('us'),
  'macro-cn.json': macroSpec('cn'),
  'macro-hk.json': macroSpec('hk'),
  'macro-masters-fred.json': mastersFredSpec,
  'macro-masters-history.json': mastersHistorySpec,
  'index-history.json': indexHistorySpec,
  'equity-bond-spread.json': cnSpreadSpec,
  'us-equity-bond-spread.json': usSpreadSpec,
  'macro-posture.json': postureSpec,
  'macro-posture-daily.json': postureDailySpec,
  'macro-posture-candidates.json': postureCandidatesSpec,
  'macro-posture-market.json': postureMarketSpec,
  'market-radar.json': radarSpec,
  'market-radar-summary.json': radarSummarySpec,
  'stress-signal.json': stressSignalSpec,
  'polymarket-sentiment.json': polymarketSentimentSpec,
}
export const patterns = []
