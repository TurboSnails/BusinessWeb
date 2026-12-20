/**
 * 全市场选股器数据契约（openspec/changes/add-global-screener/design.md 第 4.1 节）。
 * 生成端字段清单与口径冻结表在 scripts/lib/screener/fields.mjs：两边的指标键、旗标位必须一致
 * （scripts/lib/sec-facts.test.mjs 的「契约」用例逐项比对）。改动任一边都要同步另一边，并递增 schema。
 *
 * 文件：
 *   public/data/screener/us-fundamentals.json  FundamentalsFile（一行一个发行人）
 *   public/data/screener/us-securities.json    SecuritiesFile（一行一个证券类别）
 *   public/data/screener/us-quotes.json        QuotesFile（仅在许可门槛 LIC-USQ 允许入库时生成；本期不生成）
 */

export type ScreenerMarket = 'us' | 'hk' | 'cn'

/** MVP 列：不需要股价，SEC 财报原值与比率（可入库、展示、导出） */
export const MVP_METRIC_KEYS = [
  'revenue', 'grossProfit', 'operatingIncome', 'netIncome',
  'ocf', 'capex', 'dividendsPaid', 'buybacks',
  'totalAssets', 'totalLiabilities', 'equity', 'cashAndSti', 'totalDebt', 'preferred', 'minority',
  'equityPrior', 'totalAssetsPrior',
  'sharesOut', 'publicFloat', 'epsDilutedFy',
  'grossMargin', 'opMargin', 'netMargin', 'roe', 'roa', 'debtRatio', 'fcf',
  'revenueYoY', 'netIncomeYoY', 'epsYoY', 'revenueCagr3y', 'epsCagr3y',
  'revenueFy0', 'revenueFy1', 'revenueFy2', 'revenueFy3',
  'netIncomeFy0', 'netIncomeFy1', 'netIncomeFy2', 'netIncomeFy3',
] as const

/**
 * 估值列：需要行情，许可门槛 LIC-USQ 通过前不计算、不入库、不导出、不展示（口径先冻结）。
 * 全部以美元计：mcap 由发行人市值规则直接得出美元值（不再另设 mcapUsd、不再换算一次）；
 * 倍数的分母把报告币种折成美元（不折到报价币种）。
 */
export const VALUATION_METRIC_KEYS = [
  'mcap', 'pe', 'ps', 'pb', 'evEbit', 'fcfYield', 'divYield', 'pctFrom52wHigh', 'vsMa200',
] as const

export type MvpMetricKey = (typeof MVP_METRIC_KEYS)[number]
export type ValuationMetricKey = (typeof VALUATION_METRIC_KEYS)[number]
export type MetricKey = MvpMetricKey

/** rows.flags 位掩码 */
export const SCREENER_FLAG = {
  FINANCIAL: 1,
  LOSS: 2,
  NEG_EQUITY: 4,
  STALE_REPORT: 8,        // periodEnd 早于截止日 15 个月以上
  IFRS: 16,
  PARTIAL: 32,            // totalDebt 长期债务只拿到部分分项（见 fields.mjs 口径表）
  MULTI_CLASS: 64,
  SHELL: 128,             // SIC 6770，默认隐藏
  FY_CHANGE: 256,         // 财年变更过渡期（10-KT / 10-QT 或累计起点对不上财年）
  ADR_RATIO_MISSING: 512,
  CLASS_UNKNOWN: 1024,    // 封面取不到类别，按代码表保留
  STALE_QUOTE: 2048,
  REVENUE_UNVERIFIED: 4096, // 营收口径待核：有一期营收（TTM、上年同期 TTM 或 FY0–FY3）的总额科目候选冲突又没有勾稽证据，取了同期最大值；或被否决又没有可确认的替代而为空
} as const

export type ScreenerFlag = keyof typeof SCREENER_FLAG

export interface ScreenerUniverse {
  total: number
  withFinancials: number
  rules: string[]
  coverageLabel: 'full' | 'limited'
}

export interface FundamentalsFile {
  schema: 'screener-fundamentals/2'
  market: ScreenerMarket
  edgarCutoff?: string                        // 美股：= 状态文件的 watermark（连续已核对的最后一个索引日）
  universe: ScreenerUniverse
  coverage: Record<MetricKey, number>         // 每个指标有值的行数
  sectors: string[]
  sectorScheme: 'sic-major' | 'em-industry' | 'csrc'
  rows: {
    id: string[]                // 主证券主键，按主键升序
    issuer: string[]            // 美股 CIK（10 位）；港股、A 股同 id
    tickers: string[][]         // 该发行人全部纳入的上市代码
    name: string[]
    exchange: (string | null)[]
    sector: number[]
    reportCcy: string[]
    fyEnd: (string | null)[]    // 财年结束 MM-DD
    lastForm: (string | null)[]
    filed: (string | null)[]    // 最近一次财报申报日
    periodEnd: (string | null)[] // 最近资产负债表日
    ttmEnd: (string | null)[]
    sharesAsOf: (string | null)[]
    flags: number[]
    v: Record<MetricKey, (number | null)[]>  // 金额为报告币种「元」，股数为「股」，比例为小数
  }
}

export type SecurityKind = 'common' | 'ads' | 'unlisted-common'

export interface SecuritiesFile {
  schema: 'screener-securities/1'
  edgarCutoff?: string        // 与 us-fundamentals.json 同一水位（外壳 asOf）
  rows: {
    id: string[]                      // 上市证券用代码（US.GOOGL）；未上市类别用 US.CIK<10 位>.<类别标签>（US.CIK0001652044.CLASS-B）
    issuer: string[]                  // CIK
    kind: SecurityKind[]
    classLabel: string[]              // 来自封面 Security12bTitle，原文
    listed: boolean[]
    quoteCcy: (string | null)[]       // 该证券的报价币种；未上市为 null
    shares: (number | null)[]         // 该类别在外股数（普通股口径）；ADS 行为 null
    sharesAsOf: (string | null)[]     // 该类别股数的基准日（封面日期）
    sharesAccn: (string | null)[]     // 股数出处 accession
    underlyingPerUnit: (number | null)[] // ADS：每份代表的普通股数；未上市类别：每股可转换成的 convertsTo 股数；普通上市股为 1
    convertsTo: (string | null)[]     // ADS：它代表的普通股类别 id；未上市类别：可转换成的上市类别 id
    ratioAccn: (string | null)[]      // 比例出处 accession
    primary: boolean[]                // 发行人主证券（选股器一行的 id）
  }
}

/** 行情文件（仅 LIC-USQ 允许入库时生成；只允许页面展示时由实时接口给出同样字段，不落文件） */
export interface QuotesFile {
  schema: 'screener-quotes/3'
  market: ScreenerMarket
  source: { id: string; licenceRef: string; freshCoverage: number }
  rows: {
    id: string[]                     // 证券主键，与 us-securities.json 对应
    quoteCcy: string[]
    close: (number | null)[]
    date: (string | null)[]          // 交易所当地交易日
    splitsSinceSharesAsOf: (number | null)[]  // 累计拆股系数，1 = 无拆股；null = 未知
    high52: (number | null)[]; low52: (number | null)[]
    ma50: (number | null)[]; ma200: (number | null)[]
  }
}
