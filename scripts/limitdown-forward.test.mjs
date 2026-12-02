import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CASH, COST, DECISION_EVENTS, buildRecord, computeDay, derive, frozenViolations, gates, isSt, limitRatio, listedDays, secondReading,
  parseCsindex, parseDtPool, parseKlineDates, roundPrice, snapshotDate,
} from './lib/limitdown-forward.mjs'

function weekdays(from, count) {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < count; t += 86_400_000) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10))
  }
  return out
}
const at15 = (date) => Date.parse(`${date}T15:00:05+08:00`) / 1000

/** n 只普通股（昨收 10 元），down 只收在跌停价 9.00 */
function market(date, { n = 3200, down = 0, extra = [] } = {}) {
  const rows = []
  for (let i = 0; i < n; i++) {
    const code = String(600000 + i)
    rows.push({ f12: code, f14: `股${i}`, f2: i < down ? 9 : 10.1, f18: 10, f6: 1e7, f26: 20100104, f124: at15(date) })
  }
  return [...rows, ...extra]
}

test('roundPrice / limitRatio / isSt', () => {
  assert.equal(roundPrice(10 * 0.9), 9)
  assert.equal(roundPrice(3.335), 3.34)
  assert.equal(limitRatio('600000'), 0.1)
  assert.equal(limitRatio('000001'), 0.1)
  assert.equal(limitRatio('300750'), 0.2)
  assert.equal(limitRatio('688981'), 0.2)
  assert.equal(limitRatio('920001'), 0.3)
  assert.equal(limitRatio('430047'), 0.3)
  assert.equal(limitRatio('830799'), 0.3)
  assert.ok(isSt('*ST 某某'))
  assert.ok(isSt('ＳＴ某某'))
  assert.ok(!isSt('某某退'))
})

test('listedDays：上市当天算 1，早于日历起点按老股', () => {
  const cal = weekdays('2026-01-05', 100)
  assert.equal(listedDays('20260105', cal[0], cal), 1)
  assert.equal(listedDays(cal[60].replaceAll('-', ''), cal[99], cal), 40)
  assert.equal(listedDays('20000101', cal[99], cal), Infinity)
  assert.equal(listedDays(null, cal[99], cal), Infinity)
})

test('computeDay：样本筛选与各板块跌停判断', () => {
  const cal = weekdays('2026-01-05', 120)
  const date = cal.at(-1)
  const fresh = at15(date)
  const extra = [
    { f12: '300001', f14: '创业', f2: 8, f18: 10, f6: 1e7, f26: 20100104, f124: fresh }, // 创业板 20% 跌停
    { f12: '300002', f14: '创业二', f2: 9, f18: 10, f6: 1e7, f26: 20100104, f124: fresh }, // 跌 10% 不是创业板跌停
    { f12: '920001', f14: '北交', f2: 7, f18: 10, f6: 1e7, f26: 20100104, f124: fresh }, // 北交所 30% 跌停
    { f12: '600999', f14: '*ST 甲', f2: 9.5, f18: 10, f6: 1e7, f26: 20100104, f124: fresh }, // ST 不进样本
    { f12: '601999', f14: '新股', f2: 9, f18: 10, f6: 1e7, f26: Number(cal.at(-30).replaceAll('-', '')), f124: fresh }, // 上市不足 60 日
    { f12: '602999', f14: '停牌', f2: '-', f18: 10, f6: '-', f26: 20100104, f124: at15(cal.at(-5)) },
    { f12: '603999', f14: '旧行情', f2: 9, f18: 10, f6: 1e7, f26: 20100104, f124: at15(cal.at(-2)) },
    { f12: '604999', f14: '复牌', f2: 5, f18: 10, f6: 1e7, f26: 20100104, f124: fresh }, // 跌 50%：当日无涨跌幅，不判，但算分母
  ]
  const day = computeDay(market(date, { n: 100, down: 3, extra }), date, cal)
  assert.equal(day.eligible, 100 + 3 + 1)
  assert.deepEqual(day.downCodes.sort(), ['300001', '600000', '600001', '600002', '920001'])
  assert.equal(day.ld, 5 / 104)
  assert.throws(() => computeDay([], cal[10], cal), /交易日历/)
})

