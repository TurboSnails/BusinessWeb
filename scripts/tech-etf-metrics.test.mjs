// 科技 ETF 对比页的纯计算（scripts/lib/tech-etf-metrics.mjs）。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  annualize, bigNamesMatrix, crisisTable, fullDrawdown, holdingsSummary, makeSeries, maxDrawdown, monthEnds, normTicker,
  normalizeHoldings, overlap, rollingVs, shiftMonths, startSensitivity, weeklyPanel, windowStats, windowTable,
} from './lib/tech-etf-metrics.mjs'

/** 从 start 起每个工作日一个点，价格由 f(i) 给出 */
function bdays(start, n, f) {
  const rows = []
  let t = Date.parse(`${start}T00:00:00Z`)
  while (rows.length < n) {
    const d = new Date(t)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) rows.push([d.toISOString().slice(0, 10), f(rows.length)])
    t += 86_400_000
  }
  return rows
}

test('shiftMonths 月末对齐', () => {
  assert.equal(shiftMonths('2026-03-31', -1), '2026-02-28')
  assert.equal(shiftMonths('2024-03-31', -1), '2024-02-29')
  assert.equal(shiftMonths('2026-11-30', -60), '2021-11-30')
  assert.equal(shiftMonths('2026-01-15', -13), '2024-12-15')
})

test('起点取当天或之前最后一个收盘，年化按自然日', () => {
  const s = makeSeries([['2020-01-02', 100], ['2020-12-31', 110], ['2021-12-31', 121]])
  const w = windowStats(s, '2021-01-01', '2021-12-31')
  assert.equal(w.from, '2020-12-31')
  assert.equal(w.ret, 0.1)
  assert.equal(w.ann, round4(annualize(0.1, 365)))
  // 基金首日晚于起点 → null（不足这个窗口）
  assert.equal(windowStats(s, '2019-12-31', '2021-12-31'), null)
  // 不足一年不年化
  const mid = makeSeries([['2021-01-04', 100], ['2021-06-30', 105], ['2021-12-31', 110]])
  assert.equal(windowStats(mid, '2021-06-30', '2021-12-31').ann, null)
})

function round4(x) { return Math.round(x * 1e4) / 1e4 }

test('最大回撤与回到前高', () => {
  const s = makeSeries([['2020-01-01', 100], ['2020-01-02', 120], ['2020-01-03', 60], ['2020-01-06', 90], ['2020-01-07', 125], ['2020-01-08', 110]])
  assert.deepEqual(maxDrawdown(s, 0, 5), { dd: -0.5, peak: '2020-01-02', trough: '2020-01-03' })
  const full = fullDrawdown(s)
  assert.equal(full.recovered, '2020-01-07')
  assert.equal(full.underwaterDays, 5)
  const never = fullDrawdown(makeSeries([['2020-01-01', 100], ['2020-01-02', 50], ['2020-01-03', 60]]))
  assert.equal(never.recovered, null)
})

test('窗口表：超额 = 同区间基金年化 − QQQ 年化；夏普扣无风险利率', () => {
  const fund = makeSeries(bdays('2015-01-01', 2600, i => 100 * 1.0004 ** i))
  const bench = makeSeries(bdays('2015-01-01', 2600, i => 100 * 1.0003 ** i))
  const asOf = fund.last
  const t = windowTable(fund, bench, asOf, () => 0)
  assert.ok(t['5y'].excess > 0)
  assert.equal(t['5y'].excess, round4(t['5y'].ann - t['5y'].benchAnn))
  assert.equal(t['15y'], null) // 历史不够 15 年
  assert.equal(t.max.from, fund.first)
  // 日收益恒定 → 波动 0，夏普不算（vol 为 0 时 null）
  assert.equal(t['5y'].vol, 0)
  assert.equal(t['5y'].sharpe, null)
})

