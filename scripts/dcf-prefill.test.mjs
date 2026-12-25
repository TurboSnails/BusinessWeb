import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { shareUnitFactor } from './lib/sec-facts.mjs'
import { FX_MAX_LAG_SESSIONS, carryWithFxGap, fxFromTable, loadFx } from './dcf-prefill.mjs'
import { cleanName, collectHk, dualListedShares, statementCurrency, listingKey, publishNotes, collectUsFacts, yahooSymbol, parseYahooWeekly, parseYahooMonthly, fcfYieldHistory, sicIndustry, parseCompanyLines, parseNdxCodes, parseQuotes, parseWeekly, secShares, tencentSymbol, weeklyBeta, securityMasterMaps, unifyAPlusH, publishItem, cachedDebt, buildTtm, sicFinancialKind, cnFinanceFlow, cnFinanceNote, cnBalance, cnFinancial } from './dcf-prefill.mjs'

test('universe parsers read NDX array and research company lines', () => {
  assert.deepEqual(parseNdxCodes("export const NDX_CODES: string[] = [\n  'ADBE', 'GOOGL',\n  'BRK.B',\n]\nconst X = ['ZZZ']"), ['ADBE', 'GOOGL', 'BRK.B'])
  assert.deepEqual(parseCompanyLines('600519|贵州茅台|白酒|x\nAAPL|苹果|科技|x\n00700|腾讯|互联网|x\nfoo|bar'), [
    { market: 'cn', code: '600519', name: '贵州茅台' }, { market: 'us', code: 'AAPL', name: '苹果' }, { market: 'hk', code: '00700', name: '腾讯' }])
  assert.equal(tencentSymbol('cn', '600519'), 'sh600519')
  assert.equal(tencentSymbol('cn', '000001'), 'sz000001')
  assert.equal(tencentSymbol('cn', '830799'), 'bj830799')
  assert.equal(tencentSymbol('cn', '920982'), 'bj920982')
  assert.equal(tencentSymbol('cn', '900901'), 'sh900901')
  assert.deepEqual(['cn:600519', 'cn:000001', 'cn:300750', 'hk:00700', 'hk:09988', 'us:BRK.B', 'cn:830799'].map(k => yahooSymbol(...k.split(':'))), ['600519.SS', '000001.SZ', '300750.SZ', '0700.HK', '9988.HK', 'BRK-B', null])
  assert.deepEqual(parseYahooWeekly({ chart: { result: [{ timestamp: [1760918400, 1761523200], indicators: { adjclose: [{ adjclose: [10, null] }] } }] } }), [['2025-10-20', 10]])
})

test('Tencent quote batch keeps name, price and date; skips suspended rows', () => {
  const row = (sym, name, price, date, shares = '') => { const v = Array(88).fill(''); v[1] = name; v[3] = price; v[30] = date; v[sym.startsWith('hk') ? 70 : 73] = shares; return `v_${sym}="${v.join('~')}";` }
  const text = [row('sh600519', '贵州茅台', '1324.97', '20261019161457', '1250081601'), row('usAAPL', '苹果', '342.94', '2026-10-19 16:00:01'), row('hk09999', '停牌', '0', '')].join('\n')
  const q = parseQuotes(text)
  assert.deepEqual(q.get('sh600519'), { name: '贵州茅台', price: 1324.97, date: '2026-10-19', totalShares: 1250081601 })
  assert.equal(q.get('usAAPL').date, '2026-10-19')
  assert.equal(q.has('hk09999'), false)
})

