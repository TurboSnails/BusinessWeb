// A 股「三方平台」页签数据（开盘啦 kpl-*、同花顺 ths-*、今天几星 jixing-*、中国市场 cn-market-*、短线情绪 market-mood*、
// ETF etf-flow / etf-technical-latest / etf-timing）的统一外壳规则，由 dataset-specs.mjs 并入注册表。
//
// 这些文件原本都是对象：外壳并列在顶层（inline），原有键（version、asOf、date、sources、series…）不动，旧读法照常可用。
// - asOf：载荷里的真实观测日（多数是 asOf，异动 / 时间线 / 互动问答是 date，涨停历史是 to）；
// - source：载荷 sources[] 逐条映射（没有 id 的用 label），取数时间写本次生成时间；东财日 K 改走腾讯备用时追加一条 tencent-kline；
// - status：只在载荷自己声明了整块失败时写 partial（板块页 sectionErrors 里除 etf 外的键、海外 overseasError、黄金 goldError、
//   信号 errors、公告 reportsError、港股通四块缺块、指数切片落后），工作流产物检查（scripts/lib/workflow-outputs.mjs）
//   把 partial 判为失败；板块关联 ETF 与深交所境外 IP 被拒这类已知长期降级不算 partial（产物检查里另有 degraded 提示）；
// - units：只声明主要数值字段的现状口径；3.6 本轮改了三处（见下方 schemaVersion 2 的三个文件），其余换算成原值的工作见 TODO 3.6。
// 允许滞后：日更页签 3 个交易日（与巡检 dailyQuote、kpl-stock 一致）；按周几轮换的互动问答分片 8 个自然日；逐日归档的几星日报不再更新。
import { META_KEYS, isDatasetEnvelope, maxIsoDate } from './dataset-envelope.mjs'
import { TENCENT_KLINE, recordedKlineSources } from './em-kline.mjs'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isoOrNull = v => (typeof v === 'string' && ISO_DATE.test(v.slice(0, 10)) ? v.slice(0, 10) : null)
const nonEmpty = v => (Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.keys(v).length > 0 : Boolean(v))

/**
 * inline 外壳文件去掉外壳专有字段后的载荷（asOf / generatedAt 原本就是载荷字段，保留）；旧文件原样返回。
 * 生产脚本拿上一份文件和本次结果比「内容变没变」时用。
 */
const PAYLOAD_KEYS = new Set(['asOf', 'generatedAt'])
export function inlinePayload(json) {
  if (!isDatasetEnvelope(json)) return json
  return Object.fromEntries(Object.entries(json).filter(([key]) => PAYLOAD_KEYS.has(key) || !META_KEYS.includes(key)))
}

/** 载荷 sources[] → 外壳 source[]（id 取 id，没有时取 label；同 id 去重） */
export function sourcesOf(payload, fallback) {
  const fetchedAt = typeof payload?.generatedAt === 'string' ? payload.generatedAt : null
  const seen = new Set()
  const out = []
  for (const [i, s] of (Array.isArray(payload?.sources) ? payload.sources : []).entries()) {
    if (!s || typeof s !== 'object') continue
    let id = String(s.id ?? s.label ?? `source-${i + 1}`).trim() || `source-${i + 1}`
    if (seen.has(id)) id = `${id}#${i + 1}`
    seen.add(id)
    out.push({ id, url: typeof s.url === 'string' ? s.url : null, fetchedAt })
  }
  if (out.length) return out
  return (fallback ?? [{ id: 'site-script', url: null }]).map(s => ({ ...s, fetchedAt }))
}

/** 本次运行里东财日 K 是否改走过腾讯：是则追加一条 tencent-kline（与东财那条并列，说明有序列来自备用源；条数见运行日志） */
function klineFallbackSource(payload) {
  const used = recordedKlineSources().tencent ?? 0
  if (!used) return []
  return [{ id: 'tencent-kline', url: TENCENT_KLINE, fetchedAt: typeof payload?.generatedAt === 'string' ? payload.generatedAt : null }]
}

