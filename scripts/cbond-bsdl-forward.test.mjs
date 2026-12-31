import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  CP_TOL, LEDGER, SINCE, VOL_MIN, VOL_WINDOW, addYears, averageRanks, bsTerms, bsValue, buildRanking, callTrigger, convValue, couponRates, daysBetween,
  derive, emptyRecord, frozenViolations, impliedCp, mixRank, ndtr, parseStockCloses, pendingRankDates, preEligible, redeemPrice, shiborOn, sigmaOf,
  versusL093, windowDays,
} from './lib/cbond-bsdl-forward.mjs'
import * as l093 from './lib/cbond-forward.mjs'

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`)
function weekdays(from, count) {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < count; t += 86_400_000) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10))
  }
  return out
}

test('条款解析：与 L-137 cb_terms.py 相同', () => {
  assert.deepEqual(couponRates('第一年0.3%、第二年0.5%、第三年1.0%、第四年1.5%、第五年2.0%、第六年2.5%'), [0.3, 0.5, 1, 1.5, 2, 2.5])
  assert.deepEqual(redeemPrice('到期赎回条款：在本次发行的可转债期满后五个交易日内，公司将按债券面值的110%（含最后一期利息）的价格赎回', [1, 2]), { price: 110, parsed: true })
  assert.deepEqual(redeemPrice('到期赎回条款：期满后按可转债票面面值的108%（不含最后一期利息）的价格向投资者赎回', [1, 2]), { price: 110, parsed: true })
  assert.deepEqual(redeemPrice('到期赎回：本次可转债到期后，按112元（含最后一期利息）赎回', [1, 2]), { price: 112, parsed: true })
  assert.deepEqual(redeemPrice('到期赎回：本次可转债到期后，按106元（不含最后一期利息）赎回', [1, 2]), { price: 108, parsed: true })
  assert.deepEqual(redeemPrice('没有写', [1, 2.5]), { price: 102.5, parsed: false })
  assert.deepEqual(redeemPrice('到期赎回\n面值的110%', [1]), { price: 110, parsed: true })
  // 2026-12-22 改错：恒锋、阳谷「上浮115%」与泰坦「票面面值115%」都是 115 元；「上浮8%」是 108 元；不能把强赎触发的 130% 当成赎回价
  const call = '(2)有条件赎回条款 在转股期内,如果收盘价格不低于当期转股价格的130%(含130%)'
  assert.deepEqual(redeemPrice(`公司将以本次可转债票面面值上浮115%(含最后一期利息)的价格向投资者赎回。${call}`, [1, 3]), { price: 115, parsed: true })
  assert.deepEqual(redeemPrice(`将以本次发行可转债的票面面值115%(含最后一期年度利息)的价格向投资者赎回。${call}`, [1, 3]), { price: 115, parsed: true })
  assert.deepEqual(redeemPrice(`票面面值上浮8%(含最后一期利息)的价格赎回。${call}`, [1, 2]), { price: 108, parsed: true })
  assert.deepEqual(redeemPrice(`票面面值上浮10%(不含最后一期利息)的价格赎回。${call}`, [1, 2]), { price: 112, parsed: true })
  assert.deepEqual(redeemPrice('正股收盘价高于当期转股价格的125%,则公司有权赎回', [1, 2]), { price: 102, parsed: false })
  assert.deepEqual(redeemPrice(call, [1, 2]), { price: 102, parsed: false })
  assert.deepEqual(callTrigger('有条件赎回条款：如果公司股票连续三十个交易日中至少有十五个交易日的收盘价格不低于当期转股价格的130%（含130%）'), { trigger: 130, parsed: true })
  assert.deepEqual(callTrigger('有条件赎回：……收盘价不低于转股价的120%'), { trigger: 120, parsed: true })
  assert.deepEqual(callTrigger('无'), { trigger: 130, parsed: false })
  const t = bsTerms({ INTEREST_RATE_EXPLAIN: '0.3%、0.5%、1.0%、1.5%、2.0%、2.5%', VALUE_DATE: '2020-02-29 00:00:00', REDEEM_CLAUSE: '到期赎回：按面值的110%（含最后一期利息）' })
  assert.equal(t.maturity, '2026-02-28') // 2 月 29 日起息，到期年按 28 日
  assert.equal(t.redeem, 110)
  assert.equal(bsTerms({ INTEREST_RATE_EXPLAIN: '1%、2%', VALUE_DATE: '2020-01-01' }).maturity, null) // 利率不足 3 条
  assert.equal(addYears('2021-08-16', 3), '2024-08-16')
  assert.equal(daysBetween('2026-12-31', '2027-01-31'), 31)
})

test('正态分布与 BS 理论价：与 scipy / L-137 run.bs_theory 一致', () => {
  close(ndtr(0.3), 0.6179114221889526, 1e-14)
  close(ndtr(-1.7), 0.044565462758543034, 1e-14)
  close(ndtr(8.2), 0.9999999999999999, 1e-14)
  const terms = { valueDate: '2022-03-15', rates: [0.3, 0.5, 1, 1.5, 2, 2.5], years: 6, maturity: '2028-03-15', redeem: 110, trigger: 130 }
  close(bsValue({ date: '2026-12-31', cv: 85, sigma: 0.32, r: 0.0139, terms }), 112.4658293975678, 1e-10)
  assert.equal(bsValue({ date: '2028-01-01', cv: 85, sigma: 0.32, r: 0.0139, terms }), null) // 剩余期限不足 0.25 年
  assert.equal(bsValue({ date: '2026-12-31', cv: 85, sigma: null, r: 0.0139, terms }), null)
  assert.equal(bsValue({ date: '2026-12-31', cv: 85, sigma: 0, r: 0.0139, terms }), null)
})

test('波动率：剔除转股价变化日、至少 60 个有效变化、样本标准差 × √252', () => {
  const lr = [0.01, -0.02, 0.015, 0, 0.03]
  const cvs = [100]
  for (const x of lr) cvs.push(cvs.at(-1) * Math.exp(x))
  // 短窗口：有效变化不够 60 个
  assert.equal(sigmaOf(cvs, cvs.map(() => 10), 0), null)
  // 把 5 个变化重复成 60 个
  const long = [100]
  for (let k = 0; k < 12; k++) for (const x of lr) long.push(long.at(-1) * Math.exp(x))
  const s = sigmaOf(long, long.map(() => 10), 0)
  const mu = lr.reduce((a, b) => a + b, 0) / 5
  const sd = Math.sqrt(lr.reduce((a, b) => a + (b - mu) ** 2, 0) * 12 / 59)
  close(s, sd * Math.sqrt(252), 1e-12)
  // 下修那天（转股价变了）不用：加一天大跳、转股价同时变化，结果不变（窗口仍 ≤ 120）
  const jump = [...long, long.at(-1) * 1.3]
  const cps = [...long.map(() => 10), 7.7]
  assert.equal(sigmaOf(jump, cps, 0) > 0, true)
  close(sigmaOf(jump, cps, CP_TOL), s, 1e-12)
  assert.ok(sigmaOf(jump, jump.map(() => 10), CP_TOL) > s * 1.5) // 不剔除时被跳跃拉高
  // 只看最近 120 个变化
  const big = Array.from({ length: VOL_WINDOW + 50 }, (_, i) => 100 * Math.exp(0.01 * (i % 2)))
  assert.equal(sigmaOf(big, big.map(() => 5), 0) > 0, true)
  close(sigmaOf(big, big.map(() => 5), 0), sigmaOf(big.slice(-(VOL_WINDOW + 1)), big.slice(-(VOL_WINDOW + 1)).map(() => 5), 0), 1e-15)
  assert.equal(VOL_MIN, 60)
  // 还原转股价：正股 × 100 / 转股价值，缺的沿用前一个
  assert.deepEqual(impliedCp([80, null, 100, 50], [8, 9, null, 6]), [10, 10, 10, 12])
  close(convValue(132.989, 40.59143076), 94.5925, 1e-4)
  assert.equal(convValue(null, 3), null)
})

test('两排名平均：平均名次、同分按代码', () => {
  assert.deepEqual(averageRanks([3, 1, 3, 2, 1]), [4.5, 1.5, 4.5, 3, 1.5]) // 与 pandas rank 相同
  const pool = [
    { code: '113003', close: 100, premium: 10, dev: -0.1 }, // 偏离名次 1，双低 110 名次 2.5 → 1.75
    { code: '113001', close: 95, premium: 5, dev: 0.05 }, // 3.5、1 → 2.25
    { code: '113002', close: 120, premium: 20, dev: 0 }, // 2、4 → 3
    { code: '113000', close: 110, premium: 0, dev: 0.05 }, // 3.5、2.5 → 3（与 113002 同分，代码小的在前）
  ]
  const p = mixRank(pool, 3)
  assert.deepEqual(p.map((c) => c.code), ['113003', '113001', '113000'])
  assert.deepEqual(p.map((c) => c.score), [1.75, 2.25, 3])
})

function sampleList(T) {
  const base = { LISTING_DATE: '2023-01-10 00:00:00', VALUE_DATE: '2022-12-20 00:00:00', EXPIRE_DATE: '2028-12-20 00:00:00', INTEREST_RATE_EXPLAIN: '0.3%、0.5%、1.0%、1.5%、2.0%、2.5%', REDEEM_CLAUSE: '到期赎回：按面值的110%（含最后一期利息）。有条件赎回：收盘价不低于当期转股价格的130%', SECURITY_NAME_ABBR: '' }
  const list = new Map()
  for (let k = 0; k < 6; k++) list.set(`12300${k}`, { ...base, SECURITY_CODE: `12300${k}`, SECURITY_NAME_ABBR: `转${k}`, CONVERT_STOCK_CODE: `30000${k}` })
  list.set('123006', { ...base, SECURITY_CODE: '123006', DELIST_DATE: T, CONVERT_STOCK_CODE: '300006' }) // 当天摘牌（不算在市）
  list.set('123007', { ...base, SECURITY_CODE: '123007', CONVERT_STOCK_CODE: '300007', INTEREST_RATE_EXPLAIN: '1%' }) // 条款不可用
  return list
}

test('排序日名单：L-093 前推资格 + 条款 / 期限 / 触发线 / 波动率，两排名平均', () => {
  const T = '2026-12-31'
  const list = sampleList(T)
  const rows = [
    { code: '123000', name: '转0', close: 100, premium: 10 },
    { code: '123001', name: '转1', close: 95, premium: 5 },
    { code: '123002', name: '转2', close: 140, premium: 3 }, // 转股价值 135.9 ≥ 130：触发线以上
    { code: '123003', name: '转3', close: 120, premium: 30 },
    { code: '123004', name: '转4', close: 110, premium: 15 }, // 波动率不可算
    { code: '123005', name: '转5', close: 105, premium: 20 },
    { code: '123007', name: '转7', close: 99, premium: 9 },
  ]
  const history = new Map(rows.map((r) => [r.code, [r.close - 1, r.close, r.close, r.close, r.close, r.close]]))
  const sig = { 123000: 0.3, 123001: 0.25, 123003: 0.4, 123005: 0.35 }
  const R = buildRanking(T, rows, list, history, (c) => sig[c] ?? null, 0.014)
  assert.equal(R.listed, 7)
  assert.equal(R.eligible, 5)
  assert.equal(R.pool, 4)
  assert.deepEqual(R.reasons, { 条款不可用: 1, 转股价值不低于强赎触发线: 1, 波动率不可算: 1 })
  assert.equal(R.picks.length, 4)
  for (const p of R.picks) {
    const terms = bsTerms(list.get(p[0]))
    const cv = convValue(p[2], p[3])
    const V = bsValue({ date: T, cv, sigma: sig[p[0]], r: 0.014, terms })
    close(p[5], Math.round(V * 1e4) / 1e4, 1e-9)
    close(p[6], Math.round((p[2] / V - 1) * 100 * 1e4) / 1e4, 1e-9)
  }
  assert.ok(R.picks.every((p, i) => i === 0 || p[7] >= R.picks[i - 1][7]))
  assert.equal(preEligible(T, rows[2], list.get('123002'), history.get('123002')).why, '转股价值不低于强赎触发线')
  assert.throws(() => buildRanking(T, rows.slice(0, 3), list, history, () => 0.3, 0.014), /数据不完整/)
  assert.throws(() => buildRanking(T, rows, list, history, () => 0.3, Number.NaN), /Shibor/)
})

test('起点、窗口、空记录与推导', () => {
  const cal = [...weekdays('2026-07-01', 160)]
  assert.equal(SINCE, '2026-12-31')
  assert.equal(LEDGER, 'L-139')
  const T = '2026-12-31'
  const w = windowDays(cal, T)
  assert.equal(w.length, VOL_WINDOW + 1)
  assert.equal(w.at(-1), T)
  assert.throws(() => windowDays(cal, '2026-12-26'), /不在交易日历/)
  // 2026-11-30 是 L-093 的起点，不是 L-139 的
  const r0 = emptyRecord()
  assert.deepEqual(pendingRankDates(r0, cal, '2026-12-31', Date.parse('2026-12-31T09:00:00Z')), { rankDate: T, missed: [] })
  assert.deepEqual(pendingRankDates(r0, cal, '2026-12-30', Date.parse('2026-12-30T09:00:00Z')), { rankDate: null, missed: [] })
  assert.deepEqual(pendingRankDates(r0, cal, '2027-01-01', Date.parse('2027-01-01T08:00:00Z')), { rankDate: null, missed: [T] }) // 过了成交日 15:00
  const d = derive(r0)
  assert.equal(d.summary, null)
  assert.equal(d.decision, null)
  assert.deepEqual(r0.rankings, [])
  assert.equal(r0.spec, 'docs/research/cbond-bs-dl-forward-2026-12-06/SPEC.md')
})

test('冻结与推导沿用 L-093 前推（同一份 ledger / gates / frozenViolations）', () => {
  assert.equal(frozenViolations, l093.frozenViolations)
  const prev = { ...emptyRecord(), rankings: [{ rankDate: '2026-12-31', recordedAt: '2026-12-31T09:00:00Z', picks: [['123000', '转0', 100, 10, 110, 105, -4.7, 1.5, 0.3]] }] }
  const next = structuredClone(prev)
  next.rankings[0].picks[0][2] = 101
  assert.deepEqual(frozenViolations(prev, next), ['名单 2026-12-31'])
  // 两天账：成交日 2027-01-04、次日涨 2%，对照涨 1%
  const rec = {
    ...prev,
    bonds: { 123000: { listingDate: '2023-01-10', valueDate: '2022-12-20', rates: [] } },
    prices: [['2027-01-04', { 123000: 100 }], ['2027-01-05', { 123000: 102 }]],
    index: [['2027-01-04', 400], ['2027-01-05', 404]],
  }
  const d = derive(rec)
  close(d.periods[0].strategyReturn, 0.02, 1e-9)
  close(d.periods[0].holdReturn, 0.01, 1e-9)
  close(d.daily[0][1], 1 - 0.0015, 1e-9) // 首日扣首次买入成本
  close(d.summary.strategy.total, 0.02, 1e-9) // 汇总从扣完成本后的首日净值起算（与 L-093 前推相同）
})

test('另报 L-093：在 L-139 的记账日上对齐、以 L-139 首日为 1', () => {
  const mine = [['2027-01-04', 1, 1], ['2027-01-05', 1.02, 1.01], ['2027-02-01', 1.05, 1.0]]
  const other = [['2026-12-01', 1, 1], ['2027-01-04', 1.1, 1], ['2027-01-05', 1.1, 1], ['2027-02-01', 1.21, 1]]
  const v = versusL093(mine, other)
  assert.equal(v.from, '2027-01-04')
  close(v.l093.total, 0.1, 1e-9)
  close(v.strategy.total, 0.05, 1e-9)
  assert.equal(versusL093(mine, []), null)
  assert.equal(versusL093(mine, [['2027-01-05', 1, 1], ['2027-02-01', 1, 1]]), null) // L-093 缺 L-139 首日
})

test('解析：个股估值表、Shibor 3M', () => {
  const sc = parseStockCloses({ result: { data: [{ SECURITY_CODE: '300181', TRADE_DATE: '2026-11-27 00:00:00', CLOSE_PRICE: 12.42 }, { SECURITY_CODE: '300181', TRADE_DATE: '2026-11-26 00:00:00', CLOSE_PRICE: null }] } })
  assert.equal(sc.get('300181').get('2026-11-27'), 12.42)
  assert.equal(sc.get('300181').size, 1)
  assert.equal(parseStockCloses({ code: 9201 }).size, 0)
  assert.throws(() => parseStockCloses({ code: 1, message: 'x' }), /个股估值表/)
  const body = { result: { data: [{ REPORT_DATE: '2026-12-31 00:00:00', IR_RATE: 1.39, INDICATOR_ID: '203' }, { REPORT_DATE: '2027-01-04 00:00:00', IR_RATE: 1.5, INDICATOR_ID: '203' }] } }
  assert.deepEqual(shiborOn(body, '2026-12-31'), { date: '2026-12-31', rate: 0.0139 })
  assert.equal(shiborOn(body, '2027-01-20'), null) // 超过 7 天没有更新
  assert.throws(() => shiborOn({ result: { data: [{ REPORT_DATE: '2026-12-31', IR_RATE: 1, INDICATOR_ID: '101' }] } }, '2026-12-31'), /3M/)
})

test('已提交台账保留元数据；首期之前记录为空，之后只核对这些数组还在', () => {
  const file = JSON.parse(readFileSync(new URL('../public/data/cbond-bsdl-forward/l139.json', import.meta.url), 'utf8'))
  assert.equal(file.ledger, 'L-139')
  assert.equal(file.since, SINCE)
  for (const k of ['rankings', 'missedRankings', 'prices', 'index', 'ended', 'recoveries']) assert.ok(Array.isArray(file[k]), k)
  if (!file.rankings.length) {
    for (const k of ['rankings', 'missedRankings', 'prices', 'index', 'ended', 'recoveries']) assert.deepEqual(file[k], [], k)
    assert.deepEqual(file.bonds, {})
    assert.equal(file.summary, null)
    assert.equal(file.decision, null)
    return
  }
  for (const row of file.rankings) {
    assert.match(row.rankDate, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(Array.isArray(row.picks))
  }
})