test('Tencent quotes taken before the session close are flagged as live with their time', () => {
  const row = (sym, price, date) => { const v = Array(88).fill(''); v[1] = '样本'; v[3] = price; v[30] = date; return `v_${sym}="${v.join('~')}";` }
  const q = parseQuotes([
    row('sz002001', '25.88', '20261027093412'), row('sh600519', '1300', '20261027150003'), row('sh600547', '25', '20261027113000'),
    row('hk03690', '75.2', '2026/10/27 10:15:00'), row('hk00700', '500', '2026/10/27 16:08:30'), row('usAAPL', '300', '2026-10-26 16:00:01'),
  ].join('\n'))
  assert.deepEqual([q.get('sz002001').live, q.get('sz002001').time], [true, '09:34'])
  assert.equal(q.get('sh600519').live, undefined)
  assert.equal(q.get('sh600547').live, true)
  assert.equal(q.get('hk03690').live, true)
  assert.equal(q.get('hk00700').live, undefined)
  assert.equal(q.get('usAAPL').live, undefined)
})

test('beta is the OLS slope of aligned weekly returns, Blume-adjusted and clamped', () => {
  const weeks = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2025, 0, 3 + 7 * i)).toISOString().slice(0, 10))
  let b = 100, s = 100
  const bench = [], stock = []
  weeks.forEach((d, i) => { const r = (i % 3 - 1) * 0.02; b *= 1 + r; s *= 1 + 1.5 * r; bench.push([d, b]); stock.push([d, s]) })
  const beta = weeklyBeta(stock, bench)
  assert.equal(beta.raw, 1.5)
  assert.equal(beta.adjusted, Number((0.67 * 1.5 + 0.33).toFixed(3)))
  assert.equal(beta.weeks, 79)
  assert.equal(weeklyBeta(stock.slice(0, 30), bench), null)
  assert.deepEqual(parseWeekly({ code: 0, data: { sh000300: { qfqweek: [['2026-10-16', '1', '4108.24']] } } }, 'sh000300'), [['2026-10-16', 4108.24]])
})

test('SEC shares sum share classes from the latest filing', () => {
  const dei = { EntityCommonStockSharesOutstanding: { units: { shares: [
    { end: '2025-10-01', filed: '2025-10-30', val: 100 }, { end: '2026-01-20', filed: '2026-02-01', val: 5 }, { end: '2026-01-20', filed: '2026-02-01', val: 7 }] } } }
  assert.deepEqual(secShares(dei), { value: 12, date: '2026-01-20', classes: 2 })
  assert.equal(secShares({}), null)
})

test('SEC series merge tags across years and keep the reporting currency', () => {
  const annual = (end, val) => ({ start: `${Number(end.slice(0, 4)) - 1}${end.slice(4)}`.replace(/-12-31$/, '-12-31'), end, val, filed: `${Number(end.slice(0, 4)) + 1}-02-01` })
  const yr = (y, v) => ({ ...annual(`${y}-12-31`, v), start: `${y}-01-01`, fp: 'FY', form: '10-K' })
  const raw = { facts: { 'us-gaap': {
    Revenues: { units: { EUR: [yr(2025, 300)] } },
    RevenueFromContractWithCustomerExcludingAssessedTax: { units: { EUR: [yr(2024, 280), yr(2023, 250)] } },
    NetCashProvidedByUsedInOperatingActivities: { units: { EUR: [yr(2025, 120), yr(2024, 100), yr(2023, 90), { start: '2025-07-01', end: '2026-06-30', val: 999, filed: '2026-08-01', fp: 'Q2', form: '10-Q' }] } },
    PaymentsToAcquirePropertyPlantAndEquipment: { units: { EUR: [yr(2025, 20), yr(2024, 15), yr(2023, 10)] } },
    LongTermDebt: { units: { EUR: [{ end: '2025-12-31', val: 40, filed: '2026-02-01' }] } },
    WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [yr(2025, 3.9e8)] } },

  } } }
  const out = collectUsFacts(raw, '2026-10-20')
  assert.equal(out.currency, 'EUR')
  assert.deepEqual(out.years.map(y => [y.fy, y.revenue, y.ocf, y.capex]), [['2025-12-31', 300, 120, 20], ['2024-12-31', 280, 100, 15], ['2023-12-31', 250, 90, 10]])
  assert.equal(out.latest.debt, 40)
  assert.equal(out.latest.shares, 3.9e8)
  assert.ok(out.notes.some(n => n.includes('加权平均稀释股数')))
  assert.throws(() => collectUsFacts({ facts: { dei: {} } }, '2026-10-20'), /US-GAAP/)
})