/**
 * 页签文件规则工厂。opts：
 *   asOf(payload) 数据日；partial(payload) 是否 partial；fallbackSources 载荷没有 sources[] 时的来源；
 *   其余（calendar、expectedLagDays、frequency、currency、units、indent、schemaVersion、serialize）直接进规则。
 */
function tab({
  asOf = p => p?.asOf, partial = () => false, fallbackSources, klineFallback = false,
  calendar = 'cn', expectedLagDays = 3, frequency = 'daily', currency = 'CNY', units = {}, indent = 0, schemaVersion = 1, serialize,
} = {}) {
  return {
    shape: 'inline', schemaVersion, frequency, calendar, expectedLagDays, currency, units, indent, serialize,
    derive(payload) {
      return {
        asOf: isoOrNull(asOf(payload)),
        source: [...sourcesOf(payload, fallbackSources), ...(klineFallback ? klineFallbackSource(payload) : [])],
        status: partial(payload) ? 'partial' : 'complete',
      }
    },
  }
}

// ---------------------------------------------------------------- 开盘啦

const kpl = {
  'short-term-theme.json': tab({
    currency: null,
    units: {
      'composite.score|today|prev|groups[].score|items[].rank': '0–100（分位）', 'composite.items[].value': 'amtChg / zt / dt / seal / lb / promo 为比例（0.1 = 10%），top 为板数，amt5 / tov5 为 %',
      'mood.score|scoreRank': '0–100（分位）', 'mood.prevLimitUpToday|leaders[].fromPeak|stirring.rows[].share|baseShare|ret20': '%',
    },
  }),
  'kpl-abnormal.json': tab({
    asOf: p => p?.date, klineFallback: true,
    units: {
      'indices[].pct': '%', 'triggered[].pct': '%', 'triggered[].dev1|dev3|dev10|dev30|trigDev': '%（偏离值）',
      'nearUp[].up3.need': '%', 'nearUp[].up3.price': 'CNY', 'lhb.rows[].value': '%（按 cat：偏离值 / 涨跌幅 / 振幅 / 换手率）',
      'lhb.stats.precision|recall': '%',
    },
  }),
  'kpl-auction.json': tab({
    // 个股或两市合计没取到就算 partial：2026-12 有三周个股一直是空的，日期照常更新，没人发现
    partial: p => !nonEmpty(p?.stocks) || Boolean(p?.unavailable?.market),
    units: {
      'market.auctionAmount|closeAuctionAmount|dayAmount': 'CNY', 'stocks[].auctionAmount|dayAmount': 'CNY',
      'history[].auctionAmount|closeAuctionAmount|dayAmount': '亿元（CNY；与顶层同名字段的元不同，待 3.6 统一）',
      '*.auctionShare|closeAuctionShare': '%', '*.auctionRatio': 'ratio（较上一交易日竞价额的倍数）', '*.auctionPct|closePct|afterAuctionPct': '%',
    },
  }),
  'kpl-daban.json': tab({
    units: {
      'zt[].fund|amount|floatCap': 'CNY', 'zb[].amount|floatCap': 'CNY', '*.pct|turnover|amplitude|openPct': '%',
      'summary.sealRate|auctionAvg': '%', 'zt[].gene.*Rate': '%',
    },
  }),
  'kpl-daban-history.json': tab({ asOf: p => p?.to, currency: null, units: { 'days[]': '[日期, …] 元组，见 src/features/kpl-daban/model.ts' } }),
  'kpl-disclosure.json': tab({
    klineFallback: true,
    units: {
      'disclosure.items[].profit|profitLow|profitHigh': 'CNY', 'disclosure.items[].yoy|yoyLow|yoyHigh': '%',
      'block.amount': 'CNY', 'block.items[].amount': 'CNY', 'block.items[].premium|freeRatio': '%', 'holders.*[].change|cum': '%',
    },
  }),
  'kpl-funds-history.json': tab({
    units: { 'history[].main|small|medium|large|superLarge': 'CNY' },
  }),
  'kpl-funds.json': tab({
    indent: 2,
    units: { 'history[].main|small|medium|large|superLarge': 'CNY', 'stocks.*[].main|superLarge|large|amount': 'CNY', '*.mainRatio|pct': '%' },
  }),
  'kpl-holders.json': tab({
    units: {
      'margin.totals.balance|net|net5': 'CNY', 'margin.*[].balance|buy|repay|net|floatCap': 'CNY', 'margin.*[].growth|ratio|pct': '%',
      'funds.totalValue': 'CNY', 'funds.*[].value|changeValue': 'CNY', 'funds.*[].shares|change': '股', 'investors.list[].items[].ratio': '%',
    },
  }),
  'kpl-irm.json': tab({ units: { 'days[].hot[].chg': '%' } }),
  'kpl-lhb.json': tab({
    units: { 'latest.stocks[].amount|buy|sell|net|instNet': 'CNY', 'latest.stocks[].pct|turnover|dealRatio|netRatio': '%', 'history[].net|instNet|hkNet': 'CNY' },
  }),
  'kpl-plates.json': tab({
    // 关联 ETF 是附加块：脚本失败时只记 sectionErrors.etf 并沿用同日上一份，主板块仍完整，不因此标 partial（否则 kpl-tabs 整任务失败）
    partial: p => {
      const errs = p?.sectionErrors
      if (!errs || typeof errs !== 'object') return false
      return Object.keys(errs).some(k => k !== 'etf')
    },
    units: {
      'industry|concept|region[].amount|mainNet': '亿元（CNY）', 'industry|concept|region[].mainNetPct|pct|upRatio': '%',
      'industry|concept[].strength': '0–100 分', 'trend[].r5|r20': '%', 'etf.boards[].amount': '亿元（CNY）',
    },
  }),
  'kpl-rank.json': tab({
    units: {
      'stockRange.windows[].gain|loss[].value': '%', 'stockRange.nets[].inflow|outflow[].value': 'CNY（与 windows 同名字段单位不同）',
      'boards.*.rows[].net1|net5|net10|net20': 'CNY', 'boards.*.rows[].r5|r10|r20|pct': '%', 'inst.windows[].buy|sell|net': 'CNY',
    },
  }),
  'kpl-sector-flow.json': tab({
    units: {
      'industry|concept[].in|out|net[]|amt[]': '亿元（CNY）', 'industry|concept[].pct[]': '%', 'industry|concept[].leader.pct': '%',
    },
  }),
  'kpl-review.json': tab({ klineFallback: true, units: { 'summary.sealRate|brokenRate|yztProfit|firstToSecond|openHighRate|yztAvg|openAvg': '%', 'history[].sealRate|brokenRate': '%' } }),
  'kpl-timeline.json': tab({ asOf: p => p?.date, units: { 'indices[].open|close|prevClose': '点', 'indices[].pct|openPct|amp': '%', 'slots[].shChange|shEnd': '%' } }),
}
const kplIrmDay = tab({
  // 按周几轮换（kpl-irm-mon … -sun），每个分片一周重写一次
  asOf: p => p?.date, frequency: 'weekly', calendar: 'days', expectedLagDays: 8, currency: null, units: { 'quotes.d.*[0]': '%（当日涨跌幅）' },
  fallbackSources: [
    { id: 'irm-cninfo', url: 'https://irm.cninfo.com.cn/views/interactiveAnswer' },
    { id: 'sns-sseinfo', url: 'https://sns.sseinfo.com/' },
  ],
})

