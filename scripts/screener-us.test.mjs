// 美股选股器 SEC 管线（BW-MKT-03 SCR-2）。全部离线：录制响应在 scripts/fixtures/screener/（按需裁剪），
// 管线用例用内存里的「SEC 世界」（假请求器）与内存暂存；覆盖 design 第 5 节的财报、证券结构、EDGAR 增量与冷启动用例。
import test from 'node:test'
import assert from 'node:assert/strict'
import * as nodeFs from 'node:fs'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SecStopError, companyFactsUrl, createSecFetcher } from './lib/sec-facts.mjs'
import { FLAG, issuerMarketCapUsd, valuationMetrics } from './lib/screener/fields.mjs'
import { isSecBusinessDay, landingTime, latestLandableDay, shiftBusinessDays } from './lib/screener/sec-calendar.mjs'
import { parseFormIndex, reportFilings, sha256 } from './lib/screener/daily-index.mjs'
import { commitGeneration, generationProblems, recoverGeneration } from './lib/screener/commit.mjs'
import { indexNamespace, tieValues, ttmByPriority, ttmForTag } from './lib/screener/facts.mjs'
import { computeIssuerRow, applyStructure } from './lib/screener/metrics.mjs'
import { adsRatioFromTitle, buildSecurities, parseCoverR1 } from './lib/screener/cover.mjs'
import { STATE_MAX_BYTES, advanceWatermark, checkStateSize, emptyState, parseState, serializeState } from './lib/screener/edgar-state.mjs'
import { entriesFromFiles, validatePayloads, withCutoffFlags } from './lib/screener/output.mjs'
import { RULES_VERSION, runIncremental, runScreenerUs } from './lib/screener/pipeline.mjs'
import { buildUniverse } from './lib/screener/universe.mjs'
import { FILES, downloadBulk, main, parseArgs } from './screener-us.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FIX = join(ROOT, 'scripts/fixtures/screener')
const readFix = p => readFileSync(join(FIX, p), 'utf8')
const cfFix = cik => JSON.parse(readFix(`companyfacts/${cik}.json`))
const CURATED = JSON.parse(readFileSync(join(ROOT, 'scripts/lib/screener/share-classes.json'), 'utf8')).issuers

/** 只保留某日及以前申报的事实：模拟当时的 companyfacts */
function asOf(cf, day) {
  const facts = {}
  for (const [ns, tags] of Object.entries(cf.facts)) {
    for (const [tag, fact] of Object.entries(tags)) {
      const units = {}
      for (const [u, rows] of Object.entries(fact.units)) { const r = rows.filter(x => x.filed <= day); if (r.length) units[u] = r }
      if (Object.keys(units).length) (facts[ns] ??= {})[tag] = { units }
    }
  }
  return { ...cf, facts }
}
const sub = (sic, fiscalYearEnd, forms = []) => ({
  sic: String(sic), fiscalYearEnd,
  filings: { recent: { form: forms.map(f => f.form), accessionNumber: forms.map(f => f.accn), filingDate: forms.map(f => f.filed), isXBRL: forms.map(() => 1) } },
})

// ---------------------------------------------------------------- SEC 营业日与索引落地

test('SEC 营业日：周末、联邦假日、临时闭馆不算；索引在次日纽约时间 4:00 落地（含夏令时）', () => {
  assert.equal(isSecBusinessDay('2026-12-25'), false)
  assert.equal(isSecBusinessDay('2026-12-19'), false)
  assert.equal(isSecBusinessDay('2025-01-09'), false, '卡特总统国丧日临时闭馆')
  assert.equal(isSecBusinessDay('2026-11-26'), false, '感恩节')
  assert.equal(isSecBusinessDay('2026-12-18'), true)
  assert.equal(new Date(landingTime('2026-12-18')).toISOString(), '2026-12-19T09:00:00.000Z')
  assert.equal(new Date(landingTime('2026-07-02')).toISOString(), '2026-07-03T08:00:00.000Z')
  assert.equal(latestLandableDay(Date.parse('2026-12-19T08:59:00Z')), '2026-12-17', '时间未到：周五的索引还不算落地')
  assert.equal(latestLandableDay(Date.parse('2026-12-19T09:01:00Z')), '2026-12-18')
  assert.equal(latestLandableDay(Date.parse('2026-12-28T12:00:00Z')), '2026-12-24', '圣诞节不算营业日')
  assert.equal(shiftBusinessDays('2026-12-19', -5), '2026-12-14')
})

test('每日表格类型索引：解析、先匹配后取数（只留股票池里的财报类表格，8-K 不触发）', () => {
  const text = [
    'Description:           Daily Index of EDGAR Dissemination Feed by Form Type', '',
    'Form Type   Company Name                                                  CIK         Date Filed  File Name',
    '---------------------------------------------------------------------------------------------------------------------------------------------',
    '10-Q        APPLE INC                                                     320193      20261218    edgar/data/320193/0000320193-26-000101.txt',
    '10-Q/A      APPLE INC                                                     320193      20261218    edgar/data/320193/0000320193-26-000102.txt',
    '8-K         APPLE INC                                                     320193      20261218    edgar/data/320193/0000320193-26-000103.txt',
    'SC 13G/A    SOME FUND LP                                                  1234567     20261218    edgar/data/1234567/0001234567-26-000001.txt',
    '6-K         TAIWAN SEMICONDUCTOR MANUFACTURING CO LTD                     1046179     20261218    edgar/data/1046179/0001046179-26-000077.txt',
    '10-K        NOT IN UNIVERSE CORP                                          999999      20261218    edgar/data/999999/0000999999-26-000001.txt',
  ].join('\n')
  const rows = parseFormIndex(text)
  assert.equal(rows.length, 6)
  assert.deepEqual(rows[3], { form: 'SC 13G/A', company: 'SOME FUND LP', cik: '0001234567', filed: '2026-12-18', accession: '0001234567-26-000001' })
  const hits = reportFilings(rows, new Set(['0000320193', '0001046179']))
  assert.deepEqual(hits.map(h => h.accession), ['0000320193-26-000101', '0000320193-26-000102', '0001046179-26-000077'])
  assert.throws(() => parseFormIndex('<html>not an index</html>'), /格式不认识/)
})

// ---------------------------------------------------------------- TTM 与事实匹配（合成事实，手算期望）

const F = (start, end, val, accn, form, filed) => ({ ...(start ? { start } : {}), end, val, accn, form, filed })
const gaap = (tags, dei = null) => ({ facts: { 'us-gaap': Object.fromEntries(Object.entries(tags).map(([t, rows]) => [t, { units: { [/PerShare/.test(t) ? 'USD/shares' : 'USD']: rows } }])), ...(dei ? { dei } : {}) } })
const QUARTERLY = [
  F('2025-01-01', '2025-12-31', 1000, 'K25', '10-K', '2026-02-15'),
  F('2026-01-01', '2026-03-31', 300, 'Q1', '10-Q', '2026-05-01'), F('2025-01-01', '2025-03-31', 200, 'Q1', '10-Q', '2026-05-01'),
  F('2026-01-01', '2026-06-30', 650, 'Q2', '10-Q', '2026-08-01'), F('2025-01-01', '2025-06-30', 450, 'Q2', '10-Q', '2026-08-01'),
  F('2026-01-01', '2026-09-30', 1000, 'Q3', '10-Q', '2026-11-01'), F('2025-01-01', '2025-09-30', 700, 'Q3', '10-Q', '2026-11-01'),
]
const ttmOf = (rows, end, tag = 'Revenues') => ttmForTag(indexNamespace(gaap({ [tag]: rows }).facts['us-gaap']).get(tag).get('USD'), end)

test('TTM = 上一财年 + 本年累计 − 上年同期累计：Q1、Q2（半年累计）、Q3（九个月累计）、年报', () => {
  assert.equal(ttmOf(QUARTERLY, '2026-03-31').value, 1000 + 300 - 200)
  assert.equal(ttmOf(QUARTERLY, '2026-06-30').value, 1000 + 650 - 450)
  assert.equal(ttmOf(QUARTERLY, '2026-09-30').value, 1000 + 1000 - 700)
  assert.equal(ttmOf(QUARTERLY, '2025-12-31').value, 1000)
  assert.equal(ttmOf(QUARTERLY, '2025-12-31').kind, 'annual')
})

test('53 周财年：累计起点与财年起点相差不超过 7 天时照常相减（Costco 式 52 / 53 周历）', () => {
  const rows = [
    F('2022-08-29', '2023-09-03', 2427, 'K23', '10-K', '2023-10-11'), // 371 天
    F('2023-09-04', '2023-11-26', 578, 'Q1', '10-Q', '2023-12-20'), // 84 天
    F('2022-08-29', '2022-11-20', 543, 'Q1', '10-Q', '2023-12-20'), // 上年同期，结束日差 6 天
  ]
  assert.equal(ttmOf(rows, '2023-11-26').value, 2427 + 578 - 543)
})

test('12 / 12 / 12 / 16 周财历（百事式）：半年累计 168 天、九个月累计 252 天照常相减；单季不当作错位证据', () => {
  const rows = [
    F('2024-12-29', '2025-12-27', 9000, 'K25', '10-K', '2026-02-05'), // 52 周
    F('2025-12-28', '2026-06-13', 4100, 'Q2', '10-Q', '2026-07-10'), F('2024-12-29', '2025-06-14', 3900, 'Q2', '10-Q', '2026-07-10'), // 24 周
    F('2025-12-28', '2026-09-05', 6400, 'Q3', '10-Q', '2026-10-08'), F('2024-12-29', '2025-09-06', 6050, 'Q3', '10-Q', '2026-10-08'), // 36 周
    F('2026-06-14', '2026-09-05', 2300, 'Q3', '10-Q', '2026-10-08'), F('2025-06-15', '2025-09-06', 2150, 'Q3', '10-Q', '2026-10-08'), // 单季 12 周
  ]
  assert.equal(ttmOf(rows, '2026-06-13').value, 9000 + 4100 - 3900)
  assert.equal(ttmOf(rows, '2026-09-05').value, 9000 + 6400 - 6050)
  const noYtd = ttmOf(rows.filter(r => r.val !== 6400 && r.val !== 6050), '2026-09-05')
  assert.equal(noYtd.value, null)
  assert.equal(noYtd.misaligned, false, '只有单季、没有累计：数据不够，不是财年变更')
})

test('不跨科目拼 TTM：首选科目缺上年同期时整组换下一个科目，下一个也凑不齐就为空', () => {
  const idx = indexNamespace(gaap({
    Revenues: [QUARTERLY[0], QUARTERLY[1]],
    RevenueFromContractWithCustomerExcludingAssessedTax: [QUARTERLY[2]],
  }).facts['us-gaap'])
  assert.equal(ttmByPriority(idx, ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax'], 'USD', '2026-03-31').value, null)
  const idx2 = indexNamespace(gaap({
    Revenues: [QUARTERLY[0], QUARTERLY[1]],
    RevenueFromContractWithCustomerExcludingAssessedTax: QUARTERLY.slice(0, 3).map(r => ({ ...r, val: r.val * 2 })),
  }).facts['us-gaap'])
  const r = ttmByPriority(idx2, ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax'], 'USD', '2026-03-31')
  assert.equal(r.value, 2 * (1000 + 300 - 200))
  assert.equal(r.tag, 'RevenueFromContractWithCustomerExcludingAssessedTax')
})

test('修订与同日多份：后申报优先；同一天 /A 优先；再按 accession 降序', () => {
  const base = F('2025-01-01', '2025-12-31', 1000, '0000000001-26-000010', '10-K', '2026-02-15')
  assert.equal(ttmOf([base, F('2025-01-01', '2025-12-31', 1010, '0000000001-26-000001', '10-K/A', '2026-03-01')], '2025-12-31').value, 1010)
  assert.equal(ttmOf([base, F('2025-01-01', '2025-12-31', 1005, '0000000001-26-000005', '10-K/A', '2026-02-15')], '2025-12-31').value, 1005)
  assert.equal(ttmOf([base, F('2025-01-01', '2025-12-31', 1020, '0000000001-26-000020', '10-K', '2026-02-15')], '2025-12-31').value, 1020)
})

test('委托书（DEF 14A）里四舍五入的净利润不覆盖 10-K 原值；没有定期报告值时注册说明书补位', () => {
  const ni = [F('2025-01-01', '2025-12-31', 57_048_000_000, 'K', '10-K', '2026-02-13'), F('2025-01-01', '2025-12-31', 57_000_000_000, 'P', 'DEF 14A', '2026-04-07')]
  assert.equal(ttmOf(ni, '2025-12-31', 'NetIncomeLoss').value, 57_048_000_000)
  assert.equal(ttmOf([F('2025-01-01', '2025-12-31', 800, 'S', 'S-1', '2026-03-01')], '2025-12-31').value, 800)
  // 摩根大通 FY2025：companyfacts 里 DEF 14A 的 57,000,000,000 晚于 10-K 的 57,048,000,000
  const jpm = computeIssuerRow({ cik: '0000019617', companyfacts: asOf(cfFix('0000019617'), '2026-05-01'), submissions: sub(6021, '1231') })
  assert.equal(jpm.v.netIncomeFy0, 57_048_000_000)
})

const synthRow = (tags, { sic = 3571, dei = null, fy = '1231' } = {}) => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags, dei), submissions: sub(sic, fy) })

test('财年变更：TTM 窗口里有 10-KT 期间事实，或累计起点对不上任何财年 → FY_CHANGE，TTM 为空', () => {
  const withKt = synthRow({
    Revenues: [F('2024-07-01', '2025-06-30', 900, 'K25', '10-K', '2025-08-15'), F('2025-07-01', '2025-12-31', 480, 'KT', '10-KT', '2026-03-01'),
      F('2026-01-01', '2026-03-31', 250, 'Q1', '10-Q', '2026-05-01'), F('2025-01-01', '2025-03-31', 220, 'Q1', '10-Q', '2026-05-01')],
    Assets: [F(null, '2026-03-31', 5000, 'Q1', '10-Q', '2026-05-01')],
  })
  assert.ok(withKt.flags & FLAG.FY_CHANGE)
  assert.equal(withKt.v.revenue, null)
  const misaligned = synthRow({
    Revenues: [F('2024-07-01', '2025-06-30', 900, 'K25', '10-K', '2025-08-15'), F('2026-01-01', '2026-06-30', 480, 'Q2', '10-Q', '2026-08-01')],
    Assets: [F(null, '2026-06-30', 5000, 'Q2', '10-Q', '2026-08-01')],
  })
  assert.ok(misaligned.flags & FLAG.FY_CHANGE)
  assert.equal(misaligned.v.revenue, null)
})

test('新上市公司（还没有年报、只有本年累计）不算财年变更：TTM 为空但不标 FY_CHANGE', () => {
  const row = synthRow({
    Revenues: [F('2026-01-01', '2026-09-30', 300, 'Q3', '10-Q', '2026-11-10')],
    Assets: [F(null, '2026-09-30', 5000, 'Q3', '10-Q', '2026-11-10')],
  })
  assert.equal(row.flags & FLAG.FY_CHANGE, 0)
  assert.equal(row.v.revenue, null)
  assert.equal(row.v.totalAssets, 5000)
})

test('EPS 只取申报值、不由净利润与股数推算；亏损、负权益旗标', () => {
  const row = synthRow({
    Revenues: [QUARTERLY[0]], NetIncomeLoss: [F('2025-01-01', '2025-12-31', -50, 'K25', '10-K', '2026-02-15')],
    Assets: [F(null, '2025-12-31', 400, 'K25', '10-K', '2026-02-15')], StockholdersEquity: [F(null, '2025-12-31', -30, 'K25', '10-K', '2026-02-15')],
  }, { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [F(null, '2026-02-01', 100, 'K25', '10-K', '2026-02-15')] } } } })
  assert.equal(row.v.epsDilutedFy, null)
  assert.equal(row.v.sharesOut, 100)
  assert.equal(row.v.netIncome, -50)
  assert.ok(row.flags & FLAG.LOSS)
  assert.ok(row.flags & FLAG.NEG_EQUITY)
  assert.equal(row.v.roe, null, '平均权益为负时 ROE 为空')
})

// ---------------------------------------------------------------- 录制的 companyfacts（期望值来自 SEC 原始财报）

test('苹果（9 月财年）：Q1、Q2、Q3 用累计值相减，年报后取年报值（与 10-Q / 10-K 原文一致）', () => {
  const cf = cfFix('0000320193')
  const at = day => computeIssuerRow({ cik: '0000320193', companyfacts: asOf(cf, day), submissions: sub(3571, '0927') })
  // FY2024 391,035；Q1 FY25 124,300 vs 119,575；H1 219,659 vs 210,328；9M 313,695 vs 296,105（百万美元）
  assert.equal(at('2025-02-15').v.revenue, 395_760_000_000)
  assert.equal(at('2025-02-15').v.netIncome, 93_736_000_000 + 36_330_000_000 - 33_916_000_000)
  assert.equal(at('2025-05-15').v.revenue, 400_366_000_000)
  assert.equal(at('2025-08-15').v.revenue, 408_625_000_000)
  const fy = at('2025-11-15')
  assert.equal(fy.v.revenue, 416_161_000_000)
  assert.equal(fy.ttmEnd, '2025-09-27')
  assert.equal(fy.lastForm, '10-K')
  assert.equal(fy.fyEnd, '09-27')
  assert.equal(fy.v.revenueFy1, 391_035_000_000)
  assert.ok(fy.v.epsDilutedFy > 7 && fy.v.epsDilutedFy < 8)
})

test('Alphabet（日历财年）：第二财季用半年累计、第三财季用九个月累计；2025 年换营收科目时不跨科目拼（TTM 为空）', () => {
  const cf = cfFix('0001652044')
  const at = day => computeIssuerRow({ cik: '0001652044', companyfacts: asOf(cf, day), submissions: JSON.parse(readFix('submissions/0001652044.json')) })
  // FY2023 307,394；H1 2024 165,281 vs H1 2023 144,391；9M 2024 253,549 vs 9M 2023 221,084（百万美元，10-Q 原文）
  const q2 = at('2024-08-15')
  assert.equal(q2.ttmEnd, '2024-06-30')
  assert.equal(q2.v.revenue, 307_394_000_000 + 165_281_000_000 - 144_391_000_000)
  const q3 = at('2024-11-15')
  assert.equal(q3.v.revenue, 307_394_000_000 + 253_549_000_000 - 221_084_000_000)
  // 2025 年 7 月起营收改报 Revenues：FY2024 只在旧科目、2025 上半年只在新科目 → 两个科目都凑不齐三分量
  const switched = at('2025-08-15')
  assert.equal(switched.ttmEnd, '2025-06-30')
  assert.equal(switched.v.revenue, null)
  assert.ok(switched.v.netIncome != null, '其他科目不受影响')
  // 2026 年 2 月 10-K 用新科目重报 FY2024 后恢复
  assert.ok(at('2026-11-15').v.revenue > 400_000_000_000)
})