test('SEC share count filed without its unit is rescaled from net income / EPS (TEM measured 2026-12-23)', () => {
  assert.equal(shareUnitFactor(174264, -245028000, -1.41), 1000)
  assert.equal(shareUnitFactor(174.264, -245028000, -1.41), 1e6)
  assert.equal(shareUnitFactor(174264000, -245028000, -1.41), 1)
  assert.equal(shareUnitFactor(1e8, 2e9, 2), 1) // 拆股 10 倍不是单位问题
  assert.equal(shareUnitFactor(174264, null, -1.41), 1)
  assert.equal(shareUnitFactor(174264, -245028000, 0), 1)
  const yr = (y, v) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val: v, filed: `${y + 1}-02-24`, fp: 'FY', form: '10-K' })
  const out = collectUsFacts({ facts: { 'us-gaap': {
    Revenues: { units: { USD: [yr(2025, 1271789000)] } },
    NetCashProvidedByUsedInOperatingActivities: { units: { USD: [yr(2025, -218090000)] } },
    NetIncomeLoss: { units: { USD: [yr(2025, -245028000)] } },
    EarningsPerShareDiluted: { units: { 'USD/shares': [yr(2025, -1.41)] } },
    WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [yr(2025, 174264)] } },
  } } }, '2026-12-23')
  assert.equal(out.latest.shares, 174264000)
  assert.ok(out.notes.some(n => n.includes('少了单位')))
})

test('HK standardised statements are CNY amounts despite CURRENCY="HKD" (00700 / 01928 / 00388 measured 2026-11-30)', async () => {
  const reply = (url) => {
    const name = new URL(url).searchParams.get('reportName')
    if (name === 'RPT_HKF10_FN_MAININDICATOR') return { result: { data: [{ REPORT_DATE: '2025-12-31 00:00:00', CURRENCY: 'HKD', OPERATE_INCOME: 52315358400, NETCASH_OPERATE: 14796000000, ORG_TYPE: '' }] } }
    if (name === 'RPT_CUSTOM_HKSK_APPFN_CASHFLOW_SUMMARY') return { result: { data: [{ REPORT_LIST: [{ REPORT_DATE: '2025-12-31 00:00:00', CURRENCY: '美元' }] }] } }
    return { result: { data: [] } }
  }
  const out = await collectHk('01928', { json: async (url) => reply(url) })
  assert.equal(out.currency, 'CNY')
  assert.equal(out.years[0].revenue, 52315358400)
  assert.ok(out.notes.some(n => n.includes('按人民币列示') && n.includes('美元')))
})

test('statementCurrency: HK statements are always CNY, whatever the cache says', () => {
  assert.equal(statementCurrency('hk', { currency: 'USD' }), 'CNY')
  assert.equal(statementCurrency('hk', { currency: 'HKD' }), 'CNY')
  assert.equal(statementCurrency('us', { currency: 'EUR' }), 'EUR')
  assert.equal(statementCurrency('cn', { currency: 'CNY' }), 'CNY')
  assert.equal(statementCurrency('us', undefined), undefined)
})

test('publishNotes replaces the stale "未再折算" note on cached HK entries', () => {
  const notes = publishNotes('hk', ['自由现金流未扣除', '原报告币种 美元，东方财富标准化报表已按 HKD 列示，本页未再折算'], false)
  assert.equal(notes.length, 2)
  assert.ok(!notes.some(n => n.includes('未再折算')))
  assert.ok(notes[1].includes('原报告币种 美元'))
  assert.equal(publishNotes('cn', undefined, false), undefined)
})

