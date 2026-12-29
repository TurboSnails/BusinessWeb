// 参数和口径见 docs/requirements/2026-12-29-dividend-lowvol-lookthrough.md
const ERP = 0.05
const LAMBDA = [0, 0.5, 1]
const RF_DAYS = 250
const DAY = 86400000
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const sum = (rows, get) => rows.reduce((total, row) => total + get(row), 0)
const mean = (rows, get) => sum(rows, get) / rows.length
const weighted = (rows, get) => sum(rows, row => row.weight * get(row))
const year = date => Number(date.slice(0, 4))
const prior = date => (year(date) - 1) + date.slice(4)
const amount = row => row.per10 / 10 * row.shares
const book = row => row?.bps * row?.shares
const ratio = x => Number.isFinite(x) ? x / 100 : null
const inverse = x => x === 0 ? null : 1 / x

export function availableOn({ period, notice }) {
  const y = year(period)
  const deadline = {
    '03-31': y + '-04-30', '06-30': y + '-08-31', '09-30': y + '-10-31', '12-31': (y + 1) + '-04-30',
  }[period.slice(5)]
  return notice && notice < deadline ? notice : deadline
}

export const score = vp => clamp(50 + 30 * Math.log(vp) / Math.log(1 / 0.7), 0, 100)
export const gordonYield = (rf, erp, growth) => rf + erp - growth

function cashCover(stock, cls, annual, date, flags) {
  if (cls === 'bank' || /证券|保险|多元金融/.test(stock.board)) return 1
  const cash = stock.cash.filter(row => annual.some(f => f.period === row.period) &&
    availableOn(row) <= date && [row.cfo, row.capex, row.distPaid].every(Number.isFinite))
  const paid = sum(cash, row => row.distPaid)
  if (paid <= 0) {
    flags.push('现金检验缺数据或分母非正')
    return 1
  }
  return clamp(sum(cash, row => row.cfo - row.capex) / paid, 0.5, 1)
}

function bankEarnings(fin, fy, last, prev, ttm, flags) {
  const old = fin.find(row => row.period === (year(last.period) - 3) + '-12-31')
  if (!Number.isFinite(old?.roe)) return { reason: '缺三年前年报 ROE' }
  if (!(book(prev) > 0)) return { reason: '上年同期净资产缺失或非正' }
  if (!Number.isFinite(fy.epsBasic) || !(fy.shares > 0) || !fy.profit) return { reason: '年报数据不足，无法计算普通股系数' }
  const common = Math.min(1, fy.epsBasic * fy.shares / fy.profit)
  const roe = ttm * common / ((book(last) + book(prev)) / 2)
  const decline = clamp((old.roe / 100 - roe) / 3, 0, 0.01)
  const sustainRoe = Math.max(roe - 2 * decline, 0.5 * roe)
  const loans = fin.findLast(row => [row.grossLoans, row.npl, row.coverage].every(Number.isFinite))
  if (!loans) flags.push('缺贷款数据，拨备缺口按零')
  const gap = loans ? loans.grossLoans * loans.npl / 100 * Math.max(0, 2.25 - loans.coverage / 100) : 0
  return {
    sustainRoe, normProfit: (book(last) - 0.75 * gap) * sustainRoe,
    bank: {
      npl: ratio(loans?.npl), coverage: ratio(loans?.coverage),
      cet1: ratio(last.cet1), nim: ratio(last.nim),
    },
  }
}

function earnings(cls, fin, years, annual, flags) {
  const last = fin.at(-1)
  if (!last) return { reason: '无可用财报' }
  if (!(book(last) > 0)) return { reason: '最新净资产缺失或非正' }
  if (!annual.length || !annual.every(row => Number.isFinite(row.profit))) return { reason: '缺年报归母利润' }
  const prev = fin.find(row => row.period === prior(last.period))
  let ttm = last.profit
  if (!Number.isFinite(ttm)) return { reason: '缺最新一期归母利润' }
  if (!last.period.endsWith('-12-31')) {
    const fy = fin.find(row => row.period === (year(last.period) - 1) + '-12-31')
    if (!Number.isFinite(fy?.profit) || !Number.isFinite(prev?.profit)) return { reason: '缺上年年报或同期利润，无法计算 TTM' }
    ttm += fy.profit - prev.profit
  }
  if (cls === 'bank') {
    return { ttm, ...bankEarnings(fin, annual.at(-1), last, prev, ttm, flags) }
  }
  const avgProfit = mean(annual, row => row.profit)
  let normProfit = Math.min(ttm, (ttm + avgProfit) / 2)
  if (cls === 'cyclical') {
    const cycle = years.slice(-8).filter(row => Number.isFinite(row.roe))
    if (!cycle.length) return { reason: '缺周期股年报 ROE' }
    if (cycle.length < 5) flags.push('周期股有效年报不足五期')
    normProfit = Math.min(book(last) * mean(cycle, row => row.roe / 100), 1.3 * Math.max(ttm, avgProfit))
  }
  return { ttm, normProfit, sustainRoe: normProfit / book(last), bank: null }
}