test('英伟达（1 月底财年）与微软（6 月财年）：非日历财年 TTM', () => {
  const nv = computeIssuerRow({ cik: '0001045810', companyfacts: asOf(cfFix('0001045810'), '2025-06-15'), submissions: sub(3674, '0126') })
  assert.equal(nv.v.revenue, 130_497_000_000 + 44_062_000_000 - 26_044_000_000)
  assert.equal(nv.ttmEnd, '2025-04-27')
  assert.ok(nv.v.capex > 0, '资本开支（PaymentsToAcquireProductiveAssets）')
  const ms = computeIssuerRow({ cik: '0000789019', companyfacts: asOf(cfFix('0000789019'), '2025-08-15'), submissions: sub(7372, '0630') })
  assert.equal(ms.v.revenue, 281_724_000_000)
  assert.equal(ms.ttmEnd, '2025-06-30')
})

test('摩根大通：金融业（SIC 6021）不出自由现金流；营收取扣除利息支出后的净收入', () => {
  const row = computeIssuerRow({ cik: '0000019617', companyfacts: asOf(cfFix('0000019617'), '2025-03-01'), submissions: sub(6021, '1231') })
  assert.ok(row.flags & FLAG.FINANCIAL)
  assert.equal(row.v.fcf, null)
  assert.equal(row.v.ocf, null)
  assert.equal(row.v.revenue, 177_556_000_000)
  assert.equal(row.v.netIncome, 58_471_000_000)
})

test('台积电（IFRS、只有年报 XBRL、新台币）：TTM 取年报；封面事实先入账不算财报更新；过期旗标按截止日重算', () => {
  const row = computeIssuerRow({ cik: '0001046179', companyfacts: cfFix('0001046179'), submissions: JSON.parse(readFix('submissions/0001046179.json')) })
  assert.ok(row.flags & FLAG.IFRS)
  assert.equal(row.reportCcy, 'TWD')
  assert.equal(row.annualForm, '20-F')
  assert.equal(row.ttmEnd, '2024-12-31')
  assert.equal(row.v.revenue, 2_894_307_700_000)
  assert.equal(row.filed < '2026-01-01', true, '只看财务命名空间：2026 年 20-F 只有封面事实入账')
  assert.ok(withCutoffFlags(row, '2026-12-18').flags & FLAG.STALE_REPORT)
  assert.equal(withCutoffFlags(row, '2025-06-30').flags & FLAG.STALE_REPORT, 0)
})

test('好市多（52 / 53 周财年）：FY2023 为 53 周 371 天仍按年度；Q1 FY24 TTM 与 10-Q 原文一致；24 周半年累计 167 天也认', () => {
  const cf = cfFix('0000909832')
  const subm = JSON.parse(readFix('submissions/0000909832.json'))
  const q1 = computeIssuerRow({ cik: '0000909832', companyfacts: asOf(cf, '2024-01-15'), submissions: subm })
  // FY2023（2022-08-29～2023-09-03）242,290；Q1 FY24 57,799；Q1 FY23 54,437（百万美元，10-K 0000909832-23-000042 与 10-Q 0000909832-23-000065 原文）
  assert.equal(q1.ttmEnd, '2023-11-26')
  assert.equal(q1.v.revenue, 242_290_000_000 + 57_799_000_000 - 54_437_000_000)
  assert.equal(q1.v.revenueFy0, 242_290_000_000)
  assert.equal(q1.flags & FLAG.FY_CHANGE, 0)
  const h1 = computeIssuerRow({ cik: '0000909832', companyfacts: asOf(cf, '2023-03-20'), submissions: subm })
  assert.equal(h1.ttmEnd, '2023-02-12')
  assert.ok(h1.v.revenue > 230_000_000_000 && h1.v.revenue < 240_000_000_000)
})

test('CMB.TECH（20-F、IFRS、6-K 0001604481-25-000010 带半年报 XBRL）：TTM = 年度 + 本年上半年 − 上年上半年', () => {
  const row = computeIssuerRow({ cik: '0001604481', companyfacts: cfFix('0001604481'), submissions: JSON.parse(readFix('submissions/0001604481.json')) })
  assert.ok(row.flags & FLAG.IFRS)
  assert.equal(row.ttmEnd, '2025-06-30')
  assert.equal(row.v.revenue, 940_246_000 + 622_852_000 - 492_377_000)
  assert.equal(row.v.netIncome, 870_829_000 + 51_766_350 - 679_620_307)
})

test('Ferguson（2025 年财年由 7 月改为 12 月，10-KT 0002011641-26-000006）：FY_CHANGE，TTM 与同比为空', () => {
  const row = computeIssuerRow({ cik: '0002011641', companyfacts: cfFix('0002011641'), submissions: JSON.parse(readFix('submissions/0002011641.json')) })
  assert.ok(row.flags & FLAG.FY_CHANGE)
  assert.equal(row.v.revenue, null)
  assert.equal(row.v.revenueYoY, null)
  assert.ok(row.v.totalAssets > 0, '资产负债表照常')
})

test('美国航空（TTM 亏损、负权益）：LOSS、NEG_EQUITY，净利率为负照常给出', () => {
  const row = computeIssuerRow({ cik: '0000006201', companyfacts: cfFix('0000006201'), submissions: JSON.parse(readFix('submissions/0000006201.json')) })
  assert.equal(row.ttmEnd, '2026-09-30')
  assert.equal(row.v.netIncome, 111_000_000 - 580_000_000 - 12_000_000)
  assert.ok(row.flags & FLAG.LOSS)
  assert.ok(row.flags & FLAG.NEG_EQUITY)
  assert.ok(row.v.netMargin < 0)
})

test('营收合并口径：NetApp 另报的 Revenues 是分部栏（同期小于 RevenueFromContract…），TTM 取合并营收 79.86 亿、年报 69.25 亿', () => {
  const row = computeIssuerRow({ cik: '0001002047', companyfacts: cfFix('0001002047'), submissions: JSON.parse(readFix('submissions/0001002047.json')) })
  assert.equal(row.ttmEnd, '2026-10-30')
  // 10-K 0001193125-26-259683：FY2026（2025-04-26～2026-04-24）合并营收 6,925（Revenues 栏 6,237 是分部）；
  // 10-Q 0001193125-26-483827：本年上半年 4,325、上年上半年 3,264（百万美元，损益表 Net revenues 挂在 RevenueFromContract…）
  assert.equal(row.v.revenue, 6_925_000_000 + 4_325_000_000 - 3_264_000_000)
  assert.equal(row.v.revenueFy0, 6_925_000_000)
  assert.equal(row.v.revenueFy1, 6_572_000_000, 'FY2025：Revenues 5,907 小于合并 6,572')
})

test('营收合并口径（合成）：同期总额科目不一致时用损益表勾稽确认合计——强勾稽（营业利润 + 成本费用）定合计；弱勾稽（毛利 + 营业成本）只否决更小的值；没有证据时取同期总额候选的最大值并置 REVENUE_UNVERIFIED（复审第 4 轮，此前沿用优先级）；被否决又没有可确认的替代时留空并置位', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, 'A-25', '10-K', `${y + 1}-02-20`)
  const H = (y, val) => F(`${y}-01-01`, `${y}-06-30`, val, 'Q-26', '10-Q', '2026-08-01')
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  const unverified = r => (r.flags & FLAG.REVENUE_UNVERIFIED) !== 0
  // 没有勾稽证据（Paychex 式：Revenues 含客户资金利息、比合同收入大）→ 复审第 4 轮起取最大值并标记（与优先级结果相同）
  const none = row({ [R]: [Y(2025, 1000)], [C]: [Y(2025, 950)] })
  assert.deepEqual([none.v.revenue, none.v.revenueFy0, unverified(none)], [1000, 1000, true])
  // 合同收入更大（KOPN 式，次优先科目）→ 取最大值，不再按优先级取较小的 Revenues
  const bigger = row({ [R]: [Y(2025, 950)], [C]: [Y(2025, 1000)] })
  assert.deepEqual([bigger.v.revenue, bigger.v.revenueFy0, unverified(bigger)], [1000, 1000, true])
  // 衍生品亏损让总营收小于合同收入（Williams / Devon 式）：Revenues 强勾稽（营业利润 200 + 成本费用 800）→ 仍取 Revenues
  assert.equal(row({ [R]: [Y(2025, 1000)], [C]: [Y(2025, 1200)], OperatingIncomeLoss: [Y(2025, 200)], CostsAndExpenses: [Y(2025, 800)] }).v.revenue, 1000)
  // Revenues 是分部栏（NetApp 式）：合同收入弱勾稽（毛利 600 + 营业成本 400）且更大 → 改取合同收入；年报序列同样
  const n = row({ [R]: [Y(2025, 900), Y(2024, 800)], [C]: [Y(2025, 1000), Y(2024, 950)], GrossProfit: [Y(2025, 600), Y(2024, 570)], CostOfGoodsAndServicesSold: [Y(2025, 400), Y(2024, 380)] })
  assert.equal(n.v.revenue, 1000)
  assert.deepEqual([n.v.revenueFy0, n.v.revenueFy1], [1000, 950])
  // 弱勾稽的那行比 Revenues 小（Dollar Tree 式：净销售额算毛利，总营收另含其他收入）→ 不否决 Revenues，也没有证据确认它 →
  // 取最大值 Revenues 并标记
  const dt = row({ [R]: [Y(2025, 1000)], [C]: [Y(2025, 990)], GrossProfit: [Y(2025, 390)], CostOfGoodsAndServicesSold: [Y(2025, 600)] })
  assert.deepEqual([dt.v.revenue, unverified(dt)], [1000, true])
  // Revenues 被否决、勾稽得上的合同收入凑不齐分量 → 留空，不落到 IncludingAssessedTax
  const amb = row({
    [R]: [Y(2025, 900), H(2026, 500), H(2025, 400)],
    [C]: [Y(2025, 1000)],
    RevenueFromContractWithCustomerIncludingAssessedTax: [Y(2025, 1100), H(2026, 600), H(2025, 450)],
    GrossProfit: [Y(2025, 600)], CostOfGoodsAndServicesSold: [Y(2025, 400)], NetIncomeLoss: [Y(2025, 50), H(2026, 30), H(2025, 20)],
  })
  assert.equal(amb.ttmEnd, '2026-06-30')
  assert.equal(amb.v.revenue, null)
  assert.equal(amb.v.revenueFy0, 1000)
  assert.ok(unverified(amb), '被否决又没有替代而留空也置位')
  // 证据确认的值不置位
  assert.ok(!unverified(n))
})

test('营收同报告同范围：后一份年报重述比较期、不再报旧合同收入时，旧科目不参加最大值（AD、TIPT 出售业务后的 FY1）', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  // AD：2026-02-20 的 10-K 0000821130-26-000012 把 2025、2024 年经营收入重述为 162.961、102.933 百万；
  // 旧合同收入 3,667 百万只留在 2025-02-21 的 10-K 0000821130-25-000023。当前 TTM 已是持续经营口径。
  const ad = row({
    [R]: [
      F('2025-01-01', '2025-12-31', 162961000, '0000821130-26-000012', '10-K', '2026-02-20'),
      F('2024-01-01', '2024-12-31', 102933000, '0000821130-26-000012', '10-K', '2026-02-20'),
      F('2026-01-01', '2026-09-30', 159952000, '0000821130-26-000052', '10-Q', '2026-11-06'),
      F('2025-01-01', '2025-09-30', 102632000, '0000821130-26-000052', '10-Q', '2026-11-06'),
    ],
    [C]: [F('2024-01-01', '2024-12-31', 3667000000, '0000821130-25-000023', '10-K', '2025-02-21')],
  })
  assert.equal(ad.ttmEnd, '2026-09-30')
  assert.deepEqual([ad.v.revenue, ad.v.revenueFy0, ad.v.revenueFy1], [220281000, 162961000, 102933000])
  // TIPT：2026-03-09 的 10-K 0001393726-26-000009 把 2025、2024 年持续经营收入重述为 0.488、1.520 百万；
  // 旧合同收入 341.469 百万只留在 2025-03-03 的 10-K。2026 年前三季度持续经营收入为 0，上年同期 0.485 百万，TTM = 0.003 百万。
  const tipt = row({
    [R]: [
      F('2025-01-01', '2025-12-31', 488000, '0001393726-26-000009', '10-K', '2026-03-09'),
      F('2024-01-01', '2024-12-31', 1520000, '0001393726-26-000009', '10-K', '2026-03-09'),
      F('2026-01-01', '2026-09-30', 0, '0001393726-26-000056', '10-Q', '2026-10-28'),
      F('2025-01-01', '2025-09-30', 485000, '0001393726-26-000056', '10-Q', '2026-10-28'),
    ],
    [C]: [F('2024-01-01', '2024-12-31', 341469000, '0001393726-25-000028', '10-K', '2025-03-03')],
  })
  assert.equal(tipt.v.revenue, 3000)
  assert.deepEqual([tipt.v.revenueFy0, tipt.v.revenueFy1], [488000, 1520000])
  // 同一申报日的两个总额仍冲突时，继续取最大值并置位
  const same = row({
    [R]: [F('2025-01-01', '2025-12-31', 950, 'A-26', '10-K', '2026-02-20')],
    [C]: [F('2025-01-01', '2025-12-31', 1000, 'A-26', '10-K', '2026-02-20')],
  })
  assert.deepEqual([same.v.revenueFy0, (same.flags & FLAG.REVENUE_UNVERIFIED) !== 0], [1000, true])
  // 更晚年报丢掉最高优先科目，剩下两个总额仍冲突：先排除旧 Revenues，再取最大值，不能把年度值和 TTM 抹空
  const S = 'SalesRevenueNet'
  const dropped = row({
    [R]: [F('2025-01-01', '2025-12-31', 2000, 'A-25', '10-K', '2026-02-20')],
    [C]: [F('2025-01-01', '2025-12-31', 900, 'A-26', '10-K', '2027-02-20')],
    [S]: [F('2025-01-01', '2025-12-31', 1000, 'A-26', '10-K', '2027-02-20')],
  })
  assert.deepEqual([dropped.v.revenue, dropped.v.revenueFy0, (dropped.flags & FLAG.REVENUE_UNVERIFIED) !== 0], [1000, 1000, true])
  const droppedTtm = row({
    [R]: [F('2025-01-01', '2025-12-31', 2000, 'A-25', '10-K', '2026-02-20')],
    [C]: [
      F('2025-01-01', '2025-12-31', 900, 'A-26', '10-K', '2027-02-20'),
      F('2026-01-01', '2026-09-30', 400, 'Q3-26', '10-Q', '2027-11-06'),
      F('2025-01-01', '2025-09-30', 300, 'Q3-26', '10-Q', '2027-11-06'),
    ],
    [S]: [
      F('2025-01-01', '2025-12-31', 1000, 'A-26', '10-K', '2027-02-20'),
      F('2026-01-01', '2026-09-30', 450, 'Q3-26', '10-Q', '2027-11-06'),
      F('2025-01-01', '2025-09-30', 350, 'Q3-26', '10-Q', '2027-11-06'),
    ],
  })
  assert.equal(droppedTtm.ttmEnd, '2026-09-30')
  assert.deepEqual([droppedTtm.v.revenue, droppedTtm.v.revenueFy0, (droppedTtm.flags & FLAG.REVENUE_UNVERIFIED) !== 0], [1100, 1000, true])
  // 同日 10-K/A 丢掉旧科目：按修正件优先，旧 Revenues 不参加取大
  const amend = row({
    [R]: [F('2025-01-01', '2025-12-31', 2000, 'A-26', '10-K', '2026-02-20')],
    [C]: [F('2025-01-01', '2025-12-31', 900, 'A-26A', '10-K/A', '2026-02-20')],
  })
  assert.deepEqual([amend.v.revenue, amend.v.revenueFy0], [900, 900])
  // 更晚修正只重报 2025 合同收入，2026 年九个月仍用 Revenues：TTM 可以空，但不能把正常日历年标成财年变更
  const aligned = row({
    [R]: [
      F('2024-01-01', '2024-12-31', 1800, 'A-24', '10-K', '2025-02-20'),
      F('2025-01-01', '2025-12-31', 2000, 'A-25', '10-K', '2026-02-20'),
      F('2026-01-01', '2026-09-30', 1600, 'Q3-26', '10-Q', '2026-11-06'),
      F('2025-01-01', '2025-09-30', 1500, 'Q3-26', '10-Q', '2026-11-06'),
    ],
    [C]: [F('2025-01-01', '2025-12-31', 1900, 'A-26A', '10-K/A', '2026-03-01')],
  })
  assert.deepEqual([aligned.v.revenue, aligned.v.revenueFy0, aligned.v.revenueFy1, (aligned.flags & FLAG.FY_CHANGE) !== 0], [null, 1900, 1800, false])
  // 2025 年报改用合同收入，后来 10-Q 才补上全年 Revenues：丢掉这个值后仍要用原来的年度日期判断财年有没有变
  const switched = row({
    [R]: [
      F('2024-01-01', '2024-12-31', 1800, 'K24', '10-K', '2025-02-20'),
      F('2025-01-01', '2025-12-31', 2000, 'Q25', '10-Q', '2026-05-01'),
      F('2026-01-01', '2026-09-30', 1600, 'Q3', '10-Q', '2026-11-06'),
      F('2025-01-01', '2025-09-30', 1500, 'Q3', '10-Q', '2026-11-06'),
    ],
    [C]: [F('2025-01-01', '2025-12-31', 1900, 'K25', '10-K', '2026-02-20')],
  })
  assert.deepEqual([switched.v.revenue, switched.v.revenueFy0, (switched.flags & FLAG.FY_CHANGE) !== 0], [null, 1900, false])
  // 更晚年报换科目后，10-Q 又重报同一年度比较栏：年度序列仍用年报表格里的合同收入，不能把这一年弄丢
  const repeated = row({
    [R]: [F('2025-01-01', '2025-12-31', 2000, 'A-25', '10-K', '2026-02-20')],
    [C]: [
      F('2025-01-01', '2025-12-31', 900, 'A-26', '10-K', '2027-02-20'),
      F('2025-01-01', '2025-12-31', 900, 'Q1-27', '10-Q', '2027-05-01'),
    ],
  })
  assert.deepEqual([repeated.v.revenue, repeated.v.revenueFy0], [900, 900])
  // 年报里营业利润 100 + 成本 850 闭合 Revenues 950；后来 10-Q 只改成本比较栏，不能据此把年报营收改成合同收入 1,000
  const kTies = {
    [R]: [F('2025-01-01', '2025-12-31', 950, 'A-26', '10-K', '2026-02-20')],
    [C]: [F('2025-01-01', '2025-12-31', 1000, 'A-26', '10-K', '2026-02-20')],
    OperatingIncomeLoss: [F('2025-01-01', '2025-12-31', 100, 'A-26', '10-K', '2026-02-20')],
    CostsAndExpenses: [F('2025-01-01', '2025-12-31', 850, 'A-26', '10-K', '2026-02-20')],
  }
  const tied = row(kTies)
  assert.deepEqual([tied.v.revenue, tied.v.revenueFy0, (tied.flags & FLAG.REVENUE_UNVERIFIED) !== 0], [950, 950, false])
  const qCost = row({ ...kTies, CostsAndExpenses: [...kTies.CostsAndExpenses, F('2025-01-01', '2025-12-31', 900, 'Q1-26', '10-Q', '2026-05-01')] })
  assert.deepEqual([qCost.v.revenue, qCost.v.revenueFy0, (qCost.flags & FLAG.REVENUE_UNVERIFIED) !== 0], [950, 950, false])
  const qBoth = row({
    ...kTies,
    [R]: [...kTies[R], F('2025-01-01', '2025-12-31', 950, 'Q1-26', '10-Q', '2026-05-01')],
    CostsAndExpenses: [...kTies.CostsAndExpenses, F('2025-01-01', '2025-12-31', 900, 'Q1-26', '10-Q', '2026-05-01')],
  })
  assert.deepEqual([qBoth.v.revenue, qBoth.v.revenueFy0, (qBoth.flags & FLAG.REVENUE_UNVERIFIED) !== 0], [950, 950, false])
  // 只有 S-1 / 6-K 的年度数也要做合并口径校验：营业利润 100 + 成本 850 闭合 SalesRevenueNet 950
  for (const form of ['S-1', '6-K']) {
    const loose = row({
      [R]: [F('2025-01-01', '2025-12-31', 1000, 'A', form, '2026-02-01')],
      SalesRevenueNet: [F('2025-01-01', '2025-12-31', 950, 'A', form, '2026-02-01')],
      OperatingIncomeLoss: [F('2025-01-01', '2025-12-31', 100, 'A', form, '2026-02-01')],
      CostsAndExpenses: [F('2025-01-01', '2025-12-31', 850, 'A', form, '2026-02-01')],
    })
    assert.equal(loose.v.revenue, 950, form)
  }
  // 该期已有年报营收时，后来 10-Q 另报的总额科目不参加年报期 TTM
  const qOnly = row({
    SalesRevenueNet: [F('2025-01-01', '2025-12-31', 900, 'K', '10-K', '2026-02-20')],
    [R]: [F('2025-01-01', '2025-12-31', 2000, 'Q', '10-Q', '2026-05-01')],
    NetIncomeLoss: [F('2025-01-01', '2025-12-31', 90, 'K', '10-K', '2026-02-20')],
  })
  assert.deepEqual([qOnly.v.revenue, qOnly.v.revenueFy0], [900, 900])
  // 20-F 里的半年比较栏不是年报期：后来 6-K 用另一个总额科目重述该半年时，要看见冲突
  const ifrs = tags => computeIssuerRow({ cik: '0000000001', companyfacts: { facts: { 'ifrs-full': Object.fromEntries(Object.entries(tags).map(([t, rows]) => [t, { units: { USD: rows } }])) } }, submissions: sub(3571, '1231') })
  const half = ifrs({
    Assets: [F(null, '2026-06-30', 5000, 'H', '6-K', '2026-08-15')],
    Revenue: [
      F('2025-01-01', '2025-12-31', 1000, 'A', '20-F', '2026-03-01'),
      F('2026-01-01', '2026-06-30', 600, 'H', '6-K', '2026-08-15'),
      F('2025-01-01', '2025-06-30', 450, 'A', '20-F', '2026-03-01'),
    ],
    RevenueFromContractsWithCustomers: [F('2025-01-01', '2025-06-30', 500, 'H', '6-K', '2026-08-15')],
    ProfitLossAttributableToOwnersOfParent: [F('2025-01-01', '2025-12-31', 100, 'A', '20-F', '2026-03-01'), F('2026-01-01', '2026-06-30', 60, 'H', '6-K', '2026-08-15'), F('2025-01-01', '2025-06-30', 50, 'H', '6-K', '2026-08-15')],
  })
  assert.equal(half.ttmEnd, '2026-06-30')
  assert.equal(half.v.revenueFy0, 1000)
  assert.ok((half.flags & FLAG.REVENUE_UNVERIFIED) !== 0, '半年分量冲突要置位')
  assert.notEqual(half.revenueSource.ttm?.basis, 'plain')
  const halfTie = ifrs({
    Assets: [F(null, '2026-06-30', 5000, 'H', '6-K', '2026-08-15')],
    Revenue: [
      F('2025-01-01', '2025-12-31', 1000, 'A', '20-F', '2026-03-01'),
      F('2026-01-01', '2026-06-30', 600, 'H', '6-K', '2026-08-15'),
      F('2025-01-01', '2025-06-30', 450, 'A', '20-F', '2026-03-01'),
    ],
    RevenueFromContractsWithCustomers: [F('2025-01-01', '2025-06-30', 500, 'H', '6-K', '2026-08-15')],
    GrossProfit: [F('2025-01-01', '2025-06-30', 300, 'H', '6-K', '2026-08-15')],
    CostOfSales: [F('2025-01-01', '2025-06-30', 200, 'H', '6-K', '2026-08-15')],
    ProfitLossAttributableToOwnersOfParent: [F('2025-01-01', '2025-12-31', 100, 'A', '20-F', '2026-03-01'), F('2026-01-01', '2026-06-30', 60, 'H', '6-K', '2026-08-15'), F('2025-01-01', '2025-06-30', 50, 'H', '6-K', '2026-08-15')],
  })
  assert.notEqual(halfTie.revenueSource.ttm?.basis, 'plain')
  assert.ok((halfTie.flags & FLAG.REVENUE_UNVERIFIED) !== 0, '半年勾稽要用 6-K 证据')
  const laterAnnual = ifrs({
    Assets: [F(null, '2026-06-30', 5000, 'H', '6-K', '2026-05-01')],
    Revenue: [
      F('2025-01-01', '2025-12-31', 1000, 'A', '20-F', '2026-03-01'),
      F('2026-01-01', '2026-06-30', 600, 'H', '6-K', '2026-05-01'),
      F('2025-01-01', '2025-06-30', 500, 'H', '6-K', '2026-05-01'),
    ],
    RevenueFromContractsWithCustomers: [F('2025-01-01', '2025-06-30', 450, 'A2', '20-F', '2026-08-15')],
    ProfitLossAttributableToOwnersOfParent: [F('2025-01-01', '2025-12-31', 100, 'A', '20-F', '2026-03-01'), F('2026-01-01', '2026-06-30', 60, 'H', '6-K', '2026-05-01'), F('2025-01-01', '2025-06-30', 50, 'H', '6-K', '2026-05-01')],
  })
  assert.ok((laterAnnual.flags & FLAG.REVENUE_UNVERIFIED) !== 0, '后来 20-F 半年比较栏不能把 6-K 总额踢出冲突检查')
  assert.notEqual(laterAnnual.revenueSource.ttm?.basis, 'plain')
})