test('A+H share count: quote names with a trailing note such as (五百) still match the A share', () => {
  assert.equal(listingKey('紫金矿业(五百)'), '紫金矿业')
  assert.equal(listingKey('洛阳钼业（五百）'), '洛阳钼业')
  const universe = [{ market: 'cn', code: '601899', name: '紫金矿业' }, { market: 'hk', code: '02899', name: '紫金矿业' }]
  const quotes = new Map([['sh601899', { name: '紫金矿业', totalShares: 26590798241 }], ['hk02899', { name: '紫金矿业(五百)', totalShares: 5989005101 }]])
  assert.equal(dualListedShares(universe, quotes).get('hk:02899'), 26590798241)
})

test('SEC balance sheet: a stale first tag does not block a fresh fallback tag; debt reads capital-lease tags', () => {
  const yr = (y, v) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val: v, filed: `${y + 1}-02-01`, fp: 'FY', form: '10-K' })
  const inst = (end, val) => ({ end, val, filed: `${Number(end.slice(0, 4)) + 1}-02-01`, form: '10-K' })
  const base = {
    Revenues: { units: { USD: [yr(2025, 1000), yr(2024, 900), yr(2023, 800)] } },
    NetCashProvidedByUsedInOperatingActivities: { units: { USD: [yr(2025, 300), yr(2024, 280), yr(2023, 250)] } },
    PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: [yr(2025, 100), yr(2024, 90), yr(2023, 80)] } },
    WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [yr(2025, 1e8)] } },
  }
  const out = collectUsFacts({ facts: { 'us-gaap': {
    ...base,
    CashAndCashEquivalentsAtCarryingValue: { units: { USD: [inst('2022-12-31', 2000)] } },
    CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents: { units: { USD: [inst('2025-12-31', 670)] } },
    LongTermDebtAndCapitalLeaseObligations: { units: { USD: [inst('2025-12-31', 18165)] } },
    LongTermDebtAndCapitalLeaseObligationsCurrent: { units: { USD: [inst('2025-12-31', 708)] } },
  } } }, '2026-10-20')
  assert.equal(out.latest.cash, 670)
  assert.equal(out.latest.debt, 18873)
  const total = collectUsFacts({ facts: { 'us-gaap': { ...base, DebtAndCapitalLeaseObligations: { units: { USD: [inst('2025-12-31', 500)] } } } } }, '2026-10-20')
  assert.equal(total.latest.debt, 500)
})

test('FCF yield history uses the latest annual FCF published 4 months after year end, against current shares', () => {
  const months = []
  for (let y = 2022; y <= 2026; y++) for (let m = 1; m <= 12; m++) if (y < 2026 || m <= 10) months.push([`${y}-${String(m).padStart(2, '0')}`, 100])
  const years = [{ fy: '2025-12-31', ocf: 120, capex: 20, sbc: 0 }, { fy: '2024-12-31', ocf: 60, capex: 10 }, { fy: '2023-12-31', ocf: 40, capex: 10 }]
  const h = fcfYieldHistory(years, months, 10, 1, 100)
  // price 100 × 10 shares = 1000; FCF 100 (2025, from 2026-05), 50 (2024), 30 (2023)
  assert.equal(h.now, 10)
  assert.equal(h.hi, 10)
  assert.equal(h.lo, 3)
  assert.ok(h.pct > 80)
  assert.equal(fcfYieldHistory(years, months.slice(-10), 10, 1, 100), null)
  assert.deepEqual(parseYahooMonthly({ chart: { result: [{ timestamp: [1759276800], indicators: { quote: [{ close: [1323.554] }] } }] } }), [['2025-10', 1323.55]])
  assert.equal(sicIndustry(7372, 'Services-Prepackaged Software'), '软件与互联网服务')
  assert.equal(sicIndustry(9999, 'Nonclassifiable'), 'Nonclassifiable')
})

