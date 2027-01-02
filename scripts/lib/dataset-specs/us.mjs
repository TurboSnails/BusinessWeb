// 外壳规则（见 index.mjs）：美股数据中心（收盘后扫描、每日快照、新闻、FINRA、存储芯片价）、美股宽度 / 分类行情、
// 财报前瞻、组合回测价格、标普 500 成分名单、因子实验室。
// 允许滞后与巡检 THRESHOLDS / 各文件专门检查一致：美股日频 3 个交易日；新闻 2 天；存储芯片 7 天；
// FINRA 暗池周度按最新一周的周一 38 天；财报前瞻 3 天；组合价格 5 天。
// 载荷里的字符串 source（说明文字）改名 sourceNote，与外壳 source 数组区分；读取方读 sourceNote。
import { beijingDay, WSCN_HOSTS } from '../finance-news/wscn.mjs'
import { serializeDailyFile } from '../cboe-putcall.mjs'
import { isCalendarDate } from '../dataset-envelope.mjs'
import { isoDay, maxIsoDate, src } from './common.mjs'

/** 失败 / 缺失占比超过它算 partial（与 ../dataset-specs.mjs 的 PARTIAL_SHARE、巡检 staleShare 一致；不反向引用以免循环导入） */
const PARTIAL_SHARE = 0.1

const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v)
const ratio = (part, whole) => (Number.isFinite(part) && Number.isFinite(whole) && whole > 0 ? part / whole : 0)
const SOURCE_NOTE = { source: 'sourceNote' }

/** 载荷里的说明网址 → 外壳来源；没有网址时 url 为 null */
const noteSource = (id, url, fetchedAt) => src(id, typeof url === 'string' ? url : null, typeof fetchedAt === 'string' ? fetchedAt : null)
/** 载荷只有取数时间（fetchedAt / checkedAt）、没有 generatedAt 的：外壳生成时间取它，而不是迁移 / 写入那一刻 */
const stampedAt = value => (typeof value === 'string' && /T.*(Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value)) ? { generatedAt: value } : {})

// ---------------------------------------------------------------- 美股数据中心 · 每日快照（us-data-center-daily.yml）

const usDailyBase = { shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, indent: 0 }

const analystRatingsSpec = {
  ...usDailyBase, currency: 'USD', rename: SOURCE_NOTE,
  units: { 'rows[].priorTarget': 'USD（目标价）', 'rows[].target': 'USD（目标价）' },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [noteSource('yahoo-upgrade-downgrade', body?.sourceUrl ?? 'https://finance.yahoo.com/', body?.fetchedAt)],
    ...stampedAt(body?.fetchedAt),
    // 失败只数在 universe.failed 里；超过 10% 算 partial（超过脚本上限时整份不写）
    status: ratio(body?.universe?.failed, body?.universe?.count) > PARTIAL_SHARE ? 'partial' : 'complete',
  }),
}

const insiderTradesSpec = {
  ...usDailyBase, currency: 'USD', rename: SOURCE_NOTE,
  units: { 'sections.*.rows[].price': 'USD', 'sections.*.rows[].value': 'USD', 'sections.*.rows[].qty': '股' },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [noteSource('openinsider', body?.sourceUrl ?? 'http://openinsider.com/', body?.fetchedAt)],
    ...stampedAt(body?.fetchedAt),
    // 某个页面没取到时沿用上次的行（ok:false）
    status: Object.values(body?.sections ?? {}).some(s => s?.ok === false) ? 'partial' : 'complete',
  }),
}

