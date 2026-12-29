// 已接入统一外壳的 public/data 文件：频率、日历、允许滞后、单位、币种，以及从载荷推算数据日 / 来源 / 完整度的规则。
// 生产脚本写文件时调 envelopeFor(文件名, 载荷, 覆盖项)，一次性迁移（scripts/migrate-dataset-envelope.mjs）用同一套规则。
// expectedLagDays 与巡检 THRESHOLDS 对齐：日频行情 3 个交易日、每日分析 1 个交易日、周频 10 天、周期页日频事实 5 个交易日。
// 单位只如实声明现有口径（3.6 再统一）；百分数写 '%'，小数比例写 'ratio'，金额写币种。
import { basename } from 'node:path'
import { META_KEYS, isDatasetEnvelope, marketIsoDates, maxIsoDate, maxIsoTime, wrapDataset, writeDataset } from './dataset-envelope.mjs'
import { FAMILY_SPECS } from './dataset-specs/index.mjs'
import { CN_TAB_EXACT, CN_TAB_PATTERNS } from './dataset-specs-cn-tabs.mjs'
import { isoDay } from './dataset-specs/common.mjs'

/** 单条记录过期占比超过它就算 partial（与巡检 THRESHOLDS.staleShare 一致） */
export const PARTIAL_SHARE = 0.1

const shareBehind = (dates, asOf) => {
  if (!dates.length || !asOf) return 0
  return dates.filter(d => !d || d < asOf).length / dates.length
}

/**
 * 一个市场的数据日看大多数公司，不看跑在前面的少数几家：
 * 盘中现价不算（整个市场都只有盘中价时才用它）；行情快照里没有、由脚本自取报价的十几家会比快照早一天，占比不超过一成时也不算。
 */
const settledRows = (rows, marketOf, isLive, dateOf) => {
  const settled = new Set(rows.filter(row => !isLive(row)).map(marketOf))
  const kept = rows.filter(row => !isLive(row) || !settled.has(marketOf(row)))
  const byMarket = Map.groupBy(kept, marketOf)
  return [...byMarket.values()].flatMap(group => {
    const dates = group.map(dateOf).filter(Boolean).sort().reverse()
    const main = dates[Math.floor(group.length * PARTIAL_SHARE)] ?? dates.at(-1)
    return group.filter(row => !dateOf(row) || dateOf(row) <= main)
  })
}
const shareBehindByMarket = (rows, marketOf, dateOf) => {
  const dates = marketIsoDates(rows, marketOf, dateOf)
  return Math.max(0, ...Object.keys(dates).map(market => shareBehind(rows.filter(row => {
    const m = marketOf(row)
    return (m === 'adr' || m === 'ndx' ? 'us' : m) === market
  }).map(dateOf), dates[market])))
}

// ---------------------------------------------------------------- 公司库（研究档案 + 行情）

const COMPANY_CURRENCY = { cn: 'CNY', hk: 'HKD', us: 'USD', adr: 'USD' }
const COMPANY_CALENDAR = { cn: 'cn', hk: 'hk', us: 'us', adr: 'us' }
const COMPANY_UNITS = {
  'data[].marketRefresh.price': '报价币种（见 marketRefresh.currency）',
  'data[].marketRefresh.priceDate': 'YYYY-MM-DD（行情日）',
  'data[].marketRefresh.priceRef': '{key, closeDate} → companyMarketSnapshot',
  'data[].marketRefresh.trailingPE|forwardPE': '倍（供应商）；缺失 null',
  'data[].marketRefresh.low52|high52': '报价币种（见 marketRefresh.currency）；缺失 null',
  'data[].metrics': '展示文本（含单位）；机读数字看 marketRefresh / scenarios[].price；手工研究散文不硬拆',
  'data[].scenarios[].price': '结构化情景价 {status: ok|missing|text, value: 每股价（区间为下限）|null, high?: 区间上限, currency: CNY|HKD|USD|null, note?: 括注或缺失原因, fmt?: 复现原写法的格式提示}；展示文本见 src/data/scenarioPrice.ts scenarioPriceText',
}