test('security master supplies reliable A/H pairs and ADS ratios; H reuses A financials without a name match', () => {
  const { pairs, depositary } = securityMasterMaps([
    { market: 'HK', code: '02899', related: [{ id: 'CN.SH.601899', rel: 'A+H', source: 'ths-tab-hk.ah' }] },
    { market: 'HK', code: '00762', related: [{ id: 'CN.SH.600050', rel: 'A+H', source: 'name-match' }] },
    { market: 'US', code: 'PDD', depositary: { form: 'ADS', ordinaryPerUnit: 4 } },
  ])
  assert.equal(pairs.get('02899'), '601899')
  assert.equal(pairs.has('00762'), false)
  assert.equal(depositary.get('PDD').ordinaryPerUnit, 4)
  const a = { m: 'cn', c: '601899', n: '紫金矿业', ccy: 'CNY', px: 25, pxDate: '2026-11-30', fy: '2025-12-31', years: [['2025', 100, 60, 10]], debt: 1645, cash: 20, inv: 30, mi: 2, shares: 260, beta: 1, notes: [] }
  const h = { m: 'hk', c: '02899', n: '紫金矿业', ccy: 'HKD', px: 18, pxDate: '2026-11-30', fy: '2025-12-31', years: [['2025', 90, 50, 8]], debt: 945, cash: 10, inv: 15, mi: 1, shares: 60, beta: 0.8 }
  const out = unifyAPlusH([a, h], pairs, { rate: 1.2, date: '2026-11-30' })[1]
  assert.equal(out.debt, 1974)
  assert.equal(out.shares, 260)
  assert.equal(out.beta, 1)
  assert.deepEqual(out.ah, { code: '601899', px: 25, pxDate: '2026-11-30', hBeta: 0.8 })
  assert.deepEqual(out.years[0], ['2025', 120, 72, 12])
})

test('publishing ADS converts per-share dividends, preserves unknown ratios and never revives cached zero debt', () => {
  const c = { schema: 3, currency: 'USD', financial: false, orgType: '', years: [{ fy: '2025-12-31', revenue: 100, ocf: 60, capex: 10 }], latest: { fy: '2025-12-31', debt: 0, shares: 400 }, dps: { value: 0.25, currency: 'USD' }, notes: ['有息负债按0'], fetchedAt: '2026-11-30T00:00:00Z', source: 'sec' }
  assert.equal(cachedDebt(c), null)
  const u = { market: 'us', code: 'PDD', name: '拼多多', groups: ['研究公司'] }
  const q = { name: '拼多多', price: 100, date: '2026-11-30' }
  const known = publishItem(u, c, q, { stmtCcy: 'USD', quoteCcy: 'USD', shares: 400, depositary: { form: 'ADS', ordinaryPerUnit: 4 } })
  assert.equal(known.debt, null)
  assert.equal(known.dps, 1)
  assert.deepEqual(known.adr, { per: 4 })
  const unknown = publishItem(u, c, q, { stmtCcy: 'USD', quoteCcy: 'USD', shares: 400, depositary: { form: 'ADS', ordinaryPerUnit: null } })
  assert.equal(unknown.dps, undefined)
  assert.deepEqual(unknown.adr, { per: null })
})

test('TTM requires both cumulative periods and preserves mandatory SBC or interest adjustments', () => {
  const fy = { revenue: 100, ocf: 60, capex: 10, sbc: 5, interestInOcf: 4 }
  const cur = { revenue: 40, ocf: 20, capex: 4, sbc: 2, interestInOcf: 1 }
  const prior = { revenue: 30, ocf: 15, capex: 3, sbc: 1, interestInOcf: 1 }
  assert.deepEqual(buildTtm('2026-09-30', fy, cur, prior), { end: '2026-09-30', revenue: 110, ocf: 65, capex: 11, sbc: 6, interestInOcf: 4, ni: null })
  assert.equal(buildTtm('2026-09-30', fy, { ...cur, sbc: null }, prior), null)
  assert.equal(sicFinancialKind(6022), '银行')
  assert.equal(sicFinancialKind(6211), '证券')
  assert.equal(sicFinancialKind(6311), '保险')
  assert.equal(sicFinancialKind(6712), null)
})

