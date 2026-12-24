import type { Company } from './companies'
// 带扩展名：本文件也被 scripts/collect-market-refresh.mjs 在 Node 里直接加载
import { PAUSED_SCENARIO_CHANGE, scenarioPoint, type ScenarioPrice } from './scenarioPrice.ts'

export interface MarketRefreshQuote {
  price: number
  currency: string
  date: string
  marketTime: string
  checkedAt: string
  provider: string
  source: string
  session: string
  tradabilityNote?: string
  financialPeriod?: string | null
  trailingPE?: number | null
  forwardPE?: number | null
  low52?: number | null
  high52?: number | null
  financialSource?: string | null
  financialCheckedAt?: string | null
  valuationMarketTime?: string | null
}

/** 行情快照指针：渲染时从 companyMarketSnapshot 取 close（3.2 / 3.5）；本轮仍保留 metrics「价格锚点」字符串兼容 */
export interface PriceRef {
  key: string
  closeDate: string
}

/** v7：marketRefresh 补结构化供应商字段 + priceRef（比例/倍数存数值、缺失 null）；展示字符串仍写 metrics 兼容
 *  v6：估值初稿重新应用时去掉旧版适配器写进静态数据的「原研究假设（未重估）」前缀。
 *  v5：估值初稿（A 股逐家复核页、港股／ADR 覆盖层）按新价复算相对现价与盈亏比，不再写成「旧情景未重估」。
 *  v4：不再给结论加前缀；每次刷新只替换现价，不把上一轮刷新价堆成“上轮”指标，只保留原研究口径的那一条 */
const ADAPTER_VERSION = 7
const REFRESH_ARCHIVE = /^上轮.*（原研究口径）$/

const peOrNull = (n: number | null | undefined): number | null =>
  n != null && Number.isFinite(n) && n > 0 ? n : null

const rangeOrNull = (n: number | null | undefined): number | null =>
  n != null && Number.isFinite(n) ? n : null

/** 价格锚点展示正文（不含括注），与结构化之前的 metrics 写法一致 */
export function priceAnchorMoney(price: number, currency: string): string {
  const amount = price.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return currency === 'CNY' ? `${amount} 元` : currency === 'HKD' ? `HK$${amount}` : `${currency === 'USD' ? 'US$' : currency + ' '}${amount}`
}

export function priceAnchorText(quote: Pick<MarketRefreshQuote, 'price' | 'currency' | 'marketTime' | 'provider' | 'session'> & { tradabilityNote?: string }, restriction?: string): string {
  const note = restriction || quote.tradabilityNote
  return `${priceAnchorMoney(quote.price, quote.currency)}（${quote.marketTime}；${quote.provider}；${quote.session}${note ? `；历史参考；${note}；可交易性未认证，供应商时间不证明实际成交或可交易` : ''}）`
}

/** 由结构化供应商字段复现「本轮供应商 *」指标文案（对照测试用） */
export function supplierMetricRows(quote: Pick<MarketRefreshQuote, 'currency' | 'trailingPE' | 'forwardPE' | 'low52' | 'high52' | 'valuationMarketTime' | 'financialPeriod' | 'financialCheckedAt' | 'financialSource' | 'checkedAt'>): [string, string][] {
  const rows: [string, string][] = []
  if (quote.financialPeriod) rows.push(['供应商最新财务期末', `${quote.financialPeriod}；核验 ${quote.financialCheckedAt ?? quote.checkedAt}；非一手报表认证`])
  if (quote.valuationMarketTime) rows.push(['本轮供应商估值时间', `${quote.valuationMarketTime}；与腾讯报价可能有时点差异，未混算为公司原件指标`])
  const trailing = peOrNull(quote.trailingPE)
  if (trailing != null) rows.push(['本轮供应商 TTM PE', `${trailing.toFixed(2)}×；供应商滚动口径，需核实原文`])
  const forward = peOrNull(quote.forwardPE)
  if (forward != null) rows.push(['本轮供应商 Forward PE', `${forward.toFixed(2)}×；一致预期口径待核，不等于研究者正常化盈利`])
  const low = rangeOrNull(quote.low52)
  const high = rangeOrNull(quote.high52)
  if (low != null && high != null) rows.push(['本轮供应商52周区间', `${quote.currency} ${low}–${high}；供应商统计，非逐日独立复算`])
  if (quote.financialSource) rows.push(['供应商摘要来源', quote.financialSource])
  return rows
}