function value(row, rf, erp, lambda) {
  if (row.normProfit <= 0) return 0
  const paid = row.payout * row.cashCover
  const excess = Math.max(0, 1 - row.growth / row.sustainRoe - paid)
  return row.normProfit * (paid + lambda * row.cashCover * excess) / gordonYield(rf, erp, row.growth)
}

export function vpAt(row, rf, erp, lambda) {
  return clamp(value(row, rf, erp, lambda) / row.mv, 0.2, 3)
}

export function valueStock(stock, cls, date, mv, rf) {
  const result = evaluateStock(stock, cls, date, mv, rf)
  return result.reason ? null : result
}

function evaluateStock(stock, cls, date, mv, rf) {
  if (!(mv > 0)) return { reason: '缺计算日市值' }
  const flags = []
  const fin = stock.fin.filter(row => availableOn(row) <= date)
  const years = fin.filter(row => row.period.endsWith('-12-31'))
  const annual = years.slice(-3)
  const result = earnings(cls, fin, years, annual, flags)
  if (result.reason) return result
  const div = stock.div.filter(row => row.planNotice && row.planNotice <= date)
  const payout = clamp(mean(annual, fy => {
    if (fy.profit <= 0) return 0
    return sum(div.filter(row => year(row.period) === year(fy.period)), amount) / fy.profit
  }), 0, 1)
  const k = cashCover(stock, cls, annual, date, flags)
  const growth = clamp(result.sustainRoe * (1 - payout * k), 0, rf)
  const dy = sum(div.filter(row => row.exDate > prior(date) && row.exDate <= date), amount) / mv
  const equity = book(fin.at(-1))
  const row = {
    code: stock.code, name: stock.name, board: stock.board, cls, mv,
    pe: inverse(result.ttm / mv), pb: mv / equity, dy, ...result,
    payout, cashCover: k, growth, flags,
  }
  row.vp = LAMBDA.map(lambda => vpAt(row, rf, ERP, lambda))
  row.fairPb = cls === 'bank' ? value(row, rf, ERP, 0.5) / equity : null
  return row
}

const portfolioVp = (rows, rf, erp, lambda) => weighted(rows, row => vpAt(row, rf, erp, lambda))