// ---------------------------------------------------------------- 同花顺

const ths = {
  'ths-mood.json': tab({
    units: {
      'latest.amount|amountPrev': '亿元（CNY，沪深两市）', 'history[].amount': '亿元（CNY）', 'amountHistory[].total': '亿元（CNY）',
      'latest.ztList[].fund': '亿元（CNY）', 'latest.ztList[].fcb': 'ratio（封单额 ÷ 成交额）', 'latest.sealRate|premium|openPremium|medianPct': '%',
      'latest.emotion': '0–100 分',
    },
  }),
  // 顶层原有的 source（'report' | 'snapshot'，当日逐日估值表还是收盘快照）与外壳 source 撞名，改名 valueSource
  'ths-tab-cbond.json': tab({
    klineFallback: true,
    units: {
      'rows[].price|convValue|bondValue|stockPrice|convPrice': 'CNY', 'rows[].remain': 'CNY', 'rows[].premium|pct|stockPct|ytm': '%',
      'issues[].scale': '亿元（CNY）', 'issues[].winRate': '%', 'summary.avgPremium|medianPremium': '%',
    },
  }),
  'ths-tab-datacenter.json': tab({
    klineFallback: true, partial: p => Boolean(p?.reportsError),
    units: {
      'lift.*.rows[].shares|able': '万股', 'lift.*.rows[].cap': 'CNY', 'lift.*.rows[].ratio|totalRatio': '%', 'holders.rows[].shares': '万股',
      'holders.rows[].amount': 'CNY', 'pledge.rows[].shares': '万股', 'pledge.rows[].cap': 'CNY', 'goodwill.rows[].goodwill|equity': 'CNY',
      'buyback.rows[].low|high|amount': 'CNY', '*.ratio': '%',
    },
  }),
  'ths-tab-etf.json': tab({
    klineFallback: true,
    units: {
      'broad.list[].shares|sharesChg': '份', 'broad.list[].scale|flow1|flow5|flow20': 'CNY', 'broad.history[].flow': 'CNY',
      'market.categories[].flow1|flow5|flow20': 'CNY', 'broad.list[].close': 'CNY',
    },
  }),
  // schemaVersion 2（2026-12-01，3.6）：south.history 由百万港元改存港元原值，与 top10 / 持股 / 卖空同一口径
  'ths-tab-hk.json': tab({
    schemaVersion: 2, currency: null, klineFallback: true,
    // AH 的港元中间价若是 fx.json 尚未刷新到当天时的上一期（ah.fx.stale），也记 partial，不静默
    partial: p => ['south', 'ah', 'holdings', 'short'].some(k => p?.[k] === null) || p?.ah?.fx?.stale === true,
    units: {
      'south.history[].net|netSh|netSz|buy|sell|turnover': 'HKD', 'south.top10.*[].buy|sell|total|net': 'HKD',
      'ah.rows[].premium': '%', 'ah.fx.rate': 'CNY per HKD', 'holdings.*[].ratio': '%（占已发行股份）', 'holdings.*[].ratioChg': '百分点',
      'holdings.*[].cap|capChg': 'HKD', 'short.*.short|turnover': 'HKD', 'short.*.ratio': '%',
    },
  }),
  'ths-tab-industry.json': tab({
    klineFallback: true, currency: null,
    units: { 'industry.rows[].pe|pb': '倍', 'industry.rows[].dy|npYoy|revYoy|roe|ret20|ret60': '%', 'industry.rows[].peP5|pbP5|score': '0–100', 'method.coverage': 'ratio', 'contribution[].points': '点' },
  }),
  'ths-tab-market.json': tab({
    partial: p => Boolean(p?.overseasError), currency: null,
    units: {
      'valuation[].pe|pb': '倍', 'valuation[].dp': '%', 'valuation[].peP5|peP10': '0–100（分位）',
      'supply.lift.total': '亿元（CNY）', 'supply.financing[].ipo|seo|cb': '亿元（CNY）', 'supply.funds[].shares|equityShares': '亿份', 'overseas.items[].boards[].flow': '亿元（CNY）',
    },
  }),
  'ths-tab-screener.json': tab({ currency: null, units: { 'breadth[].above20|above60': '%', 'breadth[].ratio': 'ratio（上涨 ÷ 下跌家数）' } }),
}