const trendingSpec = {
  ...usDailyBase, currency: 'USD',
  units: { 'sources.*.rows[].price': 'USD', 'sources.*.rows[].changePct': '%', 'sources.*.rows[].marketCap': 'USD' },
  derive(body) {
    const sources = Object.entries(body?.sources ?? {}).filter(([, s]) => isRecord(s))
    return {
      asOf: isoDay(body?.asOf),
      source: sources.length
        ? sources.map(([id, s]) => noteSource(id, s.url, s.fetchedAt))
        : [src('us-trending', null, typeof body?.fetchedAt === 'string' ? body.fetchedAt : null)],
      ...stampedAt(body?.fetchedAt),
      // 被人机验证拦下（blocked）是已知常态，不算失败
      status: sources.some(([, s]) => s.ok === false && !s.blocked) ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 美股数据页 · 收盘后扫描（us-activity-scan.yml）

const volumeSurgeSpec = {
  ...usDailyBase, currency: 'USD', rename: SOURCE_NOTE,
  units: {
    'lists.*[].close': 'USD', 'lists.*[].change1d': '%', 'lists.*[].change5d': '%', 'lists.*[].volume': '股',
    'lists.*[].avgVolume20': '股', 'lists.*[].volumeRatio': '倍', 'lists.*[].marketCap': 'USD',
    'thresholds.move1d': '%', 'thresholds.move5d': '%', 'thresholds.volumeRatio': '倍', 'thresholds.minPrice': 'USD', 'thresholds.minVolume': '股',
  },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [src('yahoo-chart', 'https://query2.finance.yahoo.com/v8/finance/chart/', null)],
    // 名单里取到日线的不足九成（未取到 + 当日无成交）算 partial；不足八成时脚本不写盘
    status: ratio((body?.universe?.total ?? 0) - (body?.universe?.scanned ?? 0), body?.universe?.total) > PARTIAL_SHARE ? 'partial' : 'complete',
  }),
}

const optionsActivitySpec = {
  ...usDailyBase, currency: 'USD', rename: SOURCE_NOTE,
  units: {
    'byUnusual[].premium': 'USD', 'byPremium[].premium': 'USD', 'contracts[].premium': 'USD', 'contracts[].strike': 'USD',
    'contracts[].lastPrice': 'USD', 'contracts[].iv': '%', 'byUnusual[].close': 'USD', 'byUnusual[].changePct': '%',
    'byPremium[].close': 'USD', 'byPremium[].changePct': '%', 'totals.putCallRatio': '倍', 'contracts[].volOi': '倍',
  },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [src('yahoo-options', 'https://query2.finance.yahoo.com/v7/finance/options/', null)],
    status: ratio((body?.universe?.total ?? 0) - (body?.universe?.covered ?? 0), body?.universe?.total) > PARTIAL_SHARE ? 'partial' : 'complete',
  }),
}

// ---------------------------------------------------------------- 美股新闻 / 存储芯片价

const marketNewsSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'intraday', calendar: 'days', expectedLagDays: 2, currency: null, indent: 0,
  units: {},
  // status 是抓取情况（搜索成功数、失败查询、RSS 是否正常），改名 fetchStatus
  rename: { source: 'sourceNote', status: 'fetchStatus' },
  derive(body) {
    const items = Array.isArray(body?.items) ? body.items : []
    const fetch = body?.fetchStatus ?? {}
    const failed = Array.isArray(fetch.searchFailed) ? fetch.searchFailed.length : 0
    const total = Array.isArray(body?.queries) ? body.queries.length : failed + (fetch.searchOk ?? 0)
    return {
      // 最新一条新闻的发布日（UTC 日期，与巡检 usNews 同口径）
      asOf: maxIsoDate(items.map(i => i?.time)),
      source: [noteSource('yahoo-finance-news', body?.sourceUrl ?? 'https://finance.yahoo.com/', body?.fetchedAt)],
      ...stampedAt(body?.fetchedAt),
      status: fetch.rssOk === false || ratio(failed, total) > PARTIAL_SHARE ? 'partial' : 'complete',
    }
  },
}

const memoryPricesSpec = {
  // DRAM 颗粒表按台湾交易日更新，内存条 / NAND 等周表约 1–2 周一更；数据日取各表最新报价日，滞后与巡检 memoryDaily 一致
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 7, currency: 'USD', indent: 0,
  rename: SOURCE_NOTE,
  units: { 'items[].latest.avg': 'USD', 'items[].latest.high': 'USD', 'items[].latest.low': 'USD', 'items[].latest.change': '%', 'items[].history[][1]': 'USD（均价）' },
  derive: body => ({
    asOf: maxIsoDate((body?.groups ?? []).map(g => g?.date)),
    source: [noteSource('dramexchange', body?.sourceUrl ?? 'https://www.dramexchange.com/', body?.fetchedAt)],
    ...stampedAt(body?.fetchedAt),
    status: 'complete',
  }),
}

// ---------------------------------------------------------------- FINRA（finra-short-volume.yml / finra-ats-weekly.yml）

const finraUnits = { 'rows[].totalVolume': '股', 'rows[].history[]': '%' }