function companySpec(market) {
  return {
    // v4：marketRefresh 补 priceRef + 供应商倍数/52 周数值（TODO 3.2）；v3 已把 scenarios[].price 结构化
    shape: 'wrapped', schemaVersion: 4, frequency: 'daily', calendar: COMPANY_CALENDAR[market], expectedLagDays: 3,
    // cn / us 体积大（8 MB / 2 MB）沿用紧凑格式，hk / adr 沿用两格缩进
    indent: market === 'cn' || market === 'us' ? 0 : 2,
    currency: COMPANY_CURRENCY[market], units: COMPANY_UNITS,
    derive(rows) {
      const refresh = rows.map(r => r?.marketRefresh).filter(Boolean)
      const asOf = maxIsoDate(refresh.map(q => q.priceDate))
      const bySource = new Map()
      for (const q of refresh) {
        if (!q.source || q.priceDate !== asOf) continue
        const prev = bySource.get(q.source)
        bySource.set(q.source, maxIsoTime([prev, q.checkedAt]))
      }
      const quotes = [...bySource].map(([url, fetchedAt]) => ({ id: basename(url).replace(/\.json$/, ''), url, fetchedAt }))
      return {
        asOf,
        source: [{ id: 'research-archive', url: null, fetchedAt: null }, ...quotes],
        status: shareBehind(rows.map(r => r?.marketRefresh?.priceDate ?? null), asOf) > PARTIAL_SHARE ? 'partial' : 'complete',
      }
    },
  }
}

// ---------------------------------------------------------------- 林奇分类