test('营收合并口径（复审第 2 轮）：优先科目被否决后跳过中间的非总额科目，继续检查排在后面的 SalesRevenueNet；替代值仍须有勾稽证据', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, 'A-25', '10-K', `${y + 1}-02-20`)
  const H = (y, val) => F(`${y}-01-01`, `${y}-06-30`, val, 'Q-26', '10-Q', '2026-08-01')
  const tie = { GrossProfit: [Y(2025, 600)], CostOfGoodsAndServicesSold: [Y(2025, 400)] }
  // 审查者的离线输入：最近一期是年报；Revenues 500 被弱勾稽 1,000 否决，中间的 IncludingAssessedTax 没有值
  const a = row({ Revenues: [Y(2025, 500)], SalesRevenueNet: [Y(2025, 1000)], ...tie })
  assert.equal(a.ttmEnd, '2025-12-31')
  assert.deepEqual([a.v.revenue, a.v.revenueFy0], [1000, 1000])
  // 交错顺序：中间的非总额科目（IncludingAssessedTax）有值也不采用，继续到 SalesRevenueNet
  const b = row({ Revenues: [Y(2025, 500)], RevenueFromContractWithCustomerIncludingAssessedTax: [Y(2025, 1100)], SalesRevenueNet: [Y(2025, 1000)], ...tie })
  assert.deepEqual([b.v.revenue, b.v.revenueFy0], [1000, 1000])
  // 被否决后的替代值必须每个分量都有勾稽证据：SalesRevenueNet 的半年累计与 Revenues 不一致、又没有勾稽 → TTM 留空
  const c = row({
    Revenues: [Y(2025, 500), H(2026, 300), H(2025, 250)],
    SalesRevenueNet: [Y(2025, 1000), H(2026, 560), H(2025, 480)],
    ...tie, NetIncomeLoss: [Y(2025, 50), H(2026, 30), H(2025, 20)],
  })
  assert.equal(c.ttmEnd, '2026-06-30')
  assert.equal(c.v.revenue, null)
  assert.equal(c.v.revenueFy0, 1000)
  // 半年累计也勾稽得上 → 取 SalesRevenueNet 的 TTM
  const d = row({
    Revenues: [Y(2025, 500), H(2026, 300), H(2025, 250)],
    SalesRevenueNet: [Y(2025, 1000), H(2026, 560), H(2025, 480)],
    GrossProfit: [Y(2025, 600), H(2026, 330), H(2025, 280)], CostOfGoodsAndServicesSold: [Y(2025, 400), H(2026, 230), H(2025, 200)],
    NetIncomeLoss: [Y(2025, 50), H(2026, 30), H(2025, 20)],
  })
  assert.equal(d.v.revenue, 1000 + 560 - 480)
})

test('营收合并口径（复审第 3 轮）：单候选匹配不算证据；已闭合的毛利 + 营业成本不被推翻；单步式报表只认成本费用合计；强证据互相冲突时全部作废（复审第 4 轮起无证据取最大值并置位）', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, 'A-25', '10-K', `${y + 1}-02-20`)
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  const pub = r => [r.v.revenue, r.v.revenueFy0]
  // bw-check 复现 1：合并 1,000 已由毛利 600 + 营业成本 400 闭合；营业费用 300 + 营业利润 200 = 500 闭合不了
  // （另有 100 未标注的营业费用），「不含营业成本」假设 500 + 400 = 900 恰好等于较窄的合同收入——单候选匹配不得推翻已闭合的 1,000
  const one = { [R]: [Y(2025, 1000)], [C]: [Y(2025, 900)], GrossProfit: [Y(2025, 600)], CostOfGoodsAndServicesSold: [Y(2025, 400)], OperatingExpenses: [Y(2025, 300)], OperatingIncomeLoss: [Y(2025, 200)] }
  assert.deepEqual(pub(row(one)), [1000, 1000], '复现 1')
  // bw-check 复现 2：单步式（没有毛利、营业成本标签），CostsAndExpenses 800 + 营业利润 200 = 1,000 是独立的报表关系；
  // 局部营业费用 400 没有毛利 + 营业成本闭合，不算证据。两种挂法都不得发布 600
  const single = { CostsAndExpenses: [Y(2025, 800)], OperatingExpenses: [Y(2025, 400)], OperatingIncomeLoss: [Y(2025, 200)] }
  assert.deepEqual(pub(row({ [R]: [Y(2025, 600)], [C]: [Y(2025, 1000)], ...single })), [1000, 1000], '复现 2(a)：Revenues 600、合同收入 1,000')
  assert.deepEqual(pub(row({ [R]: [Y(2025, 1000)], [C]: [Y(2025, 600)], ...single })), [1000, 1000], '复现 2(b)：Revenues 1,000、合同收入 600')
  // 单步式报表也可以把营业成本列为成本费用合计里的一行（没有毛利小计；Hasbro 式：营业成本 1,296.2 在合计 4,690.2 之内）：
  // 营业利润 11.1 + CostsAndExpenses 4,690.2 = 4,701.3 → 确认合同收入，否决较大的 Revenues 5,365.9
  assert.deepEqual(pub(row({ [R]: [Y(2025, 5365.9e6)], [C]: [Y(2025, 4701.3e6)], CostOfGoodsAndServicesSold: [Y(2025, 1296.2e6)], CostsAndExpenses: [Y(2025, 4690.2e6)], OperatingIncomeLoss: [Y(2025, 11.1e6)] })), [4701.3e6, 4701.3e6], '单步式含营业成本行')
  // 两组都满足条件的强证据指向不同值：两个营业成本科目（400、300）各自与毛利 600 闭合出 1,000（CostsAndExpenses 800）和 900（OperatingExpenses 700）
  // → 全部作废，只剩弱勾稽（1,000、900 都比 1,100 小，不否决）→ 没有证据，取同期总额候选的最大值 Revenues 1,100（复审第 4 轮；与此前的冻结优先级结果相同）
  const conflict = { GrossProfit: [Y(2025, 600)], CostOfRevenue: [Y(2025, 400)], CostOfGoodsAndServicesSold: [Y(2025, 300)], CostsAndExpenses: [Y(2025, 800)], OperatingExpenses: [Y(2025, 700)], OperatingIncomeLoss: [Y(2025, 200)] }
  assert.deepEqual(pub(row({ [R]: [Y(2025, 1100)], [C]: [Y(2025, 1000)], ...conflict })), [1100, 1100], '冲突的强证据作废')
  const index = indexNamespace(gaap({ ...conflict, [R]: [Y(2025, 1100)] }).facts['us-gaap'])
  const ties = { income: 'OperatingIncomeLoss', totalCosts: ['CostsAndExpenses'], opex: ['OperatingExpenses'], gross: 'GrossProfit', cost: ['CostOfRevenue', 'CostOfGoodsAndServicesSold'] }
  const f = index.get(R).get('USD')[0]
  assert.deepEqual(tieValues(index, ties, 'USD', f).filter(t => t.strong), [])
})

test('营收合并口径（复审第 2、3 轮）：营业利润 + 营业费用只有毛利 + 营业成本闭合时才是强证据；费用在毛利线以下时用不重叠的成本与费用闭合损益表；闭合不了时不作证据', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, 'A-25', '10-K', `${y + 1}-02-20`)
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  // 审查者的离线输入：毛利 600、营业成本 400、营业费用 400（不含营业成本）、营业利润 200 → 营收 1,000；两种科目顺序都应取 1,000
  const pl = { GrossProfit: [Y(2025, 600)], CostOfGoodsAndServicesSold: [Y(2025, 400)], OperatingExpenses: [Y(2025, 400)], OperatingIncomeLoss: [Y(2025, 200)] }
  for (const [narrow, full] of [[R, C], [C, R]]) {
    const r = row({ [narrow]: [Y(2025, 600)], [full]: [Y(2025, 1000)], ...pl })
    assert.deepEqual([r.v.revenue, r.v.revenueFy0], [1000, 1000], `${narrow} 600 / ${full} 1,000`)
  }
  // 有营业成本行、没有毛利行：「费用含营业成本」得 600、「不含」得 1,000，两个候选都对得上 → 无法确认，不作证据 → 取最大值 1,000（复审第 4 轮；此前按优先级取 600）
  assert.equal(row({ [R]: [Y(2025, 600)], [C]: [Y(2025, 1000)], CostOfGoodsAndServicesSold: [Y(2025, 400)], OperatingExpenses: [Y(2025, 400)], OperatingIncomeLoss: [Y(2025, 200)] }).v.revenue, 1000)
  // 单步式（没有毛利、营业成本标签）只有局部营业费用：复审第 3 轮起不算证据（只认成本费用合计）→ 取最大值 1,100
  assert.equal(row({ [R]: [Y(2025, 1100)], [C]: [Y(2025, 1000)], OperatingExpenses: [Y(2025, 800)], OperatingIncomeLoss: [Y(2025, 200)] }).v.revenue, 1100)
  // 毛利、营业成本、营业费用都在且营业费用含营业成本（营业利润 + 营业费用 = 毛利 + 营业成本）：整张表闭合 → 强证据
  assert.equal(row({ [R]: [Y(2025, 1100)], [C]: [Y(2025, 1000)], GrossProfit: [Y(2025, 600)], CostOfGoodsAndServicesSold: [Y(2025, 400)], OperatingExpenses: [Y(2025, 800)], OperatingIncomeLoss: [Y(2025, 200)] }).v.revenue, 1000)
  // 有营业成本行、没有毛利行，只有一种假设恰好对得上候选（RxSight 2026 年前三季度式：营业利润 −500 + 营业费用 1,390 = 890）：
  // 复审第 3 轮起单候选匹配不算证据（表闭合不了）→ 取最大值 890（复审第 4 轮；第 3 轮沿用优先级 Revenues 820）
  assert.equal(row({ [R]: [Y(2025, 820)], [C]: [Y(2025, 890)], CostOfGoodsAndServicesSold: [Y(2025, 210)], OperatingExpenses: [Y(2025, 1390)], OperatingIncomeLoss: [Y(2025, -500)] }).v.revenue, 890)
  // 有营业成本行、没有毛利行（单步式，营业成本是成本费用合计里的一行）：营业利润 200 + CostsAndExpenses 800 = 1,000 → 确认 Revenues
  assert.equal(row({ [R]: [Y(2025, 1000)], [C]: [Y(2025, 1200)], CostOfRevenue: [Y(2025, 500)], OperatingIncomeLoss: [Y(2025, 200)], CostsAndExpenses: [Y(2025, 800)] }).v.revenue, 1000)
  // 但它若只等于毛利线以下的费用（营业利润 + 它 = 毛利），说明不含营业成本 → 不作营收证据，改用闭合值毛利 + 营业成本
  assert.equal(row({ [R]: [Y(2025, 600)], [C]: [Y(2025, 1000)], GrossProfit: [Y(2025, 600)], CostOfRevenue: [Y(2025, 400)], CostsAndExpenses: [Y(2025, 400)], OperatingIncomeLoss: [Y(2025, 200)] }).v.revenue, 1000)
})

