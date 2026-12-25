// 市场周期、国家队、公司参考 / 证券主数据、指数 ETF 目录、评级复盘的外壳规则（见 index.mjs）。
// - 市场周期（market-cycle*.json）：对象文件，inline；数据日取各自载荷里的真实观测日（周K最新收盘、事实观测日、
//   宽度统一观测日、成分名单日、周报 weekEnding、回测最后完整周）。生产脚本自己报出的取数失败（warnings / issues、
//   名单缺失、周报读不到输入）记为 partial。恒生官方月末 PE 归档是冻结种子（没有采集脚本改写），按 static 登记。
// - 国家队（national-team/*.json）：数据日是持仓报告期。个股季报按「下一期法定披露截止日 + 14 天」最长约 226 天
//   （三季报 → 次年一季报 5/14），允许滞后取 230 天；精确的「应已有报告期」由巡检 checkNationalTeam 判断。
//   ETF 实名持有人只在半年报 / 年报披露，最长约 288 天，取 290 天。数组与「代码 → 记录」映射（stocks / industries /
//   top10 / history）用 wrapped，载荷在 data；这几份载荷里没有日期，数据日由生产脚本传入 meta.reportDate，
//   一次性迁移（无覆盖项）时读同目录已提交的 meta.json。
// - company-refs / security-master：由公司库派生，数据日分别取所依据的最新行情日（items.*.q.priceDate，另按市场记录）与
//   最新一批行情目录日期（sources 里的 public/research/data-refresh-YYYY-MM-DD，名称与别名取自那批行情）。
// - index-etf-catalog：人工核验的少量产品，数据日取最近一次核验日 verifiedAt；没有定时更新，frequency irregular，
//   允许 365 天（满一年巡检提示重新核验产品资料）。
import { readFileSync } from 'node:fs'
import { isoDay, lastDate, marketIsoDates, maxIsoDate, maxIsoTime, src } from './common.mjs'

const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v)
const values = obj => (isRecord(obj) ? Object.values(obj) : [])
const hostOf = url => { try { return new URL(url).host } catch { return null } }

// ---------------------------------------------------------------- 市场周期

const cycleFiles = names => names.map(n => src(n, `data/${n}`, null))

/** market-cycle.json：五个指数的周 / 月K（最后一根可能是未走完的当周 / 当月），每日两次刷新 */
const cyclePriceSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 5, currency: null, indent: 0,
  units: {
    'markets.*.week[].close': '点（指数收盘）', 'markets.*.month[].close': '点（指数收盘）',
    'markets.*.week[].volume': '成交量（源口径，未统一）', 'markets.*.month[].volume': '成交量（源口径，未统一）',
  },
  derive: body => {
    const markets = Object.entries(isRecord(body?.markets) ? body.markets : {})
    return {
      // 多市场合在一份：取最新一个市场的最后一根K线日；单个市场落后由巡检 cycle.price.* 逐个判断
      asOf: maxIsoDate(markets.map(([, m]) => lastDate(m?.week))),
      source: markets.length
        ? markets.map(([id, m]) => src(id, typeof m?.source === 'string' ? m.source : null, isoDay(m?.fetchedAt) ? m.fetchedAt : null))
        : [src('market-cycle-snapshot', 'scripts/market-cycle-snapshot.mjs')],
      status: Array.isArray(body?.warnings) && body.warnings.length ? 'partial' : 'complete',
    }
  },
}

