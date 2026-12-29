import assert from 'node:assert/strict'
import test from 'node:test'
import {
  availableOn, buildPayload, gordonYield, history, impliedErp, score, valueStock, vpAt,
} from './dividend-lowvol/model.mjs'

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`)
const date = '2026-11-06'
const stock = (board = '家电') => {
  const years = Array.from({ length: 8 }, (_, i) => 2018 + i)
  const fin = years.map(y => ({
    period: y + '-12-31', notice: (y + 1) + '-03-31',
    shares: 100, bps: 10, profit: 100, epsBasic: 0.9, roe: 14,
  }))
  fin.splice(-1, 0, { period: '2025-09-30', notice: '2025-10-30', profit: 60, shares: 100, bps: 10 })
  fin.push({ period: '2026-09-30', notice: '2026-10-30', profit: 80, shares: 100, bps: 10 })
  return {
    code: 'A', name: '甲', board, fin,
    div: years.map(y => ({ period: y + '-12-31', planNotice: (y + 1) + '-04-01', exDate: (y + 1) + '-06-30', per10: 4, shares: 100 })),
    cash: years.map(y => ({ period: y + '-12-31', notice: (y + 1) + '-03-31', cfo: 90, capex: 50, distPaid: 40 })),
  }
}
const calc = (s, cls) => valueStock(s, cls, date, 1000, 0.02)

test('银行用普通股利润、三年前 ROE 和最近完整贷款信息，PE 用原始利润', () => {
  const s = stock('银行')
  Object.assign(s.fin.at(-2), { grossLoans: 2000, npl: 2, coverage: 200 })
  s.fin.at(-1).cet1 = 12
  s.fin.find(f => f.period === '2022-12-31').roe = 8
  // TTM=80+100−60=120，c=0.9，s=10.8%−2×1%=8.8%，gap=2000×2%×0.25=10。
  // E=(1000−7.5)×8.8%=87.34，合理 PB=87.34×(0.4+0.5×(0.6−0.02/0.088))/0.05/1000。
  const row = valueStock(s, 'bank', '2027-01-08', 1000, 0.02)
  near(row.pe, 1000 / 120)
  near(row.sustainRoe, 0.088)
  near(row.normProfit, 87.34)
  near(row.fairPb, 87.34 * (0.4 + 0.5 * (0.6 - 0.02 / 0.088)) / 50)
  near(row.vp[1], row.fairPb)
  assert.deepEqual(row.bank, { npl: 0.02, coverage: 2, cet1: 0.12, nim: null })
  delete s.fin.at(-2).npl
  const missing = calc(s, 'bank')
  near(missing.normProfit, 88)
  assert.equal(missing.flags.length, 1)
})

test('银行三年降幅未触顶时，按报告期前三年的年报与当前 ROE 之差除以三', () => {
  const s = stock('银行Ⅱ')
  s.fin.find(f => f.period === '2023-12-31').roe = 12
  s.fin.find(f => f.period === '2024-12-31').roe = 8
  // 2026 三季报的 ROE=10.8%，年降幅=(12%−10.8%)/3=0.4%，顺延两年后为 10%。
  near(calc(s, 'bank').sustainRoe, 0.1)
})

test('银行可持续 ROE 至少保留当前的一半', () => {
  const s = stock('银行Ⅱ')
  s.fin.at(-1).profit = -10
  // TTM=−10+100−60=30，ROE=2.7%，顺延后 0.7% 低于下限 2.7%×0.5=1.35%。
  near(calc(s, 'bank').sustainRoe, 0.0135)
})

test('周期股用八年 ROE 且受近期利润上限约束，证券跳过现金检验', () => {
  const s = stock('证券')
  s.cash = []
  for (const f of s.fin) f.roe = 20
  // E=min(1000×20%, 1.3×120)=156，s=15.6%，保守 V/P=156×0.4/0.05/1000。
  const row = calc(s, 'cyclical')
  near(row.normProfit, 156)
  near(row.sustainRoe, 0.156)
  near(row.vp[0], 1.248)
  assert.deepEqual(row.flags, [])
  s.fin[0].roe = 4
  for (const f of s.fin.slice(1)) f.roe = 12
  near(calc(s, 'cyclical').normProfit, 110)
  s.fin = s.fin.slice(-6)
  assert.equal(calc(s, 'cyclical').flags.length, 1)
})

test('公用事业现金检验折减分红和留存', () => {
  const s = stock('电力')
  for (const c of s.cash) c.cfo = 60
  // E=(120+100)/2=110，k=max(0.5,10/40)=0.5，p'=0.2，g=2%。
  // V/P=110×(0.2+0.5×0.5×(0.8−0.02/0.11))/50。
  const row = calc(s, 'infra')
  near(row.payout, 0.4)
  near(row.cashCover, 0.5)
  near(row.growth, 0.02)
  near(row.vp[1], 110 * (0.2 + 0.25 * (0.8 - 0.02 / 0.11)) / 50)
})

test('一般企业盈利回落时取当期 TTM，分红逐年汇总再平均', () => {
  const s = stock()
  s.fin.at(-1).profit = 40
  s.div = [
    { period: '2025-06-30', planNotice: '2025-08-31', exDate: '2025-10-01', per10: 6, shares: 100 },
    { period: '2025-12-31', planNotice: '2026-04-01', exDate: '2026-05-01', per10: 9, shares: 100 },
  ]
  // E=min(80,90)=80，p=(0+0+1.5)/3=0.5，dy=90/1000，乐观 V/P=80×(1−0.02/0.08)/50。
  const row = calc(s, 'general')
  near(row.normProfit, 80)
  near(row.payout, 0.5)
  near(row.dy, 0.09)
  near(row.vp[2], 1.2)
  s.fin.at(-1).profit = -100
  assert.deepEqual(calc(s, 'general').vp, [0.2, 0.2, 0.2])
})

test('未来财报、现金流与分红公告不改变当周结果', () => {
  const s = stock()
  const before = calc(s, 'general')
  s.fin.push({ period: '2026-12-31', notice: '2027-03-31', profit: 1e6, bps: 20, shares: 100 })
  s.div.push({ period: '2025-12-31', planNotice: '2026-11-07', exDate: '2026-11-08', per10: 99, shares: 100 })
  s.cash.push({ period: '2026-12-31', notice: '2027-03-31', cfo: -999, capex: 0, distPaid: 1 })
  assert.deepEqual(calc(s, 'general'), before)
})

test('重述日期晚于法定截止日用截止日，当天可用', () => {
  for (const [end, deadline] of [['03-31', '2026-04-30'], ['06-30', '2026-08-31'], ['09-30', '2026-10-31'], ['12-31', '2027-04-30']]) {
    assert.equal(availableOn({ period: '2026-' + end, notice: '2028-01-01' }), deadline)
  }
  const s = stock()
  s.fin.at(-1).notice = '2028-01-01'
  near(valueStock(s, 'general', '2026-10-30', 1000, 0.02).ttm, 100)
  near(valueStock(s, 'general', '2026-10-31', 1000, 0.02).ttm, 120)
})

test('评分三个锚点、上下界与文章两个戈登例子', () => {
  near(score(1), 50)
  near(score(1 / 0.7), 80)
  near(score(0.7), 20)
  near(score(0.2), 0)
  near(score(3), 100)
  near(gordonYield(0.03, 0.05, 0.05), 0.03)
  near(gordonYield(0.02, 0.05, 0.02), 0.05)
})

test('三种隐含 ERP 代回组合均为 1，逐股截断，无解给 null', () => {
  const row = calc(stock(), 'general')
  const rows = [{ ...row, weight: 0.8 }, { ...row, mv: 1, weight: 0.2 }]
  for (const lambda of [0, 0.5, 1]) {
    const erp = impliedErp(rows, 0.02, lambda)
    near(rows.reduce((v, r) => v + r.weight * vpAt(r, 0.02, erp, lambda), 0), 1)
    assert.equal(impliedErp([{ ...row, mv: 1, weight: 1 }], 0.02, lambda), null)
  }
})

function sample() {
  const dates = ['2025-12-15', '2026-06-26', '2026-12-11', '2026-12-14', '2026-12-18', '2026-12-25']
  const member = (code, values) => ({
    ...stock(), code, mv: dates.map((day, i) => [day, values[i], 10]).filter(row => row[1]),
  })
  return {
    daily: { rows: dates.map((day, i) => [day, 1000, 10, 1000 + 10 * i]) },
    cgb: { rows: Array.from({ length: 250 }, (_, i) => [new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10), 2]) },
    classes: { boards: { 家电: 'general' }, em2016: {} },
    stocks: { A: member('A', [900, 1000, 2000]), B: member('B', [900, 1000, 1000, 1000, 1000, 1000]), C: member('C', [0, 0, 0, 0, 1000, 2000]) },
    holdings: { reports: [{ date: '2026-06-30', rows: [{ code: 'A', weight: 50 }, { code: 'B', weight: 50 }, { code: 'C', weight: 0.1 }] }] },
    official: { date: '2026-11-30', rows: [{ code: 'B', weight: 100 }] },
    basket: { date: '2026-12-25', rows: [{ code: 'B', weight: 50 }, { code: 'C', weight: 50 }] },
  }
}

test('官方 PE 用总市值和总利润对账，另保留持仓权重 PE 的偏差与分位', () => {
  const data = sample()
  data.daily.rows = data.daily.rows.slice(-3)
  data.daily.rows.at(-1)[2] = 12.5
  data.stocks.C.mv.at(-2)[1] = 2000
  // 两周市值均为 1000、2000，TTM 各 120，持仓各半。加总 PE=3000/240=12.5，
  // 穿透 PE=1/(0.5×120/1000+0.5×120/2000)=100/9。官方 PE 依次为 10、12.5。
  const { checks, current } = buildPayload(data)
  near(current.pe, 100 / 9)
  near(checks.peVsOfficial.medianAbsPct, 12.5)
  near(checks.peVsOfficial.maxAbsPct, 25)
  near(checks.peWeightedVsOfficial.medianAbsPct, 100 / 9)
  near(checks.peWeightedVsOfficial.maxAbsPct, 100 / 9)
  near(current.pct.peOfficial, 50)
  near(current.pct.pe, 0)
})

test('银行要求机构类型与银行Ⅱ同时匹配，江苏金租按多元金融走周期模型', () => {
  const data = sample()
  Object.assign(data.stocks.B, { name: '江苏金租', board: '多元金融', orgType: '银行' })
  Object.assign(data.stocks.C, { board: '银行Ⅱ', orgType: '银行' })
  Object.assign(data.classes.boards, { 多元金融: 'cyclical', 银行Ⅱ: 'bank' })
  const { constituents } = buildPayload(data)
  const lease = constituents.find(row => row.code === 'B')
  assert.equal(lease.cls, 'cyclical')
  assert.equal(lease.bank, null)
  assert.equal(constituents.find(row => row.code === 'C').cls, 'bank')
  data.stocks.C.orgType = '通用'
  assert.throws(() => buildPayload(data), /银行分类与机构类型/)
})

test('细分行业优先于板块，未登记行业报错', () => {
  const data = sample()
  Object.assign(data.stocks.B, { board: '航运港口', em2016: '交通运输-航运港口-港口' })
  assert.throws(() => buildPayload(data), /行业未分类/)
  data.classes.boards.航运港口 = 'cyclical'
  data.classes.em2016[data.stocks.B.em2016] = 'infra'
  const payload = buildPayload(data)
  const port = payload.constituents.find(row => row.code === 'B')
  assert.equal(port.cls, 'infra')
  assert.equal(port.board, '港口')
  assert.equal(payload.sectors.find(row => row.board === '港口').cls, 'infra')
  assert.equal(data.stocks.B.board, '航运港口')
})

test('漂移不跨调样日，新区间不能用旧官方权重或上一区间的市值', () => {
  const data = sample()
  const points = history(data)
  const before = points.find(p => p.date === '2026-12-11')
  const after = points.find(p => p.date === '2026-12-18')
  assert.deepEqual(before.rows.map(r => r.code), ['A', 'B'])
  near(before.rows[0].weight, 2 / 3)
  assert.deepEqual(after.rows.map(r => r.code), ['B', 'C'])
  near(after.rows[0].weight, 2 / 3)
  const payload = buildPayload(data)
  assert.deepEqual(payload.checks.weightSource, { type: 'basket', date: '2026-12-25' })
  assert.deepEqual(payload.drift.turnover, [{ date: '2026-12-14', namesReplaced: 1, weightReplaced: 2 / 3 }])
  near(payload.drift.snapshots.at(-1).fairPe, payload.current.vp[1] * payload.current.peNormalized)
  assert.deepEqual(payload.sensitivity.vp[1], payload.current.vp)
  delete data.basket
  assert.equal(history(data).at(-1).date, '2026-12-11')
  data.official = { date: '2026-12-14', rows: [{ code: 'A', weight: 100 }] }
  assert.equal(history(data).at(-1).date, '2026-12-11')
})

test('报告持仓剔除低于 0.2% 的有行情股票，等于 0.2% 的保留', () => {
  const data = sample()
  data.stocks.C.mv.unshift(['2026-06-26', 1000, 10])
  const holdings = data.holdings.reports[0].rows
  holdings[1].weight = 0.2
  holdings[2].weight = 0.19
  const point = history(data).find(p => p.date === '2026-06-26')
  assert.deepEqual(point.rows.map(r => r.code), ['A', 'B'])
  near(point.rows[1].weight, 0.2 / 50.2)
  assert.deepEqual(point.dropped, [])
})

test('最新周明列旧文件和停牌的最后行情日，周点齐全时为空', () => {
  const data = sample()
  assert.deepEqual(buildPayload(data).checks.stale, [])
  data.stocks.B.mv.pop()
  data.stocks.C.carried = ['2026-12-25']
  data.stocks.C.carriedFrom = { '2026-12-25': '2026-12-23' }
  const { checks } = buildPayload(data)
  assert.deepEqual(checks.stale, [
    { code: 'B', name: '甲', date: '2026-12-18' },
    { code: 'C', name: '甲', date: '2026-12-23' },
  ])
  assert.deepEqual(checks.dropped, [])
  assert.equal(checks.holdingsCount, 2)
})

test('停牌价格不从旧调样区间带入，名单不符的清单不得作权重', () => {
  const data = sample()
  data.basket.rows = [{ code: 'B', weight: 97 }, { code: 'C', weight: 3 }]
  data.stocks.C.carriedFrom = { '2026-12-18': '2026-12-11', '2026-12-25': '2026-12-11' }
  assert.deepEqual(buildPayload(data).checks.dropped.map(r => r.code), ['C'])
  data.basket.matchesMembers = false
  assert.equal(buildPayload(data).asOf, '2026-12-11')
})

test('最新周列出因原始文件、市值、净资产或银行历史 ROE 缺失而剔除的股票', () => {
  const data = sample()
  data.basket.rows = [{ code: 'B', weight: 96 }, { code: 'C', weight: 1 }, { code: 'A', weight: 1 },
    { code: 'D', name: '丁', weight: 1 }, { code: 'E', weight: 1 }]
  data.stocks.C.fin.at(-1).bps = null
  data.classes.boards.银行Ⅱ = 'bank'
  data.stocks.E = { ...stock('银行Ⅱ'), code: 'E', name: '戊', orgType: '银行', mv: data.stocks.B.mv }
  data.stocks.E.fin.find(f => f.period === '2023-12-31').roe = null
  const { checks } = buildPayload(data)
  assert.equal(checks.holdingsCount, 1)
  assert.deepEqual(checks.dropped.map(r => [r.code, r.name]), [['C', '甲'], ['A', '甲'], ['D', '丁'], ['E', '戊']])
  for (const [i, pattern] of [/净资产/, /市值/, /文件/, /三年前.*ROE/].entries()) {
    assert.match(checks.dropped[i].reason, pattern)
  }
})

test('官方权重覆盖整个最新区间，保留小权重，覆盖不足 95% 的周不出数', () => {
  const data = sample()
  data.official = { date: '2026-12-25', rows: [{ code: 'B', weight: 94.9 }, { code: 'C', weight: 0.1 }, { code: 'D', weight: 5 }] }
  const points = history(data)
  assert.equal(points.at(-2).date, '2026-12-11')
  const last = points.at(-1)
  assert.equal(last.weightSource.type, 'official')
  near(last.coverage, 0.95)
  near(last.rows[1].weight, 0.1 / 95)
})

test('现金只取已披露且完整的财年，亏损年分红率按零', () => {
  const s = stock()
  s.cash.at(-3).distPaid = null
  s.cash.at(-2).cfo = 80
  s.cash.at(-1).notice = '2026-04-29'
  s.cash.at(-1).cfo = 10
  s.fin.find(row => row.period === '2024-12-31').profit = -40
  const row = valueStock(s, 'general', '2026-04-15', 1000, 0.02)
  near(row.cashCover, 0.75)
  near(row.payout, 0.8 / 3)
  s.cash.at(-2).distPaid = 0
  const missing = valueStock(s, 'general', '2026-04-15', 1000, 0.02)
  near(missing.cashCover, 1)
  assert.equal(missing.flags.length, 1)
})

test('停牌沿用区间内最近市值，利率只取截至当日的最后 250 条', () => {
  const data = sample()
  data.stocks.C.mv.pop()
  data.cgb.rows.push(['2026-12-18', 3], ['2026-12-26', 20])
  const last = history(data).at(-1)
  near(last.rows[1].weight, 0.5)
  near(last.rf, (249 * 2 + 3) / 25000)
  near(last.cgb10y, 0.03)
})

test('持仓取日历距离最近的一期，等距时选前一期', () => {
  const data = sample()
  data.holdings.reports.unshift(
    { date: '2024-06-30', rows: [{ code: 'B', weight: 100 }] },
    { date: '2023-12-31', rows: [{ code: 'A', weight: 100 }] },
  )
  data.daily.rows.unshift(['2023-12-11', 1000, 10, 1000], ['2024-03-31', 1000, 10, 1000], ['2024-04-05', 1000, 10, 1000])
  for (const s of Object.values(data.stocks)) s.mv.unshift(['2023-12-11', 900, 10])
  data.cgb.rows = data.cgb.rows.map(([d, rate]) => [d.replace('2025', '2023'), rate])
  const points = history(data)
  assert.equal(points.find(p => p.date === '2024-03-31').weightSource.date, '2023-12-31')
  assert.equal(points.find(p => p.date === '2024-04-05').weightSource.date, '2024-06-30')
})

test('52 周收益按自然日回退到最后周点，不把下一交易周算入', () => {
  const data = sample()
  for (const s of Object.values(data.stocks)) {
    s.fin.splice(-3, 0, { period: '2024-09-30', notice: '2024-10-30', profit: 60, shares: 100, bps: 10 })
  }
  const payload = buildPayload(data)
  const populated = payload.afterwards.buckets.filter(b => b.weeks)
  assert.equal(populated.length, 1)
  assert.equal(populated[0].weeks, 1)
  near(populated[0].medianTr, 1020 / 1000 - 1)
})

test('周六排程前沿用上期，周五休市用周四收盘', async () => {
  const { checkWorkflowOutputs } = await import('./lib/workflow-outputs.mjs')
  const run = now => checkWorkflowOutputs('dividend-lowvol', {
    now: new Date(now + '+08:00'), read: () => ({ asOf: '2026-06-12' }),
  })
  assert.equal(run('2026-06-20T09:29').failed, false)
  assert.equal(run('2026-06-20T09:30').expected, '2026-06-18')
  assert.equal(run('2026-06-20T09:30').failed, true)
  assert.equal(run('2026-06-25T10:30').expected, '2026-06-18')
})
