import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPanel, buildReading, cycleLeaders, dailyMood, ignitions, leadersAt, limitRate, moodScores, newThemes, pctRank, stirring } from './short-term-theme-lib.mjs'

const date = (i) => `d${String(i).padStart(3, '0')}`
const meta = new Map([
['600001', { name: '甲', industry: '行业A' }], ['600002', { name: '乙', industry: '行业A' }], ['600003', { name: '丙', industry: '行业A' }],
['600004', { name: 'ST丁', industry: '行业A' }],
])
/** 每只股票给一个逐日涨幅序列；null = 停牌（缺行） */
function makeDays(series, n) {
const close = {}
return Array.from({ length: n }, (_, i) => {
  const rows = new Map()
  for (const [code, f] of Object.entries(series)) {
    const ret = f(i)
    if (ret === null) continue
    const prev = close[code] ?? 10
    const c = i === 0 ? 10 : Math.round((prev * (1 + ret) + 1e-9) * 100) / 100
    close[code] = c
    rows.set(code, { o: prev, h: Math.max(prev, c), l: Math.min(prev, c), c })
  }
  return { date: date(i), source: 'sina', rows }
})
}
const up = (from, to) => (i) => (i >= from && i <= to ? 0.1 : 0)

test('涨跌幅限制按板块与 ST', () => {
  assert.deepEqual([limitRate('600001', '甲'), limitRate('300001', '甲'), limitRate('688001', '甲'), limitRate('920001', '甲'), limitRate('600001', '*ST甲')], [10, 20, 20, 30, 5])
})

test('分位与 pandas rank(pct=True) 一致，天数不够给 null', () => {
  assert.deepEqual(pctRank([1, 2, 2], 2, 250, 3), { rank: 2.5 / 3, n: 3 })
  assert.deepEqual(pctRank([1, 2], 1, 250, 3), { rank: null, n: 2 })
})

test('昨涨停股无有效样本时仅评分沿用，不能把上一次读数当成今天的涨幅', () => {
  const days = makeDays({ 600001: up(1, 1), 600002: () => 0 }, 5)
  const read = n => buildReading(days.slice(0, n), meta).mood
  assert.equal(read(2).prevLimitUpSourceDate, null)
  const observed = read(3)
  assert.equal(observed.prevLimitUpToday, 0)
  assert.equal(observed.prevLimitUpCount, 1)
  assert.equal(observed.prevLimitUpSourceDate, date(2))
  const carried = read(5)
  assert.equal(carried.prevLimitUpToday, null)
  assert.equal(carried.prevLimitUpCount, 0)
  assert.equal(carried.prevLimitUpSourceDate, date(2))
  assert.equal(dailyMood(buildPanel(days, meta)).at(-1).prem, 0)
})

test('昨涨停股今天停牌时不算样本，恢复观测后更新样本日期', () => {
  const days = makeDays({ 600001: i => i === 2 ? null : up(1, 1)(i), 600002: up(2, 2) }, 4)
  const rows = dailyMood(buildPanel(days, meta))
  assert.equal(rows[2].premCount, 0)
  assert.equal(rows[2].premDate, null)
  assert.equal(rows[3].premCount, 1)
  assert.equal(rows[3].premDate, date(3))
})

test('停牌不打断连板，复牌当天没涨停才算断板', () => {
  const f = (i) => (i >= 1 && i <= 5 ? 0.1 : i === 6 ? null : 0)
  const panel = buildPanel(makeDays({ 600001: f, 600002: () => 0 }, 9), meta)
  assert.deepEqual(cycleLeaders(panel, dailyMood(panel)), [{ code: '600001', peak: 5, peakIndex: 5, broke: 7, end: 7 }])
})