test('营收口径待核（复审第 4 轮）：总额候选冲突又没有证据 → 取同期总额候选的最大值并置 REVENUE_UNVERIFIED；同比、CAGR 两端科目不同或一端最大值一端证据确认时留空', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(6282, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, `A-${y}`, '10-K', `${y + 1}-02-20`)
  const H = (y, val) => F(`${y}-01-01`, `${y}-06-30`, val, `Q-${y}`, '10-Q', `${y}-08-01`)
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  const unverified = r => (r.flags & FLAG.REVENUE_UNVERIFIED) !== 0
  const ratio = x => Number(x.toFixed(6))
  // 资管式（只有局部营业费用、没有毛利与成本费用合计）：Revenues 每期都大于合同收入，没有证据 → 取 Revenues（最大值），
  // TTM 在 Revenues 一个科目内相减；同比、CAGR 两端同一科目照常
  const blk = row({
    [R]: [Y(2025, 20_407), Y(2024, 17_859), Y(2023, 17_873), Y(2022, 19_000), H(2026, 11_000), H(2025, 10_000), H(2024, 9_000)],
    [C]: [Y(2025, 12_794), Y(2024, 11_012), Y(2023, 11_061), Y(2022, 12_000), H(2026, 7_000), H(2025, 6_300), H(2024, 5_900)],
    OperatingExpenses: [Y(2025, 13_000), Y(2024, 11_500), Y(2023, 11_700), Y(2022, 12_500), H(2026, 7_100), H(2025, 6_500), H(2024, 6_000)],
    OperatingIncomeLoss: [Y(2025, 7_400), Y(2024, 6_300), Y(2023, 6_100), Y(2022, 6_400), H(2026, 3_900), H(2025, 3_500), H(2024, 3_000)],
    NetIncomeLoss: [Y(2025, 6_000), Y(2024, 5_500), Y(2023, 5_400), Y(2022, 5_200), H(2026, 3_200), H(2025, 3_000), H(2024, 2_800)],
  })
  assert.equal(blk.ttmEnd, '2026-06-30')
  assert.deepEqual([blk.v.revenue, blk.v.revenueFy0, blk.v.revenueFy1, blk.v.revenueFy2, blk.v.revenueFy3], [21_407, 20_407, 17_859, 17_873, 19_000])
  assert.equal(blk.v.revenueYoY, ratio(21_407 / (17_859 + 10_000 - 9_000) - 1))
  assert.equal(blk.v.revenueCagr3y, ratio((20_407 / 19_000) ** (1 / 3) - 1))
  assert.equal(blk.v.opMargin, ratio(7_800 / 21_407))
  assert.ok(unverified(blk))
  // 有营业成本行、没有毛利（KOPN 式）：Revenues 1.53M 与合同收入 39.324M 冲突，营业费用闭合不了 → 取合同收入 39.324M
  const kopn = row({
    [R]: [Y(2025, 1.53e6)], [C]: [Y(2025, 39.324e6)], CostOfGoodsAndServicesSold: [Y(2025, 25e6)],
    OperatingExpenses: [Y(2025, 20e6)], OperatingIncomeLoss: [Y(2025, -6e6)], NetIncomeLoss: [Y(2025, -5e6)],
  })
  assert.deepEqual([kopn.v.revenue, kopn.v.revenueFy0, kopn.v.grossMargin], [39.324e6, 39.324e6, ratio(14.324 / 39.324)])
  assert.ok(unverified(kopn))
  // 跨科目与「最大值对证据确认值」：
  //  2025 Revenues 由成本费用合计闭合确认（证据）；2024 两者冲突取 Revenues（最大值）；2023 只有 Revenues；2022 冲突取合同收入（最大值）
  //  → 同比两端同为 Revenues，但一端证据确认、一端最大值 → 空；CAGR 两端科目不同 → 空；FY 各年照常给出
  const mixed = row({
    [R]: [Y(2025, 1_000), Y(2024, 950), Y(2023, 900), Y(2022, 800)],
    [C]: [Y(2025, 900), Y(2024, 940), Y(2022, 850)],
    CostsAndExpenses: [Y(2025, 800)], OperatingIncomeLoss: [Y(2025, 200)],
    NetIncomeLoss: [Y(2025, 100), Y(2024, 90), Y(2023, 80), Y(2022, 70)],
  })
  assert.deepEqual([mixed.v.revenue, mixed.v.revenueFy0, mixed.v.revenueFy1, mixed.v.revenueFy2, mixed.v.revenueFy3], [1_000, 1_000, 950, 900, 850])
  assert.deepEqual([mixed.v.revenueYoY, mixed.v.revenueCagr3y], [null, null])
  assert.ok(unverified(mixed))
  // 同一科目、一端无冲突一端最大值 → 照常计算（只有 FY3 冲突，Revenues 1,000 大于合同收入 990）
  const same = row({
    [R]: [Y(2025, 1_331), Y(2024, 1_200), Y(2023, 1_100), Y(2022, 1_000)],
    [C]: [Y(2022, 990)],
    NetIncomeLoss: [Y(2025, 100), Y(2024, 90), Y(2023, 80), Y(2022, 70)],
  })
  assert.deepEqual([same.v.revenue, same.v.revenueYoY, same.v.revenueFy3, same.v.revenueCagr3y], [1_331, ratio(1_331 / 1_200 - 1), 1_000, 0.1])
  assert.ok(unverified(same), 'FY3 取最大值也置位')
})

test('营收口径待核（复审第 4 轮）：只有一个总额候选、候选一致（相差 < 0.05%）、或有第 3 轮认可的勾稽证据 → 照常取值，不置位', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, `A-${y}`, '10-K', `${y + 1}-02-20`)
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  const unverified = r => (r.flags & FLAG.REVENUE_UNVERIFIED) !== 0
  const opexOnly = { OperatingExpenses: [Y(2025, 800), Y(2024, 700)], OperatingIncomeLoss: [Y(2025, 200), Y(2024, 150)] }
  const single = row({ [R]: [Y(2025, 1000), Y(2024, 900)], ...opexOnly })
  assert.deepEqual([single.v.revenue, single.v.revenueYoY, single.v.revenueFy0, single.v.revenueFy1], [1000, 0.111111, 1000, 900])
  assert.ok(!unverified(single), '单候选')
  const agree = row({ [R]: [Y(2025, 1000), Y(2024, 900)], [C]: [Y(2025, 1000.3), Y(2024, 900)], ...opexOnly })
  assert.deepEqual([agree.v.revenue, agree.v.revenueFy0], [1000, 1000])
  assert.ok(!unverified(agree), '候选一致')
  // 强证据（单步式成本费用合计闭合）与弱证据（毛利 + 营业成本否决更小的分部栏）
  const strong = row({ [R]: [Y(2025, 600)], [C]: [Y(2025, 1000)], CostsAndExpenses: [Y(2025, 800)], OperatingExpenses: [Y(2025, 400)], OperatingIncomeLoss: [Y(2025, 200)] })
  assert.deepEqual([strong.v.revenue, strong.v.revenueFy0], [1000, 1000])
  assert.ok(!unverified(strong), '强证据')
  const weak = row({ [R]: [Y(2025, 900)], [C]: [Y(2025, 1000)], GrossProfit: [Y(2025, 600)], CostOfGoodsAndServicesSold: [Y(2025, 400)] })
  assert.deepEqual([weak.v.revenue, weak.v.revenueFy0], [1000, 1000])
  assert.ok(!unverified(weak), '弱证据否决分部栏')
})

test('营收口径待核（2.7）：弱勾稽命中较小总额时，若更大候选未被否决，不得把弱勾稽当成独立确认；总额凑不齐 TTM 时后备科目要带上该期冲突', () => {
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap(tags), submissions: sub(7372, '1231') })
  const Y = (y, val) => F(`${y}-01-01`, `${y}-12-31`, val, `A-${y}`, '10-K', `${y + 1}-02-20`)
  const H = (y, val) => F(`${y}-01-01`, `${y}-06-30`, val, `Q-${y}`, '10-Q', `${y}-08-01`)
  const R = 'Revenues', C = 'RevenueFromContractWithCustomerExcludingAssessedTax'
  const I = 'RevenueFromContractWithCustomerIncludingAssessedTax'
  const unverified = r => (r.flags & FLAG.REVENUE_UNVERIFIED) !== 0
  const ratio = x => Number(x.toFixed(6))
  // 路径一：年报 Revenues 1,000 等于毛利 600 + 成本 400，合同收入 1,200 更大且没有强证据。
  // 弱勾稽只能否决更小的值，不能确认 1,000。发布值取同期最大值 1,200，同比两端同为合同收入，并置位。
  const weakHit = row({
    [R]: [Y(2025, 1000), Y(2024, 950)],
    [C]: [Y(2025, 1200), Y(2024, 1140)],
    GrossProfit: [Y(2025, 600), Y(2024, 570)],
    CostOfGoodsAndServicesSold: [Y(2025, 400), Y(2024, 380)],
    NetIncomeLoss: [Y(2025, 50), Y(2024, 40)],
  })
  assert.deepEqual([weakHit.v.revenue, weakHit.v.revenueFy0, weakHit.v.revenueYoY], [1200, 1200, ratio(1200 / 1140 - 1)])
  assert.ok(unverified(weakHit), '弱勾稽命中较小总额不得绕开旗标')
  assert.equal(weakHit.revenueSource.ttm.basis, 'max')
  // 路径二：最近半年两个总额候选 400 与 550，都缺年度分量；IncludingAssessedTax 能凑出 TTM 1,200。
  // 后备值可以发布，但该期冲突必须带上，旗标不能为 0。
  const fallback = row({
    [R]: [H(2026, 400), H(2025, 380)],
    [C]: [H(2026, 550), H(2025, 520)],
    [I]: [Y(2025, 1100), H(2026, 600), H(2025, 500), Y(2024, 1000), H(2024, 400)],
    NetIncomeLoss: [Y(2025, 50), H(2026, 30), H(2025, 20)],
  })
  assert.equal(fallback.ttmEnd, '2026-06-30')
  assert.deepEqual([fallback.v.revenue, fallback.v.revenueYoY], [1200, ratio(1200 / 1100 - 1)])
  assert.ok(unverified(fallback), '后备科目发布时要带上总额冲突')
  assert.equal(fallback.revenueSource.ttm.tag, I)
  assert.notEqual(fallback.revenueSource.ttm.basis, 'plain')
})

test('契约：用零补缺（短期投资、商业票据、融资租赁）、负债分项按申报值相加（LongTermDebt 已含一年内到期不再加）、拆分长期债务缺一项置 PARTIAL', () => {
  const at = (tag, val) => ({ [tag]: [F(null, '2025-12-31', val, 'A-25', '10-K', '2026-02-20')] })
  const row = tags => computeIssuerRow({ cik: '0000000001', companyfacts: gaap({ ...at('Assets', 5000), ...tags }), submissions: sub(3571, '1231') })
  const a = row({ ...at('CashAndCashEquivalentsAtCarryingValue', 100), ...at('LongTermDebt', 500), ...at('LongTermDebtCurrent', 50), ...at('ShortTermBorrowings', 30), ...at('CommercialPaper', 20) })
  assert.equal(a.v.cashAndSti, 100, '没有短期投资科目按 0')
  assert.equal(a.v.totalDebt, 500 + 30 + 20, 'LongTermDebt 已含一年内到期；短期借款与商业票据按申报值相加')
  assert.equal(a.flags & FLAG.PARTIAL, 0)
  const b = row({ ...at('LongTermDebtNoncurrent', 400) })
  assert.equal(b.v.totalDebt, 400)
  assert.ok(b.flags & FLAG.PARTIAL)
  assert.equal(row({}).v.totalDebt, null, '各分项全缺 → null')
  assert.equal(row({ ...at('ShortTermInvestments', 10) }).v.cashAndSti, null, '现金科目缺 → null')
})

// ---------------------------------------------------------------- 证券结构与发行人市值（封面 R1 + 人工来源表）

const quotes = obj => new Map(Object.entries(obj).map(([id, close]) => [id, { close, quoteCcy: 'USD', splitsSinceSharesAsOf: 1 }]))
const USD = ccy => ({ USD: 1, TWD: 0.031 })[ccy] ?? null
function structureOf(cik, coverFile, { curated = CURATED[cik] ?? null, tickers, annualForm = '10-K', masterTicker = null } = {}) {
  const cover = parseCoverR1(readFix(`cover/${coverFile}`))
  return buildSecurities({ issuer: { cik, tickers, masterTicker }, cover, dei: null, annualForm, curated, coverAccn: 'COVER' })
}
const flip = s => s.securities.map(x => ({ ...x, primary: x.listed && !x.primary }))

test('Alphabet：A、C 上市，B 未上市按 1:1 折 A；市值逐类别求和、与主证券选择无关；sharesOut 为三类合计', () => {
  const s = structureOf('0001652044', 'r1-googl.htm', { tickers: ['GOOGL', 'GOOG'] })
  const by = Object.fromEntries(s.securities.map(x => [x.id, x]))
  assert.equal(by['US.GOOGL'].shares, 5_822_000_000)
  assert.equal(by['US.GOOG'].shares, 5_438_000_000)
  assert.equal(by['US.CIK0001652044.CLASS-B'].shares, 837_000_000)
  assert.equal(by['US.CIK0001652044.CLASS-B'].convertsTo, 'US.GOOGL')
  assert.equal(s.sharesOut, 12_097_000_000)
  assert.ok(s.flags & FLAG.MULTI_CLASS)
  assert.equal(s.flags & FLAG.CLASS_UNKNOWN, 0)
  const q = quotes({ 'US.GOOGL': 300, 'US.GOOG': 301 })
  const expected = 300 * 5_822_000_000 + 301 * 5_438_000_000 + 300 * 837_000_000
  assert.equal(issuerMarketCapUsd(s.securities, q, USD, '2026-03-01').value, expected)
  assert.equal(issuerMarketCapUsd(flip(s), q, USD, '2026-03-01').value, expected)
})

test('伯克希尔：封面代码 BRK.A → BRK-A；sharesOut 为 A 类等价股（B 按 1/1,500），市值按各自股价', () => {
  const s = structureOf('0001067983', 'r1-brk.htm', { tickers: ['BRK-B', 'BRK-A'], masterTicker: 'BRK-B' })
  const by = Object.fromEntries(s.securities.map(x => [x.id, x]))
  assert.equal(by['US.BRK-A'].shares, 511_820)
  assert.equal(by['US.BRK-B'].shares, 1_389_605_139)
  assert.equal(s.primaryId, 'US.BRK-B')
  assert.equal(Math.round(s.sharesOut), Math.round(511_820 + 1_389_605_139 / 1500))
  // 契约：单位是来源表 sharesOutUnit 指定的基准类别（A 类等价股），主证券是 BRK-B 也不变；口径日取各类别最晚的
  assert.match(CURATED['0001067983'].sharesOutUnit, /A/)
  assert.equal(s.sharesAsOf, '2026-01-31')
  const q = quotes({ 'US.BRK-A': 750_000, 'US.BRK-B': 500 })
  const expected = 750_000 * 511_820 + 500 * 1_389_605_139
  assert.equal(issuerMarketCapUsd(s.securities, q, USD, '2026-03-01').value, expected)
  assert.equal(issuerMarketCapUsd(flip(s), q, USD, '2026-03-01').value, expected)
})

test('台积电 ADS：1 ADS = 5 股（人工来源表，20-F 原文）；市值 = ADS 价 ÷ 5 × 普通股数，估值分母新台币只换算一次', () => {
  const s = structureOf('0001046179', 'r1-tsm.htm', { tickers: ['TSM'], annualForm: '20-F' })
  const ads = s.securities.find(x => x.kind === 'ads')
  const common = s.securities.find(x => x.kind === 'common')
  assert.equal(ads.id, 'US.TSM')
  assert.equal(ads.underlyingPerUnit, 5)
  assert.equal(ads.convertsTo, common.id)
  assert.equal(common.listed, false)
  assert.ok(common.shares > 25_000_000_000)
  const mcap = issuerMarketCapUsd(s.securities, quotes({ 'US.TSM': 250 }), USD, '2026-03-01').value
  assert.equal(issuerMarketCapUsd(s.securities, quotes({ 'US.TSM': 250 }), USD, '2026-05-01').reason, 'shares-stale', '20-F 股数一年一报：口径日超过 120 天市值为空')
  assert.equal(mcap, 250 / 5 * common.shares)
  const row = applyStructure(computeIssuerRow({ cik: '0001046179', companyfacts: cfFix('0001046179'), submissions: JSON.parse(readFix('submissions/0001046179.json')) }), s)
  const val = valuationMetrics(row, mcap, USD)
  assert.equal(val.mcap, mcap)
  assert.equal(val.pe, mcap / (row.v.netIncome * 0.031))
  assert.equal(row.v.netMargin, Number((row.v.netIncome / row.v.revenue).toFixed(6)), '比率类指标同币种计算、不折算')
  assert.notEqual(val.pe, mcap / row.v.netIncome)
  assert.notEqual(val.pe, mcap / (row.v.netIncome * 0.031 * 0.031))
})

test('缺可靠类别值时保持为空：20-F 封面写普通股的代码（比例未知）、多类股没有人工来源表', () => {
  const tsm = structureOf('0001046179', 'r1-tsm.htm', { curated: null, tickers: ['TSM'], annualForm: '20-F' })
  assert.ok(tsm.flags & FLAG.CLASS_UNKNOWN)
  assert.equal(tsm.securities.find(x => x.id === 'US.TSM').underlyingPerUnit, null)
  assert.equal(issuerMarketCapUsd(tsm.securities, quotes({ 'US.TSM': 250 }), USD, '2026-05-01').value, null)
  const googl = structureOf('0001652044', 'r1-googl.htm', { curated: null, tickers: ['GOOGL', 'GOOG'] })
  assert.ok(googl.flags & FLAG.CLASS_UNKNOWN)
  assert.equal(googl.sharesOut, null)
  assert.equal(issuerMarketCapUsd(googl.securities, quotes({ 'US.GOOGL': 300, 'US.GOOG': 301 }), USD, '2026-03-01').value, null)
})

test('封面代码写法不同按去标点比对（Brown-Forman 10-Q 0000014693-26-000059：封面 BFA / BFB，交易所表 BF-A / BF-B）', () => {
  const s = structureOf('0000014693', 'r1-bf.htm', { tickers: ['BF-B', 'BF-A'] })
  assert.deepEqual(s.securities.filter(x => x.listed).map(x => x.id).sort(), ['US.BF-A', 'US.BF-B'])
  assert.equal(s.primaryId, 'US.BF-B')
  assert.ok(s.flags & FLAG.MULTI_CLASS)
  assert.equal(s.sharesOut, null, '两类股没有人工来源表：普通股等价股数留空')
})

test('封面没有 12(b) 证券表、只有一个股数栏（RGA 10-Q 0000898174-26-000040）→ 交易所表唯一代码的单一类别普通股', () => {
  const s = structureOf('0000898174', 'r1-rga.htm', { tickers: ['RGA', 'RZB', 'RZC'], masterTicker: 'RGA' })
  assert.deepEqual(s.securities.map(x => [x.id, x.kind, x.listed, x.underlyingPerUnit]), [['US.RGA', 'common', true, 1]])
  assert.equal(s.sharesOut, 65_049_910)
  assert.equal(s.flags & FLAG.CLASS_UNKNOWN, 0)
})

test('封面上交易所表的代码全是优先股或票据（公用事业子公司）→ 没有上市普通股，不进股票池', () => {
  const cover = { ok: true, sections: [
    { member: 'x_PreferredMember', label: 'Preferred', title: '5% First Preferred Stock, cumulative, par value $25', ticker: 'PCG-PE', exchange: 'NYSE', shares: null },
    { member: null, label: null, title: null, ticker: null, shares: 264_374_809, sharesAsOf: '2026-10-20' },
  ] }
  const s = buildSecurities({ issuer: { cik: '0000075488', tickers: ['PCG-PE'], masterTicker: null }, cover, annualForm: '10-K', coverAccn: 'C' })
  assert.equal(s.noListedEquity, true)
})