test('snapshotDate：九成有价行的行情时间是同一天收盘后才认', () => {
  const rows = market('2026-12-01', { n: 2000 })
  assert.equal(snapshotDate(rows), '2026-12-01')
  const mixed = rows.map((r, i) => (i < 300 ? { ...r, f124: Date.parse('2026-12-02T09:20:00+08:00') / 1000 } : r))
  assert.equal(snapshotDate(mixed), null)
})

const CAL = [...weekdays('2026-08-03', 86), ...weekdays('2026-12-01', 400)]

test('buildRecord：只记起点以后的收盘快照，补上漏记日，指数收盘只收已收盘的日子', () => {
  const day1 = '2026-12-01', day3 = '2026-12-03'
  const closes = new Map([['2026-11-30', 100], [day1, 100], ['2026-12-02', 101], [day3, 102]])
  const before = buildRecord({ previous: null, calendar: CAL, snapshot: { date: '2026-11-30', rows: market('2026-11-30') }, closes, closedDay: '2026-11-30', generatedAt: 'a' })
  assert.equal(before.record.readings.length, 0)
  assert.equal(before.record.closes.length, 0)

  const first = buildRecord({ previous: null, calendar: CAL, snapshot: { date: day1, rows: market(day1, { down: 200 }) }, dtPool: ['600000', '600001', '999999'], closes, closedDay: day1, generatedAt: 'b' })
  assert.deepEqual(first.record.readings, [[day1, 0.0625, 200, 3200, 1, 2]])
  assert.deepEqual(first.record.closes, [[day1, 100]])
  assert.deepEqual(first.newlyMissing, [])

  // 12-02 没取到快照，12-03 取到：12-02 记为漏记
  const third = buildRecord({ previous: first.record, calendar: CAL, snapshot: { date: day3, rows: market(day3) }, closes, closedDay: day3, generatedAt: 'c' })
  assert.deepEqual(third.newlyMissing, ['2026-12-02'])
  assert.deepEqual(third.record.missing, ['2026-12-02'])
  assert.equal(third.record.readings.length, 2)
  assert.deepEqual(third.record.closes.map((r) => r[0]), [day1, '2026-12-02', day3])
  assert.deepEqual(frozenViolations(first.record, third.record), [])
  // 12-01 触发 → 12-03 起半仓（12-02 是 t+1，仍满仓）
  assert.deepEqual(third.record.daily.map((r) => r[1]), [1, 0.5])
  assert.equal(third.record.state.exposureNext, 0.5)

  // 同一天再跑：不重复记
  const again = buildRecord({ previous: third.record, calendar: CAL, snapshot: { date: day3, rows: market(day3, { down: 999 }) }, closes, closedDay: day3, generatedAt: 'd' })
  assert.deepEqual(again.record.readings, third.record.readings)

  const tampered = structuredClone(third.record)
  tampered.readings[0][1] = 0.01
  tampered.closes.pop()
  tampered.missing = []
  assert.deepEqual(frozenViolations(third.record, tampered), [`读数 ${day1}`, '指数收盘 2026-12-03', '漏记日 2026-12-02'])
})

test('buildRecord：样本过少的快照拒绝记录', () => {
  assert.throws(() => buildRecord({ previous: null, calendar: CAL, snapshot: { date: '2026-12-01', rows: market('2026-12-01', { n: 2000 }) }, closes: new Map(), closedDay: '2026-12-01', generatedAt: 'x' }), /快照不完整/)
})

/** 由触发下标与指数路径直接构造记录 */
function synth(trigIdx, path) {
  const days = CAL.slice(86, 86 + path.length)
  const trig = new Set(trigIdx)
  return {
    readings: days.map((d, i) => [d, trig.has(i) ? 0.06 : 0.001, 0, 0, trig.has(i) ? 1 : 0, null]),
    missing: [],
    closes: days.map((d, i) => [d, path[i]]),
  }
}

