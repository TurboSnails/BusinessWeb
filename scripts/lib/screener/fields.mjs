// 全市场选股器：字段清单与口径冻结表（openspec/changes/add-global-screener/design.md 第 4.1 节）。
// 契约文件是 src/features/screener/types.ts；两边的指标键、旗标位必须一致（scripts/lib/sec-facts.test.mjs 逐项比对）。
//
// 冻结表逐项写明：字段（按优先级）、公式、分母 / 期间、报告日、汇率日、缺项行为。生成端（scripts/lib/screener/metrics.mjs）
// 与前端（src/features/screener/metrics.ts，SCR-4）都按这里实现；改口径要同时改两边、改测试、递增 schema。
//
// 本文件同时给出估值列的参考实现（issuerMarketCapUsd、valuationMetrics）：估值列在许可门槛 LIC-USQ 通过前
// 不计算、不入库、不导出，但公式先冻结并用 src/features/screener/__fixtures__/valuation-cases.json 的数值夹具测试；
// 前端 metrics.ts 落地时必须对同一份夹具得出相同结果。

export const SCHEMA = Object.freeze({
  fundamentals: 'screener-fundamentals/2',
  securities: 'screener-securities/1',
  quotes: 'screener-quotes/3',
})

/** rows.flags 位掩码（与 types.ts SCREENER_FLAG 一致） */
export const FLAG = Object.freeze({
  FINANCIAL: 1, LOSS: 2, NEG_EQUITY: 4, STALE_REPORT: 8, IFRS: 16, PARTIAL: 32, MULTI_CLASS: 64, SHELL: 128,
  FY_CHANGE: 256, ADR_RATIO_MISSING: 512, CLASS_UNKNOWN: 1024, STALE_QUOTE: 2048,
  // 营收口径待核（复审第 4 轮）：TTM、上年同期 TTM 或 FY0–FY3 里有一期营收的总额候选冲突又没有勾稽证据（取了同期最大值），
  // 或被否决又没有可确认的替代（留空）
  REVENUE_UNVERIFIED: 4096,
})

/**
 * 期间分类（按起止日天数，fy / fp 只作提示）；年度含 52 / 53 周。
 * 也收 12 / 12 / 12 / 16 周与 16 / 12 / 12 / 12 周的零售财历（百事、达美乐、Albertsons）：
 * 单季 84 或 112 天，半年累计 168 或 196 天，九个月累计 252 或 280 天。
 */
export const PERIOD_DAYS = Object.freeze({ quarter: [80, 115], half: [165, 200], nineMonths: [245, 285], annual: [357, 378] })
/** 累计值起点与财年起点的容差（52 / 53 周历） */
export const FY_START_TOLERANCE_DAYS = 7
/** periodEnd 早于截止日超过 15 个月 → STALE_REPORT */
export const STALE_REPORT_MONTHS = 15
/** 股数口径日早于报价日超过 120 天 → 市值 null */
export const SHARES_MAX_AGE_DAYS = 120

/** 触发财报重取的表格类型（及其 /A）；8-K 不触发 */
export const REPORT_FORMS = Object.freeze(['10-K', '10-Q', '20-F', '40-F', '6-K', '10-KT', '10-QT'])
export const isReportForm = form => REPORT_FORMS.includes(String(form ?? '').replace(/\/A$/, ''))
/** 年报类表格（年度值、EPS、年报封面） */
export const ANNUAL_FORMS = Object.freeze(['10-K', '20-F', '40-F'])
/** 过渡期报告：出现在 TTM 窗口内即置 FY_CHANGE */
export const TRANSITION_FORMS = Object.freeze(['10-KT', '10-QT'])

/**
 * 同一（科目、单位、起始日、结束日）有多条事实时的取值顺序：
 * ① filed 最新；② 同一天时表格类型带 /A 的优先；③ accession 号字符串降序；④ 仍相同取先出现的一条（稳定排序）。
 */
export function compareFactPriority(a, b) {
  if (a.filed !== b.filed) return a.filed < b.filed ? 1 : -1
  const aa = /\/A$/.test(a.form ?? ''), ba = /\/A$/.test(b.form ?? '')
  if (aa !== ba) return aa ? -1 : 1
  if (a.accn !== b.accn) return String(a.accn) < String(b.accn) ? 1 : -1
  return 0
}