test('封面各栏没有能对上的代码：唯一权益类别绑定到交易所表里像普通股的代码；只有优先股代码时剔除', () => {
  const cover = { ok: true, sections: [
    { member: null, label: null, title: 'American Depositary Shares, each representing two ordinary shares', ticker: null, noTicker: true, shares: null },
    { member: null, label: null, title: 'Ordinary shares of $0.25 each', ticker: null, noTicker: true, shares: 1_550_000_000, sharesAsOf: '2025-12-31' },
  ] }
  const s = buildSecurities({ issuer: { cik: '0000901832', tickers: ['AZN'], masterTicker: null }, cover, annualForm: '20-F', coverAccn: 'C' })
  const ads = s.securities.find(x => x.kind === 'ads')
  assert.equal(ads.id, 'US.AZN')
  assert.equal(ads.listed, true)
  assert.equal(ads.underlyingPerUnit, 2)
  assert.equal(ads.convertsTo, s.securities.find(x => x.kind === 'common').id)
  const pref = buildSecurities({ issuer: { cik: '0000030554', tickers: ['CTA-PB', 'CTA-PA'], masterTicker: null }, cover: { ok: true, sections: [
    { member: null, label: null, title: 'Common Stock', ticker: null, noTicker: true, shares: 200, sharesAsOf: '2026-10-01' },
  ] }, annualForm: '10-K', coverAccn: 'C' })
  assert.equal(pref.noListedEquity, true)
})

test('无名、无类别字样的股数栏并入唯一一个同样无类别字样的已命名普通股（GENC 式封面）', () => {
  const cover = { ok: true, sections: [
    { member: 'us-gaap_CommonStockMember', label: 'Common Stock [Member]', title: 'Common Stock', ticker: 'GENC', exchange: 'NASDAQ', shares: null },
    { member: 'us-gaap_CommonStockMember', label: 'Common Stock [Member]', title: null, ticker: null, shares: 12_338_845, sharesAsOf: '2026-12-01' },
    { member: 'us-gaap_CommonClassBMember', label: 'Class B common stock [Member]', title: null, ticker: null, shares: 2_318_857, sharesAsOf: '2026-12-01' },
  ] }
  const s = buildSecurities({ issuer: { cik: '0000064472', tickers: ['GENC'], masterTicker: null }, cover, annualForm: '10-K', coverAccn: 'C' })
  const by = Object.fromEntries(s.securities.map(x => [x.id, x]))
  assert.equal(by['US.GENC'].shares, 12_338_845)
  assert.equal(s.securities.length, 2)
  assert.ok(s.flags & FLAG.CLASS_UNKNOWN, 'B 类折算比例无来源 → 留空')
})

test('主证券回退：封面 12(b) 代码改名前的旧写法（BDAI 20-F 0001213900-26-047560 封面写 HKIT）→ 唯一已命名普通股绑定交易所表代码；比例未知标 CLASS_UNKNOWN', () => {
  const s = structureOf('0001742341', 'r1-bdai.htm', { tickers: ['BDAI'], annualForm: '20-F' })
  const primary = s.securities.find(x => x.primary)
  assert.equal(s.primaryId, 'US.BDAI')
  assert.deepEqual([primary.id, primary.listed, primary.kind], ['US.BDAI', true, 'common'])
  assert.equal(primary.shares, 21_107_364, '封面 A 类股数保留')
  assert.equal(primary.underlyingPerUnit, null, '20-F 上市代码分不出 ADS 还是直接上市')
  assert.ok(s.flags & FLAG.CLASS_UNKNOWN)
  assert.deepEqual(s.tickers, ['BDAI'])
  assert.ok(s.securities.some(x => x.kind === 'unlisted-common' && x.shares === 8_192_000))
})

test('主证券回退：已命名普通股不止一个、都对不上代码 → 另建上市证券保留代码，股数与比例留空；产物校验拒绝主证券未上市', () => {
  const cover = { ok: true, sections: [
    { member: 'us-gaap_CommonClassAMember', label: 'Class A', title: 'Class A Common Stock', ticker: 'OLDA', shares: 100 },
    { member: 'us-gaap_CommonClassBMember', label: 'Class B', title: 'Class B Common Stock', ticker: 'OLDB', shares: 50 },
  ] }
  const s = buildSecurities({ issuer: { cik: '0000000042', tickers: ['NEWA'], masterTicker: null }, cover, annualForm: '10-K', coverAccn: 'X' })
  const primary = s.securities.find(x => x.primary)
  assert.deepEqual([primary.id, primary.listed, primary.shares, primary.underlyingPerUnit], ['US.NEWA', true, null, null])
  assert.ok(s.flags & FLAG.CLASS_UNKNOWN)
  assert.equal(s.sharesOut, null)
  // 校验：主证券必须是同一发行人的上市证券
  const payloads = {
    fundamentals: { rows: { ...Object.fromEntries(['id', 'issuer', 'tickers', 'name', 'exchange', 'sector', 'reportCcy', 'fyEnd', 'lastForm', 'filed', 'periodEnd', 'ttmEnd', 'sharesAsOf', 'flags'].map(k => [k, [k === 'id' ? 'US.CIK0000000042.CLASS-A' : k === 'issuer' ? '0000000042' : null]])), v: {} } },
    securities: { rows: { id: ['US.CIK0000000042.CLASS-A'], issuer: ['0000000042'], kind: ['common'], classLabel: [''], listed: [false], quoteCcy: [null], shares: [null], sharesAsOf: [null], sharesAccn: [null], underlyingPerUnit: [null], convertsTo: [null], ratioAccn: [null], primary: [true] } },
  }
  assert.ok(validatePayloads(payloads).some(p => /未上市/.test(p)))
  payloads.securities.rows.listed = [true]
  payloads.securities.rows.issuer = ['0000000043']
  assert.ok(validatePayloads(payloads).some(p => /不属于/.test(p)))
})

test('ADS 比例只读封面标题原文：每 ADS 代表 n 股、n ADS 代表 m 股、分数；读不出为空', () => {
  assert.equal(adsRatioFromTitle('American Depositary Shares, each representing eight ordinary shares'), 8)
  assert.equal(adsRatioFromTitle('American Depositary Shares (one Americandepositary share representing four Class Aordinary shares, par value US$0.000005 per share)'), 4)
  assert.equal(adsRatioFromTitle('American depositary shares, each representing one-fourth of one ordinary share'), 0.25)
  assert.equal(adsRatioFromTitle('American Depositary Shares'), null)
})

// ---------------------------------------------------------------- 管线：内存里的 SEC 世界

const T = iso => Date.parse(iso)
const SAT = T('2026-12-19T12:00:00Z') // 最近已落地营业日 2026-12-18
const cikOf = n => String(n).padStart(10, '0')
const idxHeader = 'Form Type   Company Name   CIK   Date Filed  File Name\n' + '-'.repeat(80)
const idxLine = (form, cik, day, accn) => `${form.padEnd(12)}COMPANY ${Number(cik)}    ${Number(cik)}    ${day.replace(/-/g, '')}    edgar/data/${Number(cik)}/${accn}.txt`

/** 一家合成发行人：每份申报带一组年度事实（营收 = 基数 + 序号） */
function issuerFacts(n, filings) {
  const rev = [], ni = [], assets = []
  filings.forEach((f, i) => {
    rev.push(F(`${2024 + i}-01-01`, `${2024 + i}-12-31`, 1000 * n + i, f.accn, '10-K', f.filed))
    ni.push(F(`${2024 + i}-01-01`, `${2024 + i}-12-31`, 100 * n + i, f.accn, '10-K', f.filed))
    assets.push(F(null, `${2024 + i}-12-31`, 5000 * n + i, f.accn, '10-K', f.filed))
  })
  return gaap({ Revenues: rev, NetIncomeLoss: ni, Assets: assets }, { EntityCommonStockSharesOutstanding: { units: { shares: [F(null, filings.at(-1).filed, 10 * n, filings.at(-1).accn, '10-K', filings.at(-1).filed)] } } })
}

function world(n = 6) {
  const w = { cf: new Map(), sub: new Map(), idx: new Map(), missing: new Set(), deny403: new Set(), listing: null, calls: [], stopAt: null, covers: new Map(), cover404: new Set() }
  for (let i = 1; i <= n; i++) w.cf.set(cikOf(i), issuerFacts(i, [{ accn: `${cikOf(i)}-25-000001`, filed: '2025-02-20' }]))
  for (let i = 1; i <= n; i++) w.sub.set(cikOf(i), sub(3571, '1231', [{ form: '10-K', accn: `${cikOf(i)}-25-000001`, filed: '2025-02-20' }]))
  w.cf.set(cikOf(99), null)
  w.sub.set(cikOf(99), sub(6726, '1231', [{ form: 'N-CSR', accn: `${cikOf(99)}-25-000001`, filed: '2025-02-20' }]))
  w.universe = [...Array.from({ length: n }, (_, k) => k + 1), 99].map(i => ({ cik: cikOf(i), name: `Co ${i}`, tickers: [`T${i}`], exchanges: { [`T${i}`]: 'Nasdaq' }, masterTicker: null }))
  /** 某天出现一份申报（索引里有、companyfacts 里还没入账） */
  w.file = (i, day, accn, form = '10-Q') => { w.idx.set(day, [...(w.idx.get(day) ?? []), idxLine(form, cikOf(i), day, accn)]) }
  /** SEC 把这份申报入账 companyfacts */
  w.ingest = (i, accn, filed) => {
    const prev = w.cf.get(cikOf(i))
    const old = prev.facts['us-gaap'].Revenues.units.USD.map(r => ({ accn: r.accn, filed: r.filed }))
    w.cf.set(cikOf(i), issuerFacts(i, [...old, { accn, filed }]))
  }
  const serve = (url, opts) => {
    w.calls.push(url)
    if (w.stopAt && w.calls.length >= w.stopAt) throw new SecStopError(url)
    let m = /companyfacts\/CIK(\d{10})\.json$/.exec(url)
    if (m) return w.cf.get(m[1]) ? structuredClone(w.cf.get(m[1])) : (opts?.allow404 ? null : assert.fail(`404 ${url}`))
    m = /submissions\/CIK(\d{10})\.json$/.exec(url)
    if (m) return w.sub.get(m[1]) ? structuredClone(w.sub.get(m[1])) : null
    m = /form\.(\d{4})(\d{2})(\d{2})\.idx$/.exec(url)
    if (m) {
      const day = `${m[1]}-${m[2]}-${m[3]}`
      if (w.deny403.has(day)) throw Object.assign(new Error(`403 ${url}`), { status: 403, url })
      if (w.missing.has(day)) return null
      return `${idxHeader}\n${(w.idx.get(day) ?? []).join('\n')}\n`
    }
    if (/daily-index\/\d{4}\/QTR\d\/index\.json$/.test(url)) return w.listing
    m = /Archives\/edgar\/data\/(\d+)\/[^/]+\/R1\.htm$/.exec(url)
    if (m) {
      const cik = m[1].padStart(10, '0')
      if (w.cover404.has(cik)) return null
      return w.covers.get(cik) ?? null
    }
    throw new Error(`没想到的请求 ${url}`)
  }
  w.sec = { stats: {}, json: async (u, o) => serve(u, o), text: async (u, o) => serve(u, o) }
  return w
}
const factCalls = w => w.calls.filter(u => /companyfacts/.test(u)).length
function memStaging(store = new Map()) {
  return { store, async write(k, t) { store.set(k, t) }, async read(k) { return store.has(k) ? store.get(k) : null } }
}
const ctxOf = (w, nowMs, extra = {}) => ({ sec: w.sec, nowMs, universe: w.universe, staging: memStaging(), coldStartMode: 'batched', curatedClasses: {}, concurrency: 2, batchSize: 2, ...extra })
/** 换运行器：状态与上一版发布文件经序列化往返（不依赖进程内存或缓存） */
const handOff = r => ({ state: parseState(serializeState(r.state)), entries: entriesFromFiles(JSON.parse(JSON.stringify(r.payloads.fundamentals)), JSON.parse(JSON.stringify(r.payloads.securities))) })
const out = r => serializeState(r.state) + JSON.stringify(r.payloads)

test('冷启动（分批）完成后才发布：股票池、非经营实体剔除、水位 = 快照日前 5 个营业日再补到最近落地日', async () => {
  const w = world()
  const r = await runScreenerUs(ctxOf(w, SAT))
  assert.equal(r.phase, 'cold-start-complete')
  assert.equal(r.state.watermark, '2026-12-18')
  assert.deepEqual(Object.keys(r.state.days), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
  assert.deepEqual(r.state.excluded, [cikOf(99)])
  assert.equal(r.state.coldStart, null)
  assert.equal(r.payloads.fundamentals.rows.id.length, 6)
  assert.equal(r.payloads.fundamentals.edgarCutoff, '2026-12-18')
  assert.deepEqual(validatePayloads(r.payloads), [])
  assert.equal(r.payloads.fundamentals.universe.withFinancials, 6)
})

test('分批冷启动中断：第 2 批后停下不发布；全新运行器从暂存恢复第 1、2 批，只取第 3 批，结果与不中断逐字节相同', async () => {
  const straight = await runScreenerUs(ctxOf(world(), SAT))
  const w = world()
  const staging = memStaging()
  const part = await runScreenerUs(ctxOf(w, SAT, { staging, maxBatches: 2 }))
  assert.equal(part.phase, 'cold-start-partial')
  assert.equal(part.payloads, null, '冷启动未完成不写财报文件')
  assert.deepEqual(part.state.coldStart.batchesDone, [0, 1])
  assert.equal(factCalls(w), 4)
  const keys = [...staging.store.keys()].sort()
  assert.ok(keys.every(k => k.startsWith('screener-us-coldstart/20261219T120000Z/')), '暂存键含快照标识')
  assert.deepEqual(keys.map(k => k.split('/').pop()), ['batch-000.json', 'batch-001.json', 'manifest.json'])
  // 全新运行器：状态来自提交的文件，暂存来自缓存恢复（另一个对象，同样内容）
  const w2 = world()
  const resumed = await runScreenerUs(ctxOf(w2, SAT, { staging: memStaging(new Map(staging.store)), previous: { state: parseState(serializeState(part.state)), entries: new Map() } }))
  assert.equal(resumed.phase, 'cold-start-complete')
  assert.equal(factCalls(w2), 3, '只取第 3 批（含被剔除的非经营实体）')
  assert.equal(out(resumed), out(straight))
})

test('暂存被逐出（或被改动）：清空进度换新快照重来，最终结果与不中断相同；读回不一致时不提交进度', async () => {
  const straight = await runScreenerUs(ctxOf(world(), SAT))
  const staging = memStaging()
  const part = await runScreenerUs(ctxOf(world(), SAT, { staging, maxBatches: 1 }))
  const w = world()
  const evicted = await runScreenerUs(ctxOf(w, SAT, { previous: { state: parseState(serializeState(part.state)), entries: new Map() } }))
  assert.equal(factCalls(w), 7, '全部重取')
  assert.equal(out(evicted), out(straight))
  const tampered = new Map(staging.store)
  const k = [...tampered.keys()].find(x => x.endsWith('batch-000.json'))
  tampered.set(k, tampered.get(k).replace('"T1"', '"TX"'))
  const w3 = world()
  const again = await runScreenerUs(ctxOf(w3, SAT, { staging: memStaging(tampered), previous: { state: parseState(serializeState(part.state)), entries: new Map() } }))
  assert.equal(factCalls(w3), 7)
  assert.equal(out(again), out(straight))
  // 写进去读不回来：抛错，coldStart 里不记这一批
  const broken = { async write() {}, async read(key) { return key.endsWith('manifest.json') ? null : null } }
  await assert.rejects(runScreenerUs(ctxOf(world(), SAT, { staging: broken })), /读回不一致/)
  const progress = []
  const flaky = memStaging()
  const flakyRead = flaky.read.bind(flaky)
  flaky.read = async key => (key.endsWith('batch-001.json') ? 'corrupt' : flakyRead(key))
  await assert.rejects(runScreenerUs(ctxOf(world(), SAT, { staging: flaky, onProgress: s => progress.push(structuredClone(s.coldStart.batchesDone)) })), /读回不一致/)
  assert.deepEqual(progress, [[0]], '第 2 批读回失败，进度只到第 1 批')
})

test('冷启动期间股票池改变：清单冻结，退出的丢弃，新进的在补缺口时按新进发行人取', async () => {
  const staging = memStaging()
  const part = await runScreenerUs(ctxOf(world(), SAT, { staging, maxBatches: 1 }))
  const w = world(7)
  w.universe = w.universe.filter(i => i.cik !== cikOf(3))
  const done = await runScreenerUs(ctxOf(w, SAT, { staging: memStaging(new Map(staging.store)), previous: { state: parseState(serializeState(part.state)), entries: new Map() } }))
  assert.deepEqual(done.payloads.fundamentals.rows.issuer, [1, 2, 4, 5, 6, 7].map(cikOf))
  assert.ok(w.calls.includes(companyFactsUrl(cikOf(7))))
  assert.ok(!w.calls.includes(companyFactsUrl(cikOf(3))))
})

test('冷启动快照滞后：从快照日前 5 个营业日补缺口，快照之后的申报按索引重取', async () => {
  const w = world()
  const snapshotFacts = new Map(w.cf)
  w.file(2, '2026-12-17', `${cikOf(2)}-26-000009`)
  w.ingest(2, `${cikOf(2)}-26-000009`, '2026-12-17')
  let cleaned = false
  const bulk = {
    freeBytes: async () => 50 * 1024 ** 3,
    download: async name => ({ name, lastModified: '2026-12-15T06:00:00.000Z' }),
    list: async () => [...snapshotFacts.keys()].filter(c => snapshotFacts.get(c)).map(c => `CIK${c}.json`),
    read: async (archive, name) => {
      const cik = name.slice(3, 13)
      const v = archive.name === 'companyfacts.zip' ? snapshotFacts.get(cik) : w.sub.get(cik)
      return v ? JSON.stringify(v) : null
    },
    cleanup: async () => { cleaned = true },
  }
  const r = await runScreenerUs(ctxOf(w, SAT, { coldStartMode: 'auto', bulk }))
  assert.equal(r.summary.coldMode, 'bulk')
  assert.ok(cleaned, '批量文件用完即删')
  assert.equal(r.summary.snapshotDay, '2026-12-15')
  assert.equal(Object.keys(r.state.days)[0], shiftBusinessDays('2026-12-15', -5))
  assert.equal(r.state.watermark, '2026-12-18')
  const i = r.payloads.fundamentals.rows.issuer.indexOf(cikOf(2))
  assert.equal(r.payloads.fundamentals.rows.v.revenue[i], 2001, '快照后的年报已补上')
  assert.equal(r.state.accessions[`${cikOf(2)}-26-000009`].state, 'ingested')
  assert.equal(factCalls(w), 1, '只有快照后有申报的那家走网络')
  // 磁盘不足 → 退回分批
  const w2 = world()
  const r2 = await runScreenerUs(ctxOf(w2, SAT, { coldStartMode: 'auto', bulk: { ...bulk, freeBytes: async () => 2 * 1024 ** 3 } }))
  assert.equal(r2.summary.coldMode, 'batched')
  assert.equal(r2.phase, 'cold-start-complete')
})

test('冷启动补缺口时内部缺一天：水位停在缺口前，后面已读的日子照记；补上后一次越过', async () => {
  const w = world()
  w.missing.add('2026-12-16')
  const r = await runScreenerUs(ctxOf(w, SAT))
  assert.equal(r.state.watermark, '2026-12-15')
  assert.equal(r.state.days['2026-12-16'].status, 'not-landed')
  assert.equal(r.state.days['2026-12-17'].status, 'landed')
  assert.equal(r.payloads.fundamentals.edgarCutoff, '2026-12-15')
  w.missing.clear()
  const next = await runScreenerUs(ctxOf(w, T('2026-12-20T12:00:00Z'), { previous: handOff(r) }))
  assert.equal(next.phase, 'incremental')
  assert.equal(next.state.watermark, '2026-12-18')
})

test('EDGAR 增量：同日重跑逐字节相同且不重取；换运行器（只靠提交的文件）结果相同', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.file(3, '2026-12-18', `${cikOf(3)}-26-000005`)
  w.ingest(3, `${cikOf(3)}-26-000005`, '2026-12-18')
  const day = T('2026-12-21T12:00:00Z')
  const a = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold) }))
  // cold 是在申报出现之前跑的；周一这轮读到它并重取 3 号
  assert.equal(a.state.accessions[`${cikOf(3)}-26-000005`].state, 'ingested')
  const before = factCalls(w)
  const b = await runScreenerUs(ctxOf(w, day, { previous: handOff(a) }))
  assert.equal(factCalls(w), before, '同日重跑不重取发行人')
  assert.equal(out(b), out(a))
  // 进程内延续 vs 换运行器：同样输入同样输出
  const inProc = await runScreenerUs(ctxOf(w, day, { previous: { state: structuredClone(a.state), entries: new Map([...entriesFromFiles(a.payloads.fundamentals, a.payloads.securities)]) } }))
  assert.equal(out(inProc), out(b))
})

