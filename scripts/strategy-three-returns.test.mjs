import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseFred, parseYahoo, monthEndValue, monthInputs, assetReturns, engine, extend, emptyFile, pendingMonths, checkWeights,
} from './strategy-three-returns.mjs'

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`)
const W = { us: 0.43, a: 0.18, h: 0.105, cash: 0.285 }
const FULL = { us: 0.43, a: 0.36, h: 0.21, cash: 0 }
const ledger = (extra = {}) => ({
  ledger: 'L-117', since: '2026-12', rows: [], missing: [],
  returns: [
    { month: '2027-01', signalMonth: '2026-12', signalStatus: 'frozen', weights: W },
    { month: '2027-02', signalMonth: '2027-01', signalStatus: 'frozen', weights: W },
  ], ...extra,
})
const ser = o => new Map(Object.entries(o))
// 2026-12 月末、2027-01 月末、2027-02 月末；每条序列再给次月初一个点，表示该月已结算
function data(over = {}) {
  return {
    sp: ser({ '2026-12-31': 100, '2027-01-29': 102, '2027-02-26': 102, '2027-03-02': 103 }),
    usd: ser({ '2026-12-31': 7, '2027-01-29': 7, '2027-02-26': 7, '2027-03-02': 7 }),
    hkd: ser({ '2026-12-31': 7.8, '2027-01-29': 7.8, '2027-02-26': 7.8, '2027-03-02': 7.8 }),
    h300: ser({ '2026-12-31': 1000, '2027-01-29': 1010, '2027-02-26': 1010, '2027-03-02': 1011 }),
    hsi: ser({ '2026-12-31': 20000, '2027-01-29': 20400, '2027-02-26': 20400, '2027-03-02': 20500 }),
    px2800: ser({ '2026-12-31': 25, '2027-01-29': 25.5, '2027-02-26': 25.5, '2027-03-02': 26 }),
    div2800: ser({ '2027-01-15': 0.5 }),
    ir: ser({ '2026-12-01': 2.4, '2027-01-01': 2.4 }),
    ...over,
  }
}

test('资产月收益手算：美股、A 股、港股（含分红与汇率）、现金', () => {
  const r = assetReturns({ sp: [100, 102], usd: [7, 7], hkd: [7.8, 7.8], h300: [1000, 1010], hsi: [20000, 20400], c2800: 25, div: 0.5, ir: 2.4 })
  close(r.us, 0.02 - 0.01 / 12); close(r.a, 0.01 - 0.002 / 12); close(r.h, 0.04 - 0.006 / 12); close(r.cash, 0.002)
  // 汇率变动：美元兑人民币升 1%，港币兑美元不变 → 美股 +1%，港股 HKDCNY 同升
  const fx = assetReturns({ sp: [100, 100], usd: [7, 7.07], hkd: [7.8, 7.8], h300: [1, 1], hsi: [100, 100], c2800: 25, div: 0, ir: 0 })
  close(fx.us, 0.01 - 0.01 / 12); close(fx.h, 0.01 - 0.006 / 12)
})
test('引擎手算：首月无成本，漂移后转满仓扣 0.15% 乘非现金变动；固定组合只有漂移成本', () => {
  const r1 = { us: 0.02 - 0.01 / 12, a: 0.01 - 0.002 / 12, h: 0.04 - 0.006 / 12, cash: 0.002 }
  const r2 = { us: -0.01 / 12, a: -0.002 / 12, h: -0.006 / 12, cash: 0.002 }
  const s = engine([{ w: W, r: r1 }, { w: W, r: r2 }])
  close(s[0], 0.014729166666666672); close(s[1], 0.00012119856146618199)
  close(engine([{ w: W, r: r1 }, { w: FULL, r: r2 }])[1], -0.0009511118867240164)
  const b = engine([{ w: FULL, r: r1 }, { w: FULL, r: r2 }])
  close(b[0], 0.020076666666666673); close(b[1], -0.0005353291963893783)
})
test('月末取值：取当月最后有值日，没有更晚观测且早于最后工作日则未结算', () => {
  const s = ser({ '2027-01-27': 1, '2027-01-28': 2 })
  assert.equal(monthEndValue(s, '2027-01'), null)
  assert.equal(monthEndValue(new Map([...s, ['2027-02-01', 3]]), '2027-01').value, 2)
  assert.equal(monthEndValue(new Map([...s, ['2027-01-29', 9]]), '2027-01').value, 9)
  assert.equal(monthEndValue(s, '2027-02'), null)
})
test('月输入缺任一项都返回 null，不沿用旧值', () => {
  assert.ok(monthInputs(data(), '2027-01'))
  assert.equal(monthInputs(data({ ir: ser({}) }), '2027-01'), null)
  assert.equal(monthInputs(data({ ir: ser({ '2026-11-01': 2.4 }) }), '2027-01'), null)
  const hsi = data().hsi; hsi.delete('2027-01-29'); hsi.delete('2027-02-26'); hsi.delete('2027-03-02')
  assert.equal(monthInputs(data({ hsi }), '2027-01'), null)
  assert.equal(monthInputs(data(), '2027-02').ir, 2.4)
})
test('没有冻结目标时不补任何月；空文件结构正确', () => {
  const l = ledger({ returns: [] })
  assert.deepEqual(pendingMonths(emptyFile(l), l, '2027-03-05'), [])
  const out = extend(null, l, data(), '2027-03-05')
  assert.deepEqual(out.months, [])
  assert.equal(out.base, '2026-12'); assert.deepEqual(out.fixed, [43, 36, 21])
})
test('补齐两月：净收益与手算一致，已写入月份再运行不变', () => {
  const l = ledger()
  const out = extend(null, l, data(), '2027-03-05')
  assert.equal(out.months.length, 2)
  close(out.months[0].net.s, 0.014729166666666672); close(out.months[1].net.s, 0.00012119856146618199)
  close(out.months[0].net.b, 0.020076666666666673); close(out.months[1].net.b, -0.0005353291963893783)
  assert.deepEqual(extend(out, l, data(), '2027-03-05'), out)
  assert.deepEqual(extend(out, l, {}, '2027-03-05'), out)
})
test('今天还没过月末、冻结缺月、数据缺项时停在缺项处，不跳月', () => {
  assert.equal(extend(null, ledger(), data(), '2027-02-28').months.length, 1)
  const gap = ledger({ returns: [ledger().returns[1]] })
  assert.equal(extend(null, gap, data(), '2027-03-05').months.length, 0)
  const noIr = extend(null, ledger(), data({ ir: ser({ '2026-12-01': 2.4 }) }), '2027-03-05')
  assert.equal(noIr.months.length, 1)
})
test('未来月份、错配账本、坏权重、被改写的历史都报错', () => {
  assert.equal(extend(null, ledger(), data(), '2027-01-30').months.length, 0)
  assert.throws(() => extend(null, ledger({ ledger: 'L-106' }), data(), '2027-03-05'))
  const badW = ledger(); badW.returns[0].weights = { ...W, a: 0.4, cash: 0.065 }
  assert.throws(() => extend(null, badW, data(), '2027-03-05'), /权重/)
  assert.throws(() => checkWeights({ ...W, cash: 0.1 }, 't'))
  const done = extend(null, ledger(), data(), '2027-03-05')
  const tampered = structuredClone(done); tampered.months[0].net.s += 1e-6
  assert.throws(() => extend(tampered, ledger(), data(), '2027-03-05'), /重算不符/)
  const revised = data({ sp: ser({ '2026-12-31': 100, '2027-01-29': 101.5, '2027-02-26': 102, '2027-03-02': 103 }) })
  const one = extend(null, ledger({ returns: [ledger().returns[0]] }), data(), '2027-03-05')
  assert.throws(() => extend(one, ledger(), revised, '2027-03-05'), /修订/)
  assert.throws(() => extend({ ...one, months: [{ ...one.months[0], t: '2027-02' }] }, ledger(), data(), '2027-03-05'), /错序/)
})
test('解析：FRED 缺值丢弃、表头不符报错；Yahoo 用不复权收盘与分红，品种串码报错', () => {
  const f = parseFred('observation_date,DEXCHUS\n2027-01-04,7.0\n2027-01-05,.\n', 'DEXCHUS')
  assert.deepEqual([...f], [['2027-01-04', 7]])
  assert.throws(() => parseFred('observation_date,DEXHKUS\n', 'DEXCHUS'))
  const ts = d => Date.parse(`${d}T01:30:00Z`) / 1000
  const body = sym => ({ chart: { result: [{
    meta: { symbol: sym, exchangeTimezoneName: 'Asia/Hong_Kong' }, timestamp: [ts('2027-01-04'), ts('2027-01-05')],
    indicators: { quote: [{ close: [25, null] }], adjclose: [{ adjclose: [1, 2] }] },
    events: { dividends: { a: { amount: 0.3, date: ts('2027-01-05') } } },
  }] } })
  const y = parseYahoo(body('2800.HK'), '2800.HK')
  assert.deepEqual([...y.close], [['2027-01-04', 25]]); assert.deepEqual([...y.div], [['2027-01-05', 0.3]])
  assert.throws(() => parseYahoo(body('^HSI'), '2800.HK'))
})

// ---- 2026-09 至 11 真实月末样本（联网取自 Yahoo/FRED/中证，抽取月末点；手算由独立 python 重算）----
const real = (over = {}) => ({
  sp: ser({ '2026-08-31': 17219.939453125, '2026-09-30': 17160.41015625, '2026-10-30': 17011.140625, '2026-11-30': 16500.529296875, '2026-12-01': 16635.779296875 }),
  usd: ser({ '2026-08-31': 6.7197, '2026-09-30': 6.7045, '2026-10-30': 6.6538, '2026-11-30': 6.6522, '2026-12-01': 6.6633 }),
  hkd: ser({ '2026-08-31': 7.8387, '2026-09-30': 7.8467, '2026-10-30': 7.8449, '2026-11-30': 7.8313, '2026-12-01': 7.83 }),
  h300: ser({ '2026-08-31': 6935.2, '2026-09-30': 6547.69, '2026-10-30': 6001.14, '2026-11-30': 6198.22, '2026-12-01': 6149.94 }),
  hsi: ser({ '2026-08-31': 25566.990234375, '2026-09-30': 24613.26953125, '2026-10-30': 23294.419921875, '2026-11-30': 22902.4296875, '2026-12-01': 22800.890625 }),
  px2800: ser({ '2026-08-31': 26.079999923706055, '2026-09-30': 25.260000228881836, '2026-10-30': 23.420000076293945, '2026-11-30': 23, '2026-12-01': 22.96 }),
  div2800: ser({ '2026-10-30': 0.57 }),
  ir: ser({ '2026-08-01': 1.49, '2026-09-01': 1.51, '2026-10-01': 1.5 }), // 2026-11-01 尚未发布
  ...over,
})
const realLedger = (rows) => ({ ledger: 'L-117', since: '2026-08', returns: rows ?? ['2026-09', '2026-10', '2026-11'].map((month, i) => ({ month, signalMonth: ['2026-08', '2026-09', '2026-10'][i], signalStatus: 'frozen', weights: W })) })
test('真实样本 09–11 月：资产收益与手算一致；港股分红按除息日计入当月（除息日不复权收盘已下跌）', () => {
  const r = [1, 2, 3].map(i => assetReturns(monthInputs(real(), ['2026-09', '2026-10', '2026-11'][i - 1])))
  close(r[0].us, -0.006544517364541072); close(r[0].a, -0.05604248856077212); close(r[0].h, -0.04095972652780394)
  close(r[1].us, -0.0170281225550458); close(r[1].a, -0.08363885304079234); close(r[1].h, -0.03862442664942406); close(r[1].cash, 0.0012583333333333333)
  close(r[2].us, -0.031082869465248276); close(r[2].a, 0.03267376031887268); close(r[2].h, -0.01585707569975231)
  assert.equal(monthInputs(real(), '2026-10').div, 0.57)
  assert.equal(monthInputs(real(), '2026-09').div, 0); assert.equal(monthInputs(real(), '2026-11').div, 0)
  // 分红方向：去掉分红则 10 月港股收益更低，差额 = 0.57/25.26 × 汇率比
  const noDiv = assetReturns(monthInputs(real({ div2800: ser({}) }), '2026-10')).h
  assert.ok(noDiv < r[1].h); close(r[1].h - noDiv, (0.57 / 25.260000228881836) * ((6.6538 / 7.8449) / (6.7045 / 7.8467)), 1e-12)
})
test('现金利率滞后：上月 1 日值未发布则该月不补（12 月需 11 月值）', () => {
  assert.equal(monthInputs(real(), '2026-12'), null)
  const out = extend(null, realLedger([...realLedger().returns, { month: '2026-12', signalMonth: '2026-11', signalStatus: 'frozen', weights: W }]), real({ sp: ser({ ...Object.fromEntries(real().sp), '2026-12-31': 1, '2027-01-04': 1 }) }), '2027-01-10')
  assert.equal(out.months.length, 3)
})
test('旧月权重与原账本绑定：权重、信号月、状态被换或账本缺该月，一律拒绝', () => {
  const out = extend(null, realLedger(), real(), '2026-12-18')
  assert.equal(out.months.length, 3)
  assert.deepEqual(extend(out, realLedger(), real(), '2026-12-18'), out)
  const other = realLedger(); other.returns[1].weights = { ...W, a: 0.2, cash: 0.265 }
  assert.throws(() => extend(out, other, real(), '2026-12-18'), /账本错配/)
  const sig = realLedger(); sig.returns[0].signalMonth = '2026-07'
  assert.throws(() => extend(out, sig, real(), '2026-12-18'), /账本错配/)
  const st = realLedger(); st.returns[2].signalStatus = 'carried'
  assert.throws(() => extend(out, st, real(), '2026-12-18'), /账本错配/)
  assert.throws(() => extend(out, realLedger(realLedger().returns.slice(0, 2)), real(), '2026-12-18'), /找不到/)
  // 同步改了权重与净收益（引擎自洽）也要被账本挡住；改了原始点位使资产收益对不上也要被挡住
  const forged = structuredClone(out); forged.months[1].in.sp[1] += 50
  assert.throws(() => extend(forged, realLedger(), real(), '2026-12-18'), /重算不符|修订/)
  const forgedR = structuredClone(out); forgedR.months[2].r.us += 0.01
  assert.throws(() => extend(forgedR, realLedger(), real(), '2026-12-18'), /重算不符/)
})
test('未来月：今天为 11 月末当日或之前，不补 11 月；缺失点位停住', () => {
  assert.equal(extend(null, realLedger(), real(), '2026-11-30').months.length, 2)
  const noH = real(); noH.h300.delete('2026-11-30'); noH.h300.delete('2026-12-01')
  assert.equal(extend(null, realLedger(), noH, '2026-12-18').months.length, 2)
})

test('跨月后仍不能把月初孤立点当作月末收盘', () => {
  assert.equal(monthEndValue(ser({'2027-01-06':100,'2027-02-01':101}), '2027-01'), null)
})