export function impliedErp(rows, rf, lambda) {
  let lo = 0.001, hi = 0.3
  const vp = erp => portfolioVp(rows, rf, erp, lambda)
  if (vp(lo) < 1 || vp(hi) > 1) return null
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    if (vp(mid) > 1) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

// 以指数交易日确定调样生效日、周点和漂移锚点，避免节假日错位。
function intervals(daily) {
  const periods = []
  let lastYear = 0
  for (const row of daily) {
    const date = row[0]
    const y = year(date)
    const dec8 = Date.UTC(y, 11, 8)
    const friday = dec8 + ((5 - new Date(dec8).getUTCDay() + 7) % 7) * DAY
    if (y !== lastYear && Date.parse(date) > friday) {
      periods.push({ start: date, weeks: new Map() })
      lastYear = y
    }
    const week = Math.floor((Date.parse(date) / DAY + 3) / 7)
    periods.at(-1)?.weeks.set(week, row)
  }
  return periods
}

function sourcesFor(data, start, end) {
  const inRange = source => source?.date >= start && (!end || source.date < end) && source.rows.length
  if (!end && inRange(data.official)) return [{ ...data.official, type: 'official' }]
  const reports = data.holdings.reports.filter(inRange).map(report => ({
    date: report.date, type: 'report', rows: report.rows.filter(row => row.weight >= 0.2),
  })).sort((a, b) => a.date.localeCompare(b.date))
  if (reports.length || end || !inRange(data.basket) || data.basket.matchesMembers === false) return reports
  return [{ ...data.basket, type: 'basket' }]
}

function nearest(sources, date) {
  const distance = source => Math.abs(Date.parse(source.date) - Date.parse(date))
  return sources.reduce((a, b) => distance(a) <= distance(b) ? a : b)
}

function marketCap(stock, date, start) {
  const quote = stock?.mv.findLast(([day, mv]) => day >= start && day <= date && mv > 0)
  if (!quote) return null
  const [day, mv] = quote
  let observed = stock.carriedFrom?.[day] ?? day
  if (!stock.carriedFrom && stock.carried?.includes(day)) {
    observed = stock.mv.findLast(([d, v]) => d < day && v > 0 && !stock.carried.includes(d))?.[0]
  }
  return observed >= start ? { date: observed, mv } : null
}

export function classify(stock, classes) {
  const specific = classes.em2016[stock.em2016]
  const cls = specific ?? classes.boards[stock.board]
  if (!['bank', 'cyclical', 'infra', 'general'].includes(cls)) {
    throw new Error(`${stock.code} ${stock.name} 行业未分类，board=${stock.board}，em2016=${stock.em2016}`)
  }
  if ((cls === 'bank') !== (stock.orgType === '银行' && stock.board === '银行Ⅱ')) {
    throw new Error(`${stock.code} 银行分类与机构类型、板块不符：${stock.orgType} / ${stock.board}`)
  }
  const board = specific ? stock.em2016.split('-').at(-1) : stock.board
  return { ...stock, board, cls }
}

function portfolio(stocks, source, date, start, anchor, rf) {
  const rows = [], stale = [], dropped = []
  let total = 0
  for (const { code, weight, name } of source.rows) {
    if (!weight) continue
    const stock = stocks[code]
    const quote = marketCap(stock, date, start)
    const base = marketCap(stock, anchor, start)?.mv
    // 缺市值的成分仍以原始权重计入覆盖率分母。
    const drifted = quote && base ? weight * quote.mv / base : weight
    total += drifted
    if (!stock || !quote || !base) {
      const reason = !stock ? '缺个股文件' : !quote ? '调样区间内缺计算日市值' : '调样区间内缺锚点市值'
      dropped.push({ code, name: stock?.name ?? name ?? code, reason })
      continue
    }
    const row = evaluateStock(stock, stock.cls, date, quote.mv, rf)
    if (row.reason) {
      dropped.push({ code, name: stock.name, reason: row.reason })
      continue
    }
    if (quote.date < date) stale.push({ code, name: stock.name, date: quote.date })
    rows.push({ ...row, weight: drifted })
  }
  const covered = sum(rows, row => row.weight)
  for (const row of rows) row.weight /= covered
  return { rows, coverage: total ? covered / total : 0, stale, dropped }
}

function valuations(rows, weight = 1) {
  return {
    pe: inverse(weighted(rows, row => row.ttm / row.mv) / weight),
    peNormalized: inverse(weighted(rows, row => row.normProfit / row.mv) / weight),
    vp: LAMBDA.map((_, i) => weighted(rows, row => row.vp[i]) / weight),
  }
}

export function history(data, periods = intervals(data.daily.rows)) {
  const points = []
  const stocks = Object.fromEntries(Object.entries(data.stocks).map(([code, stock]) => [code, classify(stock, data.classes)]))
  const rates = data.cgb.rows.filter(([, rate]) => Number.isFinite(rate))
  for (const [i, { start, weeks }] of periods.entries()) {
    const sources = sourcesFor(data, start, periods[i + 1]?.start)
    if (!sources.length) continue
    const dates = [...weeks.values()].map(row => row[0])
    for (const [date, close, peOfficial, trClose] of weeks.values()) {
      if (date < '2018-12-28') continue
      const source = nearest(sources, date)
      const anchor = dates.findLast(day => day <= source.date) ?? dates[0]
      const ratesToDate = rates.filter(([day]) => day <= date).slice(-RF_DAYS)
      if (ratesToDate.length < RF_DAYS) continue
      const rf = mean(ratesToDate, row => row[1]) / 100
      const cgb10y = ratesToDate.at(-1)[1] / 100
      const { rows, coverage, stale, dropped } = portfolio(stocks, source, date, start, anchor, rf)
      if (coverage < 0.95) continue
      const dy = weighted(rows, row => row.dy)
      const { pe, peNormalized, vp } = valuations(rows)
      points.push({
        start, date, close, peOfficial, trClose, rf, cgb10y, rows, coverage, stale, dropped,
        weightSource: { type: source.type, date: source.date }, dy, spread: dy - cgb10y,
        pe, peNormalized, vp, score: vp.map(score),
      })
    }
  }
  return points
}

function sectors(rows) {
  const boards = Map.groupBy(rows, row => row.board)
  return [...boards].map(([board, group]) => {
    const weight = sum(group, row => row.weight)
    const { vp, pe, peNormalized } = valuations(group, weight)
    return { board, cls: group[0].cls, weight, vp: vp[1], ttmPe: pe, normPe: peNormalized }
  }).sort((a, b) => b.weight - a.weight)
}

function drift(points) {
  const last = points.at(-1)
  const snapshots = [
    points.findLast(p => p.date.startsWith('2019-06')),
    points.findLast(p => p.date.startsWith('2022-06')),
    points.findLast(p => p.date < last.start), last,
  ].filter(Boolean).map(p => ({
    date: p.date, sectors: sectors(p.rows).map(({ board, weight }) => ({ board, weight })),
    fairPe: p.peNormalized == null ? null : p.vp[1] * p.peNormalized,
  }))
  const turnover = []
  for (let i = 1; i < points.length; i++) {
    const before = points[i - 1], after = points[i]
    if (before.start === after.start) continue
    const codes = new Set(after.rows.map(row => row.code))
    const exited = before.rows.filter(row => !codes.has(row.code))
    turnover.push({ date: after.start, weightReplaced: sum(exited, row => row.weight), namesReplaced: exited.length })
  }
  return { snapshots, turnover }
}

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function afterwards(points, weeks) {
  const horizonWeeks = 52
  const labels = ['≥80', '50–80', '20–50', '<20']
  const returns = labels.map(() => [])
  for (const point of points) {
    const target = new Date(Date.parse(point.date) + horizonWeeks * 7 * DAY).toISOString().slice(0, 10)
    if (target > weeks.at(-1)[0]) break
    const end = weeks.findLast(row => row[0] <= target)[3]
    if (!(point.trClose > 0 && end > 0)) continue
    const mid = point.score[1]
    returns[mid >= 80 ? 0 : mid >= 50 ? 1 : mid >= 20 ? 2 : 3].push(end / point.trClose - 1)
  }
  return {
    horizonWeeks,
    buckets: returns.map((values, i) => ({
      label: labels[i], weeks: values.length, medianTr: median(values),
      worstTr: values.length ? Math.min(...values) : null, bestTr: values.length ? Math.max(...values) : null,
    })),
  }
}

function current(points) {
  const { date, close, vp, score, pe, peNormalized, peOfficial, dy, cgb10y, spread, rf, rows } = points.at(-1)
  function cheaper(get, direction = 1) {
    const now = get(points.at(-1))
    if (now == null) return null
    const sample = points.map(get).filter(Number.isFinite)
    return 100 * sample.filter(value => (value - now) * direction > 0).length / sample.length
  }
  return {
    date, close, vp, score, fair: vp.map(v => v * close),
    impliedErp: LAMBDA.map(lambda => impliedErp(rows, rf, lambda)),
    pe, peNormalized, peOfficial, dy, cgb10y, spread, rf,
    g: weighted(rows, row => row.growth), payout: weighted(rows, row => row.payout),
    pct: {
      pe: cheaper(p => p.pe, -1), peOfficial: cheaper(p => p.peOfficial, -1),
      dy: cheaper(p => p.dy), spread: cheaper(p => p.spread), vp: cheaper(p => p.vp[1]),
    },
  }
}

function peErrors(points, getPe) {
  const errors = []
  for (const point of points) {
    const pe = getPe(point)
    if (point.peOfficial > 0 && Number.isFinite(pe)) errors.push(Math.abs(pe / point.peOfficial - 1) * 100)
  }
  return { medianAbsPct: median(errors), maxAbsPct: errors.length ? Math.max(...errors) : null }
}

export function buildPayload(data) {
  const periods = intervals(data.daily.rows)
  const points = history(data, periods)
  if (!points.length) throw new Error('没有可用周点，请检查持仓、国债历史和成分覆盖率')
  const last = points.at(-1)
  const erp = [4, 5, 6, 7]
  return {
    asOf: last.date, params: { erp: ERP, lambda: [...LAMBDA], rf: last.rf, rfDays: RF_DAYS },
    current: current(points),
    weekly: points.map(p => [p.date, p.close, p.score[1], ...p.vp, p.pe, p.dy * 100, p.spread * 100, p.peNormalized]),
    sectors: sectors(last.rows), constituents: [...last.rows].sort((a, b) => b.weight - a.weight),
    drift: drift(points),
    sensitivity: {
      erp, lambda: [...LAMBDA], vp: erp.map(rate => LAMBDA.map(lambda => portfolioVp(last.rows, last.rf, rate / 100, lambda))),
    },
    afterwards: afterwards(points, periods.flatMap(p => [...p.weeks.values()])),
    checks: {
      peVsOfficial: peErrors(points, p => sum(p.rows, row => row.mv) / sum(p.rows, row => row.ttm)),
      peWeightedVsOfficial: peErrors(points, p => p.pe),
      coverage: { min: Math.min(...points.map(p => p.coverage)) },
      holdingsCount: last.rows.length, weightSource: last.weightSource,
      stale: last.stale, dropped: last.dropped,
    },
  }
}