test('EDGAR 增量：没入账的申报跨日重试，attempts 逐日 +1，满 5 次记 no-facts 且不再排队；晚入账照常更新', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const accn = `${cikOf(4)}-26-000007`
  w.file(4, '2026-12-18', accn)
  let prev = handOff(cold)
  const days = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']
  const seen = []
  for (const d of days) {
    const r = await runScreenerUs(ctxOf(w, T(`${d}T12:00:00Z`), { previous: prev }))
    seen.push([r.state.accessions[accn].attempts, r.state.accessions[accn].state, r.state.accessions[accn].lastAttemptDay])
    prev = handOff(r)
  }
  assert.deepEqual(seen.map(s => s[0]), [1, 2, 3, 4, 5])
  assert.equal(seen.at(-1)[1], 'no-facts')
  const before = factCalls(w)
  const after = await runScreenerUs(ctxOf(w, T('2026-12-28T12:00:00Z'), { previous: prev }))
  assert.equal(after.state.accessions[accn].state, 'no-facts')
  assert.equal(factCalls(w), before, 'no-facts 不再排队')
  // 晚入账：第 2 天入账即 ingested，行更新
  const w2 = world()
  const cold2 = await runScreenerUs(ctxOf(w2, SAT))
  const accn2 = `${cikOf(5)}-26-000011`
  w2.file(5, '2026-12-18', accn2)
  const d1 = await runScreenerUs(ctxOf(w2, T('2026-12-20T12:00:00Z'), { previous: handOff(cold2) }))
  assert.equal(d1.state.accessions[accn2].state, 'pending')
  w2.ingest(5, accn2, '2026-12-18')
  const d2 = await runScreenerUs(ctxOf(w2, T('2026-12-21T12:00:00Z'), { previous: handOff(d1) }))
  assert.equal(d2.state.accessions[accn2].state, 'ingested')
  assert.equal(d2.state.accessions[accn2].attempts, 2)
  const i = d2.payloads.fundamentals.rows.issuer.indexOf(cikOf(5))
  assert.equal(d2.payloads.fundamentals.rows.v.revenue[i], 5001)
})

test('EDGAR 增量：索引未落地水位不前进；时间未到不请求当天索引；--check-behind 判断是否落后', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.missing.add('2026-12-21')
  const tue = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(cold) }))
  assert.equal(tue.state.watermark, '2026-12-18')
  assert.equal(tue.state.days['2026-12-21'].status, 'not-landed')
  const early = await runScreenerUs(ctxOf(w, T('2026-12-22T08:00:00Z'), { previous: handOff(cold) }))
  assert.ok(!w.calls.slice(-20).some(u => u.endsWith('form.20261222.idx')))
  assert.equal(early.state.watermark, '2026-12-18')
  const dir = mkdtempSync(join(tmpdir(), 'scr-behind-'))
  try {
    mkdirSync(join(dir, 'data-raw/screener-us'), { recursive: true })
    writeFileSync(join(dir, FILES.state), serializeState(tue.state))
    const log = console.log
    console.log = () => {}
    try {
      assert.equal((await main(['--check-behind', '--out-dir', dir], { SCREENER_NOW: '2026-12-22T12:00:00Z' })).behind, true)
      assert.equal((await main(['--check-behind', '--out-dir', dir], { SCREENER_NOW: '2026-12-22T08:00:00Z' })).behind, false)
    } finally { console.log = log }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('EDGAR 增量：中间缺口——缺的那天之后已落地 3 个营业日且季度目录里没有它 → 判闭馆越过；目录读不到就停住', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.missing.add('2026-12-21')
  const thu = T('2026-12-25T12:00:00Z') // 最近落地 12-24；12-21 之后有 22、23、24 三天
  w.listing = null
  const stuck = await runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) }))
  assert.equal(stuck.state.watermark, '2026-12-18')
  assert.equal(stuck.state.days['2026-12-24'].status, 'landed')
  w.listing = { directory: { item: ['form.20261222.idx', 'form.20261223.idx', 'form.20261224.idx'].map(name => ({ name })) } }
  const closed = await runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) }))
  assert.equal(closed.state.days['2026-12-21'].status, 'closed')
  assert.equal(closed.state.watermark, '2026-12-24')
  w.listing = { directory: { item: ['form.20261221.idx'].map(name => ({ name })) } }
  const listed = await runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) }))
  assert.equal(listed.state.watermark, '2026-12-18', '目录里有却读不到：当作未落地')
})

test('EDGAR 增量：缺文件的 form 索引回 403 时，季度目录没有它就按未落地，有它或目录读不到就停止', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.deny403.add('2026-12-21')
  const thu = T('2026-12-25T12:00:00Z')
  w.listing = { directory: { item: ['form.20261222.idx', 'form.20261223.idx', 'form.20261224.idx'].map(name => ({ name })) } }
  const closed = await runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) }))
  assert.equal(closed.state.days['2026-12-21'].status, 'closed')
  assert.equal(closed.state.watermark, '2026-12-24')
  w.listing = { directory: { item: ['form.20261221.idx', 'form.20261222.idx'].map(name => ({ name })) } }
  await assert.rejects(runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) })), SecStopError)
  w.listing = null
  await assert.rejects(runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) })), SecStopError)
})

test('指定重取（口径修正后只重算受影响的发行人）：只重取名单里的，不改 accession 状态与水位', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.ingest(2, `${cikOf(2)}-26-000003`, '2026-12-10')
  const before = factCalls(w)
  const r = await runScreenerUs(ctxOf(w, SAT, { previous: handOff(cold), refetch: new Set([cikOf(2), '0000999999']) }))
  assert.equal(factCalls(w) - before, 1)
  assert.equal(r.summary.incremental.refetched, 1)
  const i = r.payloads.fundamentals.rows.issuer.indexOf(cikOf(2))
  assert.equal(r.payloads.fundamentals.rows.v.revenue[i], 2001)
  assert.equal(r.state.watermark, cold.state.watermark)
  assert.deepEqual(r.state.accessions, cold.state.accessions)
})

test('水位推进只越过已落地或闭馆的连续营业日', () => {
  const ds = { '2026-12-15': { status: 'landed' }, '2026-12-16': { status: 'not-landed' }, '2026-12-17': { status: 'landed' } }
  assert.equal(advanceWatermark('2026-12-14', ds, '2026-12-17'), '2026-12-15')
  assert.equal(advanceWatermark('2026-12-14', { ...ds, '2026-12-16': { status: 'closed' } }, '2026-12-17'), '2026-12-17')
})

test('限流停止（403）不产出结果；CLI 遇到 403 / 连续 429 不写任何文件', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.file(2, '2026-12-18', `${cikOf(2)}-26-000002`)
  w.stopAt = w.calls.length + 3
  await assert.rejects(runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) })), SecStopError)
  for (const status of [403, 429]) {
    const dir = mkdtempSync(join(tmpdir(), 'scr-stop-'))
    const realFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('no', { status, headers: status === 429 ? { 'retry-after': '0' } : {} })
    const err = console.error
    console.error = () => {}
    try {
      await assert.rejects(main(['--out-dir', dir, '--cold-start=batched', '--staging-dir', join(dir, 'stg')], { SEC_USER_AGENT: 'test-agent', SCREENER_NOW: '2026-12-19T12:00:00Z' }))
      for (const f of Object.values(FILES)) assert.equal(existsSync(join(dir, f)), false, `${status}：不写 ${f}`)
    } finally {
      globalThis.fetch = realFetch
      console.error = err
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('状态文件：确定性序列化、按营业日裁剪、超过 512 KB 作业失败（不截断）', async () => {
  const w = world()
  const r = await runScreenerUs(ctxOf(w, SAT))
  const text = serializeState(r.state)
  assert.equal(serializeState(parseState(text)), text)
  assert.equal(parseState('{"schema":"old"}'), null, '旧 schema → 冷启动')
  const big = emptyState()
  for (let i = 0; i < 5000; i++) big.accessions[`0000000001-26-${String(i).padStart(6, '0')}`] = { cik: '0000000001', form: '10-Q', indexDay: '2026-12-18', state: 'pending', attempts: 1, lastAttemptDay: '2026-12-19' }
  const bigText = serializeState(big)
  assert.ok(Buffer.byteLength(bigText) > STATE_MAX_BYTES)
  assert.throws(() => checkStateSize(bigText), /超过上限/)
  // 旺季：10 个营业日约 4,800 份已结束申报 + 1,500 份待核对，按分组存仍在上限内，往返不丢状态
  const peak = emptyState()
  const bdays = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10', '2026-11-12', '2026-11-13', '2026-11-16']
  for (let i = 0; i < 4800; i++) peak.accessions[`${String(1_000_000 + i).padStart(10, '0')}-26-${String(i).padStart(6, '0')}`] = { cik: '0000000001', form: '10-Q', indexDay: bdays[i % 10], state: i % 7 ? 'ingested' : 'no-facts', attempts: 1, lastAttemptDay: '2026-11-17' }
  for (let i = 0; i < 1500; i++) peak.accessions[`0000000009-26-${String(i).padStart(6, '0')}`] = { cik: '0000000009', form: '6-K', indexDay: bdays[i % 10], state: 'pending', attempts: 2, lastAttemptDay: '2026-11-17' }
  const peakText = serializeState(peak)
  assert.ok(checkStateSize(peakText) < STATE_MAX_BYTES)
  // 口径整库重算当天约 4,000 家封面取数也要落在上限内；跨日记录不进文件
  for (let i = 0; i < 4000; i++) peak.coverAttempt[`${String(1_000_000 + i).padStart(10, '0')}`] = { accn: `${String(1_000_000 + i).padStart(10, '0')}-26-${String(i).padStart(6, '0')}`, day: '2026-11-17', ok: true, applied: true }
  const withCovers = serializeState(peak)
  assert.ok(checkStateSize(withCovers) < STATE_MAX_BYTES, `旺季状态加封面取数 ${Buffer.byteLength(withCovers)} 字节`)
  const coverBack = parseState(withCovers)
  assert.equal(coverBack.coverAttempt['0001000000'].accn, '0001000000-26-000000')
  assert.equal(coverBack.coverAttempt['0001000000'].applied, true)
  assert.equal(serializeState(coverBack), withCovers)
  const back = parseState(peakText)
  assert.equal(Object.keys(back.accessions).length, 6300)
  assert.equal(back.accessions['0001000000-26-000000'].state, 'no-facts')
  assert.equal(back.accessions['0001000001-26-000001'].indexDay, '2026-11-03')
  assert.deepEqual(back.accessions['0000000009-26-000000'], peak.accessions['0000000009-26-000000'])
  assert.equal(serializeState(back), peakText)
  // 10 个营业日之外的 ingested 记录被裁掉，仍在重试的保留
  const prev = handOff(r)
  prev.state.accessions.OLD = { cik: cikOf(1), form: '10-Q', indexDay: '2026-11-02', state: 'ingested', attempts: 1, lastAttemptDay: '2026-11-03' }
  prev.state.accessions.RETRY = { cik: cikOf(1), form: '10-Q', indexDay: '2026-11-02', state: 'pending', attempts: 1, lastAttemptDay: '2026-11-03' }
  const pruned = await runIncremental({ ...ctxOf(w, T('2026-12-21T12:00:00Z')) }, prev.state, prev.entries)
  assert.ok(pruned)
  assert.equal(prev.state.accessions.OLD, undefined)
  assert.ok(prev.state.accessions.RETRY)
})

test('EDGAR 增量：已发布发行人的源文件 404 时保留上一版（companyfacts 单独 404、两者同时 404），申报沿 pending 重试；恢复后并入', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const rowOf = (r, cik) => { const R = r.payloads.fundamentals.rows; const i = R.issuer.indexOf(cik); return i < 0 ? null : Object.fromEntries(['id', 'tickers', 'lastForm', 'filed'].map(k => [k, R[k][i]]).concat([['revenue', R.v.revenue[i]], ['totalAssets', R.v.totalAssets[i]]])) }
  const c3 = cikOf(3), accn = `${c3}-26-000005`
  const before = rowOf(cold, c3)
  const secsBefore = JSON.stringify(cold.payloads.securities.rows.id.filter((_, i) => cold.payloads.securities.rows.issuer[i] === c3))
  w.file(3, '2026-12-18', accn)
  const saved = { cf: w.cf.get(c3), sub: w.sub.get(c3) }
  // 只缺 companyfacts（submissions 里有定期报告）：不用空财报行覆盖
  w.cf.set(c3, null)
  const mon = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.deepEqual(rowOf(mon, c3), before)
  assert.equal(JSON.stringify(mon.payloads.securities.rows.id.filter((_, i) => mon.payloads.securities.rows.issuer[i] === c3)), secsBefore)
  assert.deepEqual([mon.state.accessions[accn].state, mon.state.accessions[accn].attempts], ['pending', 1])
  assert.ok(!mon.state.excluded.includes(c3))
  // 两者同时 404：同样保留
  w.sub.delete(c3)
  const tue = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(mon) }))
  assert.deepEqual(rowOf(tue, c3), before)
  assert.deepEqual([tue.state.accessions[accn].state, tue.state.accessions[accn].attempts], ['pending', 2])
  // 恢复且已入账：并入新值
  w.cf.set(c3, saved.cf)
  w.sub.set(c3, saved.sub)
  w.ingest(3, accn, '2026-12-18')
  const wed = await runScreenerUs(ctxOf(w, T('2026-12-23T12:00:00Z'), { previous: handOff(tue) }))
  assert.equal(wed.state.accessions[accn].state, 'ingested')
  assert.equal(rowOf(wed, c3).revenue, 3001)
  // 剔除要有独立证据：submissions 读到了、确实没有定期报告，才删除
  w.cf.set(c3, null)
  w.sub.set(c3, sub(6726, '1231', [{ form: 'N-CSR', accn: `${c3}-26-000099`, filed: '2026-12-21' }]))
  const gone = await runScreenerUs(ctxOf(w, T('2026-12-23T12:00:00Z'), { previous: handOff(wed), refetch: new Set([c3]) }))
  assert.equal(rowOf(gone, c3), null)
  assert.ok(gone.state.excluded.includes(c3))
  // 封面 R1 404：财务列照常更新、申报记入账，证券结构沿用上一版
  const w2 = world()
  w2.universe[3].tickers = ['T4', 'T4B']
  const cold2 = await runScreenerUs(ctxOf(w2, SAT))
  const c4 = cikOf(4), accn4 = `${c4}-26-000008`
  const secs4 = r => JSON.stringify(Object.values(r.payloads.securities.rows).map(col => col.filter((_, i) => r.payloads.securities.rows.issuer[i] === c4)))
  w2.file(4, '2026-12-18', accn4)
  w2.ingest(4, accn4, '2026-12-18')
  const r4 = await runScreenerUs(ctxOf(w2, T('2026-12-21T12:00:00Z'), { previous: handOff(cold2) }))
  assert.equal(r4.state.accessions[accn4].state, 'ingested')
  assert.equal(rowOf(r4, c4).revenue, 4001)
  assert.equal(secs4(r4), secs4(cold2))
  assert.ok(r4.state.coverPending.includes(c4))
  // 没有新申报：下一个 UTC 日仍补取封面；封面恢复后更新证券结构，不必等下一次申报
  const tueCover = await runScreenerUs(ctxOf(w2, T('2026-12-22T12:00:00Z'), { previous: handOff(r4) }))
  assert.equal(secs4(tueCover), secs4(cold2))
  assert.ok(tueCover.state.coverPending.includes(c4))
  w2.cover404.delete(c4)
  w2.covers.set(c4, readFix('cover/r1-googl.htm'))
  w2.universe[3].tickers = ['GOOGL', 'GOOG']
  const wedCover = await runScreenerUs(ctxOf(w2, T('2026-12-23T12:00:00Z'), { previous: handOff(tueCover) }))
  assert.equal(wedCover.state.coverPending.includes(c4), false)
  assert.notEqual(secs4(wedCover), secs4(cold2))
  assert.deepEqual(wedCover.payloads.fundamentals.rows.tickers[wedCover.payloads.fundamentals.rows.issuer.indexOf(c4)], ['GOOGL', 'GOOG'])
})

test('口径版本变化：没有新申报也重算已发布行；同版本同日重跑不重取', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  assert.equal(cold.state.rulesVersion, RULES_VERSION)
  const day = T('2026-12-21T12:00:00Z')
  const same = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold) }))
  const before = factCalls(w)
  const again = await runScreenerUs(ctxOf(w, day, { previous: handOff(same) }))
  assert.equal(factCalls(w), before)
  assert.equal(out(again), out(same))
  const bumped = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(same), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(bumped.state.rulesVersion, 'screener-us-rules/test-bump')
  assert.ok(factCalls(w) - before >= 6, '口径变了要重取已发布发行人')
  assert.equal(bumped.summary.incremental.rulesRefetched, 6)
})

test('旧状态没有封面补取名单：按 CLASS_UNKNOWN / ADR_RATIO_MISSING 列入，次日无新申报也重取', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const flags = cold.payloads.fundamentals.rows.flags[cold.payloads.fundamentals.rows.issuer.indexOf(c4)]
  assert.ok(flags & FLAG.CLASS_UNKNOWN)
  const legacy = JSON.parse(serializeState(cold.state))
  delete legacy.coverPending
  delete legacy.coverAttemptDay
  const before = factCalls(w)
  const next = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: { state: parseState(JSON.stringify(legacy)), entries: entriesFromFiles(cold.payloads.fundamentals, cold.payloads.securities) } }))
  assert.ok(factCalls(w) > before, '旧状态补名单后要重取类别未确认的发行人')
  assert.ok(next.state.coverPending.includes(c4))
})