const lynchSpec = {
  shape: 'wrapped', schemaVersion: 2, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 0,
  units: {
    'data.*.pe': '倍', 'data.*.pb': '倍', 'data.*.peg': '倍',
    'data.*.g': '%（最新 TTM 盈利较一年前）', 'data.*.c': '%（两年年化盈利增速）', 'data.*.rg': '%（营收增速）', 'data.*.dy': '%（股息率）',
    'data.*.peAsOf': 'YYYY-MM-DD（PE 行情日）',
  },
  derive(map) {
    const entries = Object.entries(map ?? {})
    const marketOf = ([key]) => key.split(':')[0]
    const dateOf = ([, value]) => value?.peAsOf ?? null
    const asOfByMarket = marketIsoDates(entries, marketOf, dateOf)
    return {
      asOf: maxIsoDate(Object.values(asOfByMarket)),
      asOfByMarket,
      source: [
        { id: 'lynch-inputs', url: 'scripts/build-lynch-inputs.mjs', fetchedAt: null },
        { id: 'lynch-classification', url: 'scripts/rebuild-lynch-classification.mjs', fetchedAt: null },
        { id: 'market-refresh', url: 'scripts/normalize-market-refresh.py', fetchedAt: null },
      ],
      status: shareBehindByMarket(entries, marketOf, dateOf) > PARTIAL_SHARE ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 开盘啦 · 个股

const KPL_SOURCE = [{ id: 'eastmoney-datacenter', url: 'https://datacenter-web.eastmoney.com/api/data/v1/get', fetchedAt: null }]
const kplStockIndexSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY', indent: 0,
  units: { 'stocks[].pct': '%（当日涨跌幅）' },
  derive(index) {
    return {
      asOf: index?.asOf ?? null,
      source: KPL_SOURCE.map(s => ({ ...s, fetchedAt: index?.generatedAt ?? null })),
      // 龙虎榜晚于收盘发布，未到时本次先发其余列表
      status: index?.lhbPending ? 'partial' : 'complete',
    }
  },
}
const kplStockShardSpec = {
  shape: 'wrapped', schemaVersion: 2, frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY', indent: 0,
  units: {
    'data.*.close': 'CNY（前复权收盘）', 'data.*.pct': '%',
    'data.*.intervals[].change': '%', 'data.*.intervals[].drawdown': '%', 'data.*.intervals[].amplitude': '%',
    'data.*.intervals[].avgTurnover': '%', 'data.*.intervals[].amount': 'CNY',
    'data.*.months[].value': '%', 'data.*.chips.profit': '%', 'data.*.chips.buckets[].weight': 'ratio',
    'data.*.valuation.pe': '倍（PE_TTM）', 'data.*.valuation.pb': '倍（PB_MRQ）',
  },
  derive(map) {
    const entries = Object.values(map ?? {})
    const asOf = maxIsoDate(entries.map(d => d?.asOf))
    return {
      asOf,
      source: KPL_SOURCE.map(s => ({ ...s, fetchedAt: null })),
      status: entries.some(d => d?.stale) ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 公司搜索索引

const companyIndexSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, units: {},
  // 每家公司一行，方便看 diff
  serialize: env => {
    const { items = [], ...head } = env
    return `${JSON.stringify(head).slice(0, -1)},"items":[\n${items.map(i => JSON.stringify(i)).join(',\n')}\n]}\n`
  },
  // 索引只有名称与分类，全局与各市场数据日取所依据的公司库行情日（生成时由 build-company-index.mjs 传入）
  derive: () => ({
    asOf: null,
    source: ['cn', 'hk', 'us', 'adr'].map(m => ({ id: `company-archive-${m}`, url: `data/${m}.json`, fetchedAt: null })),
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 研究登记检索

const researchRegistrySpec = shape => ({
  shape, schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 45, currency: null, indent: 0, units: {},
  // 数据日 = 最新一条登记的日期（生成时由 build-research-registry.mjs 传入）
  derive: () => ({ asOf: null, source: [{ id: 'research-ledger', url: null, fetchedAt: null }], status: 'complete' }),
})

// ---------------------------------------------------------------- 每日分析

const dailyAnalysisSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 1, currency: 'CNY', indent: 2,
  units: { 'snapshots[].indices[].pct': '%', 'snapshots[].metrics': '见各指标 unit 字段' },
  derive(body) {
    const snaps = Array.isArray(body?.snapshots) ? body.snapshots : []
    const latest = snaps.find(s => s?.dataDate === maxIsoDate(snaps.map(x => x?.dataDate)))
    const sources = Array.isArray(latest?.sources) ? latest.sources : []
    return {
      asOf: latest?.dataDate ?? null,
      source: sources.length
        ? sources.map(s => ({ id: String(s.id), url: typeof s.url === 'string' ? s.url : null, fetchedAt: typeof s.fetchedAt === 'string' ? s.fetchedAt : null }))
        : [{ id: 'daily-analysis', url: null, fetchedAt: latest?.fetchedAt ?? null }],
      status: latest && latest.session === 'closed' && sources.every(s => s.status === 'ready') ? 'complete' : 'partial',
    }
  },
}

// ---------------------------------------------------------------- 信号台账

const signalLedgerSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 10, currency: null, indent: 0,
  units: { 'snapshots.*.*[1]': '研究评级档位（整数编码，见 src/features/signals/ledger.ts）', 'snapshots.*.*[2]': '收盘价（上市地币种）' },
  derive: body => ({
    asOf: maxIsoDate(Object.keys(body?.snapshots ?? {})),
    source: [
      { id: 'company-archive', url: 'data/{us,cn,hk,adr}.json', fetchedAt: null },
      { id: 'dcf-prefill', url: 'data/dcf-prefill.json', fetchedAt: null },
      { id: 'lynch', url: 'data/lynch.json', fetchedAt: null },
    ],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 美股市场补充数据

const usMarketDataSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 5, currency: null, indent: 2,
  derive(body) {
    const series = Object.entries(body?.series ?? {})
    const fetched = new Map()
    for (const [, s] of series) if (typeof s?.source === 'string' && /^https?:/.test(s.source)) {
      try { const host = new URL(s.source).host; if (!fetched.has(host)) fetched.set(host, s.source) } catch { /* 非网址 */ }
    }
    return {
      asOf: maxIsoDate(series.map(([, s]) => (Array.isArray(s?.history) ? s.history.at(-1)?.[0] : null))),
      source: fetched.size ? [...fetched].map(([id, url]) => ({ id, url, fetchedAt: null })) : [{ id: 'us-market-data', url: null, fetchedAt: null }],
      units: Object.fromEntries(series.filter(([, s]) => typeof s?.unit === 'string').map(([key, s]) => [`series.${key}.history[][1]`, s.unit])),
      status: series.some(([, s]) => s?.refreshError) ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- DCF 预填 / 自动 DCF

const dcfPrefillSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 0,
  units: {
    'items[].px': '上市地币种（见 items[].ccy）', 'items[].years[][1..8]': '上市地币种原值（见 items[].ccy，跨币种已折算）', 'items[].shares': '股',
    'riskFree.*.value': '%', 'items[].beta': '倍',
  },
  derive(body) {
    const items = settledRows(Array.isArray(body?.items) ? body.items : [], item => item?.m, item => item?.pxLive === true, item => item?.pxDate)
    const asOfByMarket = marketIsoDates(items, item => item?.m, item => item?.pxDate)
    return {
      asOf: maxIsoDate(Object.values(asOfByMarket)),
      asOfByMarket,
      source: [
        { id: 'eastmoney', url: 'https://datacenter.eastmoney.com', fetchedAt: body?.generatedAt ?? null },
        { id: 'sec-edgar', url: 'https://data.sec.gov', fetchedAt: body?.generatedAt ?? null },
        // 财报币种折算用的汇率：站内统一汇率表（TODO 3.7）；fx.json 缺失时兜底 frankfurter（issues 里写明，status 为 partial）
        ...(body?.fx ? [body.fx.table
          ? { id: 'fx', url: body.fx.table, fetchedAt: body.fx.generatedAt ?? null }
          : { id: 'fx-frankfurter', url: 'https://api.frankfurter.dev/v1/latest', fetchedAt: body?.generatedAt ?? null }] : []),
      ],
      status: (body?.issues?.length ?? 0) > 0 || shareBehindByMarket(items, item => item?.m, item => item?.pxDate) > PARTIAL_SHARE ? 'partial' : 'complete',
    }
  },
}
const dcfAutoSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 0,
  units: { 'items.*[4]': '上市地币种（见 items.*[5]）', 'items.*[6]': 'YYYY-MM-DD（价格日）' },
  derive(body) {
    const marketOf = ([key]) => key.split(':')[0]
    const dateOf = ([, row]) => (Array.isArray(row) ? row[6] : null)
    const rows = settledRows(Object.entries(body?.items ?? {}), marketOf, ([, row]) => Array.isArray(row) && row[7] === 1, dateOf)
    const asOfByMarket = marketIsoDates(rows, marketOf, dateOf)
    return {
      asOf: maxIsoDate(Object.values(asOfByMarket)),
      asOfByMarket,
      source: [{ id: 'dcf-prefill', url: 'data/dcf-prefill.json', fetchedAt: body?.generatedAt ?? null }],
      status: shareBehindByMarket(rows, marketOf, dateOf) > PARTIAL_SHARE ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 综合策略

const combinedStrategySpec = {
  // 结论依赖宏观攻守计分项 + 市场冷热计分项；asOf 取其中最旧观测日（与 current.inputsAsOf 同源，页面已按它展示）。
  // 瓶颈常是季频家庭配置，日更外壳会天天误报，故按季频声明允许滞后（与 cycle-reference 季报同类）。
  shape: 'inline', schemaVersion: 1, frequency: 'quarterly', calendar: 'days', expectedLagDays: 230, currency: null, indent: 0,
  units: { 'current.equityShare': 'ratio（自设股票上限的比例）', 'current.cell.*.fwd12': 'ratio', 'current.cell.*.maxDd12': 'ratio', 'timeline[].spx': '点' },
  derive: body => ({
    asOf: isoDay(body?.current?.inputsAsOf?.date),
    source: [
      { id: 'macro-posture', url: 'data/macro-posture.json', fetchedAt: null },
      { id: 'market-radar', url: 'data/market-radar.json', fetchedAt: body?.generatedAt ?? null },
    ],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 统一汇率表

// 生产脚本 scripts/fx-rates.mjs 传入 asOf（美元的数据日）、source（本次实际用到的来源）与 status
const fxSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY', indent: 0,
  units: {
    'rates.*.cny': 'CNY（1 单位该币种折合人民币）',
    'rates.*.date': 'YYYY-MM-DD（该币种汇率的公布日）',
    'pairs.*.rate': '1 单位前一币种折合后一币种',
    'history.series.*[]': 'CNY（人民币汇率中间价，与 history.dates 同位置）',
    'checks[].diff': 'ratio（第二来源 ÷ 主来源 − 1）',
  },
  derive: body => ({
    asOf: body?.rates?.USD?.date ?? null,
    source: [{ id: 'cfets-ccpr', url: 'https://www.chinamoney.com.cn/chinese/bkccpr/', fetchedAt: null }],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- QDII / 跨境基金日更

// 生产脚本 scripts/qdii-funds.mjs 传入 asOf（最新场内收盘日）、source 与 status
const qdiiFundsSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY', indent: 0,
  units: {
    'funds[].latest.close': 'CNY（场内收盘价）',
    'funds[].latest.iopv': 'CNY（收盘时基金份额参考净值）',
    'funds[].latest.nav': 'CNY（单位净值）',
    'funds[].latest.premium': 'ratio（同一估值日：收盘 ÷ 净值 − 1）',
    'funds[].latest.premiumIopv': 'ratio（收盘 ÷ IOPV − 1）',
    'funds[].latest.navPremium': 'ratio（收盘 ÷ 最新已公布净值 − 1）',
    'funds[].history[]': '[YYYY-MM-DD, 收盘 CNY, 单位净值 CNY, 同日溢价 ratio, 收盘 IOPV CNY]',
  },
  derive: body => ({
    asOf: maxIsoDate((body?.funds ?? []).map(f => f?.latest?.date)),
    source: [
      { id: 'tencent-quote', url: 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get', fetchedAt: null },
      { id: 'eastmoney-fund-nav', url: 'https://api.fund.eastmoney.com/f10/lsjz', fetchedAt: null },
    ],
    status: (body?.failures ?? []).length ? 'partial' : 'complete',
  }),
}

// ---------------------------------------------------------------- 分红与拆股

// 每天轮换刷新一部分：asOf 取最旧的核对日（生产脚本 scripts/corporate-actions.mjs 传入），超过 10 天说明轮换停了
const corporateActionsSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 10, currency: null, indent: 0,
  units: {
    'securities.*.s[]': '[YYYY-MM-DD 除权日, 分子, 分母]（1 股变 分子/分母 股）',
    'securities.*.d[]': '[YYYY-MM-DD 除息日, 每股金额（ccy 币种，已按之后拆股调整）]',
    'securities.*.ttm': '每股金额（ccy 币种，近 365 天合计）',
    'securities.*.checkedAt': 'YYYY-MM-DD（最近一次成功核对日；兼容旧字段）',
    'securities.*.lastSuccessfulAt': 'YYYY-MM-DD（最近一次成功拉取；失败不推进）',
    'securities.*.attemptedAt': 'YYYY-MM-DD（最近一次尝试，含失败）',
  },
  derive: body => ({
    asOf: body?.coverage?.oldestCheck ?? null,
    source: [
      { id: 'yahoo-chart-events', url: 'https://query1.finance.yahoo.com/v8/finance/chart/', fetchedAt: null },
      { id: 'eastmoney-bonus-financing', url: 'https://emweb.securities.eastmoney.com/PC_HSF10/BonusFinancing/PageAjax', fetchedAt: null },
    ],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 全市场选股器（美股 SEC 财报，openspec add-global-screener）

// asOf = edgarCutoff（EDGAR 每日索引连续已核对的最后一个营业日，即状态文件的水位），不是生成时间。
// 营业日按 SEC（联邦假日）口径，与 NYSE 交易日不同，所以按日历日计滞后。
// 现状（2026-12-24）：没有定时任务，手工运行 scripts/screener-us.mjs；页面也还没有读这两份文件（openspec add-global-screener 的 SCR-3 未做），
// 所以记 irregular、45 天提醒一次。SCR-3 的工作流上线时改回 daily / 4。
const SEC_SOURCES = [
  { id: 'sec-edgar-companyfacts', url: 'https://data.sec.gov/api/xbrl/companyfacts/', fetchedAt: null },
  { id: 'sec-edgar-submissions', url: 'https://data.sec.gov/submissions/', fetchedAt: null },
  { id: 'sec-edgar-daily-index', url: 'https://www.sec.gov/Archives/edgar/daily-index/', fetchedAt: null },
  { id: 'sec-company-tickers-exchange', url: 'https://www.sec.gov/files/company_tickers_exchange.json', fetchedAt: null },
]
/** 有财报行占比低于它（剔除空壳后）记 partial，与 design 第 5 节覆盖门槛一致 */
export const SCREENER_MIN_COVERAGE = 0.9
const screenerSpec = (units, status) => ({
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 45, currency: null, indent: 0, units,
  derive: body => ({ asOf: body?.edgarCutoff ?? null, source: SEC_SOURCES, status: status(body) }),
})
const screenerFundamentalsSpec = screenerSpec({
  'rows.v.*': '金额为报告币种元（见 rows.reportCcy）；股数为股；每股为报告币种元；publicFloat 为美元；比例为小数',
  'rows.periodEnd': 'YYYY-MM-DD（最近资产负债表日）', 'rows.ttmEnd': 'YYYY-MM-DD（TTM 截止日）', 'rows.flags': '位掩码（src/features/screener/types.ts SCREENER_FLAG）',
}, body => {
  const u = body?.universe
  return u && u.total > 0 && u.withFinancials / u.total >= SCREENER_MIN_COVERAGE ? 'complete' : 'partial'
})
const screenerSecuritiesSpec = screenerSpec({
  'rows.shares': '股（该类别在外普通股）；ADS 行为 null', 'rows.underlyingPerUnit': '每份 ADS 代表的普通股数，或未上市类别每股可转换的股数', 'rows.sharesAsOf': 'YYYY-MM-DD（封面口径日）',
}, () => 'complete')

// ---------------------------------------------------------------- 注册表

const EXACT = {
  'cn.json': companySpec('cn'),
  'hk.json': companySpec('hk'),
  'us.json': companySpec('us'),
  'adr.json': companySpec('adr'),
  'lynch.json': lynchSpec,
  'kpl-stock.json': kplStockIndexSpec,
  'company-index.json': companyIndexSpec,
  'research-registry.json': researchRegistrySpec('inline'),
  'research-registry-text.json': researchRegistrySpec('wrapped'),
  'daily-analysis.json': dailyAnalysisSpec,
  'reach-odds.json': {
    shape: 'inline', schemaVersion: 1, frequency: 'annual', calendar: 'days', expectedLagDays: 380, currency: null,
    units: { drops: '%', monthly: 'ratio', pooled: 'ratio', years: 'ratio' },
    derive: body => ({
      asOf: maxIsoDate(Object.values(body.markets).map(m => m.lastClose)),
      source: [{ id: 'yahoo-chart-close', url: 'https://query1.finance.yahoo.com/v8/finance/chart/', fetchedAt: null }],
      status: 'complete',
    }),
  },
  'daily-analysis-latest.json': dailyAnalysisSpec,
  'us-market-data.json': usMarketDataSpec,
  'dcf-prefill.json': dcfPrefillSpec,
  'dcf-auto.json': dcfAutoSpec,
  'combined-strategy.json': combinedStrategySpec,
  'fx.json': fxSpec,
  'qdii-funds.json': qdiiFundsSpec,
  'corporate-actions.json': corporateActionsSpec,
  'screener/us-fundamentals.json': screenerFundamentalsSpec,
  'screener/us-securities.json': screenerSecuritiesSpec,
  // A 股三方平台页签（开盘啦、同花顺、今天几星、中国市场、短线情绪、ETF）：规则在 dataset-specs-cn-tabs.mjs
  ...CN_TAB_EXACT,
}
const PATTERNS = [
  [/^kpl-stock-\d{3}\.json$/, kplStockShardSpec],
  [/^signal-ledger-\d{4}\.json$/, signalLedgerSpec],
  ...CN_TAB_PATTERNS,
]

/**
 * 注册表用的相对路径：public/data 下的路径（含子目录，如 national-team/meta.json）；
 * 不在 public/data 下的绝对路径只取文件名（测试写临时目录）；相对路径原样（如 'company-valuations/us.json'）。
 */
export function datasetKey(file) {
  const path = String(file).replace(/\\/g, '/')
  const m = path.match(/(?:^|\/)public\/data\/(.+)$/)
  if (m) return m[1]
  if (path.startsWith('/') || /^[A-Za-z]:\//.test(path)) return basename(path)
  return path.replace(/^\.\//, '')
}

// 各家族的规则（A 股页签族以外：宏观、周期、美股、公司估值、国家队、前推记录、研究快照等）见 dataset-specs/*.mjs。
// 键是 public/data 下的相对路径；顶层文件与上面 EXACT 同名时以 EXACT 为准（不允许重复登记，由测试检查）。
const FAMILY_EXACT = Object.assign({}, ...FAMILY_SPECS.map(f => f.exact ?? {}))
const FAMILY_PATTERNS = FAMILY_SPECS.flatMap(f => f.patterns ?? [])

/** 文件名（或路径）对应的外壳规则；未接入的文件返回 null */
export function specFor(file) {
  const key = datasetKey(file)
  if (key.includes('/')) {
    // 子目录文件只认按完整相对路径登记的规则：company-valuations/us.json 不是顶层 us.json
    return FAMILY_EXACT[key] ?? EXACT[key] ?? FAMILY_PATTERNS.find(([re]) => re.test(key))?.[1] ?? PATTERNS.find(([re]) => re.test(key))?.[1] ?? null
  }
  return EXACT[key] ?? FAMILY_EXACT[key] ?? PATTERNS.find(([re]) => re.test(key))?.[1] ?? FAMILY_PATTERNS.find(([re]) => re.test(key))?.[1] ?? null
}

/** 已接入外壳的文件名清单（含模式），供测试与巡检说明使用 */
export const ENVELOPED_FILES = [
  ...Object.keys(EXACT), ...PATTERNS.map(([re]) => re.source),
  ...Object.keys(FAMILY_EXACT), ...FAMILY_PATTERNS.map(([re]) => re.source),
]

const ISO_TIME = s => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && /T.*(Z|[+-]\d{2}:\d{2})$/.test(s)
const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * inline 载荷与外壳字段同名时的处理（外壳字段会覆盖载荷里的同名键，含义不同就会丢数据）：
 * - spec.rename { 旧键: 新键 }：先把载荷里的旧键改名（如字符串 source → sourceNote、日期型 generatedAt → dataDate），
 *   读取方改读新键；
 * - 改名后仍同名的只允许含义相同的：schemaVersion（与规则一致）、asOf（YYYY-MM-DD 或 null）、
 *   generatedAt（带时区的 ISO 时间）、currency（与规则一致）；其余直接报错，免得悄悄覆盖。
 * 载荷本身已带外壳（重包已迁移的文件）时不改名、不检查：同名键就是上一版外壳。
 */
export function preparePayload(spec, payload, name = '') {
  if (spec.shape !== 'inline' || !isRecord(payload) || isDatasetEnvelope(payload)) return payload
  const rename = spec.rename ?? {}
  for (const [from, to] of Object.entries(rename)) {
    if (from in payload && to in payload) throw new Error(`${name}：改名 ${from} → ${to} 时载荷里已有 ${to}`)
  }
  // 新键放在旧键的位置，保持原键顺序
  const out = Object.fromEntries(Object.entries(payload).map(([k, v]) => [rename[k] ?? k, v]))
  const bad = []
  for (const key of [...META_KEYS, 'data']) {
    if (!(key in out)) continue
    const v = out[key]
    if (key === 'schemaVersion' && v === spec.schemaVersion) continue
    if (key === 'asOf' && (v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)))) continue
    if (key === 'generatedAt' && ISO_TIME(v)) continue
    if (key === 'currency' && v === spec.currency) continue
    bad.push(`${key}=${JSON.stringify(v)?.slice(0, 40)}`)
  }
  if (bad.length) throw new Error(`${name}：载荷键与外壳字段冲突（${bad.join('，')}），在规则里用 rename 改名`)
  return out
}

/**
 * 按注册规则为载荷生成带外壳的文件内容。overrides 可覆盖推算出的 asOf / source / status / units 等。
 * generatedAt 默认取载荷自带的（带时区 ISO），否则当前时间（UTC ISO）。
 */
export function envelopeFor(file, payload, overrides = {}) {
  const spec = specFor(file)
  if (!spec) throw new Error(`${datasetKey(file)} 没有外壳规则（scripts/lib/dataset-specs.mjs）`)
  const body = preparePayload(spec, payload, datasetKey(file))
  const derived = spec.derive(body)
  const meta = {
    schemaVersion: spec.schemaVersion,
    frequency: spec.frequency,
    calendar: spec.calendar,
    expectedLagDays: spec.expectedLagDays,
    currency: spec.currency,
    units: spec.units ?? {},
    // 载荷自带生成时间的（kpl-stock.json、dcf-prefill.json）沿用它，与文件里其他时间一致
    generatedAt: isRecord(body) && ISO_TIME(body.generatedAt) ? body.generatedAt : new Date().toISOString(),
    ...derived,
    ...overrides,
  }
  return wrapDataset(meta, body, spec.shape)
}

/** 按注册规则序列化（indent 0 = 紧凑；有自定义 serialize 的按它排版） */
export function serializeDataset(file, envelope) {
  const spec = specFor(file)
  if (spec?.serialize) return spec.serialize(envelope)
  return `${JSON.stringify(envelope, null, spec?.indent || undefined)}\n`
}

/**
 * 生产脚本的一步写入：按注册规则加外壳、按注册格式排版；除生成时间外内容没变就不动文件。返回是否写入。
 */
export function writeDatasetFile(file, payload, overrides = {}, { force = false, key = null } = {}) {
  // key：按哪条规则加外壳（public/data 下的相对路径）。默认由 file 推出；写到 public/data 以外的子目录
  // （如 etf-uptrend 管线测试的临时目录，路径里没有 etf-uptrend/ 这一级）时显式给出
  const rule = key ?? file
  return writeDataset(file, envelopeFor(rule, payload, overrides), { serialize: env => serializeDataset(rule, env), force })
}