// ---------------------------------------------------------------- 今天几星

const JIXING_ROW_UNITS = { 'rows[].pe|pb': '倍', 'rows[].pePct|pbPct': 'ratio（0–1 分位）', 'rows[].changePct': '%' }
const jixingDailySpec = tab({ currency: null, units: JIXING_ROW_UNITS })
const jixing = {
  'jixing-daily.json': tab({ asOf: p => p?.latest?.asOf ?? maxIsoDate(p?.dates ?? []), currency: null, fallbackSources: [{ id: 'jixing-table', url: 'data/jixing-table.json' }], units: { 'latest.rows[].pe|pb': '倍', 'latest.rows[].pePct|pbPct': 'ratio（0–1 分位）' } }),
  'jixing-global.json': tab({
    // 载荷 asOf 优先；缺省时取港股/全球行与黄金的最新观测日，避免 scrub 重写后外壳 asOf=null
    asOf: p => p?.asOf ?? maxIsoDate([
      ...(p?.hk?.rows ?? []).map(r => r?.date),
      ...(p?.global?.rows ?? []).map(r => r?.date),
      p?.gold?.date,
    ]),
    partial: p => Boolean(p?.goldError), currency: null,
    units: { '*.rows[].pe': '倍', '*.rows[].dy': '%', '*.rows[].pePct|dyPct|valPct': '0–100（分位）', 'gold.price': 'USD/oz', 'gold.realYield.value': '%' },
  }),
  'jixing-signals.json': tab({ partial: p => nonEmpty(p?.errors), currency: null, units: { 'indicators[].value': '见各条 unit 字段', 'indicators[].pct': '0–100（分位）', 'indicators[].extra[].value': '展示文本（数值与单位写在同一字符串里）' } }),
  'jixing-star.json': tab({ currency: null, units: { 'inputs.*.pct': '0–100（分位）', 'inputs.*.sub': 'ratio（0–1）', 'inputs.erp.value|median|y10|ey': '%', 'neutral.cheapness': 'ratio（0–1）' } }),
  // schemaVersion 2（2026-12-01，3.6）：rows[].dp 股息率由百分数改存小数，与同一行的 roe、pePct 一致
  'jixing-table.json': tab({ schemaVersion: 2, currency: null, units: { 'rows[].pe|pb': '倍', 'rows[].dp': 'ratio（股息率，小数）', 'rows[].roe': 'ratio（PB ÷ PE）', 'rows[].pePct|pbPct': 'ratio（0–1 分位）' } }),
  'jixing-threshold.json': tab({ currency: null, units: { 'rows[].current|lowLine|highLine': '倍', 'rows[].pct': 'ratio（0–1 分位）', 'rows[].distLowPct|distHighPct': 'ratio（距阀值的相对距离，小数）' } }),
}
const jixingTableHist = tab({ currency: null, fallbackSources: [{ id: 'jixing-table', url: 'data/jixing-table.json' }], units: { 'peSeries[][1]|pbSeries[][1]': '倍', 'peRefs[]|pbRefs[]': '倍' } })
// 几星日报逐日归档（jixing-daily-YYYY-MM-DD.json）：写好后不再更新
const jixingDailyArchive = { ...jixingDailySpec, frequency: 'static', calendar: 'days', expectedLagDays: 36500 }