test('旧状态没有口径版本：已发布行按当前口径整库重算', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const legacy = JSON.parse(serializeState(cold.state))
  delete legacy.rulesVersion
  const before = factCalls(w)
  const next = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: { state: parseState(JSON.stringify(legacy)), entries: entriesFromFiles(cold.payloads.fundamentals, cold.payloads.securities) } }))
  assert.equal(next.state.rulesVersion, RULES_VERSION)
  assert.ok(factCalls(w) - before >= 6, '缺版本号要重取已发布发行人')
  assert.ok(next.summary.incremental.rulesRefetched >= 6)
})

test('口径重算时上游暂缺：沿用旧行并留在待重算名单，恢复后补算', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c3 = cikOf(3)
  const revenueOf = r => r.payloads.fundamentals.rows.v.revenue[r.payloads.fundamentals.rows.issuer.indexOf(c3)]
  const before = revenueOf(cold)
  const saved = w.cf.get(c3)
  w.cf.set(c3, null)
  const bumped = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(revenueOf(bumped), before)
  assert.ok(bumped.state.rulesPending.includes(c3))
  assert.equal(bumped.state.rulesVersion, 'screener-us-rules/test-bump')
  w.cf.set(c3, saved)
  w.ingest(3, `${c3}-26-000099`, '2026-12-21')
  const recovered = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(bumped), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(recovered.state.rulesPending.includes(c3), false)
  assert.notEqual(revenueOf(recovered), before)
})

test('封面补取时 companyfacts 暂缺：发行人仍留在 coverPending', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  assert.ok(cold.state.coverPending.includes(c4))
  const saved = w.cf.get(c4)
  w.cf.set(c4, null)
  const miss = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.ok(miss.state.coverPending.includes(c4), 'companyfacts 404 不能把封面补取名单清掉')
  w.cf.set(c4, saved)
  w.cover404.delete(c4)
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  const recovered = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(miss) }))
  assert.equal(recovered.state.coverPending.includes(c4), false)
  assert.deepEqual(recovered.payloads.fundamentals.rows.tickers[recovered.payloads.fundamentals.rows.issuer.indexOf(c4)], ['GOOGL', 'GOOG'])
})

test('封面 200 但解析不成封面：沿用上一版证券结构，仍留在 coverPending', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.covers.set(cikOf(4), readFix('cover/r1-googl.htm'))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const secs4 = r => JSON.stringify(Object.values(r.payloads.securities.rows).map(col => col.filter((_, i) => r.payloads.securities.rows.issuer[i] === c4)))
  const before = secs4(cold)
  w.covers.set(c4, '<html>not a cover</html>')
  const bad = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold), refetch: new Set([c4]) }))
  assert.equal(secs4(bad), before)
  assert.ok(bad.state.coverPending.includes(c4))
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  const recovered = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(bad) }))
  assert.equal(recovered.state.coverPending.includes(c4), false)
})

test('冷启动当天封面 404：补缺口不再同一天重取 R1', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  w.file(4, '2026-12-18', `${cikOf(4)}-26-000011`)
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const r1 = w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/'))
  assert.equal(r1.length, 1)
  assert.ok(cold.state.coverPending.includes(cikOf(4)))
  assert.equal(cold.state.coverAttemptDay, '2026-12-19')
})

test('封面响应截断成空表：不算恢复，仍留在 coverPending', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.covers.set(cikOf(4), readFix('cover/r1-googl.htm'))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const secs4 = r => JSON.stringify(Object.values(r.payloads.securities.rows).map(col => col.filter((_, i) => r.payloads.securities.rows.issuer[i] === c4)))
  const before = secs4(cold)
  w.covers.set(c4, '<html>defref_dei_DocumentType</html>')
  const bad = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold), refetch: new Set([c4]) }))
  assert.equal(secs4(bad), before)
  assert.ok(bad.state.coverPending.includes(c4))
})

test('封面 HTML 截断但仍能解析出第一栏：不替换已发布证券结构', async () => {
  const w = world()
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  w.covers.set(cikOf(4), readFix('cover/r1-googl.htm'))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const tickersOf = r => r.payloads.fundamentals.rows.tickers[r.payloads.fundamentals.rows.issuer.indexOf(c4)]
  assert.deepEqual(tickersOf(cold), ['GOOGL', 'GOOG'])
  const html = readFix('cover/r1-googl.htm')
  const cut = html.slice(0, html.indexOf('</tr>', html.indexOf('Security12bTitle')) + 5)
  w.covers.set(c4, cut)
  const bad = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold), refetch: new Set([c4]) }))
  assert.deepEqual(tickersOf(bad), ['GOOGL', 'GOOG'])
  assert.ok(bad.state.coverPending.includes(c4))
})

test('没有新落地日也没有封面补取：跨日重跑不改状态文件', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const sun = await runScreenerUs(ctxOf(w, T('2026-12-20T12:00:00Z'), { previous: handOff(cold) }))
  const mon = await runScreenerUs(ctxOf(w, T('2026-12-21T08:00:00Z'), { previous: handOff(sun) }))
  assert.equal(serializeState(mon.state), serializeState(sun.state))
})

test('companyfacts 科目在但没有任何观测值：保留上一版，不把空行写进去', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c3 = cikOf(3)
  const assetsOf = r => r.payloads.fundamentals.rows.v.totalAssets[r.payloads.fundamentals.rows.issuer.indexOf(c3)]
  const before = assetsOf(cold)
  w.cf.set(c3, { facts: { 'us-gaap': { Assets: { units: { USD: [] } } } } })
  const bumped = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(assetsOf(bumped), before)
  assert.ok(bumped.state.rulesPending.includes(c3))
})

test('companyfacts 只有 DEI、没有财务报表科目：保留上一版，不把空行写进去', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c3 = cikOf(3)
  const revenueOf = r => r.payloads.fundamentals.rows.v.revenue[r.payloads.fundamentals.rows.issuer.indexOf(c3)]
  const before = revenueOf(cold)
  w.cf.set(c3, { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [] } } } } })
  const bumped = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(revenueOf(bumped), before)
  assert.ok(bumped.state.rulesPending.includes(c3))
})

test('同一天出现新的封面申报：即使旧封面刚失败过，也取新 accession 的 R1', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const day = T('2026-12-22T12:00:00Z')
  const miss = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold) }))
  assert.ok(miss.state.coverPending.includes(c4))
  const r1 = () => w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/')).length
  const before = r1()
  const accn = `${c4}-26-000021`
  w.file(4, '2026-12-21', accn)
  w.sub.set(c4, sub(3571, '1231', [{ form: '10-Q', accn, filed: '2026-12-21' }, { form: '10-K', accn: `${c4}-25-000001`, filed: '2025-02-20' }]))
  w.cover404.delete(c4)
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  const next = await runScreenerUs(ctxOf(w, day, { previous: handOff(miss) }))
  assert.ok(r1() > before, '新申报的封面 URL 当天仍要取')
  assert.equal(next.state.coverPending.includes(c4), false)
})

