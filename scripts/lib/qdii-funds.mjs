// QDII / 跨境基金日更（TODO 3.7，L-112 要用）的纯函数：名单、腾讯行情解析、新浪日线 / 净值解析与核对、天天基金净值解析、历史合并、载荷组装。
// 生产脚本 scripts/qdii-funds.mjs；数据文件 public/data/qdii-funds.json。
//
// 口径：
//   premium      = 场内收盘 ÷ 同一估值日单位净值 − 1（L-112 SPEC 的定义）。QDII 净值 T+1~T+2 才公布，所以最近一两天为 null，下次运行补上；
//   premiumIopv  = 场内收盘 ÷ 收盘时 IOPV − 1。IOPV（基金份额参考净值）交易时段每 15 秒由交易所发布，QDII 的 IOPV 按上一估值日净值
//                  加估算涨跌，取的是腾讯行情最后一笔（第 78 项；第 77 项是腾讯算的溢价率 %，第 81 项是最新已公布净值）；
//   navPremium   = 场内收盘 ÷ 最新已公布净值 − 1（净值日早于收盘日，只作参考，日期写在 navDate）。
// 比例一律存小数（0.0995 = 9.95%）。
// 来源风险：腾讯行情、天天基金净值都是非官方接口（无密钥、无服务协议，字段位置可能变）；官方口径是基金公司公告的净值与
// 交易所发布的 IOPV。天天基金与东财同属一家，见 docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md。
// 降风险：场内收盘价腾讯为主、新浪日线备用（备用当天没有 IOPV）；单位净值天天基金为主、新浪基金净值只核对、不改读数。

/**
 * 站内引用到的 QDII / 跨境基金（refs 写引用位置，scripts/qdii-funds.test.mjs 核对引用确实存在）。
 * kind：etf = 场内交易（有溢价、IOPV）；lof = 上市型开放式基金（场内行情可能没有，没有时只记净值）；otc = 只能场外按净值申赎（只有净值与申购状态）。
 */
export const QDII_UNIVERSE = [
  { code: '513500', exchange: 'sh', kind: 'etf', tracks: '标普 500', market: 'us', refs: ['docs/research/qdii-premium-2026-11-30/SPEC.md', 'src/features/strategy-lab/data/strategy-ranking.ts', 'src/data/broadEtf.json'] },
  { code: '513100', exchange: 'sh', kind: 'etf', tracks: '纳斯达克 100', market: 'us', refs: ['docs/research/qdii-premium-2026-11-30/SPEC.md', 'src/features/strategy-lab/data/strategy-ranking.ts', 'src/features/strategy-lab/EtfRotationCnStudy.tsx', 'src/data/etfGuide.ts'] },
  { code: '159655', exchange: 'sz', kind: 'etf', tracks: '标普 500', market: 'us', refs: ['src/data/broadEtf.json'] },
  // 境内能买的标普 500 基金一只不落：溢价各不相同，方案里那笔钱等的是最低的一只
  { code: '513650', exchange: 'sh', kind: 'etf', tracks: '标普 500', market: 'us', refs: ['src/features/investment-plan/ownerPlanDomestic.ts'] },
  { code: '159612', exchange: 'sz', kind: 'etf', tracks: '标普 500', market: 'us', refs: ['src/features/investment-plan/ownerPlanDomestic.ts'] },
  { code: '161125', exchange: 'sz', kind: 'lof', name: '标普500LOF易方达', tracks: '标普 500', market: 'us', refs: ['src/features/investment-plan/ownerPlanDomestic.ts'] },
  { code: '159941', exchange: 'sz', kind: 'etf', tracks: '纳斯达克 100', market: 'us', refs: ['src/data/broadEtf.json', 'src/data/notes.ts'] },
  { code: '513300', exchange: 'sh', kind: 'etf', tracks: '纳斯达克 100', market: 'us', refs: ['src/data/broadEtf.json'] },
  { code: '159632', exchange: 'sz', kind: 'etf', tracks: '纳斯达克 100', market: 'us', refs: ['src/data/broadEtf.json'] },
  { code: '159509', exchange: 'sz', kind: 'etf', tracks: '纳指科技', market: 'us', refs: ['src/data/industryEtf.json', 'src/features/strategy-lab/data/etf-timing-periods.json'] },
  { code: '513290', exchange: 'sh', kind: 'etf', tracks: '纳指生物科技', market: 'us', refs: ['src/data/industryEtf.json'] },
  { code: '159529', exchange: 'sz', kind: 'etf', tracks: '标普消费', market: 'us', refs: ['src/data/industryEtf.json'] },
  { code: '159518', exchange: 'sz', kind: 'etf', tracks: '标普油气', market: 'us', refs: ['src/data/industryEtf.json', 'src/features/strategy-lab/data/etf-timing-periods.json'] },
  { code: '513660', exchange: 'sh', kind: 'etf', tracks: '恒生指数', market: 'hk', refs: ['src/data/broadEtf.json'] },
  { code: '159920', exchange: 'sz', kind: 'etf', tracks: '恒生指数', market: 'hk', refs: ['src/data/broadEtf.json'] },
  { code: '513130', exchange: 'sh', kind: 'etf', tracks: '恒生科技', market: 'hk', refs: ['src/data/industryEtf.json', 'src/features/strategy-lab/data/etf-timing-periods.json'] },
  { code: '513180', exchange: 'sh', kind: 'etf', tracks: '恒生科技', market: 'hk', refs: ['src/features/strategy-lab/data/etf-timing-periods.json', 'src/data/notes.ts'] },
  { code: '513050', exchange: 'sh', kind: 'etf', tracks: '中概互联网', market: 'hk', refs: ['src/data/industryEtf.json', 'src/features/strategy-lab/data/etf-timing-periods.json'] },
  { code: '513120', exchange: 'sh', kind: 'etf', tracks: '港股创新药', market: 'hk', refs: ['src/data/industryEtf.json'] },
  { code: '159892', exchange: 'sz', kind: 'etf', tracks: '恒生医药', market: 'hk', refs: ['src/data/industryEtf.json'] },
  { code: '513310', exchange: 'sh', kind: 'etf', tracks: '中韩半导体', market: 'other', refs: ['src/data/industryEtf.json'] },
  { code: '159687', exchange: 'sz', kind: 'etf', tracks: '亚太精选', market: 'other', refs: ['src/features/strategy-lab/data/etf-timing-periods.json'] },
  { code: '050025', exchange: null, kind: 'otc', name: '博时标普500ETF联接A', tracks: '标普 500（513500 的联接基金）', market: 'us', refs: ['docs/research/qdii-premium-2026-11-30/SPEC.md', 'src/features/strategy-lab/data/strategy-ranking.ts'] },
  // 160213：深交所代码，但腾讯、新浪 2026-12 都查不到场内行情，按场外处理；哪天有了场内行情会自动带出溢价
  { code: '160213', exchange: 'sz', kind: 'lof', name: '国泰纳斯达克100指数(QDII-LOF)', tracks: '纳斯达克 100（不是 513100 的联接）', market: 'us', refs: ['docs/research/qdii-premium-2026-11-30/SPEC.md'] },
]

