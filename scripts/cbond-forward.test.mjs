import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CASH, COST, N, buildRanking, codesToWatch, complete, couponDates, couponSchedule, derive, emptyRecord, endKind, execDeadline, frozenViolations,
  gates, indexRowsToAppend, ineligibleReason, lastTradeDate, ledger, monthCutoff, monthEnds, neededCodes, noWeekdayLeftInMonth, parseCsindex,
  parseDailyRows, pendingRankDates, pendingRecoveries, priceDaysToFetch, rank, stats, successorOf, weekdaysBetween,
} from './lib/cbond-forward.mjs'

function weekdays(from, count) {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < count; t += 86_400_000) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10))
  }
  return out
}
const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`)

test('工作日计数与月末判断', () => {
  assert.equal(weekdaysBetween('2026-11-27', '2026-11-30'), 1) // 周五 → 周一
  assert.equal(weekdaysBetween('2026-11-30', '2026-12-17'), 13)
  assert.equal(weekdaysBetween('2026-11-30', '2026-11-30'), 0)
  assert.ok(noWeekdayLeftInMonth('2026-11-30'))
  assert.ok(noWeekdayLeftInMonth('2027-01-29')) // 周五，之后 30、31 是周末
  assert.ok(!noWeekdayLeftInMonth('2026-12-30'))
  const cal = ['2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-30']
  assert.deepEqual(monthEnds(cal, '2026-12-01'), ['2026-11-30'])
  assert.deepEqual(monthEnds(cal.slice(0, 3), '2026-11-30'), ['2026-11-30']) // 当晚：同月已没有工作日
  assert.deepEqual(monthEnds(cal, '2026-12-30'), ['2026-11-30']) // 12-31 还是工作日，12-30 不算月末
})

test('票面利率：与 L-093 coupon_schedule 相同（期限四舍五入、最后一年不另加、2 月 29 日按 28 日）', () => {
  const row = { INTEREST_RATE_EXPLAIN: '第一年0.20%、第二年0.40%、第三年0.80%、第四年1.20%、第五年1.50%、第六年2.00%。', VALUE_DATE: '2021-08-16 00:00:00', EXPIRE_DATE: '2027-08-16 00:00:00' }
  assert.deepEqual(couponSchedule(row), [0.2, 0.4, 0.8, 1.2, 1.5, 2])
  assert.deepEqual(couponDates('2021-08-16', couponSchedule(row)).map((x) => x[0]), ['2022-08-16', '2023-08-16', '2024-08-16', '2025-08-16', '2026-08-16'])
  assert.deepEqual(couponDates('2020-02-29', [1, 2, 3]), [['2021-02-28', 1], ['2022-02-28', 2]])
  assert.deepEqual(couponSchedule({ ...row, INTEREST_RATE_EXPLAIN: '第一年0.2%' }), []) // 利率个数不够
  assert.deepEqual(couponSchedule({ ...row, VALUE_DATE: null }), [])
})

const LIST = new Map([
  ['113001', { SECURITY_CODE: '113001', SECURITY_NAME_ABBR: '甲转债', LISTING_DATE: '2022-01-10 00:00:00', EXPIRE_DATE: '2028-01-10 00:00:00' }],
  ['113002', { SECURITY_CODE: '113002', SECURITY_NAME_ABBR: '乙转债', LISTING_DATE: '2022-01-10 00:00:00', EXPIRE_DATE: '2026-12-10 00:00:00' }], // 到期在 13 个工作日内
  ['113003', { SECURITY_CODE: '113003', SECURITY_NAME_ABBR: '丙转债', LISTING_DATE: '2022-01-10 00:00:00', EXPIRE_DATE: '2028-01-10 00:00:00', NOTICE_DATE_SH: '2026-11-20 00:00:00', RECORD_DATE_SH: '2026-12-15 00:00:00', EXECUTE_REASON_SH: '4' }],
  ['113004', { SECURITY_CODE: '113004', SECURITY_NAME_ABBR: '丁转债', LISTING_DATE: '2022-01-10 00:00:00', EXPIRE_DATE: '2028-01-10 00:00:00', NOTICE_DATE_SH: '2026-12-01 00:00:00', RECORD_DATE_SH: '2026-12-15 00:00:00' }], // 公告在 T 之后，不知道
  ['123005', { SECURITY_CODE: '123005', SECURITY_NAME_ABBR: '戊转退', LISTING_DATE: '2022-01-10 00:00:00', EXPIRE_DATE: '2028-01-10 00:00:00' }],
  ['113006', { SECURITY_CODE: '113006', SECURITY_NAME_ABBR: '己转债', LISTING_DATE: '2026-12-01 00:00:00', EXPIRE_DATE: '2032-12-01 00:00:00' }],
  ['404001', { SECURITY_CODE: '404001', SECURITY_NAME_ABBR: '某退债', LISTING_DATE: '2024-01-10 00:00:00', EXPIRE_DATE: '2028-01-10 00:00:00' }],
])

test('资格：前推口径的每条剔除理由', () => {
  const T = '2026-11-30'
  const r = (code, extra = {}) => ({ code, name: LIST.get(code)?.SECURITY_NAME_ABBR ?? '', close: 100, premium: 10, ...extra })
  assert.equal(ineligibleReason(T, r('113001'), LIST.get('113001'), [100, 101, 100, 100, 100, 100]), null)
  assert.equal(ineligibleReason(T, r('113001'), LIST.get('113001'), [100, 100, 100, 100, 100, 100]), '停牌')
  assert.equal(ineligibleReason(T, r('113001'), LIST.get('113001'), [null, 100, 100, 100, 100, 100]), null) // 上市不足 6 天不判
  assert.equal(ineligibleReason(T, r('113001', { premium: null }), LIST.get('113001'), null), '缺收盘或溢价率')
  assert.equal(ineligibleReason(T, r('113002'), LIST.get('113002'), null), '临近最后交易日')
  assert.equal(ineligibleReason(T, r('113003'), LIST.get('113003'), null), '临近最后交易日')
  assert.equal(ineligibleReason(T, r('113004'), LIST.get('113004'), null), null)
  assert.equal(ineligibleReason(T, r('123005'), LIST.get('123005'), null), '退市整理')
  assert.equal(ineligibleReason(T, r('113006'), LIST.get('113006'), null), '未上市')
  assert.equal(ineligibleReason(T, r('404001'), LIST.get('404001'), null), '退债')
  assert.equal(ineligibleReason(T, r('999999'), undefined, null), '不在转债清单')
  // 赎回登记日在 14 个工作日之后：还能入选
  assert.equal(ineligibleReason(T, r('113003'), { ...LIST.get('113003'), RECORD_DATE_SH: '2026-12-18' }, null), null)
})

test('排序：双低值最低的 N 只，同值按代码；数据不完整报错', () => {
  const picks = rank([{ code: 'b', close: 100, premium: 10 }, { code: 'a', close: 105, premium: 5 }, { code: 'c', close: 90, premium: 30 }], 2)
  assert.deepEqual(picks.map((p) => p.code), ['a', 'b'])
  const list = new Map()
  const rows = []
  for (let i = 0; i < 30; i++) {
    const code = String(113100 + i)
    list.set(code, { SECURITY_CODE: code, SECURITY_NAME_ABBR: `券${i}`, LISTING_DATE: '2022-01-10', EXPIRE_DATE: '2028-01-10' })
    rows.push({ code, name: `券${i}`, close: 100 + i, premium: 30 - 2 * i })
  }
  const R = buildRanking('2026-11-30', rows, list, new Map())
  assert.equal(R.picks.length, N)
  assert.equal(R.picks[0][0], '113129') // 129 + (−28) = 101 最低
  assert.equal(R.eligible, 30)
  assert.throws(() => buildRanking('2026-11-30', rows.slice(0, 25), list, new Map()), /不完整/)
  assert.ok(complete(rows, list, '2026-11-30'))
  assert.ok(!complete(rows.slice(0, 28), list, '2026-11-30'))
})

/** 两只券、两期的手算账本 */
function twoBondCase(extra = {}) {
  const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']
  const pricesByDay = new Map([
    ['2026-12-01', { A: 100, B: 100 }],
    ['2026-12-02', { A: 110, B: 100 }],
    ['2026-12-03', { A: 110, B: 90, C: 50 }],
    ['2026-12-04', { A: 121, B: 90, C: 55 }],
  ])
  const indexByDay = new Map(days.map((d, i) => [d, 100 + i]))
  const rankings = [
    { rankDate: '2026-11-30', recordedAt: '2026-11-30T09:00:00Z', picks: [['A', '', 100, 0, 0], ['B', '', 100, 0, 0]] },
    { rankDate: '2026-12-02', recordedAt: '2026-12-02T09:00:00Z', picks: [['A', '', 110, 0, 0], ['C', '', 50, 0, 0]] },
  ]
  return { days, pricesByDay, indexByDay, rankings, bonds: {}, cashOf: () => 0, ...extra }
}

test('账本：首期全额成本、漂移权重、换仓成本按 Σ|Δw|', () => {
  const L = ledger(twoBondCase())
  // 第一期：12-01 收盘买入，扣 0.15%；12-03 收盘 A 1.1、B 0.9 → 净值 (1 − κ)·1.0
  close(L.nav[1], 1 - COST)
  close(L.nav[2], (1 - COST) * 1.05)
  // 第二期成交日 12-03：漂移后 A 0.55、B 0.45；新 A 0.5、C 0.5 → 换手 0.05 + 0.45 + 0.5 = 1.0
  const nav3 = (1 - COST) * 1.0
  close(L.nav[3], nav3 * (1 - COST * 1.0))
  close(L.executed[1].turnover, 1.0)
  // 12-04：A 121/110 = 1.1、C 55/50 = 1.1 → ×1.1
  close(L.nav[4], nav3 * (1 - COST) * 1.1)
  assert.equal(L.from, '2026-12-01')
  assert.equal(L.holdings.length, 2)
})

test('账本：名单晚于成交日 15:00 写入的不算（这个月不调仓）', () => {
  const c = twoBondCase()
  c.rankings[1].recordedAt = '2026-12-03T07:30:00Z' // 北京 15:30
  const L = ledger(c)
  assert.equal(L.executed.length, 1)
  // 继续持有 A、B：12-04 A 1.21、B 0.9 → 均值 1.055
  close(L.nav[4], (1 - COST) * 1.055)
  assert.equal(execDeadline('2026-12-03'), Date.parse('2026-12-03T07:00:00Z'))
})

test('账本：票息按周年日之后第一个交易日加到当天收益', () => {
  const c = twoBondCase({ bonds: { B: { listingDate: '2025-01-01', valueDate: '2024-12-02', rates: [1, 2, 3] } } })
  const L = ledger(c)
  // B 起息 2024-12-02，第 2 个周年日 2026-12-02 付第二年票息 2 元：12-02 的 B 增长 (100 + 2) / 100
  close(L.nav[2], (1 - COST) * (1.1 + 1.02) / 2)
})

test('账本：强赎退出后转现金、不计卖出成本；信用事件终值未定前冻结且不能卖出', () => {
  // B 在 12-02 之后不再交易（强赎），12-03 发现
  const c = twoBondCase({ ended: [['B', '2026-12-02', 'redeem', '2026-12-03']], cashOf: () => CASH })
  const L = ledger(c)
  // 第二期成交时 B 已转现金（12-03 起计息）：现金不计卖出成本；A 漂移到 1.1 / (2.1 + c) → 0.5、C 0 → 0.5
  close(L.executed[1].turnover, 1.1 / (2.1 + CASH) - 0.5 + 0.5, 1e-6)
  // 信用事件：B 退出后没有终值 → 第二期它是不能卖出的仓位
  const c2 = twoBondCase({ ended: [['B', '2026-12-02', 'credit', '2026-12-03']] })
  const L2 = ledger(c2)
  assert.deepEqual(L2.executed[1].stuck, ['B'])
  // 第一期末 A 1.1、B 冻结在 1.0：B 占 1/2.1，不能卖；可交易的 1.1/2.1 换成 A、C 各 0.55/2.1 → 换手 1.1/2.1
  close(L2.executed[1].turnover, 1.1 / 2.1, 1e-6)
  const pre = (1 - COST) * 1.05 // 第二期成交前（未扣换仓成本）
  const stuckValue = pre / 2.1
  const navVal = pre * (1 - COST * 1.1 / 2.1)
  close(L2.nav[3], navVal)
  close(L2.nav[4], (navVal - stuckValue) * 1.1 + stuckValue, 1e-9)
  // 12-04 查到退债首笔 = 最后收盘 × 0.2：当天 B 部分 × 0.2
  const c3 = twoBondCase({ ended: [['B', '2026-12-02', 'credit', '2026-12-03']], recoveries: [['B', '2026-12-04', 0.2, '']] })
  const L3 = ledger(c3)
  assert.ok(L3.nav[4] < L2.nav[4] * 0.7)
})

test('指标：年化按自然日、最大回撤按日净值、夏普按月', () => {
  const dates = ['2026-12-01', '2027-01-29', '2027-02-26', '2027-03-31']
  const s = stats(dates, [1, 1.1, 0.99, 1.08])
  close(s.maxDrawdown, 0.99 / 1.1 - 1)
  close(s.annual, 1.08 ** (365.25 / 120) - 1)
  assert.equal(s.months, 4) // 首日单独一个点（与 pandas 首值 + 月末重采样相同），12 月收益为 0
  const g = gates({ annual: 0.1, maxDrawdown: -0.2, sharpe: 0.6 }, { annual: 0.05, maxDrawdown: -0.18, sharpe: 0.3 })
  assert.equal(g.verdict, '前推确认')
  assert.equal(gates({ annual: 0.1, maxDrawdown: -0.25, sharpe: 0.6 }, { annual: 0.05, maxDrawdown: -0.18, sharpe: 0.3 }).verdict, '不确定')
  assert.equal(gates({ annual: 0.04, maxDrawdown: -0.1, sharpe: 0.6 }, { annual: 0.05, maxDrawdown: -0.18, sharpe: 0.3 }).verdict, '前推不成立')
  assert.equal(gates({ annual: 0.06, maxDrawdown: -0.1, sharpe: 0.2 }, { annual: 0.05, maxDrawdown: -0.18, sharpe: 0.3 }).verdict, '前推不成立')
  assert.equal(monthCutoff('2026-11-30', 36), '2029-11-30')
  assert.equal(monthCutoff('2027-01-29', 1), '2027-02-28')
})

test('记录维护：待排序月末、漏记、需要记收盘的券、指数补缺', () => {
  const cal = weekdays('2026-11-23', 30)
  const rec = emptyRecord()
  // 11-30 当晚：要排序
  assert.deepEqual(pendingRankDates(rec, cal.slice(0, 6), '2026-11-30', Date.parse('2026-11-30T09:00:00Z')), { rankDate: '2026-11-30', missed: [] })
  // 12-01 北京 14:00 前仍可写；15:00 后记漏记
  assert.equal(pendingRankDates(rec, cal.slice(0, 7), '2026-11-30', Date.parse('2026-12-01T05:59:00Z')).rankDate, '2026-11-30')
  assert.deepEqual(pendingRankDates(rec, cal.slice(0, 7), '2026-12-01', Date.parse('2026-12-01T08:00:00Z')).missed, ['2026-11-30'])
  rec.rankings.push({ rankDate: '2026-11-30', recordedAt: '2026-11-30T09:00:00Z', picks: [['A', '', 1, 0, 0]] })
  rec.rankings.push({ rankDate: '2026-12-31', recordedAt: '2026-12-31T09:00:00Z', picks: [['B', '', 1, 0, 0]] })
  assert.deepEqual(neededCodes(rec.rankings, '2026-12-15'), ['A'])
  assert.deepEqual(neededCodes(rec.rankings, '2027-01-01'), ['A', 'B'])
  assert.deepEqual(priceDaysToFetch(rec, cal, '2026-12-03'), ['2026-12-01', '2026-12-02', '2026-12-03'])
  const cs = new Map([['2026-11-30', 400], ['2026-12-02', 402]])
  const em = new Map([['2026-12-01', 401.1], ['2026-12-03', 403.3]])
  assert.deepEqual(indexRowsToAppend(rec, cal, '2026-12-03', cs, em), [['2026-11-30', 400], ['2026-12-01', 401.1], ['2026-12-02', 402]])
  assert.deepEqual(codesToWatch(rec), ['A', 'B'])
  rec.ended.push(['A', '2026-12-05', 'credit', '2026-12-08'])
  assert.deepEqual(codesToWatch(rec), ['B'])
  assert.deepEqual(pendingRecoveries(rec).map((e) => e[0]), ['A'])
})

test('退出：最后交易日、类型、404 退债对应', () => {
  const rows = [{ date: '2026-01-05', close: 80 }, { date: '2026-01-06', close: 78 }, { date: '2026-01-07', close: 78 }, { date: '2025-12-01', close: 90 }]
  assert.equal(lastTradeDate(rows, '2025-01-01'), '2026-01-06')
  assert.equal(endKind({ EXECUTE_REASON_SH: '4', NOTICE_DATE_SH: '2026-01-01' }), 'redeem')
  assert.equal(endKind({ DELIST_DATE: '2028-01-05', EXPIRE_DATE: '2028-01-10' }), 'redeem')
  assert.equal(endKind({ DELIST_DATE: '2026-08-28', EXPIRE_DATE: '2028-01-10' }), 'credit')
  const list = new Map([['404009', { SECURITY_CODE: '404009', VALUE_DATE: '2022-01-01', EXPIRE_DATE: '2028-01-01', ACTUAL_ISSUE_SCALE: 8 }]])
  assert.equal(successorOf({ VALUE_DATE: '2022-01-01 00:00:00', EXPIRE_DATE: '2028-01-01 00:00:00', ACTUAL_ISSUE_SCALE: 8 }, list)?.SECURITY_CODE, '404009')
  assert.equal(successorOf({ VALUE_DATE: '2022-01-01', EXPIRE_DATE: '2028-01-01', ACTUAL_ISSUE_SCALE: 9 }, list), null)
})

test('解析：数据中心空日、日期校验；中证官网', () => {
  assert.deepEqual(parseDailyRows({ result: null, success: false, code: 9201, message: '返回数据为空' }), [])
  assert.throws(() => parseDailyRows({ result: null, success: false, code: 9501, message: '格式错误' }), /异常/)
  const body = { result: { pages: 1, data: [{ DATE: '2026-11-27 00:00:00', ZCODE: '110081', BOND_NAME_ABBR: '闻泰转债', FCLOSE: 80.977, SWAPOR: 44.06 }] } }
  assert.deepEqual(parseDailyRows(body, '2026-11-27'), [{ code: '110081', name: '闻泰转债', date: '2026-11-27', close: 80.977, premium: 44.06 }])
  assert.throws(() => parseDailyRows(body, '2026-11-30'), /日期/)
  const cs = parseCsindex({ code: '200', data: [{ indexCode: '000832', tradeDate: '20261127', close: 400.5 }, { indexCode: '000832', tradeDate: '20261128', close: 401 }] })
  assert.deepEqual([...cs], [['2026-11-27', 400.5]]) // 周六的补行丢掉
})

test('冻结：已写内容改动即报错', () => {
  const a = { ...emptyRecord(), rankings: [{ rankDate: '2026-11-30', picks: [] }], prices: [['2026-12-01', { A: 1 }]], bonds: { A: { rates: [1] } } }
  assert.deepEqual(frozenViolations(a, structuredClone(a)), [])
  const b = structuredClone(a)
  b.prices[0][1].A = 2
  b.bonds.A.rates = [2]
  b.rankings = []
  assert.deepEqual(frozenViolations(a, b).sort(), ['债券信息 A', '名单 2026-11-30', '逐日收盘 2026-12-01'].sort())
})

test('推导：满 36 个月第一次判定（未到时只给读数）', () => {
  const cal = weekdays('2026-11-30', 820)
  const ends = monthEnds(cal, cal.at(-1))
  const rankings = ends.filter((d) => d < '2029-12-01').map((d) => ({ rankDate: d, recordedAt: `${d}T09:00:00Z`, picks: [['A', '', 1, 0, 0]] }))
  const prices = [], index = []
  let p = 100, h = 100
  cal.forEach((d, i) => {
    if (i === 0) { index.push([d, h]); return }
    p *= 1 + 0.0004 + (i % 7 === 0 ? -0.004 : 0.0006)
    h *= 1 + 0.0001 + (i % 5 === 0 ? -0.002 : 0.0005)
    prices.push([d, { A: Math.round(p * 1000) / 1000 }])
    index.push([d, Math.round(h * 1000) / 1000])
  })
  const rec = { ...emptyRecord(), rankings, prices, index }
  const out = derive(rec)
  assert.equal(out.decision.kind, 'first')
  assert.ok(out.decision.date > '2029-11-30' && out.decision.date < '2029-12-08')
  assert.equal(out.decision.months, 36)
  assert.ok(['前推确认', '不确定', '前推不成立'].includes(out.decision.verdict))
  const early = derive({ ...rec, prices: prices.slice(0, 300), index: index.slice(0, 301) })
  assert.equal(early.decision, null)
  assert.ok(early.current && typeof early.current.O1 === 'boolean')
  assert.equal(early.current.verdict, undefined)
  assert.ok(early.periods.length > 10)
})

test('推导：首判不确定才进入终判，两个窗口分别执行漏记门槛', () => {
  const cal = weekdays('2026-11-30', 1320)
  const ends = monthEnds(cal, cal.at(-1)).slice(0, 61)
  const prices = cal.slice(1).map((day, i) => [day, {
    A: 100 * Math.exp(i * 0.0005 + 0.002 * Math.sin(i / 7)) * (i >= 250 && i <= 265 ? 0.8 : 1),
  }])
  const index = cal.map((day, i) => [day, 100 * Math.exp(i * 0.0001 + 0.007 * Math.sin(i / 9))])
  function judge(missedRankings) {
    const rankings = ends.filter(d => !missedRankings.includes(d)).map(rankDate => ({
      rankDate, recordedAt: `${rankDate}T09:00:00Z`, picks: [['A', '', 100, 0, 100]],
    }))
    return derive({ ...emptyRecord(), rankings, prices, index, missedRankings }).decision
  }

  const stopped = judge(ends.slice(1, 8))
  assert.equal(stopped.kind, 'first')
  assert.equal(stopped.missed, 7)
  assert.equal(stopped.verdict, '漏记过多，只描述不判定')
  assert.equal(stopped.first, undefined)

  const firstSix = ends.slice(1, 7)
  const atLimit = judge([...firstSix, ...ends.slice(37, 41)])
  assert.equal(atLimit.first.verdict, '不确定')
  assert.equal(atLimit.kind, 'final')
  assert.equal(atLimit.missed, 10)
  assert.equal(atLimit.verdict, '前推部分成立')

  const overLimit = judge([...firstSix, ...ends.slice(37, 42)])
  assert.equal(overLimit.first.verdict, '不确定')
  assert.equal(overLimit.kind, 'final')
  assert.equal(overLimit.missed, 11)
  assert.equal(overLimit.verdict, '漏记过多，只描述不判定')
})