test('derive：半仓作用于 t+2…t+21，重叠触发顺延；窗口含进出成本', () => {
  const path = Array.from({ length: 60 }, (_, i) => 100 * 0.99 ** i)
  const r = derive(synth([3, 10], path))
  const exp = r.daily.map((x) => x[1]) // daily[k] 对应第 k+1 天
  const half = exp.flatMap((e, k) => (e < 1 ? [k + 1] : []))
  assert.equal(half[0], 5)
  assert.equal(half.at(-1), 31)
  assert.equal(half.length, 27)
  assert.equal(r.events.length, 1)
  const ev = r.events[0]
  assert.equal(ev.status, 'closed')
  assert.equal(ev.triggers, 2)
  assert.equal(ev.days, 27)
  assert.equal(ev.firstTrigger, CAL[86 + 3])
  assert.equal(ev.restored, CAL[86 + 32])
  const R = 0.99 - 1
  const st = (1 + 0.5 * R + 0.5 * CASH - COST * 0.5) * (1 + 0.5 * R + 0.5 * CASH) ** 26 * (1 - COST * 0.5)
  assert.ok(Math.abs(ev.strategyReturn - (st - 1)) < 1e-6)
  assert.ok(Math.abs(ev.holdReturn - (0.99 ** 27 - 1)) < 1e-6)
  assert.ok(ev.diff > 0)
  assert.equal(r.summary.closedEvents, 1)
  assert.ok(r.summary.strategyMaxDrawdown > r.summary.holdMaxDrawdown)
  assert.equal(r.decision, null)
})

test('derive：最后一天触发 → 下一交易日仍满仓、之后 20 天半仓', () => {
  const r = derive(synth([9], Array.from({ length: 10 }, () => 100)))
  assert.deepEqual(r.state, { asOf: CAL[86 + 9], exposureNext: 1, exposureAfter: 0.5, lastTrigger: CAL[86 + 9], halfDaysLeft: 20 })
  assert.equal(r.events[0].status, 'open')
  assert.equal(r.events[0].start, null)
  const mid = derive(synth([0], Array.from({ length: 10 }, () => 100)))
  assert.equal(mid.state.exposureNext, 0.5)
  assert.equal(mid.state.halfDaysLeft, 21 - 10 + 1)
  assert.equal(mid.events[0].remainingDays, 21 - 9)
})

test('derive：第 10 个窗口结束时判定一次', () => {
  // 每 30 天触发一次：窗口期间下跌 10%，窗口外上涨
  const trigs = Array.from({ length: DECISION_EVENTS + 1 }, (_, k) => 30 * k)
  const path = [100]
  for (let i = 1; i < 30 * (DECISION_EVENTS + 1) + 5; i++) {
    const inWin = trigs.some((t) => i >= t + 2 && i <= t + 21)
    path.push(path[i - 1] * (inWin ? 0.995 : 1.004))
  }
  const r = derive(synth(trigs, path))
  assert.ok(r.decision)
  assert.equal(r.decision.kind, 'first')
  assert.equal(r.decision.events, DECISION_EVENTS)
  assert.equal(r.decision.date, r.events[DECISION_EVENTS - 1].restored)
  assert.equal(r.decision.bigDrop, true)
  assert.equal(r.decision.verdict, '前推确认')
  assert.equal(r.current.verdict, undefined)
})

test('gates：结论顺序', () => {
  const s = (o) => ({ strategyAnnual: 0.05, holdAnnual: 0.05, constantAnnual: 0.045, strategyMaxDrawdown: -0.2, holdMaxDrawdown: -0.25, ...o })
  const up = [{ strategyReturn: 0.01, holdReturn: -0.02 }]
  const down = [{ strategyReturn: 0.01, holdReturn: 0.05 }]
  assert.equal(gates(s({}), up).verdict, '前推确认')
  assert.equal(gates(s({ holdMaxDrawdown: -0.1, strategyMaxDrawdown: -0.08 }), up).verdict, '未遇大跌，暂未证伪')
  assert.equal(gates(s({ strategyMaxDrawdown: -0.25 }), up).verdict, '不确定')
  assert.equal(gates(s({ strategyAnnual: 0.04 }), down).verdict, '前推不成立')
  assert.equal(gates(s({ strategyMaxDrawdown: -0.25, constantAnnual: 0.04 }), down).verdict, '前推不成立')
})