const ISO = /^\d{4}-\d{2}-\d{2}$/
const num = v => {
  const n = Number(v)
  return v === '' || v == null || !Number.isFinite(n) ? null : n
}
/** 比例保留 6 位小数（0.0001% 精度足够，免得写出 17 位尾数） */
export const ratio = n => (n == null || !Number.isFinite(n) ? null : Math.round(n * 1e6) / 1e6)
const premiumOf = (close, base) => (close > 0 && base > 0 ? ratio(close / base - 1) : null)

/** 腾讯行情字段数组（qt 数组或 v_xxx="..." 按 ~ 拆开）→ 最新一笔：名称、最新价、时分秒、IOPV、最新净值 */
export function parseTencentQuote(fields) {
  if (!Array.isArray(fields) || fields.length < 82) throw new Error('腾讯行情字段不足（不是基金行情，或字段位置变了）')
  const t = String(fields[30] ?? '')
  const date = /^\d{14}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : null
  const hhmmss = /^\d{8}(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$/.test(t) ? Number(t.slice(8)) : null
  // 字段 3 是「最新价」，收盘后才等于收盘价；盘中不能当收盘
  const last = num(fields[3])
  const iopv = num(fields[78])
  return {
    name: String(fields[1] ?? '').trim() || null,
    date,
    hhmmss,
    last: last > 0 ? last : null,
    /** @deprecated 兼容旧测试：等同 last，真正收盘请走 settleSessionQuote */
    close: last > 0 ? last : null,
    iopv: iopv > 0 ? iopv : null,
    vendorPremiumPct: num(fields[77]),
    latestNav: num(fields[81]) > 0 ? num(fields[81]) : null,
  }
}

/**
 * 盘中：若最新日线就是报价日（当日未收盘 bar），剔除后再取前一交易日。
 * 收盘后保留当日 bar。
 */
export function settledDailyBars(daily, quote, { closeHHMMSS = 150000 } = {}) {
  const bars = (daily ?? []).filter(r => r?.[0] && r[1] > 0)
  const afterClose = quote?.hhmmss != null && quote.hhmmss >= closeHHMMSS
  if (afterClose || !quote?.date || !bars.length) return bars
  if (bars[bars.length - 1][0] === quote.date) return bars.slice(0, -1)
  return bars
}

/**
 * 只在「收盘后」且「报价日 = 最新日线日」时采信行情最新价与 IOPV；否则用日线收盘、清空 IOPV。
 * 盘中若最后一条日线就是当日未收盘 bar，先剔除再取前一交易日。
 * A 股 / 跨境 ETF 常规收盘 15:00 → hhmmss >= 150000。
 */
export function settleSessionQuote(quote, daily, { closeHHMMSS = 150000 } = {}) {
  const afterClose = quote?.hhmmss != null && quote.hhmmss >= closeHHMMSS
  const bars = settledDailyBars(daily, quote, { closeHHMMSS })
  const lastBar = [...bars].reverse().find(r => r?.[0] && r[1] > 0) ?? null
  if (!lastBar) return { date: null, close: null, iopv: null, source: 'none' }
  const sameDay = !!quote?.date && quote.date === lastBar[0]
  if (afterClose && sameDay && quote.last > 0) {
    return { date: quote.date, close: quote.last, iopv: quote.iopv ?? null, source: 'quote' }
  }
  return { date: lastBar[0], close: lastBar[1], iopv: null, source: 'daily' }
}

/** 腾讯 fqkline 返回 → { daily: [[date, close]], quote }（日线不复权，与 L-112 一致） */
export function parseTencentKline(body, symbol) {
  const entry = body?.data?.[symbol]
  if (!entry) throw new Error(`腾讯日线没有 ${symbol}`)
  const rows = entry.day ?? entry.qfqday ?? []
  const daily = rows.filter(r => ISO.test(r?.[0] ?? '') && num(r[2]) > 0).map(r => [r[0], num(r[2])])
  const qt = entry.qt?.[symbol] ?? body?.data?.[symbol]?.qt?.[symbol]
  return { daily, quote: qt ? parseTencentQuote(qt) : null }
}

/** 新浪日线 CN_MarketData.getKLineData → [[date, close]]，日期升序（未复权，与腾讯 day 同口径） */
export function parseSinaKline(body) {
  if (!Array.isArray(body)) throw new Error('新浪日线返回格式不对')
  return body
    .filter(r => ISO.test(r?.day ?? '') && num(r.close) > 0)
    .map(r => [r.day, num(r.close)])
    .sort((a, b) => a[0].localeCompare(b[0]))
}

/**
 * 两家日线共同核对采集时点。不能靠行情最新一笔的日期判断，因为它可能缺失或仍是上一日。
 * now 是 Date；北京 = UTC+8，无夏令时。
 */
export function dropUnsettledBar(daily, now = new Date(), { closeHHMM = 1500 } = {}) {
  const bj = new Date(now.getTime() + 8 * 3600_000)
  const today = bj.toISOString().slice(0, 10)
  const hhmm = bj.getUTCHours() * 100 + bj.getUTCMinutes()
  return daily.filter(row => row[0] < today || (row[0] === today && hhmm >= closeHHMM))
}

/** 新浪基金净值 CaihuiFundInfoService.getNav → [{ date, nav }]，日期升序（jjjz = 单位净值） */
export function parseSinaNav(body) {
  const code = body?.result?.status?.code
  if (code !== 0 && code !== '0') throw new Error(`新浪基金净值接口返回错误（status.code=${code ?? '缺失'}）`)
  const list = body?.result?.data?.data
  if (!Array.isArray(list)) throw new Error('新浪基金净值接口返回格式不对')
  return list
    .map(x => ({ date: String(x?.fbrq ?? '').slice(0, 10), nav: num(x?.jjjz) }))
    .filter(x => ISO.test(x.date) && x.nav > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * 两家净值按同一估值日核对：取最近最多 limit 个共同日期，相对差 > tol 记为不一致。
 * tol 默认 0.05%：净值四位小数的舍入差（如 2.348 对 2.3480）远小于它。只核对，不改任何读数。
 */
export function crossCheckNavs(primary, secondary, { tol = 0.0005, limit = 5 } = {}) {
  const sec = new Map((secondary ?? []).filter(n => n?.nav > 0).map(n => [n.date, n.nav]))
  const common = (primary ?? []).filter(n => n?.nav > 0 && sec.has(n.date)).sort((a, b) => a.date.localeCompare(b.date)).slice(-limit)
  const mismatches = common
    .filter(n => Math.abs(sec.get(n.date) / n.nav - 1) > tol)
    .map(n => ({ date: n.date, primary: n.nav, secondary: sec.get(n.date) }))
  return { checked: common.length, mismatches, noOverlap: common.length === 0 }
}

/** 天天基金 lsjz → [{ date, nav, accNav, purchase, redeem, dividend }]，日期升序 */
export function parseEastmoneyNav(body) {
  const list = body?.Data?.LSJZList
  if (!Array.isArray(list)) throw new Error('天天基金净值接口返回格式不对')
  return list
    .filter(x => ISO.test(x?.FSRQ ?? '') && num(x.DWJZ) > 0)
    .map(x => ({ date: x.FSRQ, nav: num(x.DWJZ), accNav: num(x.LJJZ), purchase: x.SGZT || null, redeem: x.SHZT || null, dividend: x.FHSP || null }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * 合并历史：previous 是上一份文件的 history（[[date, close, nav, premium, iopv]]），daily / navs / quote 是本次取到的。
 * 新取到的值覆盖同日旧值；IOPV 只有运行当时的最后一笔，所以只能逐日积累。保留最近 keep 行。
 */
export function mergeFundHistory(previous, { daily = [], navs = [], quote = null }, keep = 60) {
  const byDate = new Map()
  for (const row of previous ?? []) {
    if (!Array.isArray(row) || !ISO.test(row[0] ?? '')) continue
    byDate.set(row[0], { close: row[1] ?? null, nav: row[2] ?? null, iopv: row[4] ?? null })
  }
  const at = d => byDate.get(d) ?? byDate.set(d, { close: null, nav: null, iopv: null }).get(d)
  for (const [d, close] of daily) at(d).close = close
  for (const n of navs) at(n.date).nav = n.nav
  if (quote?.date && quote.iopv) at(quote.date).iopv = quote.iopv
  if (quote?.date && quote.close) at(quote.date).close = quote.close
  return [...byDate.keys()].sort().slice(-keep).map(d => {
    const r = byDate.get(d)
    return [d, r.close, r.nav, premiumOf(r.close, r.nav), r.iopv]
  })
}

/** 一只基金的条目：latest 摘要 + history；session 决定收盘价来源 */
export function buildFundEntry(spec, { daily = [], navs = [], quote = null, previous = null, expectedAsOf = null }) {
  const session = spec.kind === 'otc' ? { date: null, close: null, iopv: null, source: 'none' } : settleSessionQuote(quote, daily)
  const quoteForMerge =
    session.source === 'quote'
      ? { date: session.date, close: session.close, iopv: session.iopv }
      : session.close
        ? { date: session.date, close: session.close, iopv: null }
        : null
  // 盘中剔除当日未收盘日线，避免把盘中 bar 写进 history
  const dailyForMerge = spec.kind === 'otc' ? daily : settledDailyBars(daily, quote)
  const history = mergeFundHistory(previous?.history, { daily: dailyForMerge, navs, quote: quoteForMerge })
  const lastNav = navs.at(-1) ?? null
  const prevLatest = previous?.latest ?? {}
  // 最新已公布净值：天天基金为准，取不到时沿用上一份
  const nav = lastNav?.nav ?? prevLatest.nav ?? null
  const navDate = lastNav?.date ?? prevLatest.navDate ?? null
  const lastClose = [...history].reverse().find(r => r[1] != null)
  const lastSameDay = [...history].reverse().find(r => r[3] != null)
  const closeDate = session.date ?? lastClose?.[0] ?? null
  const close = session.close ?? lastClose?.[1] ?? null
  const iopv = session.source === 'quote' ? session.iopv : null
  const latest = spec.kind === 'otc' || (spec.kind === 'lof' && !close)
    ? { nav, navDate, purchase: lastNav?.purchase ?? prevLatest.purchase ?? null, redeem: lastNav?.redeem ?? prevLatest.redeem ?? null }
    : {
        date: closeDate,
        close,
        iopv,
        premiumIopv: premiumOf(close, iopv),
        nav,
        navDate,
        navPremium: premiumOf(close, nav),
        // 最近一个「收盘与净值同日」的溢价（L-112 口径）
        premium: lastSameDay?.[3] ?? null,
        premiumDate: lastSameDay?.[0] ?? null,
        purchase: lastNav?.purchase ?? prevLatest.purchase ?? null,
        redeem: lastNav?.redeem ?? prevLatest.redeem ?? null,
        quoteSource: session.source,
      }
  const stale = !!(expectedAsOf && closeDate && closeDate < expectedAsOf)
  return {
    code: spec.code,
    name: quote?.name ?? previous?.name ?? spec.name ?? null,
    kind: spec.kind,
    exchange: spec.exchange,
    tracks: spec.tracks,
    market: spec.market,
    latest,
    history,
    ...(stale ? { stale: true } : {}),
  }
}