/** market-cycle-auto.json：自动采集的周期证据事实（融资、成交、估值分位、利差等），每条自带单位与来源 */
const cycleAutoSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 7, currency: null, indent: 1,
  units: { 'facts[].value': '见 facts[].unit' },
  derive: body => {
    const facts = Array.isArray(body?.facts) ? body.facts : []
    const byHost = new Map()
    for (const f of facts) {
      const host = hostOf(f?.source)
      if (host) byHost.set(host, maxIsoTime([byHost.get(host), f?.fetchedAt]))
    }
    return {
      // 巡检 THRESHOLDS.cycleDaily 为 5 个交易日（部分官方源 T+1～T+2 发布），跨市场按自然日约 7 天；逐项过期由 cycle.fact.* 判断
      asOf: maxIsoDate(facts.map(f => f?.observationDate)),
      source: byHost.size
        ? [...byHost].sort(([a], [b]) => a.localeCompare(b)).map(([host, fetchedAt]) => src(host, `https://${host}`, fetchedAt))
        : [src('market-cycle-auto', 'scripts/market-cycle-auto.mjs')],
      // issues 是采集脚本自己报的数据源失败 / 丢弃（失败源保留旧值及原日期）
      status: Array.isArray(body?.issues) && body.issues.length ? 'partial' : 'complete',
    }
  },
}

/** market-cycle-breadth.json：成分股 MA200 宽度，分批轮询；沿用脚本自身 14 天口径（巡检 THRESHOLDS.breadth） */
const cycleBreadthSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 14, currency: null, indent: 0,
  units: { 'markets.*.breadth': '%', 'markets.*.priorBreadth': '%', 'markets.*.coverage': 'ratio' },
  derive: body => {
    const markets = Object.entries(isRecord(body?.markets) ? body.markets : {})
    return {
      asOf: maxIsoDate(markets.map(([, m]) => m?.observationDate)),
      source: markets.length
        ? markets.map(([id, m]) => src(id, typeof m?.source === 'string' ? m.source : null, null))
        : [src('market-cycle-breadth', 'scripts/market-cycle-breadth.mjs')],
      // 逐股日线失败、熔断、宽度待补齐、名单更新失败都写进 issues
      status: Array.isArray(body?.issues) && body.issues.length ? 'partial' : 'complete',
    }
  },
}

/**
 * market-cycle-breadth-history.json：宽度读数的只追加留档（scripts/market-cycle-breadth-history.mjs，周期周报末尾调用）。
 * 数据日取各指数最后一条的统一观测日；沿用宽度快照的 14 天口径。只描述、不投票，不判 partial（缺一期就是没追加）。
 */
const cycleBreadthHistorySpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 14, currency: null, indent: 0,
  units: { 'markets.*[].breadth': '%', 'markets.*[].priorBreadth': '%', 'markets.*[].coverage': 'ratio' },
  derive: body => {
    const lists = values(body?.markets).filter(Array.isArray)
    return {
      asOf: maxIsoDate(lists.map(list => list.at(-1)?.observationDate)),
      source: [src('market-cycle-breadth', 'data/market-cycle-breadth.json', null)],
      status: 'complete',
    }
  },
}

/** market-cycle-universes.json：沪深300 / 恒指 / 恒科官方成分名单；名单确认超过 7 天才重抓，允许 14 天 */
const cycleUniversesSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 14, currency: null, indent: 0,
  units: {},
  derive: body => {
    const lists = Object.entries(isRecord(body?.universes) ? body.universes : {})
    const ok = lists.filter(([, u]) => u?.status === 'ok')
    return {
      asOf: maxIsoDate(ok.map(([, u]) => u?.date)),
      source: ok.length
        ? ok.map(([id, u]) => src(id, typeof u?.source === 'string' ? u.source : null, isoDay(u?.fetchedAt) ? u.fetchedAt : null))
        : [src('market-cycle-breadth', 'scripts/market-cycle-breadth.mjs')],
      status: lists.some(([, u]) => u?.status !== 'ok') ? 'partial' : 'complete',
    }
  },
}

/**
 * market-cycle-report.json：每 12 小时按当周留档的影子周报；数据日取最新一条记录的 weekEnding（巡检 THRESHOLDS.cycleReport 8 天）。
 * issues 汇总了各输入自带的问题（输入文件各自的外壳已标 partial），这里只把周报自己读不到合格输入、
 * 或更新流程里采集脚本整体失败（market-cycle-update.mjs 传入的「脚本名.mjs: 退出 …」）记为 partial。
 */
const cycleReportSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 8, currency: null, indent: 0,
  units: {},
  derive: body => {
    const records = Array.isArray(body?.records) ? body.records : []
    const issues = Array.isArray(body?.issues) ? body.issues : []
    return {
      asOf: maxIsoDate(records.map(r => r?.weekEnding)),
      source: cycleFiles(['market-cycle.json', 'market-cycle-auto.json', 'market-cycle-breadth.json', 'macro-cn.json', 'macro-us.json']),
      status: issues.some(i => typeof i === 'string' && (/: 未能读取合格输入/.test(i) || /^[\w-]+\.mjs: /.test(i))) ? 'partial' : 'complete',
    }
  },
}

/** market-cycle-backtest.json：趋势防守规则样本内回测，每周六归档后重算；数据日 = 最后一根完整周K（载荷 asOf） */
const cycleBacktestSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 10, currency: null, indent: 0,
  units: {
    'markets.*.buyHold.*': 'ratio', 'markets.*.defense.*': 'ratio（switches 为次数）', 'markets.*.timeInDefense': 'ratio',
    'markets.*.forward': 'ratio（远期涨跌）', 'markets.*.curve': '净值（起点 = 1）',
  },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [
      src('market-cycle', 'data/market-cycle.json', null),
      ...values(body?.markets).map(m => m?.source).filter((u, i, a) => typeof u === 'string' && a.indexOf(u) === i).map(u => src(hostOf(u) ?? u, u, null)),
    ].filter((s, i, a) => a.findIndex(x => x.id === s.id) === i),
    status: 'complete',
  }),
}