test('解析：交易日历、中证收盘、跌停池', () => {
  const kl = weekdays('2026-01-05', 70)
  assert.deepEqual(parseKlineDates({ rc: 0, data: { klines: kl } }), kl)
  assert.throws(() => parseKlineDates({ rc: 0, data: { klines: kl.slice(0, 10) } }), /异常/)
  const cs = parseCsindex({ code: '200', data: [
    { tradeDate: '20261128', indexCode: 'H00300', close: 1 }, // 周六补行
    { tradeDate: '20261130', indexCode: 'H00300', close: 5000.5 },
    { tradeDate: '20261201', indexCode: 'H00300', close: null },
  ] })
  assert.deepEqual([...cs], [['2026-11-30', 5000.5]])
  assert.throws(() => parseCsindex({ code: '200', data: [{ tradeDate: '20261130', indexCode: '000300', close: 1 }] }), /不符/)
  assert.deepEqual(parseDtPool({ rc: 0, data: { qdate: 20261201, tc: 2, pool: [{ c: '600000' }, { c: '000001' }] } }, '2026-12-01'), ['600000', '000001'])
  assert.throws(() => parseDtPool({ rc: 0, data: { qdate: 20261130, tc: 0, pool: [] } }, '2026-12-01'), /校验失败/)
})

test('secondReading：新浪按同一规则在同一批样本股里数跌停，只核对；差异超阈值或覆盖不足才告警', () => {
  const day = { down: 3, eligible: 100, downCodes: ['600000', '300001', '920001'], eligibleCodes: [] }
  for (let i = 0; i < 97; i++) day.eligibleCodes.push(String(601000 + i))
  day.eligibleCodes.push('600000', '300001', '920001')
  const flat = day.eligibleCodes.map((code) => ({ code, trade: '10.00', settlement: '10.00' }))
  const sina = flat.map((r) => (r.code === '600000' ? { ...r, trade: '9.00' } : r.code === '300001' ? { ...r, trade: '8.00' } : r.code === '920001' ? { ...r, trade: '7.00' } : r))
  const same = secondReading(day, sina)
  assert.equal(same.sina.down, 3)
  assert.equal(same.coverage, 1)
  assert.equal(same.alert, false)
  assert.deepEqual([same.onlyEm, same.onlySina], [[], []])
  // 新浪多数出 5 只（主板跌 10%）：超过 max(3, 10%)，告警并列出代码
  const more = sina.map((r, i) => (i < 5 ? { ...r, trade: '9.00' } : r))
  const m = secondReading(day, more)
  assert.equal(m.diff, 5)
  assert.equal(m.alert, true)
  assert.equal(m.onlySina.length, 5)
  // 新浪缺 10% 样本：覆盖不足告警
  const sparse = secondReading(day, sina.slice(10))
  assert.equal(sparse.coverage, 0.9)
  assert.equal(sparse.alert, true)
  // 复牌首日等无涨跌幅（跌 50%）不判跌停
  assert.equal(secondReading(day, sina.map((r) => (r.code === '600000' ? { ...r, trade: '5.00' } : r))).sina.down, 2)
})

test('computeDay 额外给出样本股代码，读数字段不变', () => {
  const cal = weekdays('2026-01-05', 120)
  const date = cal.at(-1)
  const day = computeDay(market(date, { n: 50, down: 2 }), date, cal)
  assert.equal(day.eligibleCodes.length, day.eligible)
  assert.ok(day.downCodes.every((c) => day.eligibleCodes.includes(c)))
})