test('集团财务公司的存贷款不算经营现金，存量进投资与有息负债；普通借款缺失时仍是缺失', () => {
  // 贵州茅台 2026 年前三季：存放央行和同业到期 227.2 亿、放贷收回 11.8 亿、客户存款减少 7.7 亿
  const q3 = { NETCASH_OPERATE: 840.6e8, DEPOSIT_INTERBANK_ADD: -7.7e8, LOAN_ADVANCE_ADD: -11.8e8, PBC_INTERBANK_ADD: -227.2e8 }
  assert.ok(Math.abs(cnFinanceFlow(q3) - 231.3e8) < 1e3)
  assert.equal(cnFinanceFlow({ NETCASH_OPERATE: 1e8 }), 0)
  assert.equal(cnFinanceFlow(undefined), 0)
  assert.match(cnFinanceNote(275.5e8, 1073.8e8), /净流入 275\.5 亿元/)
  assert.match(cnFinanceNote(-24.4e8, 364.7e8), /净流出 24\.4 亿元/)
  assert.equal(cnFinanceNote(1e8, 100e8), null)
  assert.equal(cnFinanceNote(0, 100e8), null)
  const z = { MONETARYFUNDS: 100, LONG_LOAN: 20, LONG_EQUITY_INVEST: 5, LEND_FUND: 60, LOAN_ADVANCE: 4, ACCEPT_DEPOSIT_INTERBANK: 30 }
  assert.deepEqual([cnBalance(z, true).investments, cnBalance(z, true).debt], [69, 50])
  assert.deepEqual([cnBalance({ MONETARYFUNDS: 100, LONG_LOAN: 20 }, true).investments, cnBalance({ MONETARYFUNDS: 100, LONG_LOAN: 20 }, true).debt], [null, 20])
  assert.equal(cnBalance({ MONETARYFUNDS: 100, ACCEPT_DEPOSIT_INTERBANK: 30 }, true).debt, null)
  assert.equal(cnFinancial('000617', '金融'), true)
  assert.equal(cnFinancial('300059', '互联网'), true)
  assert.equal(cnFinancial('600519', '食品饮料'), false)
})

test('names: full-width to half-width, CJK spaces removed, English spaces kept', () => {
  assert.equal(cleanName('万  科Ａ'), '万科A')
  assert.equal(cleanName('Adobe  Inc.'), 'Adobe Inc.')
  assert.equal(cleanName('Meta Platforms'), 'Meta Platforms')
})