// ---------------------------------------------------------------- 中国市场、短线情绪

const SERIES_UNIT_FALLBACK = [{ id: 'cn-market-data', url: 'scripts/cn-market-data.mjs' }]
const cnMarketDataSpec = {
  ...tab({ currency: null, indent: 2 }),
  derive(body) {
    const series = Object.entries(body?.series ?? {})
    const hosts = new Map()
    for (const [, s] of series) if (typeof s?.source === 'string' && /^https?:/.test(s.source)) {
      try { const host = new URL(s.source).host; if (!hosts.has(host)) hosts.set(host, s.source) } catch { /* 非网址 */ }
    }
    return {
      // 各序列频率不同（月频宏观、T+1 两融），数据日取日频序列里最新的一天；逐项是否更新由产物检查按序列判
      asOf: maxIsoDate(series.map(([, s]) => (Array.isArray(s?.history) ? s.history.at(-1)?.[0] : null))),
      source: hosts.size ? [...hosts].map(([id, url]) => ({ id, url, fetchedAt: null })) : SERIES_UNIT_FALLBACK.map(s => ({ ...s, fetchedAt: null })),
      units: Object.fromEntries(series.filter(([, s]) => typeof s?.unit === 'string').map(([key, s]) => [`series.${key}.history[][1]`, s.unit])),
      status: 'complete',
    }
  },
}
const cnMarketSlicesSpec = {
  ...tab({ currency: null }),
  derive(body) {
    const slices = Array.isArray(body?.slices) ? body.slices : []
    const last = slices.map(s => (Array.isArray(s?.history) ? s.history.at(-1)?.[0] : null))
    const asOf = maxIsoDate(last)
    const hosts = new Map()
    for (const s of slices) if (typeof s?.source === 'string' && /^https?:/.test(s.source)) {
      try { const host = new URL(s.source).host; if (!hosts.has(host)) hosts.set(host, s.source) } catch { /* 非网址 */ }
    }
    return {
      asOf,
      source: [...(hosts.size ? [...hosts].map(([id, url]) => ({ id, url, fetchedAt: body?.generatedAt ?? null })) : [{ id: 'cn-market-slices', url: 'scripts/cn-market-slices.mjs', fetchedAt: body?.generatedAt ?? null }]), ...klineFallbackSource(body)],
      units: { 'slices[].history[][1]': '点', 'slices[].volume[][1]': '亿元（CNY）', 'slices[].valuation.value': '倍（PE）', 'slices[].valuation.pct': '0–100（分位）' },
      // 产物检查要求每个切片都更新到最新：有切片落后最新一天即 partial
      status: asOf && last.some(d => !d || d < asOf) ? 'partial' : 'complete',
    }
  },
}
const moodUnits = {
  'latest.amount.*': '亿元（CNY）', 'amountHistory[].*': '亿元（CNY）', 'margin[].balance': '亿元（CNY）', 'margin[].ratio': '%',
  'latest.sealRate|brokenRate|mood|medianPct': '%', 'latest.lbStrength|composite': '0–100 分',
}