test('历次大跌：基金晚于窗口起点成立记 partial；窗口前已结束记 null', () => {
  const s = makeSeries(bdays('2020-03-02', 400, i => (i < 10 ? 100 - i * 3 : 70 + i)))
  const c = crisisTable(s)
  assert.equal(c.dotcom, null)
  assert.equal(c.covid.partial, true)
  assert.ok(c.covid.maxDD < -0.2)
})

test('月末取点与滚动胜率', () => {
  const bench = makeSeries(bdays('2010-01-01', 3000, i => 100 * 1.0003 ** i))
  const fund = makeSeries(bdays('2010-01-01', 3000, i => 100 * 1.0003 ** i * (i % 500 < 250 ? 1.02 : 1)))
  const ends = monthEnds(bench)
  assert.ok(ends.every(i => bench.dates[i + 1] === undefined || bench.dates[i + 1].slice(0, 7) !== bench.dates[i].slice(0, 7)))
  const r = rollingVs(fund, bench, 3)
  assert.ok(r.n > 50)
  assert.ok(r.winRate > 0 && r.winRate < 1)
  assert.equal(r.firstStart, bench.dates[ends[0]])
  // 基金晚成立：窗口从基金首个可用月末开始
  const late = makeSeries(bdays('2014-06-02', 1800, i => 100 + i))
  assert.ok(rollingVs(late, bench, 3).firstStart >= '2014-06-02')
})

test('起点敏感度：基金或基准晚于起点 → null', () => {
  const bench = makeSeries(bdays('1999-03-10', 7000, i => 100 + i))
  const fund = makeSeries(bdays('2004-01-30', 5600, i => 100 + i))
  const out = startSensitivity(fund, bench, fund.last)
  assert.equal(out[0], null) // 1999-03-10
  assert.ok(out.at(-1).excess !== undefined)
})

test('周线面板：每周最后一个交易日 + 截至日，基金从首个有值的周开始', () => {
  const bench = makeSeries(bdays('2026-01-05', 20, i => 100 + i))
  const fund = makeSeries(bdays('2026-01-14', 13, i => 50 + i))
  const p = weeklyPanel({ QQQ: bench, X: fund }, bench, bench.last)
  assert.deepEqual(p.dates, ['2026-01-09', '2026-01-16', '2026-01-23', '2026-01-30'])
  assert.equal(p.funds.QQQ.start, 0)
  assert.equal(p.funds.X.start, 1)
  assert.equal(p.funds.X.v.length, 3)
})

test('持仓：代码归一、合并、去现金，重合度取小值求和', () => {
  assert.equal(normTicker('nvda uw'), 'NVDA')
  assert.equal(normTicker('BRK.B'), 'BRK-B')
  assert.equal(normTicker('BRK/B'), 'BRK-B')
  const a = normalizeHoldings([{ ticker: 'AAPL', name: 'Apple', weight: 0.2 }, { ticker: 'MSFT', weight: 0.1 }, { ticker: 'CASH', weight: 0.05 }, { ticker: 'GOOGL', weight: 0.03 }, { ticker: 'GOOGL', weight: 0.02 }])
  assert.deepEqual(a.map(h => h.ticker), ['AAPL', 'MSFT', 'GOOGL'])
  assert.equal(a[2].weight, 0.05)
  const b = normalizeHoldings([{ ticker: 'AAPL', weight: 0.1 }, { ticker: 'GOOGL', weight: 0.08 }, { ticker: 'AMZN', weight: 0.07 }])
  assert.equal(overlap(a, b), 0.15)
  assert.equal(overlap(a, b), overlap(b, a))
  const sum = holdingsSummary(a, 2)
  assert.equal(sum.count, 3)
  assert.equal(sum.top.length, 2)
  assert.equal(sum.top10, 0.35)
  const m = bigNamesMatrix({ A: a, B: b }, 3)
  assert.deepEqual(m.tickers, ['AAPL', 'MSFT', 'GOOGL'])
  assert.deepEqual(m.weights.B, [0.1, 0, 0.08])
})