test('汇率读统一汇率表 fx.json：RUB/USD 有中间价即可折算；缺的币种对不猜、记 missing；落后超过 1 个交易日记 issue', async () => {
  const table = {
    date: '2026-11-30',
    rates: { USD: { cny: 6.708, date: '2026-11-30', source: 'cfets-ccpr' }, HKD: { cny: 0.85656, date: '2026-11-30', source: 'cfets-ccpr' }, RUB: { cny: 0.081041218, date: '2026-11-30', source: 'cfets-ccpr' }, TWD: { cny: 0.20428174, date: '2026-11-30', source: 'yahoo', via: 'USD' } },
    history: { dates: ['2026-11-26', '2026-11-27', '2026-11-30'], series: { USD: [6.7096, 6.7075, 6.708], HKD: [0.85582, 0.8558, 0.85656], RUB: [0.0805, 0.0808, 0.081041218] } },
  }
  const issues = []
  const { rates, missing, stale } = fxFromTable(table, [['CNY', 'HKD'], ['RUB', 'USD'], ['TWD', 'USD'], ['XYZ', 'USD'], ['CNY', 'HKD']], '2026-11-30', issues)
  assert.deepEqual(rates.CNYHKD, { rate: 1.1674605, date: '2026-11-30', src: 'cfets-ccpr', match: 'exact' })
  assert.deepEqual(rates.RUBUSD, { rate: 0.012081279, date: '2026-11-30', src: 'cfets-ccpr', match: 'exact' })
  assert.equal(rates.TWDUSD.src, 'yahoo+cfets-ccpr')
  assert.deepEqual(missing, ['XYZ/USD'])
  assert.deepEqual(stale, [])
  assert.deepEqual(issues, [])
  // 周末跑（行情日 = 周日）：取周五中间价，不算落后
  assert.equal(fxFromTable(table, [['CNY', 'HKD']], '2026-11-29', []).rates.CNYHKD.date, '2026-11-27')
  // 汇率表停在 11-26，行情日 11-30：落后 2 个交易日 → 照用但记 issue（产物 partial）
  const lagIssues = []
  const lagging = { ...table, history: { dates: ['2026-11-26'], series: { HKD: [0.85582], USD: [6.7096] } } }
  const r = fxFromTable(lagging, [['CNY', 'HKD']], '2026-11-30', lagIssues)
  assert.equal(FX_MAX_LAG_SESSIONS, 1)
  assert.equal(r.rates.CNYHKD.date, '2026-11-26')
  assert.deepEqual(r.stale, ['CNY/HKD'])
  assert.match(lagIssues[0], /落后 2 个交易日/)

  // loadFx：文件在 → 读表并记录表日期与来源；文件缺失 → 兜底现取并记 issue
  const dir = mkdtempSync(join(tmpdir(), 'dcf-fx-'))
  try {
    const file = join(dir, 'fx.json')
    writeFileSync(file, JSON.stringify({ ...table, schemaVersion: 1, source: [{ id: 'cfets-ccpr', url: 'https://x', fetchedAt: '2026-11-30T19:17:29Z' }], asOf: '2026-11-30', generatedAt: '2026-11-30T19:17:30Z', frequency: 'daily', expectedLagDays: 3, calendar: 'cn', units: {}, currency: 'CNY', status: 'complete', base: 'CNY' }))
    const ok = await loadFx({ http: null, pairs: [['RUB', 'USD']], asOf: '2026-11-30', issues: [], file })
    assert.deepEqual(ok.meta, { table: 'data/fx.json', asOf: '2026-11-30', generatedAt: '2026-11-30T19:17:30Z', status: 'complete', pairs: ok.rates })
    const fbIssues = []
    const http = { json: async url => { if (url.includes('base=RUB')) throw new Error('HTTP 404'); return { date: '2026-11-30', rates: { HKD: 1.1675 } } } }
    const fb = await loadFx({ http, pairs: [['CNY', 'HKD'], ['RUB', 'USD']], asOf: '2026-11-30', issues: fbIssues, file: join(dir, 'missing.json') })
    assert.deepEqual(fb.rates.CNYHKD, { rate: 1.1675, date: '2026-11-30', src: 'ecb-frankfurter', match: 'latest' })
    assert.deepEqual(fb.missing, ['RUB/USD'])
    assert.equal(fb.meta.table, null)
    assert.match(fbIssues[0], /fx\.json 不存在/)
    assert.match(fbIssues[1], /RUB\/USD 兜底获取失败：HTTP 404/)
  } finally { rmSync(dir, { recursive: true, force: true }) }

  // 缺汇率的公司沿用上次条目并标 fxGap；重复标记不叠加说明
  const carried = carryWithFxGap(carryWithFxGap({ c: 'YNDX', notes: ['旧说明'] }, 'RUB/USD'), 'RUB/USD')
  assert.equal(carried.fxGap, 'RUB/USD')
  assert.equal(carried.notes.length, 2)
  assert.match(carried.notes[0], /RUB\/USD 不在站内汇率表/)
})