// ---------------------------------------------------------------- ETF

const etf = {
  // schemaVersion 2（2026-12-01，3.6）：flow_all / flow_broad / kpi 由亿元改存元原值，与 ths-tab-etf 的 flow 同一口径
  'etf-flow.json': tab({
    schemaVersion: 2, indent: 2, asOf: p => p?.series?.at?.(-1)?.date,
    fallbackSources: [
      { id: '10jqka-etf-flow', url: 'https://fund.10jqka.com.cn/quotation/data/query/gateway/cache/v2/line' },
      { id: 'sina-sh000001-kline', url: 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData' },
    ],
    units: { 'series[].flow_all|flow_broad': 'CNY', 'series[].index': '点（上证指数）', 'kpi.*.yesterday|cum60': 'CNY' },
  }),
  'etf-technical-latest.json': tab({
    partial: p => nonEmpty(p?.errors), indent: 2,
    fallbackSources: [{ id: 'tencent-fqkline', url: TENCENT_KLINE }],
    units: { 'records[].close|previousClose|ma*': 'CNY', 'records[].*.changePct|return20SessionsPct': '%', 'records[].*.rsi': '0–100' },
  }),
  // 作者「我用的规则」第④条：4 只宽基 ETF 的同一规则信号（影子运行脚本顺带算，不进冻结名单与存档快照）
  'etf-timing-broad.json': tab({
    asOf: p => p?.asOf, partial: p => nonEmpty(p?.missing),
    fallbackSources: [{ id: 'etf-strategy-oos', url: 'scripts/research/etf-strategy-oos/broad.mjs' }],
    units: { 'items[].close': 'CNY' },
  }),
  'etf-timing.json': tab({
    asOf: p => p?.latest?.asOf, partial: p => p?.latest?.complete === false,
    fallbackSources: [{ id: 'etf-strategy-oos', url: 'scripts/research/etf-strategy-oos/publish.mjs' }],
    units: { 'latest.items[].close': 'CNY', 'research.results[].windows.*.*.total|annual|dd': '%' },
  }),
}

// ETF 主升浪（子目录 public/data/etf-uptrend/）：detail 是「代码 → 区间/原因」映射，放进 data；其余 inline
const UPTREND_SRC = [{ id: '10jqka-etf-uptrend', url: 'https://fund.10jqka.com.cn/thsjj-jj-fe-market-domain/uptrend-list/index.html#/' }]
// 载荷里的采集运行状态 status（{ last_run, last_success }）与外壳 status 同名：改名为 run（页面读 run，兼容旧文件的 status）
const etfUptrendIndex = {
  ...tab({
    asOf: p => p?.days?.at?.(-1)?.asof ?? p?.run?.last_success?.source_as_of ?? p?.days?.at?.(-1)?.d,
    fallbackSources: UPTREND_SRC, currency: null, indent: 2,
    units: { 'days[].n.*': '只', 'days[].asof': '来源截止日（行情日）' },
  }),
  rename: { status: 'run' },
}
// 每日存档：写定后不再更新，按冻结快照登记（不判过期；新鲜度看 index.json / detail.json），同今天几星每日存档
const etfUptrendDay = tab({
  asOf: p => p?.d, fallbackSources: UPTREND_SRC, currency: null, frequency: 'static', calendar: 'days', expectedLagDays: 36500,
  units: { 'rows[][2]': '标签位掩码（见 tag_keys）' },
})
const etfUptrendDetail = {
  shape: 'wrapped', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: null,
  units: { '*.periods[].period_rise|period_change': '%', '*.periods[].main_amount_in': 'CNY', '*.periods[].duration': '交易日' },
  indent: 0,
  derive(payload) {
    const fetchedAt = null
    return {
      asOf: maxIsoDate(Object.values(payload ?? {}).flatMap(d => (Array.isArray(d?.periods) ? d.periods.map(p => p?.end_day) : []))),
      source: UPTREND_SRC.map(s => ({ ...s, fetchedAt })),
      status: 'complete',
    }
  },
}
// etf-uptrend.yml 每周六重建历史，允许滞后一个交易周，节假日休市不计入。
const etfUptrendRecon = tab({
  asOf: p => p?.source_as_of, fallbackSources: UPTREND_SRC, currency: null,
  frequency: 'weekly', calendar: 'cn', expectedLagDays: 5,
  units: { 'periods.*[][2]': '%（period_rise）', 'checks[].real|recon|both': '只' },
})

export const CN_TAB_EXACT = {
  ...kpl,
  ...ths,
  ...jixing,
  'dividend-lowvol-lookthrough.json': tab({
    frequency: 'weekly', calendar: 'cn', expectedLagDays: 5,
    fallbackSources: [
      { id: 'csindex-H30269-H20269', url: 'https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=H30269' },
      { id: 'eastmoney-512890', url: 'https://fundf10.eastmoney.com/ccmx_512890.html' },
      { id: 'sse-512890', url: 'https://query.sse.com.cn/etfDownload/downloadETF2Bulletin.do?fundCode=512890' },
      { id: 'eastmoney-financials-dividends-market-cap-cgb', url: 'https://datacenter-web.eastmoney.com/api/data/v1/get' },
      { id: 'tencent-delisted-close', url: 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get' },
      { id: 'sina-600466-dividends', url: 'https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/600466.phtml' },
      { id: 'sina-000961-dividends', url: 'https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/000961.phtml' },
    ],
    units: {
      'params.erp|lambda[]|rf': 'ratio（0.01 = 1%）', 'params.rfDays': '交易日',
      'current.close|fair[]': '点', 'current.score[]': '0–100 分', 'current.pct.*': '%（比当前更便宜的周占比）',
      'current.vp[]|pe|peNormalized|peOfficial': '倍', 'current.impliedErp[]|dy|cgb10y|spread|rf|g|payout': 'ratio',
      'weekly[]': '[日期, 收盘点位, 中性评分（0–100 分）, 低/中/高 V/P（三列，倍）, PE（倍）, 股息率（%）, 利差（%）, 正常化 PE（倍）]',
      'sectors[].weight': 'ratio', 'sectors[].vp|ttmPe|normPe': '倍',
      'constituents[].mv|ttm|normProfit': '元（CNY）', 'constituents[].pe|pb|vp[]|fairPb': '倍',
      'constituents[].weight|dy|sustainRoe|payout|cashCover|growth|bank.*': 'ratio',
      'drift.snapshots[].sectors[].weight|drift.turnover[].weightReplaced': 'ratio', 'drift.snapshots[].fairPe': '倍',
      'drift.turnover[].namesReplaced|checks.holdingsCount': '只',
      'sensitivity.erp[]': '%', 'sensitivity.lambda[]': 'ratio', 'sensitivity.vp[][]': '倍（行 ERP、列 λ）',
      'afterwards.horizonWeeks|buckets[].weeks': '周', 'afterwards.buckets[].medianTr|worstTr|bestTr': 'ratio（全收益）',
      'checks.peVsOfficial.medianAbsPct|maxAbsPct': '%（总市值合计 / TTM 利润合计）',
      'checks.peWeightedVsOfficial.medianAbsPct|maxAbsPct': '%（按持仓权重）', 'checks.coverage.min': 'ratio',
      'checks.stale[].date': '最后市值日（YYYY-MM-DD）', 'checks.dropped[].reason': '最新周剔除原因（文本）',
    },
  }),
  'cn-market-data.json': cnMarketDataSpec,
  'cn-money-credit.json': tab({
    frequency: 'monthly', calendar: 'days', expectedLagDays: 50, indent: 2,
    units: { 'years.*.months[][1..3]': '亿元（社融增量、企事业单位中长期贷款余额、住户中长期贷款余额）', 'gdp.*': '亿元' },
    fallbackSources: [
      { id: 'pbc', url: 'https://www.pbc.gov.cn/diaochatongjisi/116219/index.html' },
      { id: 'gdp', url: 'https://data.eastmoney.com/cjsj/gdp.html' },
    ],
  }),
  'cn-market-slices.json': cnMarketSlicesSpec,
  'market-mood.json': tab({ units: moodUnits }),
  'market-mood-margin.json': tab({
    fallbackSources: [{ id: 'eastmoney-rzrq', url: 'https://data.eastmoney.com/rzrq/total.html' }],
    units: { 'rows[][1]': '亿元（CNY，融资余额）', 'rows[][2]': '%（融资余额占流通市值）', 'rows[][3]': '点（沪深300）' },
  }),
  ...etf,
  'etf-uptrend/index.json': etfUptrendIndex,
  'etf-uptrend/detail.json': etfUptrendDetail,
  'etf-uptrend/reconstructed.json': etfUptrendRecon,
}

export const CN_TAB_PATTERNS = [
  [/^kpl-irm-(mon|tue|wed|thu|fri|sat|sun)\.json$/, kplIrmDay],
  [/^jixing-table-hist-[0-9A-Za-z]+\.json$/, jixingTableHist],
  [/^jixing-daily-\d{4}-\d{2}-\d{2}\.json$/, jixingDailyArchive],
  [/^etf-uptrend\/days\/\d{4}-\d{2}-\d{2}\.json$/, etfUptrendDay],
]