test('封面成功但 companyfacts 仍缺：facts 未恢复前同日不再取 R1', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const day = T('2026-12-21T12:00:00Z')
  w.cover404.delete(c4)
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  w.cf.set(c4, null)
  const first = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.ok(first.state.coverPending.includes(c4))
  const r1 = () => w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/')).length
  const before = r1()
  await runScreenerUs(ctxOf(w, day, { previous: handOff(first), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(r1(), before)
})

test('封面已恢复但 companyfacts 仍缺：facts 同日恢复后要把新证券结构并进去', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const tickersOf = r => r.payloads.fundamentals.rows.tickers[r.payloads.fundamentals.rows.issuer.indexOf(c4)]
  const day = T('2026-12-21T12:00:00Z')
  w.cover404.delete(c4)
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  const saved = w.cf.get(c4)
  w.cf.set(c4, null)
  const first = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.ok(first.state.coverPending.includes(c4))
  assert.deepEqual(tickersOf(first), tickersOf(cold))
  w.cf.set(c4, saved)
  const recovered = await runScreenerUs(ctxOf(w, day, { previous: handOff(first), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(recovered.state.coverPending.includes(c4), false)
  assert.deepEqual(tickersOf(recovered), ['GOOGL', 'GOOG'])
})

test('原先不在封面名单：facts 暂缺时读到的新封面，同日 facts 恢复后仍要落地', async () => {
  const w = world()
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  w.covers.set(cikOf(4), readFix('cover/r1-googl.htm'))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const tickersOf = r => r.payloads.fundamentals.rows.tickers[r.payloads.fundamentals.rows.issuer.indexOf(c4)]
  assert.deepEqual(tickersOf(cold), ['GOOGL', 'GOOG'])
  const day = T('2026-12-21T12:00:00Z')
  const saved = w.cf.get(c4)
  w.cf.set(c4, null)
  w.universe[3].tickers = ['GOOG', 'GOOGL']
  const miss = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.deepEqual(tickersOf(miss), ['GOOGL', 'GOOG'])
  assert.ok(miss.state.coverPending.includes(c4))
  w.cf.set(c4, saved)
  const recovered = await runScreenerUs(ctxOf(w, day, { previous: handOff(miss), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(recovered.state.coverPending.includes(c4), false)
  assert.deepEqual(tickersOf(recovered), ['GOOG', 'GOOGL'])
})

test('封面 404 后 DEI 股数出现：仍要补取封面，不能只清 coverPending', async () => {
  const w = world()
  const c4 = cikOf(4)
  const saved = structuredClone(w.cf.get(c4))
  delete w.cf.get(c4).facts.dei
  w.cover404.add(c4)
  const cold = await runScreenerUs(ctxOf(w, SAT))
  assert.ok(cold.state.coverPending.includes(c4))
  assert.equal(cold.state.coverAttempt[c4].ok, false)
  w.cf.set(c4, saved)
  w.cover404.delete(c4)
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  const r1 = () => w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/')).length
  const before = r1()
  const next = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.ok(r1() > before, 'DEI 恢复后仍要取上次没落地的封面')
  assert.equal(next.state.coverAttempt[c4].day, '2026-12-21')
  assert.equal(next.state.coverAttempt[c4].ok, true)
  assert.equal(next.state.coverPending.includes(c4), false)
})

test('封面只有代码没有证券名称：不算恢复，已发布行不剔除', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  assert.ok(cold.state.coverPending.includes(c4))
  w.covers.set(c4, '<html><body><table><tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr></table></body></html>')
  const next = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.equal(next.state.excluded.includes(c4), false)
  assert.ok(next.payloads.fundamentals.rows.issuer.includes(c4))
  assert.ok(next.state.coverPending.includes(c4))
})

test('封面普通股栏只有代码、旁边却有完整优先股栏：不算恢复，已发布行不剔除', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  w.covers.set(c4, `<html><body><table>
    <tr class="rh"><td><a href="#defref_us-gaap_PreferredStockMember">Preferred</a></td></tr>
    <tr><td><a href="#defref_dei_Security12bTitle">Title</a></td><td>Preferred Stock</td></tr>
    <tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4P</td></tr>
    <tr class="rh"><td><a href="#defref_us-gaap_CommonStockMember">Common</a></td></tr>
    <tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr>
  </table></body></html>`)
  const next = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.equal(next.state.excluded.includes(c4), false)
  assert.ok(next.payloads.fundamentals.rows.issuer.includes(c4))
  assert.ok(next.state.coverPending.includes(c4))
})

test('封面补取时暂时没有 XBRL 申报：沿用上一版并留在 coverPending', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  const secs4 = r => JSON.stringify(Object.values(r.payloads.securities.rows).map(col => col.filter((_, i) => r.payloads.securities.rows.issuer[i] === c4)))
  assert.ok(cold.state.coverPending.includes(c4))
  const sub4 = w.sub.get(c4)
  sub4.filings.recent.isXBRL = sub4.filings.recent.isXBRL.map(() => 0)
  const miss = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.equal(secs4(miss), secs4(cold))
  assert.ok(miss.state.coverPending.includes(c4))
  sub4.filings.recent.isXBRL = sub4.filings.recent.isXBRL.map(() => 1)
  w.cover404.delete(c4)
  w.covers.set(c4, readFix('cover/r1-googl.htm'))
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  const recovered = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(miss) }))
  assert.equal(recovered.state.coverPending.includes(c4), false)
  assert.deepEqual(recovered.payloads.fundamentals.rows.tickers[recovered.payloads.fundamentals.rows.issuer.indexOf(c4)], ['GOOGL', 'GOOG'])
})

test('冷启动 companyfacts 暂缺：补缺口同日恢复后要按封面重算证券结构', async () => {
  const w = world()
  const c4 = cikOf(4)
  w.universe[3].tickers = ['T4', 'T4B']
  const saved = w.cf.get(c4)
  w.cf.set(c4, null)
  w.covers.set(c4, '<html><table><tr><td><a href="#defref_dei_Security12bTitle">Title</a></td><td>Common Stock</td></tr><tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr></table></html>')
  w.file(4, '2026-12-18', `${c4}-26-000012`)
  let factsCalls = 0
  const inner = w.sec.json
  w.sec.json = async (u, o) => {
    if (/companyfacts\/CIK0000000004/.test(u)) {
      factsCalls++
      if (factsCalls > 1) w.cf.set(c4, saved)
    }
    return inner(u, o)
  }
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const shares = cold.payloads.fundamentals.rows.v.sharesOut[cold.payloads.fundamentals.rows.issuer.indexOf(c4)]
  assert.equal(shares, 40)
  assert.equal(cold.state.coverPending.includes(c4), false)
})

test('冷启动封面没有股数：补缺口刷新 companyfacts 后股数要跟着更新', async () => {
  const w = world()
  const c4 = cikOf(4)
  w.universe[3].tickers = ['T4', 'T4B']
  w.covers.set(c4, '<html><table><tr><td><a href="#defref_dei_Security12bTitle">Title</a></td><td>Common Stock</td></tr><tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr></table></html>')
  w.file(4, '2026-12-18', `${c4}-26-000012`)
  const stale = structuredClone(w.cf.get(c4))
  stale.facts.dei.EntityCommonStockSharesOutstanding.units.shares[0].val = 100
  const fresh = structuredClone(w.cf.get(c4))
  fresh.facts.dei.EntityCommonStockSharesOutstanding.units.shares[0].val = 200
  let n = 0
  const inner = w.sec.json
  w.sec.json = async (u, o) => {
    if (/companyfacts\/CIK0000000004/.test(u)) w.cf.set(c4, ++n === 1 ? stale : fresh)
    return inner(u, o)
  }
  const cold = await runScreenerUs(ctxOf(w, SAT))
  assert.equal(cold.payloads.fundamentals.rows.v.sharesOut[cold.payloads.fundamentals.rows.issuer.indexOf(c4)], 200)
  assert.equal(w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/')).length, 1)
})

test('冷启动换运行器后续跑：暂存里的封面仍能配上新的 companyfacts 股数', async () => {
  const w = world()
  const c4 = cikOf(4)
  w.universe[3].tickers = ['T4', 'T4B']
  w.covers.set(c4, '<html><table><tr><td><a href="#defref_dei_Security12bTitle">Title</a></td><td>Common Stock</td></tr><tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr></table></html>')
  w.file(4, '2026-12-18', `${c4}-26-000012`)
  w.cf.get(c4).facts.dei.EntityCommonStockSharesOutstanding.units.shares[0].val = 100
  const staging = memStaging()
  const part = await runScreenerUs(ctxOf(w, SAT, { staging, maxBatches: 2 }))
  assert.equal(part.phase, 'cold-start-partial')
  const w2 = world()
  w2.universe[3].tickers = ['T4', 'T4B']
  w2.covers.set(c4, w.covers.get(c4))
  w2.file(4, '2026-12-18', `${c4}-26-000012`)
  w2.cf.get(c4).facts.dei.EntityCommonStockSharesOutstanding.units.shares[0].val = 200
  const resumed = await runScreenerUs(ctxOf(w2, SAT, { staging: memStaging(new Map(staging.store)), previous: { state: parseState(serializeState(part.state)), entries: new Map() } }))
  assert.equal(resumed.payloads.fundamentals.rows.v.sharesOut[resumed.payloads.fundamentals.rows.issuer.indexOf(c4)], 200)
  assert.equal(w2.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/')).length, 0)
})

test('同日换运行器再遇到新申报：封面没写股数时要用新的 companyfacts 重算', async () => {
  const w = world()
  const c4 = cikOf(4)
  w.universe[3].tickers = ['T4', 'T4B']
  w.covers.set(c4, '<html><table><tr><td><a href="#defref_dei_Security12bTitle">Title</a></td><td>Common Stock</td></tr><tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr></table></html>')
  const cold = await runScreenerUs(ctxOf(w, SAT))
  assert.equal(cold.payloads.fundamentals.rows.v.sharesOut[cold.payloads.fundamentals.rows.issuer.indexOf(c4)], 40)
  const accn = `${c4}-26-000012`
  w.file(4, '2026-12-18', accn)
  w.ingest(4, accn, '2026-12-18')
  w.cf.get(c4).facts.dei.EntityCommonStockSharesOutstanding.units.shares[0].val = 70
  const w2 = world()
  w2.universe = w.universe
  w2.cf = w.cf
  w2.sub = w.sub
  w2.idx = w.idx
  w2.covers = w.covers
  const next = await runScreenerUs(ctxOf(w2, SAT, { previous: handOff(cold) }))
  assert.equal(next.state.accessions[accn].state, 'ingested')
  assert.equal(next.payloads.fundamentals.rows.v.sharesOut[next.payloads.fundamentals.rows.issuer.indexOf(c4)], 70)
})

test('冷启动 companyfacts 暂缺但封面已读到：补缺口恢复时沿用暂存封面，不再因第二次 404 丢股数', async () => {
  const w = world()
  const c4 = cikOf(4)
  w.universe[3].tickers = ['T4', 'T4B']
  const saved = w.cf.get(c4)
  w.cf.set(c4, null)
  const cover = '<html><table><tr><td><a href="#defref_dei_Security12bTitle">Title</a></td><td>Common Stock</td></tr><tr><td><a href="#defref_dei_TradingSymbol">Ticker</a></td><td>T4</td></tr></table></html>'
  w.covers.set(c4, cover)
  w.file(4, '2026-12-18', `${c4}-26-000012`)
  let factsCalls = 0, coverCalls = 0
  const innerJson = w.sec.json, innerText = w.sec.text
  w.sec.json = async (u, o) => {
    if (/companyfacts\/CIK0000000004/.test(u) && ++factsCalls > 1) w.cf.set(c4, saved)
    return innerJson(u, o)
  }
  w.sec.text = async (u, o) => {
    if (/\/4\/.*R1\.htm$/.test(u) && ++coverCalls > 1) return null
    return innerText(u, o)
  }
  const cold = await runScreenerUs(ctxOf(w, SAT))
  assert.equal(cold.payloads.fundamentals.rows.v.sharesOut[cold.payloads.fundamentals.rows.issuer.indexOf(c4)], 40)
  assert.equal(coverCalls, 1)
})

test('冷启动已成功读过封面：补缺口同一天不再取同一 accession', async () => {
  const w = world()
  w.universe[3].tickers = ['GOOGL', 'GOOG']
  w.covers.set(cikOf(4), readFix('cover/r1-googl.htm'))
  w.file(4, '2026-12-18', `${cikOf(4)}-26-000011`)
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const r1 = w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/'))
  assert.equal(r1.length, 1)
  assert.equal(cold.state.coverPending.includes(cikOf(4)), false, '封面已落地的发行人不能因补缺口跳过封面又进补取名单')
})

test('口径待重算同日再跑：companyfacts 仍缺时不再重取封面', async () => {
  const w = world()
  w.universe[3].tickers = ['T4', 'T4B']
  w.cover404.add(cikOf(4))
  const cold = await runScreenerUs(ctxOf(w, SAT))
  const c4 = cikOf(4)
  w.cf.set(c4, null)
  const day = T('2026-12-21T12:00:00Z')
  const bumped = await runScreenerUs(ctxOf(w, day, { previous: handOff(cold), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.ok(bumped.state.rulesPending.includes(c4))
  assert.ok(bumped.state.coverPending.includes(c4))
  const r1 = () => w.calls.filter(u => /\/R1\.htm$/.test(u) && u.includes('/4/')).length
  const before = r1()
  await runScreenerUs(ctxOf(w, day, { previous: handOff(bumped), rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(r1(), before)
})

test('分批冷启动中途口径版本变化：丢弃旧暂存，整库按新口径重取', async () => {
  const staging = memStaging()
  const part = await runScreenerUs(ctxOf(world(), SAT, { staging, maxBatches: 1 }))
  assert.equal(part.phase, 'cold-start-partial')
  const w = world()
  const resumed = await runScreenerUs(ctxOf(w, SAT, { staging: memStaging(new Map(staging.store)), previous: { state: parseState(serializeState(part.state)), entries: new Map() }, rulesVersion: 'screener-us-rules/test-bump' }))
  assert.equal(resumed.phase, 'cold-start-complete')
  assert.equal(resumed.state.rulesVersion, 'screener-us-rules/test-bump')
  assert.equal(factCalls(w), 7, '口径变了不能沿用旧批次')
})

test('营收口径待核（复审第 4 轮）：增量更新——已标记的发行人没重取、新申报重取、指定重取、companyfacts 暂缺保留上一版时，都仍取同一个最大值并带标记，不被优先级值替换', async () => {
  const w = world()
  const c2 = cikOf(2)
  // 发行人 2：每期另报一个更大、不一致的合同收入，没有勾稽科目（候选冲突、无证据）→ 取合同收入；按优先级会是 Revenues
  const conflicted = filings => {
    const cf = issuerFacts(2, filings)
    cf.facts['us-gaap'].RevenueFromContractWithCustomerExcludingAssessedTax = { units: { USD: cf.facts['us-gaap'].Revenues.units.USD.map(r => ({ ...r, val: r.val + 500 })) } }
    return cf
  }
  w.cf.set(c2, conflicted([{ accn: `${c2}-25-000001`, filed: '2025-02-20' }]))
  const pick = r => { const R = r.payloads.fundamentals.rows; const i = R.issuer.indexOf(c2); return [R.v.revenue[i], R.v.revenueFy0[i], (R.flags[i] & FLAG.REVENUE_UNVERIFIED) !== 0, R.v.netIncome[i]] }
  const cold = await runScreenerUs(ctxOf(w, SAT))
  assert.deepEqual(pick(cold), [2500, 2500, true, 200])
  assert.equal(cold.summary.flags.REVENUE_UNVERIFIED, 1)
  // 没有新申报：沿用发布文件里的行（经序列化交接）
  const mon = await runScreenerUs(ctxOf(w, T('2026-12-21T12:00:00Z'), { previous: handOff(cold) }))
  assert.deepEqual(pick(mon), [2500, 2500, true, 200])
  // 新申报入账、仍然冲突：重算后仍取最大值并带标记（不取优先级值 2,001）
  const accn = `${c2}-26-000003`
  w.file(2, '2026-12-21', accn)
  w.cf.set(c2, conflicted([{ accn: `${c2}-25-000001`, filed: '2025-02-20' }, { accn, filed: '2026-12-21' }]))
  const tue = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(mon) }))
  assert.equal(tue.state.accessions[accn].state, 'ingested')
  assert.deepEqual(pick(tue), [2501, 2501, true, 201])
  // 指定重取
  const again = await runScreenerUs(ctxOf(w, T('2026-12-22T12:00:00Z'), { previous: handOff(tue), refetch: new Set([c2]) }))
  assert.deepEqual(pick(again), [2501, 2501, true, 201])
  // companyfacts 暂缺（404）：整行保留上一版，标记也保留
  w.file(2, '2026-12-22', `${c2}-26-000004`)
  w.cf.set(c2, null)
  const wed = await runScreenerUs(ctxOf(w, T('2026-12-23T12:00:00Z'), { previous: handOff(again) }))
  assert.deepEqual(pick(wed), [2501, 2501, true, 201])
})

test('EDGAR 增量：缺口日 form 索引 404、季度目录里有同日其他索引（master）→ 不判闭馆，水位停在缺口前；之后落地只并入一次', async () => {
  const w = world()
  const cold = await runScreenerUs(ctxOf(w, SAT))
  w.missing.add('2026-12-21')
  w.listing = { directory: { item: ['master.20261221.idx', 'company.20261221.idx', 'form.20261222.idx', 'form.20261223.idx', 'form.20261224.idx'].map(name => ({ name })) } }
  const thu = T('2026-12-25T12:00:00Z')
  const stuck = await runScreenerUs(ctxOf(w, thu, { previous: handOff(cold) }))
  assert.equal(stuck.state.days['2026-12-21'].status, 'not-landed')
  assert.equal(stuck.state.watermark, '2026-12-18')
  assert.equal(stuck.payloads.fundamentals.edgarCutoff, '2026-12-18')
  // form 索引补上（含当天的一份申报）：登记一次、取一次，水位越过
  const accn = `${cikOf(2)}-26-000021`
  w.missing.delete('2026-12-21')
  w.file(2, '2026-12-21', accn)
  w.ingest(2, accn, '2026-12-21')
  const c0 = factCalls(w)
  const fri = await runScreenerUs(ctxOf(w, T('2026-12-28T12:00:00Z'), { previous: handOff(stuck) }))
  assert.equal(fri.state.days['2026-12-21'].status, 'landed')
  assert.equal(fri.state.watermark, '2026-12-24')
  assert.equal(fri.state.accessions[accn].state, 'ingested')
  assert.equal(factCalls(w) - c0, 1)
  const again = await runScreenerUs(ctxOf(w, T('2026-12-29T12:00:00Z'), { previous: handOff(fri) }))
  assert.equal(factCalls(w) - c0, 1, '已入账的申报不再重取')
  assert.equal(Object.keys(again.state.accessions).filter(k => k === accn).length, 1)
})

test('批量下载走 SEC 请求器：403 立即停止整轮（auto 不退回分批、不再发请求）；429 按 Retry-After；响应体卡住按整包超时重试并删除半成品', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scr-bulk-'))
  try {
    let calls = 0
    const sec403 = createSecFetcher({ userAgent: 'test-agent', fetchImpl: async () => { calls++; return new Response('no', { status: 403 }) }, sleepImpl: async () => {} })
    const w = world()
    const bulk = { freeBytes: async () => 50 * 1024 ** 3, download: name => downloadBulk(sec403, name, dir), list: async () => [], read: async () => null }
    await assert.rejects(runScreenerUs(ctxOf(w, SAT, { coldStartMode: 'auto', bulk })), SecStopError)
    assert.equal(calls, 1)
    assert.equal(w.calls.length, 0, '没有退回逐家请求')
    await assert.rejects(sec403.json(companyFactsUrl(cikOf(1))), SecStopError)
    assert.equal(calls, 1, '停止状态共享：之后的请求不再发出')
    // 429：按 Retry-After 等待后重试，写完才返回
    const waits = []
    let n = 0
    const sec429 = createSecFetcher({
      userAgent: 'test-agent', sleepImpl: async ms => { waits.push(ms) },
      fetchImpl: async () => (++n === 1 ? new Response('slow', { status: 429, headers: { 'retry-after': '7' } }) : new Response('PK-bytes', { status: 200, headers: { 'last-modified': 'Tue, 15 Dec 2026 06:00:00 GMT' } })),
    })
    const got = await downloadBulk(sec429, 'companyfacts.zip', dir)
    assert.ok(waits.includes(7000))
    assert.equal(readFileSync(got.path, 'utf8'), 'PK-bytes')
    assert.equal(got.lastModified, '2026-12-15T06:00:00.000Z')
    // 响应体卡住：整包计时覆盖到写完，超时重试 2 次后放弃，半成品删除
    let m = 0
    const stall = createSecFetcher({
      userAgent: 'test-agent', sleepImpl: async () => {},
      fetchImpl: async (_u, init) => { m++; return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('partial')); init.signal?.addEventListener('abort', () => c.error(new Error('aborted'))) } })) },
    })
    await assert.rejects(downloadBulk(stall, 'submissions.zip', dir, { timeoutMs: 40, maxRetries: 2 }), /超时/)
    assert.equal(m, 3)
    assert.equal(existsSync(join(dir, 'submissions.zip')), false)
    assert.deepEqual(readdirSync(dir).filter(f => /submissions/.test(f)), [])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('发布提交：第二次改名失败回滚到上一版；中断留下的混代下次启动回到上一个完整批次；重跑后三份文件同代', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scr-commit-'))
  try {
    const files = ['us-fundamentals.json', 'us-securities.json', 'edgar-state.json'].map(f => join(dir, f))
    const gen = g => files.map(f => ({ file: f, text: `${f.split('/').pop()} gen${g}\n` }))
    const read = () => files.map(f => readFileSync(f, 'utf8'))
    const clean = () => readdirSync(dir).sort()
    commitGeneration(gen(1))
    let n = 0
    const failing = { ...nodeFs, renameSync: (a, b) => { if (++n === 2) throw new Error('EIO 模拟'); return nodeFs.renameSync(a, b) } }
    assert.throws(() => commitGeneration(gen(2), { fs: failing }), /EIO/)
    assert.deepEqual(read(), gen(1).map(x => x.text), '上一版完整可用')
    assert.deepEqual(clean(), ['edgar-state.json', 'us-fundamentals.json', 'us-securities.json'])
    // 进程在第二次改名前被杀：新财报文件 + 旧证券文件 + 旧状态，旁边留着 .prev / .next
    for (const f of files) nodeFs.copyFileSync(f, `${f}.prev`)
    writeFileSync(files[0], gen(2)[0].text)
    writeFileSync(`${files[1]}.next`, gen(2)[1].text)
    writeFileSync(`${files[2]}.next`, gen(2)[2].text)
    assert.equal(recoverGeneration(files), 'rolled-back')
    assert.deepEqual(read(), gen(1).map(x => x.text))
    assert.deepEqual(clean(), ['edgar-state.json', 'us-fundamentals.json', 'us-securities.json'])
    // 状态（提交点）已改名后才被杀：保留新一代，只清理 .prev
    for (const f of files) nodeFs.copyFileSync(f, `${f}.prev`)
    gen(2).forEach(x => writeFileSync(x.file, x.text))
    assert.equal(recoverGeneration(files), 'completed')
    assert.deepEqual(read(), gen(2).map(x => x.text))
    assert.equal(recoverGeneration(files), 'clean')
    // 重跑
    commitGeneration(gen(3))
    assert.deepEqual(read(), gen(3).map(x => x.text))
    assert.deepEqual(clean(), ['edgar-state.json', 'us-fundamentals.json', 'us-securities.json'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('发布提交（复审第 2 轮）：备份半写时抛错或进程中断，正式文件逐字节保持上一版，重跑可继续', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scr-commit-bak-'))
  try {
    const files = ['us-fundamentals.json', 'us-securities.json', 'edgar-state.json'].map(f => join(dir, f))
    const gen = g => files.map(f => ({ file: f, text: `${f.split('/').pop()} ${g}\n` }))
    const bytes = () => files.map(f => readFileSync(f))
    const listing = () => readdirSync(dir).sort()
    const formal = ['edgar-state.json', 'us-fundamentals.json', 'us-securities.json']
    commitGeneration(gen('old'))
    const before = bytes()
    // 备份时只写进旧内容的前两个字节就出错（复制与写文件两条路径都拦）
    const halfWrite = (src, dest) => { nodeFs.writeFileSync(dest, nodeFs.readFileSync(src).subarray(0, 2)); throw new Error('EIO 模拟：备份半写') }
    let backups = 0
    const isBackupWrite = dest => !String(dest).endsWith('.next') && !String(dest).endsWith('.new')
    const failing = {
      ...nodeFs,
      copyFileSync: (src, dest) => { if (backups++ === 0) halfWrite(src, dest); return nodeFs.copyFileSync(src, dest) },
      writeFileSync: (dest, data, ...rest) => {
        if (isBackupWrite(dest) && backups++ === 0) { nodeFs.writeFileSync(dest, Buffer.from(data).subarray(0, 2)); throw new Error('EIO 模拟：备份半写') }
        return nodeFs.writeFileSync(dest, data, ...rest)
      },
    }
    assert.throws(() => commitGeneration(gen('new'), { fs: failing }), /EIO/)
    assert.deepEqual(bytes(), before, '备份半写抛错：三个正式文件逐字节是上一版')
    assert.deepEqual(listing(), formal)
    commitGeneration(gen('new'))
    assert.deepEqual(bytes().map(String), gen('new').map(x => x.text), '重跑可继续')

    // 同一阶段进程被杀：半写的备份留在磁盘上，回滚代码来不及执行（之后的所有文件操作都失败）
    const before2 = bytes()
    let dead = false, n = 0
    const die = () => { throw new Error('进程已终止') }
    const killed = Object.fromEntries(Object.entries(nodeFs).map(([k, v]) => [k, typeof v === 'function' ? (...args) => (dead ? die() : v(...args)) : v]))
    killed.copyFileSync = (src, dest) => { if (dead) die(); if (n++ === 1) { nodeFs.writeFileSync(dest, nodeFs.readFileSync(src).subarray(0, 2)); dead = true; die() } return nodeFs.copyFileSync(src, dest) }
    killed.writeFileSync = (dest, data, ...rest) => {
      if (dead) die()
      if (isBackupWrite(dest) && n++ === 1) { nodeFs.writeFileSync(dest, Buffer.from(data).subarray(0, 2)); dead = true; die() }
      return nodeFs.writeFileSync(dest, data, ...rest)
    }
    assert.throws(() => commitGeneration(gen('next'), { fs: killed }))
    assert.deepEqual(bytes(), before2, '中断当下正式文件尚未被替换')
    assert.equal(recoverGeneration(files), 'rolled-back')
    assert.deepEqual(bytes(), before2, '启动恢复后正式文件逐字节是上一版（半写的备份不被当成完整备份）')
    assert.deepEqual(listing(), formal)
    commitGeneration(gen('next'))
    assert.deepEqual(bytes().map(String), gen('next').map(x => x.text))
    assert.deepEqual(listing(), formal)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('启动时核对两份数据与状态同代：摘要对不上（混代）就停止，不发请求、不写文件', async () => {
  const st = { watermark: '2026-12-18', coldStart: null, published: { fundamentals: sha256('F1'), securities: sha256('S1') } }
  assert.deepEqual(generationProblems(st, 'F1', 'S1'), [])
  assert.ok(generationProblems(st, 'F2', 'S1').length)
  assert.ok(generationProblems(st, 'F1', null).length)
  // 旧状态没有摘要：按截止日联合核对
  const legacy = { watermark: '2026-12-18', coldStart: null, published: null }
  const doc = cut => JSON.stringify({ edgarCutoff: cut, rows: {} })
  assert.deepEqual(generationProblems(legacy, doc('2026-12-18'), doc('2026-12-18')), [])
  assert.ok(generationProblems(legacy, doc('2026-12-18'), doc('2026-12-17')).length)
  const dir = mkdtempSync(join(tmpdir(), 'scr-mixed-'))
  const realFetch = globalThis.fetch
  let fetched = 0
  globalThis.fetch = async () => { fetched++; return new Response('{}') }
  try {
    const w = world()
    const r = await runScreenerUs(ctxOf(w, SAT))
    const state = { ...r.state, published: { fundamentals: sha256('other'), securities: sha256('other') } }
    for (const [k, text] of [['state', serializeState(state)], ['fundamentals', JSON.stringify(r.payloads.fundamentals)], ['securities', JSON.stringify(r.payloads.securities)]]) {
      mkdirSync(join(dir, FILES[k], '..'), { recursive: true })
      writeFileSync(join(dir, FILES[k]), text)
    }
    const snapshot = readdirSync(dir, { recursive: true }).sort()
    await assert.rejects(main(['--out-dir', dir], { SEC_USER_AGENT: 'test-agent', SCREENER_NOW: '2026-12-21T12:00:00Z' }), /混代/)
    assert.equal(fetched, 0)
    assert.deepEqual(readdirSync(dir, { recursive: true }).sort(), snapshot)
  } finally {
    globalThis.fetch = realFetch
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- 股票池与 CLI 参数

test('股票池：只收 NYSE、Nasdaq、Cboe；一行一个 CIK；代码点号改连字符；主证券优先研究池代码', () => {
  const doc = { fields: ['cik', 'name', 'ticker', 'exchange'], data: [
    [1067983, 'BERKSHIRE HATHAWAY INC', 'BRK.B', 'NYSE'], [1067983, 'BERKSHIRE HATHAWAY INC', 'BRK.A', 'NYSE'],
    [320193, 'Apple Inc.', 'AAPL', 'Nasdaq'], [5, 'OTC CO', 'OTCX', 'OTC'], [6, 'NULL CO', 'NULX', null], [7, 'TX CO', 'TXSX', 'TXSE'], [8, 'CBOE ETF', 'CBX', 'CBOE'],
  ] }
  const u = buildUniverse(doc, new Set(['BRK-B']))
  assert.deepEqual(u.map(i => i.cik), ['0000000008', '0000320193', '0001067983'])
  assert.deepEqual(u[2].tickers, ['BRK-B', 'BRK-A'])
  assert.equal(u[2].masterTicker, 'BRK-B')
})

test('CLI 参数：样本必须写到别处；冷启动模式只认三种', () => {
  assert.throws(() => parseArgs(['--sample-ciks', '320193']), /--out-dir/)
  assert.throws(() => parseArgs(['--cold-start=fast']), /只能是/)
  assert.deepEqual(parseArgs(['--cold-start=batched', '--max-batches', '2']).maxBatches, 2)
})

test('夹具目录只含裁剪后的录制响应（不含批量包）', () => {
  const files = readdirSync(FIX, { recursive: true }).filter(f => /\.(json|htm)$/.test(f))
  assert.ok(files.length >= 10)
  assert.ok(files.every(f => !/\.zip$/.test(f)))
})