/** market-cycle-hk-pe-history.json：恒生官方月报月末 PE 的 60 个月审计种子，冻结、无采集脚本改写；新月份进 market-cycle-auto.json */
const hkPeHistorySpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'static', calendar: 'days', expectedLagDays: 0, currency: null, indent: 2,
  units: { 'rows[].hsi': '倍（PE）', 'rows[].hstech': '倍（PE，指数整体亏损时为负）' },
  derive: body => ({
    asOf: lastDate(body?.rows),
    source: [src('hsi-monthly-roundup', 'https://www.hsi.com.hk/en-hk/index-resources/index-reports/', null)],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 评级复盘

/** rating-review.json：信号台账每周一期的评级 × 之后价格；输出只由台账与指数周K决定，数据日 = 台账最新一期 */
const ratingReviewSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 10, currency: null, indent: 0,
  units: {
    'horizons[].markets.*.cells.*.mean': 'ratio', 'horizons[].markets.*.cells.*.median': 'ratio',
    'horizons[].markets.*.cells.*.meanExcess': 'ratio', 'horizons[].markets.*.cells.*.medianExcess': 'ratio',
    'horizons[].markets.*.cells.*.hitRate': 'ratio',
  },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [src('signal-ledger', 'data/signal-ledger-YYYY.json', null), src('market-cycle', 'data/market-cycle.json', null)],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 国家队

const NT_STOCK_SOURCE = [
  src('eastmoney-datacenter', 'https://datacenter.eastmoney.com/securities/api/data/get', null),
  src('issuer-reports', 'https://www.cninfo.com.cn/', null),
  src('yahoo-chart', 'https://query1.finance.yahoo.com/v8/finance/chart/', null),
]
const NT_UNITS = { mv: 'CNY（报告期末持股市值）', ratio: '%（占总股本）', num: '股' }

/** 已提交的 national-team/meta.json 报告期：载荷里没有日期的几份在一次性迁移时用（生产脚本会直接传入 asOf） */
function committedReportDate() {
  try {
    const meta = JSON.parse(readFileSync(new URL('../../../public/data/national-team/meta.json', import.meta.url), 'utf8'))
    return isoDay(meta?.reportDate)
  } catch { return null }
}

const ntSpec = ({ shape, units = {}, asOf, indent = 0 }) => ({
  shape, schemaVersion: 1, frequency: 'quarterly', calendar: 'days', expectedLagDays: 230, currency: 'CNY', units, indent,
  derive: body => ({ asOf: asOf ? asOf(body) : committedReportDate(), source: NT_STOCK_SOURCE, status: 'complete' }),
})

const ntMetaSpec = ntSpec({ shape: 'inline', indent: 2, asOf: b => isoDay(b?.reportDate), units: { totalMv: 'CNY', totalMvPrev: 'CNY', 'groups[].mv': 'CNY', 'groups[].mvPrev': 'CNY' } })
const ntChangesSpec = ntSpec({
  shape: 'inline', asOf: b => isoDay(b?.reportDate),
  units: Object.fromEntries(['newEntries', 'exited', 'increased', 'decreased'].flatMap(k => [
    [`${k}[].mv`, NT_UNITS.mv], [`${k}[].mvPrev`, NT_UNITS.mv], [`${k}[].ratio`, NT_UNITS.ratio], [`${k}[].ratioPrev`, NT_UNITS.ratio], [`${k}[].num`, NT_UNITS.num], [`${k}[].numPrev`, NT_UNITS.num],
  ])),
})
const ntSeriesSpec = ntSpec({
  shape: 'inline', asOf: b => maxIsoDate(Array.isArray(b?.periods) ? b.periods : []),
  units: { 'total.mv[]': 'CNY', 'groups.*.mv[]': 'CNY', 'industries.*.mv[]': 'CNY' },
})
const ntStocksSpec = ntSpec({
  shape: 'wrapped',
  units: { 'data[].mv': NT_UNITS.mv, 'data[].mvPrev': NT_UNITS.mv, 'data[].ratio': NT_UNITS.ratio, 'data[].ratioPrev': NT_UNITS.ratio, 'data[].num': NT_UNITS.num, 'data[].numPrev': NT_UNITS.num },
})
const ntIndustriesSpec = ntSpec({ shape: 'wrapped', units: { 'data[].mv': 'CNY', 'data[].mvPrev': 'CNY', 'data[].ratio': '%（个股占总股本比例，按持仓市值加权）' } })
const ntTop10Spec = ntSpec({ shape: 'wrapped', units: { 'data.*[].num': '股', 'data.*[].ratio': '%（占总股本）', 'data.*[].mv': 'CNY' } })
const ntHistorySpec = ntSpec({ shape: 'wrapped', units: { 'data.*.mv[]': 'CNY（按 meta.periods 顺序）', 'data.*.r[]': '%（占总股本，按 meta.periods 顺序）' } })

/**
 * national-team/etf.json：ETF 十大持有人里的国家队（基金半年报 / 年报披露），数据日 = 最新实名持有人报告期 meta.latestDate。
 * 现价只用于折算市值（行情刷新时 normalize-market-refresh.py 另写 meta.priceAsOf，巡检 nationalTeam.etfPrice 单独判断）。
 */
const ntEtfSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 290, currency: 'CNY', indent: 0,
  units: {
    'etfs[].price': 'CNY', 'etfs[].scale': 'CNY', 'etfs[].mv': 'CNY（最新实名份额 × 现价，仅作历史持仓重估）',
    'etfs[].latest.shares': '份', 'etfs[].latest.ratio': '%（占基金份额）', 'etfs[].hist[].shares': '份', 'etfs[].hist[].ratio': '%（占基金份额）',
    'meta.totalMv': 'CNY',
  },
  derive: body => ({
    asOf: isoDay(body?.meta?.latestDate),
    source: [
      src('eastmoney-etf-list', 'https://push2.eastmoney.com/api/qt/clist/get', null),
      src('sina-fund-holders', 'https://stock.finance.sina.com.cn/fundInfo/api/openapi.php/CaihuiFundInfoService.getFundHolder', null),
    ],
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- 公司参考数据 / 证券主数据 / 指数 ETF 目录

/** company-refs.json：提醒邮件与周报用的公司名、评级、价格锚点（与 company-index.json 同批生成）；每家公司一行 */
const companyRefsSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, units: {
    'items.*.q.price': '报价币种（见 items.*.q.currency）', 'items.*.q.priceDate': 'YYYY-MM-DD（行情日）',
  },
  serialize: env => {
    const { items = {}, ...head } = env
    return `${JSON.stringify(head).slice(0, -1)},"items":{\n${Object.entries(items).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}}\n`
  },
  derive: body => {
    const rows = Object.entries(body?.items ?? {})
    const asOfByMarket = marketIsoDates(rows, ([key]) => key.split(':')[0], ([, item]) => item?.q?.priceDate)
    return {
      asOf: maxIsoDate(Object.values(asOfByMarket)),
      asOfByMarket,
      source: [
        ...['cn', 'hk', 'us', 'adr'].map(m => src(`company-archive-${m}`, `data/${m}.json`, null)),
        src('company-valuations', 'data/company-valuations/', null),
      ],
      status: 'complete',
    }
  },
}

/** security-master.json：证券主数据（主键、别名、指数成分、A+H、ADS 比例），只读仓库数据生成；每条记录一行 */
const securityMasterSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, units: {
    'records[].depositary.ordinaryPerUnit': '股（每单位存托凭证对应的普通股）',
  },
  serialize: env => {
    const { records = [], ...head } = env
    return `{${JSON.stringify(head).slice(1, -1)},"records":[\n${records.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`
  },
  derive: body => {
    const sources = Array.isArray(body?.sources) ? body.sources.filter(s => typeof s === 'string') : []
    // 名称与英文简称别名取自最新一批行情目录（public/research/data-refresh-YYYY-MM-DD）；研究池、成分等其余输入随同一次刷新重建
    const refresh = maxIsoDate(sources.map(s => /data-refresh-(\d{4}-\d{2}-\d{2})/.exec(s)?.[1]))
    return {
      asOf: refresh,
      source: [src('security-master', 'scripts/build-security-master.mjs', null), ...(refresh ? [src('data-refresh', `research/data-refresh-${refresh}/`, null)] : [])],
      status: 'complete',
    }
  },
}

/** index-etf-catalog.json：人工核验的指数 → ETF 跟踪关系（data-raw/index-catalog/etf-evidence.json 校验后排序发布） */
const indexEtfCatalogSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 365, currency: null, indent: 2,
  units: {},
  derive: body => {
    const rows = Array.isArray(body?.relations) ? body.relations : []
    return {
      asOf: maxIsoDate(rows.map(r => r?.verifiedAt)),
      source: [...new Set(rows.map(r => hostOf(r?.evidenceUrl)).filter(Boolean))].sort().map(host => src(host, `https://${host}`, null)),
      status: 'complete',
    }
  },
}

export const exact = {
  'market-cycle.json': cyclePriceSpec,
  'market-cycle-auto.json': cycleAutoSpec,
  'market-cycle-breadth.json': cycleBreadthSpec,
  'market-cycle-breadth-history.json': cycleBreadthHistorySpec,
  'market-cycle-universes.json': cycleUniversesSpec,
  'market-cycle-report.json': cycleReportSpec,
  'market-cycle-backtest.json': cycleBacktestSpec,
  'market-cycle-hk-pe-history.json': hkPeHistorySpec,
  'rating-review.json': ratingReviewSpec,
  'national-team/meta.json': ntMetaSpec,
  'national-team/changes.json': ntChangesSpec,
  'national-team/series.json': ntSeriesSpec,
  'national-team/stocks.json': ntStocksSpec,
  'national-team/industries.json': ntIndustriesSpec,
  'national-team/top10.json': ntTop10Spec,
  'national-team/history.json': ntHistorySpec,
  'national-team/etf.json': ntEtfSpec,
  'company-refs.json': companyRefsSpec,
  'security-master.json': securityMasterSpec,
  'index-etf-catalog.json': indexEtfCatalogSpec,
}

export const patterns = []