const T = (gaap, ifrs = []) => ({ gaap, ifrs })

/**
 * MVP 列口径冻结表。kind：
 *   ttm       期间值，TTM = 上一财年年度值 + 本年累计 − 上年同期累计（最近一期为年报时取年报值），三个分量同科目同单位；
 *   instant   最近资产负债表日（periodEnd）的期末值；
 *   prior     与 periodEnd 同一财季、早一年（±7 天）的期末值；
 *   cover     封面 dei 标签；
 *   annual    年报值（只取年度期间，不用累计相减推导）；
 *   derived   由其他列计算。
 * unit：money = 报告币种元；shares = 股；perShare = 报告币种元 / 股；usd = 美元；ratio = 小数。
 */
export const MVP_FIELDS = Object.freeze([
  { key: 'revenue', label: '营业收入', unit: 'money', kind: 'ttm',
    tags: T(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense'], ['Revenue', 'RevenueFromContractsWithCustomers']),
    // 合并口径校验（2026-12-20 复审修订）：totals 里的几个「总额」科目在同一期间都有值却不一致时（NetApp 2026 年起把
    // 分部栏报在 Revenues 下，比合并营收小；Hasbro、Otter Tail 的 Revenues 与损益表合计不符），用同期损益表勾稽
    // （ties：营业利润 + 成本费用在确认覆盖全部营业成本时为强勾稽；毛利 + 营业成本为弱勾稽，只否决比它小的值）判断哪个是合并总额：
    // 优先科目被否决时继续找排在后面、每个分量都勾稽得上的总额科目；找不到时 TTM 留空，不落到后面的后备科目。都勾稽不上（没有证据）时
    // 复审第 4 轮起取同期总额候选的最大值（合并总额不小于组成部分；「无证据即留空」会清空沃尔玛、雪佛龙等 245 家的正确值）。比较前看该期最晚一份年报：这份年报不再包含的旧总额科目先排除，再做勾稽和取大，避免把出售业务前的合同收入和重述后的持续经营收入放在一起。
    // 行置 REVENUE_UNVERIFIED；营收同比、CAGR 两端科目不同、或一端是这种最大值一端是证据确认值时为 null。年报序列逐年同样处理。
    totals: T(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet'], ['Revenue', 'RevenueFromContractsWithCustomers']),
    // ties（复审第 3 轮修订）：强证据只来自能独立闭合的报表关系，见 facts.mjs tieValues——毛利与营业成本都在时，营业利润 + 费用
    // （totalCosts 或 opex）须等于毛利 + 营业成本或毛利；单步式报表（没有毛利小计）只认成本费用合计 totalCosts；
    // 单候选匹配不算证据；多组强证据指向不同值时全部作废。
    ties: T({ income: 'OperatingIncomeLoss', totalCosts: ['CostsAndExpenses'], opex: ['OperatingExpenses'], gross: 'GrossProfit', cost: ['CostOfRevenue', 'CostOfGoodsAndServicesSold'] }, { gross: 'GrossProfit', cost: ['CostOfSales'] }),
    formula: 'TTM；银行常用的 RevenuesNetOfInterestExpense（利息净额后的营收）排在最后；最近一期为年报时取年报值；按优先级逐个科目尝试，某科目凑不齐三个分量时整组换下一个科目，不跨科目拼；合并口径校验：同期总额科目（totals）相差超过 0.05% 时，用损益表勾稽（ties）确认合并总额：强证据只来自能独立闭合的报表关系（营业利润 + 费用等于毛利 + 营业成本或毛利；单步式报表只认营业利润 + 成本费用合计；单候选匹配不算，多组强证据冲突时全部作废）；优先科目被否决时改用排在后面、每个分量都有勾稽证据的总额科目（没有则为 null）；都没有勾稽证据时取各总额科目各自 TTM 里的最大值（同一科目内相减，不跨科目拼），置 REVENUE_UNVERIFIED', reportDate: 'ttmEnd', fxDate: '不折算（原报告币种）', missing: '任一分量缺、或优先科目被勾稽否决且没有可确认的替代 → null，置 REVENUE_UNVERIFIED' },
  { key: 'grossProfit', label: '毛利', unit: 'money', kind: 'ttm',
    tags: T(['GrossProfit'], ['GrossProfit']), fallback: '同期 revenue − CostOfRevenue（或 CostOfGoodsAndServicesSold；IFRS CostOfSales），两者都按 TTM 规则在同一 ttmEnd 算出',
    formula: 'TTM', reportDate: 'ttmEnd', fxDate: '—', missing: 'null' },
  { key: 'operatingIncome', label: '营业利润', unit: 'money', kind: 'ttm',
    tags: T(['OperatingIncomeLoss'], ['ProfitLossFromOperatingActivities']), formula: 'TTM', reportDate: 'ttmEnd', fxDate: '—', missing: 'null' },
  { key: 'netIncome', label: '归母净利润', unit: 'money', kind: 'ttm',
    tags: T(['NetIncomeLoss'], ['ProfitLossAttributableToOwnersOfParent']), formula: 'TTM', reportDate: 'ttmEnd', fxDate: '—', missing: 'null；≤ 0 置 LOSS' },
  { key: 'ocf', label: '经营现金流', unit: 'money', kind: 'ttm',
    tags: T(['NetCashProvidedByUsedInOperatingActivities'], ['CashFlowsFromUsedInOperatingActivities']), formula: 'TTM', reportDate: 'ttmEnd', fxDate: '—', missing: 'null；FINANCIAL 行置 null（不展示）' },
  { key: 'capex', label: '资本开支', unit: 'money', kind: 'ttm', absolute: true,
    tags: T(['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'], ['PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities', 'PurchaseOfPropertyPlantAndEquipment']), formula: 'TTM，取正数；PaymentsToAcquireProductiveAssets（与 DCF 预填库同一后备科目）排在后面', reportDate: 'ttmEnd', fxDate: '—', missing: 'null；FINANCIAL 行置 null（不展示）' },
  { key: 'dividendsPaid', label: '已付普通股股息', unit: 'money', kind: 'ttm', absolute: true,
    tags: T(['PaymentsOfDividendsCommonStock', 'PaymentsOfDividends'], ['DividendsPaidClassifiedAsFinancingActivities', 'DividendsPaidToEquityHoldersOfParentClassifiedAsFinancingActivities']), formula: 'TTM，取正数', reportDate: 'ttmEnd', fxDate: '—', missing: 'null' },
  { key: 'buybacks', label: '回购普通股', unit: 'money', kind: 'ttm', absolute: true,
    tags: T(['PaymentsForRepurchaseOfCommonStock'], ['PaymentsToAcquireOrRedeemEntitysShares']), formula: 'TTM，取正数', reportDate: 'ttmEnd', fxDate: '—', missing: 'null' },
  { key: 'totalAssets', label: '总资产', unit: 'money', kind: 'instant', tags: T(['Assets'], ['Assets']), formula: '最近一期期末值', reportDate: 'periodEnd', fxDate: '—', missing: 'null' },
  { key: 'totalLiabilities', label: '总负债', unit: 'money', kind: 'instant', tags: T(['Liabilities'], ['Liabilities']), formula: '最近一期期末值', reportDate: 'periodEnd', fxDate: '—', missing: 'null' },
  { key: 'equity', label: '归母权益', unit: 'money', kind: 'instant', tags: T(['StockholdersEquity'], ['EquityAttributableToOwnersOfParent']), formula: '最近一期期末值', reportDate: 'periodEnd', fxDate: '—', missing: 'null；< 0 置 NEG_EQUITY' },
  { key: 'cashAndSti', label: '现金与短期投资', unit: 'money', kind: 'instant',
    tags: T(['CashCashEquivalentsAndShortTermInvestments'], []), parts: { cash: T(['CashAndCashEquivalentsAtCarryingValue'], ['CashAndCashEquivalents']), sti: T(['ShortTermInvestments'], []) },
    formula: '合并科目优先；否则 现金 + 短期投资（短期投资科目没有申报按 0，多数公司没有短期投资）', reportDate: 'periodEnd', fxDate: '—', missing: '现金科目缺 → null' },
  { key: 'totalDebt', label: '有息负债', unit: 'money', kind: 'instant',
    parts: {
      longTerm: T(['LongTermDebt'], ['Borrowings']),
      longTermSplit: [T(['LongTermDebtNoncurrent'], ['NoncurrentPortionOfNoncurrentBorrowings']), T(['LongTermDebtCurrent'], ['CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings'])],
      shortTerm: T(['ShortTermBorrowings'], []), commercialPaper: T(['CommercialPaper'], []),
      financeLease: T(['FinanceLeaseLiability'], []), financeLeaseSplit: [T(['FinanceLeaseLiabilityNoncurrent'], []), T(['FinanceLeaseLiabilityCurrent'], [])],
    },
    formula: '长期债务（含一年内到期：LongTermDebt；否则 Noncurrent + Current）+ ShortTermBorrowings + CommercialPaper + FinanceLeaseLiability（否则 Noncurrent + Current）；不含经营租赁。IFRS 只计借款（IFRS 16 租赁负债不区分融资与经营，不计入）',
    reportDate: 'periodEnd', fxDate: '—', missing: '各分项全缺 → null；没有申报的分项按 0 计（多数公司没有商业票据、融资租赁）；长期债务只拿到 Noncurrent、Current 其一时按 0 补另一项并置 PARTIAL。分项科目按申报值直接相加、不识别科目间的包含关系：有 LongTermDebt 时不再加 LongTermDebtCurrent（它已含一年内到期）；但公司若把商业票据并在 ShortTermBorrowings 里又单报 CommercialPaper，或把融资租赁并入 LongTermDebt，会重复计入（冻结口径接受这一近似）' },
  { key: 'preferred', label: '优先股', unit: 'money', kind: 'instant', tags: T(['PreferredStockValue'], []), formula: '最近一期期末值', reportDate: 'periodEnd', fxDate: '—', missing: 'null' },
  { key: 'minority', label: '少数股东权益', unit: 'money', kind: 'instant', tags: T(['MinorityInterest'], ['NoncontrollingInterests']), formula: '最近一期期末值', reportDate: 'periodEnd', fxDate: '—', missing: 'null' },
  { key: 'equityPrior', label: '归母权益（一年前）', unit: 'money', kind: 'prior', of: 'equity', formula: '与 periodEnd 同一财季、早一年（±7 天）的期末值', reportDate: 'periodEnd − 1 年', fxDate: '—', missing: 'null' },
  { key: 'totalAssetsPrior', label: '总资产（一年前）', unit: 'money', kind: 'prior', of: 'totalAssets', formula: '同上', reportDate: 'periodEnd − 1 年', fxDate: '—', missing: 'null' },
  { key: 'sharesOut', label: '普通股股数', unit: 'shares', kind: 'cover', tags: T(['EntityCommonStockSharesOutstanding'], ['EntityCommonStockSharesOutstanding']),
    formula: '封面 dei，最近一次申报、最近口径日的各类别求和；多类股按 share-classes.json 的普通股等价比例（perPrimary）折成来源表 sharesOutUnit 指定的基准类别后求和（伯克希尔是 A 类等价股，主证券是 BRK-B 也不变），没有可靠比例时为 null（不估算）', reportDate: 'sharesAsOf（多类股取各类别封面口径日中最晚的一个）', fxDate: '—', missing: 'null' },
  { key: 'publicFloat', label: '公众流通市值（年报封面）', unit: 'usd', kind: 'cover', tags: T(['EntityPublicFloat'], ['EntityPublicFloat']),
    formula: '封面 dei EntityPublicFloat 最近一次申报的值（非关联方持股市值，口径日为上一财年第二季度末）', reportDate: '上一财年第二季度末', fxDate: '美元原值（单位不是 USD 的不收）', missing: 'null（20-F、40-F 多数不报）' },
  { key: 'epsDilutedFy', label: '稀释每股收益（年报）', unit: 'perShare', kind: 'annual', tags: T(['EarningsPerShareDiluted'], ['DilutedEarningsLossPerShare']),
    formula: '只取年报年度期间值，不用累计值相减推导', reportDate: '最近财年末', fxDate: '—', missing: 'null' },
  { key: 'grossMargin', label: '毛利率', unit: 'ratio', kind: 'derived', formula: 'grossProfit ÷ revenue', denominator: 'TTM', reportDate: 'ttmEnd', fxDate: '同币种，不折算', missing: 'revenue ≤ 0 或缺 → null' },
  { key: 'opMargin', label: '营业利润率', unit: 'ratio', kind: 'derived', formula: 'operatingIncome ÷ revenue', denominator: 'TTM', reportDate: 'ttmEnd', fxDate: '同币种，不折算', missing: 'revenue ≤ 0 或缺 → null' },
  { key: 'netMargin', label: '净利率', unit: 'ratio', kind: 'derived', formula: 'netIncome ÷ revenue', denominator: 'TTM', reportDate: 'ttmEnd', fxDate: '同币种，不折算', missing: 'revenue ≤ 0 或缺 → null' },
  { key: 'roe', label: 'ROE', unit: 'ratio', kind: 'derived', formula: 'netIncome ÷ ((equity + equityPrior) / 2)', denominator: '平均归母权益', reportDate: 'periodEnd', fxDate: '—', missing: 'equityPrior 缺 → null（不退化为期末值）；平均权益 ≤ 0 → null' },
  { key: 'roa', label: 'ROA', unit: 'ratio', kind: 'derived', formula: 'netIncome ÷ ((totalAssets + totalAssetsPrior) / 2)', denominator: '平均总资产', reportDate: 'periodEnd', fxDate: '—', missing: '同上' },
  { key: 'debtRatio', label: '资产负债率', unit: 'ratio', kind: 'derived', formula: 'totalLiabilities ÷ totalAssets', reportDate: 'periodEnd', fxDate: '—', missing: '任一缺或 totalAssets ≤ 0 → null' },
  { key: 'fcf', label: '自由现金流', unit: 'money', kind: 'derived', formula: 'ocf − capex', denominator: 'TTM', reportDate: 'ttmEnd', fxDate: '—', missing: '任一缺 → null；FINANCIAL → null' },
  { key: 'revenueYoY', label: '营收同比', unit: 'ratio', kind: 'derived', formula: '本 TTM ÷ 一年前同截止日（±7 天）的 TTM − 1', denominator: '一年前 TTM', reportDate: 'ttmEnd', fxDate: '—', missing: '一年前 TTM 缺、基数 ≤ 0、两期报告币种不同、FY_CHANGE → null；任一端营收有总额科目冲突时，两端科目不同、或一端是无证据取的最大值一端是证据确认值 → null（复审第 4 轮）' },
  { key: 'netIncomeYoY', label: '净利润同比', unit: 'ratio', kind: 'derived', formula: '同上（netIncome）', denominator: '一年前 TTM', reportDate: 'ttmEnd', fxDate: '—', missing: '同上' },
  { key: 'epsYoY', label: 'EPS 同比（年报）', unit: 'ratio', kind: 'derived', formula: 'epsDilutedFy ÷ 上一财年 epsDilutedFy − 1', denominator: '上一财年', reportDate: '财年末', fxDate: '—', missing: '可比期缺、基数 ≤ 0、币种变化、财年变更 → null' },
  { key: 'revenueCagr3y', label: '营收三年复合增速', unit: 'ratio', kind: 'derived', formula: '(revenueFy0 ÷ revenueFy3)^(1/3) − 1', denominator: '三年前年报', reportDate: '财年末', fxDate: '—', missing: '可比期缺、基数 ≤ 0、币种变化、财年变更 → null；FY0、FY3 任一端有总额科目冲突时，两端科目不同、或一端是无证据取的最大值一端是证据确认值 → null（复审第 4 轮）' },
  { key: 'epsCagr3y', label: 'EPS 三年复合增速', unit: 'ratio', kind: 'derived', formula: '(eps FY0 ÷ eps FY3)^(1/3) − 1', denominator: '三年前年报', reportDate: '财年末', fxDate: '—', missing: '同上；FY0 ≤ 0 → null' },
  ...[0, 1, 2, 3].map(i => ({ key: `revenueFy${i}`, label: `营收（FY${i === 0 ? '' : `−${i}`}）`, unit: 'money', kind: 'annual', of: 'revenue', index: i, formula: '年报年度值（第 i 个最近财年，相邻财年相隔约一年）', reportDate: '各财年末', fxDate: '—', missing: 'null' })),
  ...[0, 1, 2, 3].map(i => ({ key: `netIncomeFy${i}`, label: `归母净利润（FY${i === 0 ? '' : `−${i}`}）`, unit: 'money', kind: 'annual', of: 'netIncome', index: i, formula: '年报年度值', reportDate: '各财年末', fxDate: '—', missing: 'null' })),
])

/**
 * 估值列口径冻结表（LIC-USQ 通过前关闭）。全部以美元计算，每个数只换算一次：
 *   - mcap 由 issuerMarketCapUsd 逐类别把报价币种折成美元后求和，结果已是美元；不另设 mcapUsd，不再乘汇率；
 *   - 倍数的分母（报告币种）按报价日汇率折成美元：fxUsd(reportCcy)；不折到报价币种。
 */
export const VALUATION_FIELDS = Object.freeze([
  { key: 'mcap', label: '市值（美元）', unit: 'usd', formula: 'issuerMarketCapUsd：Σ 普通股类别 价格_c（美元）× shares_c × 拆股系数_c（规则 1～6）', reportDate: '报价日', fxDate: '报价日，逐类别（报价币种 → 美元）', missing: '任一类别缺价、缺股数、缺比例、缺汇率、拆股未知或股数口径日早于报价日 120 天以上 → null' },
  { key: 'pe', label: '市盈率', unit: 'ratio', formula: 'mcap ÷ (netIncome × fxUsd(reportCcy))', denominator: 'TTM', reportDate: '报价日', fxDate: '报价日（报告币种 → 美元）', missing: '分母 ≤ 0 → null（行带 LOSS）' },
  { key: 'ps', label: '市销率', unit: 'ratio', formula: 'mcap ÷ (revenue × fxUsd(reportCcy))', denominator: 'TTM', reportDate: '报价日', fxDate: '同上', missing: '分母 ≤ 0 → null' },
  { key: 'pb', label: '市净率', unit: 'ratio', formula: 'mcap ÷ (equity × fxUsd(reportCcy))', denominator: '最近一期', reportDate: '报价日', fxDate: '同上', missing: '分母 ≤ 0 → null（行带 NEG_EQUITY）' },
  { key: 'evEbit', label: 'EV/EBIT', unit: 'ratio', formula: '(mcap + (totalDebt + preferred + minority − cashAndSti) × fxUsd(reportCcy)) ÷ (operatingIncome × fxUsd(reportCcy))', denominator: 'TTM 营业利润', reportDate: '报价日', fxDate: '同上', missing: 'totalDebt、cashAndSti、operatingIncome 任一缺，EBIT ≤ 0，或 FINANCIAL → null；preferred、minority 没有申报按 0' },
  { key: 'fcfYield', label: '自由现金流收益率', unit: 'ratio', formula: 'fcf × fxUsd(reportCcy) ÷ mcap', reportDate: '报价日', fxDate: '同上', missing: '任一缺 → null' },
  { key: 'divYield', label: '股息率', unit: 'ratio', formula: 'dividendsPaid × fxUsd(reportCcy) ÷ mcap', reportDate: '报价日', fxDate: '同上', missing: '任一缺 → null' },
  { key: 'pctFrom52wHigh', label: '距 52 周高点', unit: 'ratio', formula: '主证券 close ÷ high52 − 1（同一证券同一币种，不折算）', reportDate: '报价日', fxDate: '—', missing: '任一缺 → null' },
  { key: 'vsMa200', label: '相对 200 日均线', unit: 'ratio', formula: '主证券 close ÷ ma200 − 1', reportDate: '报价日', fxDate: '—', missing: '任一缺 → null' },
])

export const MVP_METRIC_KEYS = Object.freeze(MVP_FIELDS.map(f => f.key))
export const VALUATION_METRIC_KEYS = Object.freeze(VALUATION_FIELDS.map(f => f.key))

/** SEC SIC 归并的大类（页面写「SIC 大类，非 GICS」）；下标即 rows.sector 的值 */
export const SIC_SECTORS = Object.freeze([
  '能源', '原材料', '工业', '可选消费', '必需消费', '医疗健康', '金融', '房地产', '信息技术', '通信与媒体', '公用事业', '其他与未分类',
])
const SIC_RANGES = [
  // [起, 止, 大类下标]，先匹配先得（细分区间写在前面）
  [1300, 1399, 0], [2900, 2999, 0],
  [2830, 2836, 5], [3841, 3851, 5], [8000, 8099, 5], [8731, 8731, 5],
  [6770, 6770, 11],
  [6500, 6553, 7], [6798, 6798, 7],
  [6000, 6799, 6],
  [3630, 3652, 3],
  [3570, 3579, 8], [3600, 3699, 8], [3810, 3829, 8], [7370, 7379, 8],
  [4800, 4899, 9], [2710, 2799, 9], [7810, 7819, 9],
  [4900, 4999, 10],
  [100, 999, 4], [2000, 2199, 4], [2840, 2844, 4], [5400, 5499, 4],
  [1000, 1299, 1], [1400, 1499, 1], [2400, 2499, 1], [2600, 2699, 1], [2800, 2899, 1], [3200, 3399, 1],
  [3710, 3716, 3], [2200, 2399, 3], [2500, 2599, 3], [3900, 3999, 3], [5000, 5399, 3], [5500, 5999, 3], [7000, 7099, 3], [7200, 7299, 3], [7800, 7999, 3], [8200, 8299, 3],
  [1500, 1799, 2], [3400, 3569, 2], [3580, 3599, 2], [3700, 3799, 2], [3800, 3899, 2], [4000, 4799, 2], [7300, 7369, 2], [7380, 7399, 2], [8700, 8799, 2],
]
export function sicSector(sic) {
  const n = Math.floor(Number(sic))
  if (!Number.isFinite(n) || n <= 0) return SIC_SECTORS.length - 1
  return SIC_RANGES.find(([a, b]) => n >= a && n <= b)?.[2] ?? SIC_SECTORS.length - 1
}

// ---------------------------------------------------------------- 估值参考实现（LIC-USQ 前不接数据）

const DAY = 864e5
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY

/**
 * 发行人市值（美元），design 第 4.1 节「发行人市值规则」1～6：
 *  1. 以普通股类别（kind = common / unlisted-common）为单位求和，每个类别只计一次；
 *  2. 类别价格：该类别自己在美国上市 → 自己的收盘价；未上市类别 → convertsTo 上市类别的价格 × underlyingPerUnit；
 *     不在美国上市、只以 ADS 交易 → ADS 价格 ÷ ADS 的 underlyingPerUnit（多只 ADS 时取 id 最小的一只）；
 *  3. ADS 只提供价格、不提供股数；类别自己上市时不用 ADS 价格。类别的取价规则只看类别本身，与发行人主证券
 *     （primary，只决定选股器一行的 id）无关：换主证券不改变市值；
 *  4. 报价币种逐类别按报价日汇率折成美元再相加；任一汇率缺 → null；
 *  5. 拆股：shares × 取价证券的 splitsSinceSharesAsOf；系数 null 或股数口径日早于报价日 120 天以上 → null；
 *  6. 任一类别缺股数、缺价格、缺 ADS 比例（ADR_RATIO_MISSING）、缺转换比 → null，不用部分类别凑数；
 *     上市普通股的 underlyingPerUnit 不是 1（封面分不出普通股还是 ADS，CLASS_UNKNOWN）→ null。
 * securities：该发行人的证券行（对象数组，字段同 SecuritiesFile.rows）；quotes：Map(id → { close, quoteCcy, splitsSinceSharesAsOf })；
 * fxUsd(ccy)：1 单位该币种折多少美元（USD → 1；缺失返回 null）。返回 { value, reason }。
 */
export function issuerMarketCapUsd(securities, quotes, fxUsd, quoteDate) {
  const fail = reason => ({ value: null, reason })
  const classes = securities.filter(s => s.kind === 'common' || s.kind === 'unlisted-common')
  if (!classes.length) return fail('no-common-class')
  const byId = new Map(securities.map(s => [s.id, s]))
  const priceUsd = id => {
    const s = byId.get(id), q = quotes.get(id)
    if (!s?.listed || !(q?.close > 0)) return { error: 'price-missing' }
    const fx = fxUsd(q.quoteCcy ?? s.quoteCcy)
    if (!(fx > 0)) return { error: 'fx-missing' }
    return { usd: q.close * fx, split: q.splitsSinceSharesAsOf ?? null }
  }
  let total = 0
  for (const c of [...classes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!(c.shares > 0)) return fail('shares-missing')
    if (!c.sharesAsOf || daysBetween(c.sharesAsOf, quoteDate) > SHARES_MAX_AGE_DAYS) return fail('shares-stale')
    let p
    if (c.kind === 'common' && c.listed) {
      // 上市普通股每股代表 1 股；为 null 表示封面分不出是普通股还是 ADS（20-F 发行人），不按普通股凑数
      if (c.underlyingPerUnit !== 1) return fail('class-unknown')
      p = priceUsd(c.id)
    }
    else if (c.kind === 'unlisted-common' && c.convertsTo) {
      if (!(c.underlyingPerUnit > 0)) return fail('conversion-missing')
      p = priceUsd(c.convertsTo)
      if (p.usd != null) p = { ...p, usd: p.usd * c.underlyingPerUnit }
    } else {
      const ads = securities.filter(s => s.kind === 'ads' && s.listed && s.convertsTo === c.id).sort((a, b) => (a.id < b.id ? -1 : 1))[0]
      if (!ads) return fail('price-missing')
      if (!(ads.underlyingPerUnit > 0)) return fail('ADR_RATIO_MISSING')
      p = priceUsd(ads.id)
      if (p.usd != null) p = { ...p, usd: p.usd / ads.underlyingPerUnit }
    }
    if (p.error) return fail(p.error)
    if (p.split == null || !(p.split > 0)) return fail('split-unknown')
    total += p.usd * c.shares * p.split
  }
  return { value: total, reason: null }
}

/**
 * 估值倍数（美元口径）。f：{ v: { 指标: 值 }, reportCcy, flags }；mcapUsd 来自 issuerMarketCapUsd；
 * quote：主证券行情 { close, high52, ma200 }。mcap 不再乘汇率；分母只把报告币种折成美元一次。
 */
export function valuationMetrics(f, mcapUsd, fxUsd, quote = null) {
  const out = Object.fromEntries(VALUATION_METRIC_KEYS.map(k => [k, null]))
  const v = f?.v ?? {}
  const ratio = (a, b) => (a != null && b != null && b !== 0 ? a / b - 1 : null)
  out.pctFrom52wHigh = quote?.close > 0 && quote?.high52 > 0 ? ratio(quote.close, quote.high52) : null
  out.vsMa200 = quote?.close > 0 && quote?.ma200 > 0 ? ratio(quote.close, quote.ma200) : null
  const fx = fxUsd(f?.reportCcy)
  if (!(mcapUsd > 0) || !(fx > 0)) return out
  out.mcap = mcapUsd
  const usd = x => (x == null || !Number.isFinite(x) ? null : x * fx)
  const pos = x => (x != null && x > 0 ? x : null)
  const div = (a, b) => (a != null && b != null ? a / b : null)
  out.pe = div(mcapUsd, pos(usd(v.netIncome)))
  out.ps = div(mcapUsd, pos(usd(v.revenue)))
  out.pb = div(mcapUsd, pos(usd(v.equity)))
  const financial = ((f?.flags ?? 0) & FLAG.FINANCIAL) !== 0
  if (!financial && v.totalDebt != null && v.cashAndSti != null && pos(v.operatingIncome) != null) {
    const ev = mcapUsd + usd(v.totalDebt + (v.preferred ?? 0) + (v.minority ?? 0) - v.cashAndSti)
    out.evEbit = ev / usd(v.operatingIncome)
  }
  out.fcfYield = div(usd(v.fcf), mcapUsd)
  out.divYield = div(usd(v.dividendsPaid), mcapUsd)
  return out
}
