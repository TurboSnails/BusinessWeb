import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CASH, COST, DECISION_EVENTS, FINAL, buildRecord, computeDay, derive, fetchSinaAll, frozenViolations, gates, isSt, limitRatio, listedDays,
  listingFromArchive, mapSinaRows, parseCsindex, parseDtPool, parseKlineDates, poolCheck, roundPrice, secondReading, sinaSnapshot,
  sinaWindow, snapshotDate, takeSnapshot, verifySinaDate,
} from './lib/limitdown-forward.mjs'
import { readRawArchive } from './lib/raw-archive.mjs'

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

test('derive：终期前触发但在终期后闭合的第 10 窗不改变终期描述', () => {
  const days = weekdays('2035-01-01', 540)
  const cutoff = days.findIndex((day) => day >= FINAL)
  const triggers = [...Array.from({ length: 9 }, (_, index) => index * 30), cutoff - 11]
  const readings = days.map((day, index) => {
    const trigger = triggers.includes(index)
    return [day, trigger ? 0.05 : 0, trigger ? 250 : 0, 5000, trigger ? 1 : 0, null]
  })
  let price = 100
  const closes = days.map((day, index) => {
    const half = triggers.some((trigger) => index >= trigger + 2 && index <= trigger + 21)
    price *= half ? 0.995 : 1.004
    return [day, price]
  })

  const atFinal = derive({ readings: readings.slice(0, cutoff + 1), closes: closes.slice(0, cutoff + 1), missing: [] })
  assert.equal(atFinal.events[9].status, 'open')
  assert.equal(atFinal.decision.kind, 'final')
  assert.equal(atFinal.decision.date, days[cutoff - 1])
  assert.equal(atFinal.decision.events, 9)
  assert.equal(atFinal.decision.first, null)
  assert.equal(atFinal.decision.verdict, '窗口不足 10 次，只描述不判定')

  const later = derive({ readings, closes, missing: [] })
  assert.equal(later.events[9].status, 'closed')
  assert.deepEqual(later.decision, atFinal.decision)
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


// ---------------------------------------------------------------- CLARIFY-4：东财取不到时改用新浪全市场快照

/** n 只新浪行（昨收 10 元），down 只收在跌停价 9.00；代码 600000 起 */
function sinaMarket({ n = 3200, down = 0, tick = '15:00:03', extra = [] } = {}) {
  const rows = []
  for (let i = 0; i < n; i++) {
    const code = String(600000 + i)
    if (extra.some((e) => e.code === code)) continue // 让位给 extra 里的同代码行（大盘股 600519）
    rows.push({ symbol: `sh${code}`, code, name: `股${i}`, trade: i < down ? '9.000' : '10.100', settlement: '10.000', amount: 1e7, ticktime: tick })
  }
  return [...rows, ...extra]
}
const listingOf = (rows, f26 = 20100104) => new Map(rows.map((r) => [r.code, f26]))
/** 假新浪接口：按 URL 返回总数或分页 */
function fakeSina(rows, { count = rows.length, countAfter = count, dropPage = null, dupPage = null } = {}) {
  let countCalls = 0
  const calls = []
  const get = async (kind, url) => {
    calls.push(kind)
    if (kind === 'count') {
      countCalls += 1
      if (count === 'unavailable') return { __ERROR: 3, __ERRORMSG: 'Service not found' }
      return String(countCalls === 1 ? count : countAfter)
    }
    const page = Number(new URL(url).searchParams.get('page'))
    if (page === dropPage) return []
    const start = (dupPage === page ? page - 2 : page - 1) * 100
    return rows.slice(start, start + 100)
  }
  return { get, calls }
}
const SINA_DATE = '2026-12-04' // 周五
const SINA_NOW = new Date('2026-12-04T13:00:00Z') // 北京 21:00
const dailyOk = (rows, date = SINA_DATE) => async (symbol) => {
  if (symbol === 'sh000300') return { day: date, close: 4000 }
  const r = rows.find((x) => x.symbol === symbol)
  if (!r) throw new Error('无')
  return { day: date, close: Number(r.trade) }
}
const anchorRows = [
  { symbol: 'sh600519', code: '600519', name: '贵州茅台', trade: '1513.000', settlement: '1485.000', amount: 1e9, ticktime: '15:00:02' },
  { symbol: 'sz000001', code: '000001', name: '平安银行', trade: '12.110', settlement: '12.160', amount: 1e9, ticktime: '15:00:02' },
  { symbol: 'sz300750', code: '300750', name: '宁德时代', trade: '300.000', settlement: '301.000', amount: 1e9, ticktime: '15:00:02' },
]

test('fetchSinaAll：页数取完、代码不重复、总数前后一致才算完整', async () => {
  const rows = sinaMarket({ n: 4250 })
  const ok = fakeSina(rows)
  assert.equal((await fetchSinaAll({ get: ok.get })).length, 4250)
  assert.deepEqual([ok.calls[0], ok.calls.at(-1), ok.calls.filter((k) => k === 'page').length], ['count', 'count', 43])
  await assert.rejects(fetchSinaAll({ get: fakeSina(rows, { count: 4300 }).get }), /为空|不完整/)
  await assert.rejects(fetchSinaAll({ get: fakeSina(rows, { dropPage: 20 }).get }), /为空/)
  await assert.rejects(fetchSinaAll({ get: fakeSina(rows, { dupPage: 20 }).get }), /重复/)
  await assert.rejects(fetchSinaAll({ get: fakeSina(rows, { countAfter: 4251 }).get }), /变化/)
  await assert.rejects(fetchSinaAll({ get: fakeSina(sinaMarket({ n: 3000 })).get }), /只数异常/)
  // 总数接口不可用：翻页到空页为止
  assert.equal((await fetchSinaAll({ get: fakeSina(rows, { count: 'unavailable' }).get })).length, 4250)
  await assert.rejects(fetchSinaAll({ get: fakeSina(sinaMarket({ n: 3000 }), { count: 'unavailable' }).get }), /只有 3000 行/)
})

test('mapSinaRows：字段映射；不在 12-02 留档里的代码按之后上市排除出样本', () => {
  const cal = weekdays('2026-08-03', 90)
  const date = cal.at(-1)
  const rows = sinaMarket({ n: 100, down: 2, extra: [{ symbol: 'bj920999', code: '920999', name: '新股', trade: '7.00', settlement: '10.00', amount: 1e6, ticktime: '15:30:01' }] })
  const listing = listingOf(rows.slice(0, 100))
  listing.set('600005', '-') // 东财 f26 缺失：按老股处理（与东财口径相同）
  const mapped = mapSinaRows(rows, date, listing)
  assert.deepEqual(mapped[0], { f12: '600000', f14: '股0', f2: 9, f18: 10, f6: 1e7, f26: 20100104, f124: Date.parse(`${date}T15:00:03+08:00`) / 1000 })
  assert.equal(mapped[5].f26, '-')
  assert.deepEqual([mapped.at(-1).f26, mapped.at(-1).listingInferred], [Number(date.replaceAll('-', '')), true])
  const day = computeDay(mapped, date, cal)
  assert.equal(day.eligible, 100) // 920999 跌 30% 但不在留档里：不进样本
  assert.deepEqual(day.downCodes, ['600000', '600001'])
  assert.equal(mapSinaRows([{ code: '600000', trade: '10', settlement: '10', amount: 1, ticktime: '' }], date, listing)[0].f124, null)
})

test('sinaWindow：t 日 15:30 之后、下一交易日 09:15 之前才记', () => {
  const w = (iso, next = '2026-12-07') => sinaWindow({ date: SINA_DATE, now: new Date(iso), nextTradingDay: next }).ok
  assert.equal(w('2026-12-04T07:29:00Z'), false) // 北京 15:29
  assert.equal(w('2026-12-04T07:30:00Z'), true)
  assert.equal(w('2026-12-05T10:00:00Z'), true) // 周六
  assert.equal(w('2026-12-07T01:14:00Z'), true) // 周一 09:14
  assert.equal(w('2026-12-07T01:15:00Z'), false) // 周一 09:15
  assert.match(sinaWindow({ date: SINA_DATE, now: new Date('2026-12-07T02:00:00Z'), nextTradingDay: '2026-12-07' }).reason, /窗口已关/)
})

test('verifySinaDate：沪深 300 日线是当天、大盘股收盘与快照一致（至少 2 只）', () => {
  const sinaRows = [...anchorRows]
  const anchors = anchorRows.map((r) => ({ symbol: r.symbol, day: SINA_DATE, close: Number(r.trade) }))
  assert.equal(verifySinaDate({ date: SINA_DATE, index: { day: SINA_DATE }, anchors, sinaRows }).ok, true)
  assert.equal(verifySinaDate({ date: SINA_DATE, index: { day: '2026-12-03' }, anchors, sinaRows }).ok, false)
  assert.equal(verifySinaDate({ date: SINA_DATE, index: null, anchors, sinaRows }).ok, false)
  // 快照没更新（现价还是前一天）：大盘股收盘对不上
  const stale = anchors.map((a, i) => (i ? { ...a, close: a.close + 1 } : a))
  assert.deepEqual(verifySinaDate({ date: SINA_DATE, index: { day: SINA_DATE }, anchors: stale, sinaRows }).ok, false)
  assert.equal(verifySinaDate({ date: SINA_DATE, index: { day: SINA_DATE }, anchors: [anchors[0], null, anchors[2]], sinaRows }).ok, true)
})

test('takeSnapshot：东财失败 → 新浪成功，得到读数并标 sina', async () => {
  const sinaRows = sinaMarket({ n: 4300, down: 200, extra: anchorRows })
  let emCalls = 0
  const taken = await takeSnapshot({
    closedDay: SINA_DATE,
    fetchEm: async () => { emCalls += 1; throw new Error('HTTP 502') },
    fallback: () => sinaSnapshot({
      date: SINA_DATE, now: SINA_NOW, nextTradingDay: '2026-12-07', listing: listingOf(sinaRows),
      fetchRows: () => fetchSinaAll({ get: fakeSina(sinaRows).get }), daily: dailyOk(sinaRows),
    }),
  })
  assert.equal(emCalls, 1)
  assert.equal(taken.source, 'sina')
  assert.equal(taken.snapshot.source, 'sina')
  assert.deepEqual(taken.detail.anchorsMatched, ['sh600519', 'sz000001', 'sz300750'])
  const previous = { readings: [['2026-12-02', 0, 0, 5350, 0, 0]], missing: ['2026-12-01'], closes: [] }
  const { record, newlyMissing } = buildRecord({ previous, calendar: CAL, snapshot: taken.snapshot, dtPool: ['600000'], closes: new Map(), closedDay: SINA_DATE, generatedAt: 'x' })
  assert.deepEqual(newlyMissing, ['2026-12-03'])
  assert.deepEqual(record.readings.at(-1), [SINA_DATE, round6(200 / 4302), 200, 4302, 0, 1])
  assert.deepEqual(record.readingSources, { [SINA_DATE]: 'sina' })
  assert.match(record.readingSourcesNote, /新浪/)
  assert.deepEqual(frozenViolations(previous, record), [])
})
const round6 = (x) => Math.round(x * 1e6) / 1e6

test('takeSnapshot：东财取到时不调新浪，产物与以前逐字节相同（不出现 readingSources）', async () => {
  const day = '2026-12-01'
  let fallbackCalls = 0
  const taken = await takeSnapshot({ closedDay: day, fetchEm: async () => market(day, { down: 200 }), fallback: async () => { fallbackCalls += 1 } })
  assert.equal(fallbackCalls, 0)
  assert.deepEqual(Object.keys(taken.snapshot), ['date', 'rows'])
  const args = { previous: null, calendar: CAL, dtPool: null, closes: new Map([[day, 100]]), closedDay: day, generatedAt: 'g' }
  const now = buildRecord({ ...args, snapshot: taken.snapshot }).record
  const before = buildRecord({ ...args, snapshot: { date: day, rows: market(day, { down: 200 }) } }).record
  assert.equal(JSON.stringify(now), JSON.stringify(before))
  assert.ok(!('readingSources' in now) && !('readingSourcesNote' in now))
  // 东财取到但不是当天收盘：照旧不记，也不改用新浪
  const stale = await takeSnapshot({ closedDay: '2026-12-02', fetchEm: async () => market(day), fallback: async () => { fallbackCalls += 1 } })
  assert.equal(stale.snapshot, null)
  assert.match(stale.note, /不是 2026-12-02/)
  assert.equal(fallbackCalls, 0)
  // 以前用新浪记过的来源会一直带着
  const withSina = { ...now, readingSources: { '2026-11-30': 'sina' } }
  assert.deepEqual(buildRecord({ ...args, previous: withSina, snapshot: null }).record.readingSources, { '2026-11-30': 'sina' })
})

test('takeSnapshot：新浪分页不完整 → 抛错不记；窗口外 → 不抓、不记', async () => {
  const sinaRows = sinaMarket({ n: 4300, extra: anchorRows })
  const base = { date: SINA_DATE, now: SINA_NOW, nextTradingDay: '2026-12-07', listing: listingOf(sinaRows), daily: dailyOk(sinaRows) }
  await assert.rejects(takeSnapshot({
    closedDay: SINA_DATE, fetchEm: async () => { throw new Error('HTTP 502') },
    fallback: () => sinaSnapshot({ ...base, fetchRows: () => fetchSinaAll({ get: fakeSina(sinaRows, { dropPage: 7 }).get }) }),
  }), /东财全市场快照取不到（HTTP 502）；新浪全市场快照也不可用（新浪第 7 页为空/)
  let fetched = 0
  const late = await takeSnapshot({
    closedDay: SINA_DATE, fetchEm: async () => { throw new Error('HTTP 502') },
    fallback: () => sinaSnapshot({ ...base, now: new Date('2026-12-07T01:20:00Z'), fetchRows: async () => { fetched += 1; return sinaRows } }),
  })
  assert.equal(late.snapshot, null)
  assert.equal(fetched, 0)
  assert.match(late.note, /窗口已关/)
  // 日期核对不过（沪深 300 日线还停在前一天）：不记
  const notYet = await sinaSnapshot({ ...base, fetchRows: async () => sinaRows, daily: dailyOk(sinaRows, '2026-12-03') })
  assert.equal(notYet.snapshot, null)
  assert.match(notYet.reason, /沪深 300 日线最后一天是 2026-12-03/)
  // 行情时间不在收盘后（盘中数据）：不记
  const intraday = sinaMarket({ tick: '14:30:00', extra: anchorRows })
  assert.equal((await sinaSnapshot({ ...base, fetchRows: async () => intraday, daily: dailyOk(intraday) })).snapshot, null)
})

test('listingFromArchive：只认 2026-12-02 完整的东财快照留档', () => {
  const page = (diff, total) => ({ url: 'https://push2delay.eastmoney.com/api/qt/clist/get?pn=1', body: { data: { total, diff } } })
  const ar = { date: '2026-12-02', responses: [page([{ f12: '600000', f26: 19991110 }], 2), page([{ f12: '000001', f26: 19910403 }], 2), { url: 'https://push2ex.eastmoney.com/x', body: {} }] }
  assert.deepEqual([...listingFromArchive(ar)], [['600000', 19991110], ['000001', 19910403]])
  assert.throws(() => listingFromArchive({ ...ar, date: '2026-12-03' }), /不是 2026-12-02/)
  assert.throws(() => listingFromArchive({ ...ar, responses: ar.responses.slice(1) }), /不完整/)
  // 仓库里的冻结留档本身完整
  const real = listingFromArchive(readRawArchive(fileURLToPath(new URL('../data-raw/limitdown-forward/raw/2026-12-02.json.gz', import.meta.url))))
  assert.ok(real.size > 5000)
})

test('poolCheck：主读数来自新浪时对照东财跌停池旁证（与样本取交集）', () => {
  const day = { down: 3, eligible: 100, downCodes: ['600000', '600001', '600002'], eligibleCodes: Array.from({ length: 100 }, (_, i) => String(600000 + i)) }
  const same = poolCheck(day, ['600000', '600001', '600002', '688999'])
  assert.deepEqual([same.dtpool.down, same.diff, same.alert], [3, 0, false])
  const off = poolCheck(day, ['600000', ...Array.from({ length: 6 }, (_, i) => String(600050 + i))])
  assert.deepEqual([off.dtpool.down, off.diff, off.alert, off.onlySina, off.onlyPool.length], [7, 4, true, ['600001', '600002'], 6])
})

test('frozenViolations：读数来源同样只追加', () => {
  const prev = { readings: [['2026-12-02', 0, 0, 5350, 0, 0], ['2026-12-04', 0, 0, 5300, 0, 0]], missing: [], closes: [], readingSources: { '2026-12-04': 'sina' } }
  const ok = { ...prev, readings: [...prev.readings, ['2026-12-07', 0, 0, 5300, 0, 0]], readingSources: { '2026-12-04': 'sina', '2026-12-07': 'sina' } }
  assert.deepEqual(frozenViolations(prev, ok), [])
  assert.deepEqual(frozenViolations(prev, { ...prev, readingSources: { '2026-12-04': 'eastmoney' } }), ['读数来源 2026-12-04'])
  assert.deepEqual(frozenViolations(prev, { ...prev, readingSources: undefined }), ['读数来源 2026-12-04'])
  assert.deepEqual(frozenViolations(prev, { ...prev, readingSources: { ...prev.readingSources, '2026-12-02': 'sina' } }), ['读数来源 2026-12-02'])
  const tampered = structuredClone(prev)
  tampered.readings[1][2] = 999
  assert.deepEqual(frozenViolations(prev, tampered), ['读数 2026-12-04'])
})