test('一轮只留一个总龙头，最高板回到 3 以下才确认；不到 5 板和一字板不算', () => {
  const panel = buildPanel(makeDays({ 600001: up(1, 6), 600002: up(2, 6), 600003: up(9, 14) }, 17), meta)
  const list = cycleLeaders(panel, dailyMood(panel))
  assert.deepEqual(list.map((b) => [b.code, b.peak, b.end]), [['600001', 6, 7], ['600003', 6, 15]])
  const leaders = leadersAt(panel, list, 16, meta)
  assert.deepEqual(leaders.map((l) => [l.code, l.peak, l.daysSince]), [['600003', 6, 2], ['600001', 6, 10]])
  assert.equal(leaders[0].fromPeak, 0)
  const four = buildPanel(makeDays({ 600001: up(1, 4) }, 8), meta)
  assert.deepEqual(cycleLeaders(four, dailyMood(four)), [])
  const oneWord = makeDays({ 600001: up(1, 6) }, 9)
  for (const d of oneWord) for (const r of d.rows.values()) r.o = r.h = r.l = r.c
  const p = buildPanel(oneWord, meta)
  assert.deepEqual(cycleLeaders(p, dailyMood(p)), [])
})

test('冰点还要当天最高板 ≤ 3、近 20 天出现过 5 板以上', () => {
  const day = (height, k) => ({ date: date(k), n: 100, lu: 5, ld: 1, prem: 0.01, height })
  const run = (peak) => {
    const list = Array.from({ length: 100 }, (_, k) => day(k > 90 && k < 95 ? peak : 4, k))
    list.push({ ...day(2, 100), lu: 0, ld: 9, prem: -0.05 })
    return moodScores(list).at(-1)
  }
  assert.deepEqual([run(6).low, run(6).ice, run(6).nearIce], [true, true, true])
  assert.deepEqual([run(4).low, run(4).ice], [true, false])
})

test('ST 不进统计', () => {
  const panel = buildPanel(makeDays({ 600004: () => 0.05 }, 3), meta)
  assert.deepEqual([dailyMood(panel)[2].n, dailyMood(panel)[2].lu], [0, 0])
})

test('历史不够时综合分与冰点都是 null', () => {
  const mood = moodScores(dailyMood(buildPanel(makeDays({ 600001: () => 0 }, 40), meta)))
  const { score, ice, scoreRank, iceFirst, itemDays } = mood.at(-1)
  assert.deepEqual({ score, ice, scoreRank, iceFirst, itemDays }, { score: null, ice: null, scoreRank: null, iceFirst: false, itemDays: 39 })
})

const quietMarket = Object.fromEntries(Array.from({ length: 20 }, (_, k) => [`6002${String(k).padStart(2, '0')}`, () => 0]))

test('同一行业 3 只涨停、占比到全市场 3 倍才算启动，此前 60 天没启动过才算新启动', () => {
  const at = (...days) => (i) => (days.includes(i) ? 0.1 : 0)
  const make = (days, others = quietMarket) => {
    const panel = buildPanel(makeDays({ 600001: at(...days), 600002: at(...days), 600003: at(...days), ...others }, 80), meta)
    return newThemes(panel, ignitions(panel, meta), meta, 79)
  }
  assert.deepEqual(make([75]).map((t) => [t.industry, t.date, t.count, t.gap, t.daysSince]), [['行业A', date(75), 3, null, 4]])
  assert.deepEqual(make([20, 75]), [])
  assert.deepEqual(make([5, 75]).map((t) => t.gap), [70])
  assert.deepEqual(make([75], {}), []) // 全市场都在涨停，行业不突出
})

test('异动：近 2 天大涨股占比比前 3 天多 10 个百分点、至少 3 只、20 天涨幅小、61 天没热过', () => {
  const many = new Map(Array.from({ length: 10 }, (_, k) => [`6001${String(k).padStart(2, '0')}`, { name: `股${k}`, industry: '行业B' }]))
  const run = (f) => stirring(buildPanel(makeDays(Object.fromEntries([...many.keys()].map((c, k) => [c, (i) => f(k, i)])), 70), many), many, 69)
  assert.deepEqual(run((k, i) => (k < 3 && i === 69 ? 0.06 : 0)), [{ industry: '行业B', members: 10, share: 15, baseShare: 0, ret20: 1.8 }])
  assert.deepEqual(run((k, i) => (k < 2 && i >= 68 ? 0.06 : 0)), []) // 只有两只股票
  assert.deepEqual(run((k, i) => (k < 3 && i === 69 ? 0.06 : k > 5 && i === 30 ? 0.1 : 0)), []) // 61 天内热过
})