test('publishItem 与 A+H 统一把汇率来源写进 fx.src', () => {
  const c = { schema: 4, currency: 'CNY', financial: false, orgType: '', years: [{ fy: '2025-12-31', revenue: 100, ocf: 60, capex: 10 }], latest: { fy: '2025-12-31', debt: 1, shares: 400 }, notes: [], fetchedAt: '2026-11-30T00:00:00Z', source: 'em' }
  const item = publishItem({ market: 'hk', code: '09999', name: 'x', groups: [] }, c, { name: 'x', price: 10, date: '2026-11-30' },
    { k: 1.1674605, conv: { rate: 1.1674605, date: '2026-11-30', src: 'cfets-ccpr', match: 'exact' }, stmtCcy: 'CNY', quoteCcy: 'HKD', shares: 400 })
  assert.deepEqual(item.fx, { from: 'CNY', rate: 1.1674605, date: '2026-11-30', src: 'cfets-ccpr' })
  const cn = { m: 'cn', c: '601899', ccy: 'CNY', years: [['2025', 100, 60, 10]], px: 20, pxDate: '2026-11-30', shares: 1, notes: [] }
  const hk = { m: 'hk', c: '02899', ccy: 'HKD', years: [], px: 15, pxDate: '2026-11-30', notes: [] }
  const [, h] = unifyAPlusH([cn, hk], new Map([['02899', '601899']]), { rate: 1.1674605, date: '2026-11-30', src: 'cfets-ccpr' })
  assert.deepEqual(h.fx, { from: 'CNY', rate: 1.1674605, date: '2026-11-30', src: 'cfets-ccpr' })
})

test('价格一份为准（3.5）：现价取公司库快照收盘价，快照没有才用自取报价并标 pxSrc: live', async () => {
  const { snapshotQuote, resolveQuote } = await import('./dcf-prefill.mjs')
  const snapshot = {
    'cn:600519': { price: 1472.36, date: '2026-11-27', currency: 'CNY', live: { price: 1480, at: '2026-11-28T10:00:00+08:00' } },
    'adr:TSM': { price: 300.5, date: '2026-11-30', currency: 'USD' },
    'hk:00700': { price: 600, date: '2026-11-30', currency: 'USD' }, // 币种对不上不用
  }
  assert.equal(snapshotQuote(snapshot, 'us', 'TSM', 'USD').price, 300.5, '美股依次找 us / adr / ndx')
  assert.equal(snapshotQuote(snapshot, 'hk', '00700', 'HKD'), null)
  assert.equal(snapshotQuote(snapshot, 'cn', '000001', 'CNY'), null)
  const tencent = { name: '贵州茅台', price: 1465.5, date: '2026-11-30', live: true, time: '10:31', totalShares: 1.25e9 }
  const fromSnap = resolveQuote(tencent, snapshotQuote(snapshot, 'cn', '600519', 'CNY'))
  assert.deepEqual(fromSnap, { name: '贵州茅台', price: 1472.36, date: '2026-11-27', totalShares: 1.25e9 }, '收盘价与日期取快照（不取快照的 live），名称与股本仍取腾讯')
  assert.deepEqual(resolveQuote(null, snapshot['adr:TSM']), { price: 300.5, date: '2026-11-30' }, '腾讯没取到也能用快照')
  assert.deepEqual(resolveQuote({ name: '平安银行', price: 12.16, date: '2026-12-01' }, null), { name: '平安银行', price: 12.16, date: '2026-12-01', src: 'live' })
  assert.equal(resolveQuote(null, null), null)
  const item = publishItem({ market: 'cn', code: '600519', name: '贵州茅台', groups: [] }, { latest: { fy: '2025-12-31' }, years: [], notes: [], source: 'x', fetchedAt: '2026-11-30T00:00:00Z' }, fromSnap, { stmtCcy: 'CNY', quoteCcy: 'CNY', shares: 1 })
  assert.equal(item.px, 1472.36)
  assert.equal(item.pxDate, '2026-11-27')
  assert.equal(item.pxSrc, undefined)
  assert.equal(item.pxLive, undefined)
  const live = publishItem({ market: 'cn', code: '000001', name: '平安银行', groups: [] }, { latest: { fy: '2025-12-31' }, years: [], notes: [], source: 'x', fetchedAt: '2026-11-30T00:00:00Z' }, resolveQuote({ name: '平安银行', price: 12.16, date: '2026-12-01' }, null), { stmtCcy: 'CNY', quoteCcy: 'CNY', shares: 1 })
  assert.equal(live.pxSrc, 'live')
})