const finraShortVolumeSpec = {
  ...usDailyBase, currency: null, rename: SOURCE_NOTE,
  units: { ...finraUnits, 'rows[].ratio': '%', 'rows[].avg5': '%', 'rows[].avg20': '%', 'rows[].change': '百分点', 'rows[].shortVolume': '股' },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [noteSource('finra-regsho', body?.fileUrl ?? body?.sourceUrl ?? null, body?.fetchedAt)],
    ...stampedAt(body?.fetchedAt),
    // 当天日文件里缺的代码超过一成算 partial
    status: ratio(body?.universe?.missingToday, body?.universe?.covered) > PARTIAL_SHARE ? 'partial' : 'complete',
  }),
}

const finraAtsWeeklySpec = {
  // asOf 是最新一周的周一（与巡检 finra.atsWeekly 同口径）；源本身晚 2–4 周发布
  shape: 'inline', schemaVersion: 1, frequency: 'weekly', calendar: 'days', expectedLagDays: 38, currency: null, indent: 0,
  rename: SOURCE_NOTE,
  units: { ...finraUnits, 'rows[].share': '%', 'rows[].prevShare': '%', 'rows[].change': '百分点', 'rows[].atsShares': '股', 'rows[].atsTrades': '笔', 'rows[].avgTradeSize': '股/笔' },
  derive: body => ({
    asOf: isoDay(body?.latestWeek),
    source: [
      noteSource('finra-ats', body?.apiUrl ?? body?.sourceUrl ?? null, body?.fetchedAt),
      src('yahoo-chart-volume', 'https://query2.finance.yahoo.com/v8/finance/chart/', null),
    ],
    ...stampedAt(body?.fetchedAt),
    status: ratio((body?.universe?.counts?.total ?? 0) - (body?.universe?.covered ?? 0), body?.universe?.counts?.total) > PARTIAL_SHARE ? 'partial' : 'complete',
  }),
}

// ---------------------------------------------------------------- 美股宽度 / 分类行情

const marketBreadthSpec = {
  // 每个口径一条最新观测；有口径这次没更新（沿用上次）时 partial
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 2,
  units: {
    'breadth.*.above50': '%', 'breadth.*.above200': '%', 'breadth.*.history[][1]': '%（站上 200 日线占比）',
    'breadth.*.backfill[][1]': '%（站上 200 日线占比）', 'breadth.*.netHighs[][1]': '%', 'breadth.*.highsLows.netHighsPct': '%',
    'breadth.*.comparison.above50': '%', 'breadth.*.comparison.above200': '%', 'breadth.*.advDec[][1..4]': '只',
  },
  derive(body) {
    const rows = Object.values(body?.breadth ?? {}).filter(isRecord)
    const asOf = maxIsoDate(rows.map(r => r.date))
    const urls = [...new Set(rows.map(r => r.source).filter(s => typeof s === 'string' && /^https?:/.test(s)))]
    return {
      asOf,
      source: [src('yahoo-chart', 'https://query2.finance.yahoo.com/v8/finance/chart/', null), ...urls.map(url => src(url.replace(/^https?:\/\/([^/]+).*$/, '$1'), url, null))],
      status: rows.some(r => !r.date || r.date < asOf) ? 'partial' : 'complete',
    }
  },
}

const marketSlicesSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: null, indent: 0,
  units: {
    'slices[].history[][1]': '收盘（指数为点位，ETF 为 USD）', 'slices[].volume[][1]': '股',
    'slices[].valuation.value': '倍（P/E）', 'slices[].earnings.value': '%（预计 EPS 增速）',
  },
  derive(body) {
    const slices = Array.isArray(body?.slices) ? body.slices : []
    return {
      asOf: maxIsoDate(slices.map(s => (Array.isArray(s?.history) ? s.history.at(-1)?.[0] : null))),
      source: [
        src('yahoo-chart', 'https://query2.finance.yahoo.com/v8/finance/chart/', null),
        src('fred-nasdaqcom', 'https://fred.stlouisfed.org/data/NASDAQCOM', null),
        src('state-street-spdr', 'https://www.ssga.com/', null),
      ],
      // 有分类没取到新行情或基金页（warnings / fundWarnings）时 partial
      status: (body?.warnings?.length ?? 0) + (body?.fundWarnings?.length ?? 0) > 0 ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 财报前瞻（earnings-calendar.yml）

const earningsCalendarSpec = {
  // 未来财报日历：数据日取各源最近一次成功抓取的日期；任一源本次失败（沿用上次条目）时 partial
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 3, currency: null, indent: 0,
  units: {},
  derive(body) {
    const sources = Object.entries(body?.sources ?? {}).filter(([, s]) => isRecord(s))
    return {
      asOf: maxIsoDate(sources.filter(([, s]) => s.ok === true).map(([, s]) => s.fetchedAt)),
      source: sources.length
        ? sources.map(([id, s]) => noteSource(id, s.url, s.fetchedAt))
        : [src('earnings-calendar', null, null)],
      status: sources.some(([, s]) => s.ok === false) ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 组合回测价格（portfolio-prices.yml）

const PORTFOLIO_SOURCE = [
  src('yahoo-yfinance', 'https://finance.yahoo.com/', null),
  src('tencent-kline', 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get', null),
]
const portfolioIndexSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 5, currency: null, indent: 2,
  units: {},
  derive(body) {
    const items = Array.isArray(body?.items) ? body.items : []
    return {
      asOf: maxIsoDate(items.map(i => i?.asOf)),
      source: PORTFOLIO_SOURCE,
      // 有代码本次没更新（沿用上次序列）时 partial
      status: items.some(i => i?.status === 'stale') ? 'partial' : 'complete',
    }
  },
}
const portfolioSeriesSpec = {
  // 单只代码的序列只在采集成功时重写；source（价格与交叉核对说明）改名 sourceDetail，status 改名 seriesStatus
  shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 5, currency: 'USD', indent: 0,
  rename: { source: 'sourceDetail', status: 'seriesStatus' },
  units: { 'adjClose[]': 'USD（复权收盘，含拆股与分红）', 'close[]': 'USD（拆股调整后收盘）', 'dividends[][1]': 'USD/股' },
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: PORTFOLIO_SOURCE.map(s => ({ ...s, fetchedAt: typeof body?.fetchedAt === 'string' ? body.fetchedAt : null })),
    ...stampedAt(body?.fetchedAt),
    status: body?.seriesStatus && body.seriesStatus !== 'ok' ? 'partial' : 'complete',
  }),
}

// ---------------------------------------------------------------- 标普 500 成分名单 / 因子实验室

const sp500MembersSpec = {
  // 手动刷新（scripts/refresh-sp500-membership.mjs）；指数每季度调整，留一个季度加宽限
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 100, currency: null, indent: 2,
  // source 是名单出处说明、status 是核对结论（public-list-proxy-verified），分别改名 sourceNote、verification
  rename: { source: 'sourceNote', status: 'verification' },
  units: {},
  derive: body => ({
    asOf: isoDay(body?.asOf),
    source: [src('datasets-s-and-p-500-companies', 'https://github.com/datasets/s-and-p-500-companies', typeof body?.checkedAt === 'string' ? body.checkedAt : null)],
    ...stampedAt(body?.checkedAt),
    status: 'complete',
  }),
}

const factorlabSpec = {
  // 研究导出（research-py/factorlab/export_site.py，本机手动跑）；数据日取本机数据集的下载日
  shape: 'inline', schemaVersion: 1, frequency: 'irregular', calendar: 'days', expectedLagDays: 45, currency: null, indent: 2,
  // 数据集清单原来叫 data（与 wrapped 外壳的载荷键同名），改名 datasets
  rename: { data: 'datasets' },
  units: {},
  derive(body) {
    const datasets = Array.isArray(body?.datasets) ? body.datasets : []
    const asOf = maxIsoDate(datasets.filter(d => !d?.retained).map(d => d?.downloadedAt))
    const confirmations = body?.guard?.confirmations
    const current = Array.isArray(body?.missingDatasets) || Array.isArray(confirmations)
    const multiple = body?.multipleTesting
    const partial = datasets.some(d => d?.retained)
      || body?.missingDatasets?.length > 0
      || body?.guard?.confirmationsUnavailable === true
      || (Array.isArray(confirmations) && confirmations.some(row => row?.status === 'invalid'))
      || multiple?.unavailable === true || multiple?.partial === true
      || (current && (!asOf || datasets.some(d => !isCalendarDate(d?.downloadedAt))
        || !Array.isArray(confirmations) || !multiple))
    return {
      asOf,
      source: [src('factorlab', 'research-py/factorlab/export_site.py', null)],
      status: partial ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- Cboe 看跌 / 看涨比长历史（us-data-center-daily.yml）

const cboePutCallDailySpec = {
  // 1995 年起逐日；纽约收盘后与次日早上各追加一次。最近 5 个交易日里有登记为缺失的日子时 partial
  ...usDailyBase, currency: null,
  // rows 每行一条，逐日追加时 diff 只多一行
  serialize: serializeDailyFile,
  units: {
    'rows[][1]': '倍（总量：看跌成交张数 ÷ 看涨成交张数）', 'rows[][2]': '倍（股票期权）', 'rows[][3]': '倍（指数期权）',
    'rows[][4..9]': '张（期权合约，看跌 / 看涨成交量：总量、股票、指数）',
  },
  derive(body) {
    const rows = Array.isArray(body?.rows) ? body.rows : []
    const recent = rows.slice(-5).map(r => r?.[0])
    const since = recent[0] ?? null
    const missing = Array.isArray(body?.missing) ? body.missing : []
    return {
      asOf: isoDay(rows.at(-1)?.[0]),
      source: [
        src('cboe-volume-put-call-archive', 'https://cdn.cboe.com/resources/options/volume_and_call_put_ratios/', null),
        src('cboe-daily-market-statistics', 'https://www.cboe.com/markets/us/options/market-statistics/daily/', null),
      ],
      status: since && missing.some(d => d >= since) ? 'partial' : 'complete',
    }
  },
}

// ---------------------------------------------------------------- 科技 ETF 对比（us-data-center-daily.yml）

const techEtfCompareSpec = {
  // 价格按纽约收盘后的最新交易日；持仓按各基金公司文件日期（Vanguard 按月）。价格有基金没取到、或持仓有基金沿用旧文件 / 缺失时 partial
  ...usDailyBase, currency: 'USD',
  units: {
    'funds[].windows.*.ret': 'ratio（区间累计收益，分红再投资）', 'funds[].windows.*.ann': 'ratio（年化）', 'funds[].windows.*.excess': 'ratio（基金年化 − QQQ 年化）',
    'funds[].windows.*.maxDD': 'ratio（≤ 0）', 'funds[].windows.*.vol': 'ratio（年化波动）', 'funds[].windows.*.sharpe': '倍',
    'funds[].meta.expenseRatio': 'ratio（年费率）', 'funds[].meta.aum': 'USD',
    'holdings.*.top[].weight': 'ratio', 'holdings.*.top10': 'ratio', 'overlapQqq.*': 'ratio', 'matrix.weights.*[]': 'ratio',
    'weekly.funds.*.v[]': 'USD（复权收盘，周最后一个交易日）',
  },
  derive(body) {
    const failed = (Array.isArray(body?.priceFailures) ? body.priceFailures.length : 0) + (Array.isArray(body?.holdingFailures) ? body.holdingFailures.length : 0)
    return {
      asOf: isoDay(body?.asOf),
      source: [
        src('yahoo-chart', 'https://query2.finance.yahoo.com/v8/finance/chart/', typeof body?.fetchedAt === 'string' ? body.fetchedAt : null),
        src('issuer-holdings', null, null),
      ],
      ...stampedAt(body?.fetchedAt),
      status: failed ? 'partial' : 'complete',
    }
  },
}

export const exact = {
  'master-holdings.json': {
    shape: 'inline', schemaVersion: 1, frequency: 'quarterly', calendar: 'days', expectedLagDays: 140, currency: 'USD', indent: 0,
    units: { 'masters[].totalValue': 'USD', 'masters[].holdings[].value': 'USD', 'masters[].holdings[].weight': 'ratio', 'masters[].holdings[].shares': '股' },
    derive(body) {
      const masters = Array.isArray(body?.masters) ? body.masters : []
      const periods = masters.filter(master => master?.status === 'ok').map(master => isoDay(master.period)).filter(Boolean)
      return {
        asOf: periods.sort()[0] ?? null,
        source: [
          noteSource('sec-edgar', 'https://www.sec.gov/edgar/search/', body?.checkedAt),
          src('openfigi', 'https://www.openfigi.com/api/documentation', null),
        ],
        ...stampedAt(body?.checkedAt),
        status: masters.some(master => master?.status === 'error') ? 'partial' : 'complete',
      }
    },
  },
  'tech-etf-compare.json': techEtfCompareSpec,
  'cboe-putcall-daily.json': cboePutCallDailySpec,
  'us-analyst-ratings.json': analystRatingsSpec,
  'us-insider-trades.json': insiderTradesSpec,
  'us-trending.json': trendingSpec,
  'us-volume-surge.json': volumeSurgeSpec,
  'us-options-activity.json': optionsActivitySpec,
  'us-market-news.json': marketNewsSpec,
  'finance-news/week.json': {
    shape: 'wrapped', schemaVersion: 1, frequency: 'intraday', calendar: 'days', expectedLagDays: 2, currency: null, indent: 0,
    units: {},
    derive(body) {
      const latest = (body?.items ?? []).map(item => Date.parse(item?.publishedAt)).filter(Number.isFinite).sort((a, b) => b - a)[0]
      return {
        asOf: latest === undefined ? null : beijingDay(latest),
        source: [src('wallstreetcn', WSCN_HOSTS[0], body?.fetchedAt ?? null)],
        ...stampedAt(body?.fetchedAt),
        status: ['articles', 'hot', 'lives'].every(key => body?.sourceStatus?.[key] === 'ok') ? 'complete' : 'partial',
      }
    },
  },
  // 宏观数据日历：asOf 取抓取日（北京时间），窗口含未来五周，不按条目日期算。
  'macro-calendar.json': {
    shape: 'wrapped', schemaVersion: 1, frequency: 'intraday', calendar: 'days', expectedLagDays: 2, currency: null, indent: 0,
    units: { 'items[].actual': '源站原样字符串，单位见 items[].unit', 'items[].at': 'ISO 时间（UTC）；timeKnown 为 false 时只有日期可信' },
    derive(body) {
      return {
        asOf: typeof body?.fetchedAt === 'string' ? beijingDay(body.fetchedAt) : null,
        source: [src('wallstreetcn-calendar', `${WSCN_HOSTS[0]}/apiv1/finance/macrodatas`, body?.fetchedAt ?? null)],
        ...stampedAt(body?.fetchedAt),
        status: body?.status === 'ok' ? 'complete' : 'partial',
      }
    },
  },
  'memory-prices.json': memoryPricesSpec,
  'gpu-rent/latest.json': {
    shape: 'inline', schemaVersion: 1, frequency: 'intraday', calendar: 'days', expectedLagDays: 1, currency: 'USD', indent: 2,
    units: { 'series[].value': 'USD / GPU（或芯片）小时', 'series[].sourcePrice': '源单位原价', 'series[].acceleratorCount': '卡数' },
    derive(body) {
      const statuses = Object.values(body?.sources ?? {}).map((s) => s?.status)
      const failed = statuses.filter((s) => s === 'error').length
      const stale = statuses.filter((s) => s === 'stale').length
      return {
        asOf: isoDay(body?.asOf) ?? isoDay(body?.generatedAt),
        source: [noteSource('gpu-rent', 'scripts/gpu-rent.mjs', body?.generatedAt)],
        ...stampedAt(body?.generatedAt),
        status: failed > 0 || stale > 0 ? 'partial' : 'complete',
      }
    },
  },
  'gpu-rent/history.json': {
    shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'days', expectedLagDays: 2, currency: 'USD', indent: 0,
    units: { 'rows[][2]': 'USD / GPU（或芯片）小时', 'rows[][3]': '样本数 n（可空）' },
    derive(body) {
      const dates = (Array.isArray(body?.rows) ? body.rows : []).map((r) => (Array.isArray(r) ? r[0] : null))
      return {
        asOf: maxIsoDate(dates),
        source: [noteSource('gpu-rent-history', 'scripts/gpu-rent.mjs', null)],
        status: 'complete',
      }
    },
  },
  'finra-short-volume.json': finraShortVolumeSpec,
  'finra-ats-weekly.json': finraAtsWeeklySpec,
  'us-market-breadth.json': marketBreadthSpec,
  'us-market-slices.json': marketSlicesSpec,
  'earnings-calendar.json': earningsCalendarSpec,
  'portfolio-prices/index.json': portfolioIndexSpec,
  'sp500-members.json': sp500MembersSpec,
  'factorlab.json': factorlabSpec,
}
export const patterns = [
  [/^portfolio-prices\/(?!index\.json$)[A-Z0-9.-]+\.json$/, portfolioSeriesSpec],
]