export function applyCompanyMarketRefresh(company: Company, quote?: MarketRefreshQuote): Company {
  if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) return company
  const dateMs = Date.parse(`${quote.date}T00:00:00Z`)
  const checkedMs = Date.parse(quote.checkedAt)
  if (!Number.isFinite(dateMs) || !Number.isFinite(checkedMs) || new Date(dateMs).toISOString().slice(0, 10) !== quote.date || dateMs > checkedMs + 86_400_000) return company
  const oldPrice = company.metrics.find(([label]) => /价格锚点|收盘价|现价|9\/18 收盘/.test(label) && !label.startsWith('上轮'))
  const oldDate = oldPrice?.[1].match(/\d{4}-\d{2}-\d{2}/)?.[0]
  if (oldDate && quote.date < oldDate) return company
  const trailingPE = peOrNull(quote.trailingPE)
  const forwardPE = peOrNull(quote.forwardPE)
  const low52 = rangeOrNull(quote.low52)
  const high52 = rangeOrNull(quote.high52)
  const priceRef: PriceRef = { key: `${company.market}:${company.code}`, closeDate: quote.date }
  const sameRefresh = company.marketRefresh?.adapterVersion === ADAPTER_VERSION
    && company.marketRefresh.checkedAt === quote.checkedAt
    && company.marketRefresh.evidenceCheckedAt === (quote.financialCheckedAt ?? quote.checkedAt)
    && company.marketRefresh.price === quote.price
    && company.marketRefresh.currency === quote.currency
    && company.marketRefresh.trailingPE === trailingPE
    && company.marketRefresh.forwardPE === forwardPE
    && company.marketRefresh.low52 === low52
    && company.marketRefresh.high52 === high52
    && company.marketRefresh.priceRef?.key === priceRef.key
    && company.marketRefresh.priceRef?.closeDate === priceRef.closeDate
    && oldDate === quote.date
    && company.asOf.startsWith('行情 ')
    && company.marketRefresh.programmatic === Boolean(company.auto)
  if (sameRefresh) return company

  const restriction = quote.tradabilityNote || company.metrics.filter(([label]) => /价格锚点|收盘价|现价/.test(label)).map(([, text]) => text.match(/可交易性未认证|暂停交易|上市状态待核|终止上市/)?.[0]).find(Boolean)
  const metrics: [string, string][] = [
    ['价格锚点', priceAnchorText(quote, restriction)],
    ['行情核验时间', `${quote.checkedAt}；原始证据 ${quote.source}`],
    ['研究与模型状态', '本轮刷新行情及供应商摘要；原研究的财报、评级与估值假设未自动重新认证。'],
  ]
  metrics.push(...supplierMetricRows({ ...quote, trailingPE, forwardPE, low52, high52 }))
  const carried: [string, string][] = []
  for (const [label, value] of company.metrics) {
    // 已刷新过的公司，现有“价格锚点”是上一轮刷新价而非原研究价：直接被新价替换
    if (label === '价格锚点' && company.marketRefresh) continue
    if (/^行情核验时间$|^研究与模型状态$|^本轮供应商|^供应商最新财务期末$|^供应商摘要来源$/.test(label)) continue
    const sensitive = /价格锚点|收盘价|现价|9\/18 收盘|52\s*周|PE|PEG|PB|PS|赔率|市值|股息率|最新单季/.test(label)
    carried.push([sensitive && !label.startsWith('上轮') ? `上轮${label}（原研究口径）` : label, value])
  }
  // 同名“上轮…（原研究口径）”只留最后一条，即最早的原研究值
  carried.forEach(([label], i) => {
    if (REFRESH_ARCHIVE.test(label) && carried.slice(i + 1).some(([later]) => later === label)) return
    metrics.push(carried[i])
  })
  // 估值初稿：10-07 起 A 股逐家复核页、2026-10-20 起港股／ADR 覆盖层，情景价都带「（估值初稿）」后缀；
  // 港股／ADR 覆盖层的口径行还以「估值初稿（未认证）」开头（情景价全为 MISSING 的初稿靠它识别）。
  // 它们不是旧研究，不能被说成「旧情景未重估」；价格变动时机械复算相对现价与盈亏比，评级仍按生成日价格判定。
  const draftScenarios = Boolean(company.scenarios?.length) && company.scenarios!.every(sc => sc.price.status === 'ok' && sc.price.note === '估值初稿')
  const draft = draftScenarios || Boolean(company.pitfalls?.some(p => p.startsWith('估值初稿（未认证）')))
  // 带「（估值初稿）」后缀的价格只在覆盖层（draft）下解析；A 股 10-07 估值初稿沿用原行为，由既有测试锁定为「不认证赔率」
  // 单一每股价且没有括注；括注只认「估值初稿」且仅在覆盖层下（与结构化之前按原文匹配的规则一致）
  const scenarioPrice = (p: ScenarioPrice) => (!p.note || (draft && p.note === '估值初稿') ? scenarioPoint(p) : null)
  const bear = company.scenarios?.find(s => /悲观|熊市/.test(s.name))
  const base = company.scenarios?.find(s => /基准|中性/.test(s.name))
  const bearPrice = bear ? scenarioPrice(bear.price) : null
  const basePrice = base ? scenarioPrice(base.price) : null
  let ratioNote = draft ? company.ratioNote ?? '估值初稿（未认证）；未建立有效盈亏比。' : '旧情景未重估；Bear/Base/Bull 及估值输入未完成认证，本轮不认证赔率。'
  const withdrawn = Boolean(restriction) || /不作为当前判断|已撤回|撤回旧|暂停沿用/.test(company.ratioNote ?? '')
  if (restriction) ratioNote = '可交易性未认证；报价仅作历史参考，估值与赔率未完成认证，待核上市状态。'
  else if (company.auto) ratioNote = '旧程序化情景未重估，不能因行情更新自动认证赔率或买入资格。'
  else if (withdrawn) ratioNote = '旧盈利模型已撤回／暂停使用，未重估；本轮不认证赔率，刷新行情不恢复原模型。'
  else if (draft && bearPrice != null && basePrice != null) {
    const currency = quote.currency === 'USD' ? 'US$' : quote.currency === 'HKD' ? 'HK$' : `${quote.currency} `
    const stale = '评级与情景价按覆盖层生成日价格判定，现价变动后盈亏比随价格变化而评级不自动调整，需重新运行覆盖层脚本。'
    ratioNote = bearPrice < quote.price && quote.price < basePrice
      ? `估值初稿（未认证）；按本轮报价机械复算：基准 ${(100 * (basePrice / quote.price - 1)).toFixed(1)}% / 悲观下行 ${(100 * (1 - bearPrice / quote.price)).toFixed(1)}%，${((basePrice - quote.price) / (quote.price - bearPrice)).toFixed(2)}:1；2:1 研究门槛约 ${currency}${((basePrice + 2 * bearPrice) / 3).toFixed(2)}，未认证为买点，悲观价不是止损保证，本轮不认证可交易赔率。${stale}`
      : `估值初稿（未认证）；新价不满足 Bear < P < Base，赔率不适用，须重新核对盈利、股本与下行情景，本轮不认证可交易赔率。${stale}`
    // 持仓复核页在赔率不适用时也写出门槛，读者能看到差多远
    if (!(bearPrice < quote.price && quote.price < basePrice) && /^research\/(?:holdings|priority)-refresh-/.test(company.researchReport ?? '')) ratioNote += `2:1 研究门槛约 ${currency}${((basePrice + 2 * bearPrice) / 3).toFixed(2)}，未认证为买点。`
  }
  else if (bearPrice != null && basePrice != null) {
    ratioNote = bearPrice < quote.price && quote.price < basePrice
      ? `旧情景未重估；仅按本轮报价机械复算：基准 ${(100 * (basePrice / quote.price - 1)).toFixed(1)}% / 悲观下行 ${(100 * (1 - bearPrice / quote.price)).toFixed(1)}%，${((basePrice - quote.price) / (quote.price - bearPrice)).toFixed(2)}:1。关键估值输入未完成认证，原情景不等于已认证估值，悲观价不是止损保证。`
      : '旧情景未重估；新价不满足 Bear < P < Base，赔率不适用，关键估值输入未完成认证；须重新核对盈利、股本与下行情景。'
    const currency = quote.currency === 'USD' ? 'US$' : quote.currency === 'HKD' ? 'HK$' : `${quote.currency} `
    ratioNote += ` 旧情景2:1研究门槛约 ${currency}${((basePrice + 2 * bearPrice) / 3).toFixed(2)}，未认证为买点。`
  }
  const scenarios = company.scenarios?.map(s => {
    const target = scenarioPrice(s.price)
    return { ...s,
      // 估值初稿不是原研究：去掉旧版适配器写进静态数据的前缀；旧研究页仍保留或补上该前缀
      assumption: draft ? s.assumption.replace(/^原研究假设（未重估）：/, '') : s.assumption.startsWith('原研究假设（未重估）') ? s.assumption : `原研究假设（未重估）：${s.assumption}`,
      change: company.auto || withdrawn ? PAUSED_SCENARIO_CHANGE : target != null && target > 0
        ? `${target >= quote.price ? '+' : ''}${(100 * (target / quote.price - 1)).toFixed(1)}%（${draft ? '估值初稿／新报价' : '旧情景／新报价'}）` : '不适用／待核',
    }
  })
  const originalAsOf = company.asOf.startsWith('行情 ') ? company.marketRefresh?.originalAsOf ?? company.asOf : company.asOf
  const oldHeadline = company.headline.replace(/^原研究（行情已更新，模型待复核）：/, '')
  return { ...company, metrics, scenarios, ratioNote,
    headline: oldHeadline,
    asOf: `行情 ${quote.marketTime}；核验 ${quote.checkedAt}。原研究：${originalAsOf}`,
    marketRefresh: {
      adapterVersion: ADAPTER_VERSION,
      checkedAt: quote.checkedAt,
      evidenceCheckedAt: quote.financialCheckedAt ?? quote.checkedAt,
      priceDate: quote.date,
      price: quote.price,
      currency: quote.currency,
      source: quote.source,
      originalAsOf,
      programmatic: Boolean(company.auto),
      tradability: restriction ? 'unverified' : 'no-known-restriction',
      quoteDateKind: restriction ? 'provider-label' : 'provider-market-time',
      priceRef,
      trailingPE,
      forwardPE,
      low52,
      high52,
    },
  }
}
