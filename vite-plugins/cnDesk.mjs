import fs from 'node:fs'
import path from 'node:path'
import { ROOT, validateBundle } from '../scripts/index-panorama-sync.mjs'
import { readBundleText, pickIndexByCodeAndName } from './returnBenchmarks.mjs'
import position from '../tools/index-panorama/position-math.js'

const json = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'))
const archive = 'docs/research/cn-timing-frontier-2026-12-06/inputs/'
const positive = x => Number.isFinite(x) && x > 0

// L-064：全收益相对价格指数的日增量还原为分红点数，再按最近 252 个交易日求和。
export function dividendSeries(prices, returns, forward, bonds, extra = []) {
  const px = new Map(prices.map(([date, value]) => [date, value]))
  const tr = new Map(returns.map(([date, value]) => [date, value]))
  for (const [date, close, total] of extra) {
    px.set(date, close)
    tr.set(date, total)
  }
  for (const row of forward.days) {
    const date = row[forward.columns.indexOf('date')]
    px.set(date, row[forward.columns.indexOf('close')])
    tr.set(date, row[forward.columns.indexOf('h00300')])
  }
  const treasury = new Map(bonds)
  const dates = [...new Set([...px.keys(), ...tr.keys()])].sort()
  const dividends = [], points = []
  for (let i = 1; i < dates.length; i++) {
    const d = dates[i], prev = dates[i - 1]
    const p = px.get(d), t = tr.get(d), p0 = px.get(prev), t0 = tr.get(prev)
    if (![p, t, p0, t0].every(positive) || Date.parse(d) - Date.parse(prev) > 14 * 86400000) {
      dividends.length = 0
      continue
    }
    dividends.push(Math.max(0, p0 * (t / t0) - p))
    if (dividends.length > 252) dividends.shift()
    const bond = treasury.get(d)
    if (dividends.length !== 252 || !Number.isFinite(bond)) continue
    const dy = dividends.reduce((x, y) => x + y, 0) * 100 / p
    points.push({ date: d, dy, bond, spread: dy - bond })
  }
  const latest = points.at(-1)
  if (!latest) return null
  // 有次月观测才纳入月末参照，月内读数不预判月末信号。
  const months = new Map(points.map(p => [p.date.slice(0, 7), p]))
  months.delete(latest.date.slice(0, 7))
  const history = [...months.values()].slice(-60)
  return { latest, history }
}

export function quadrantPoints(data) {
  const sz = pickIndexByCodeAndName(data.indices, '399001.SZ', '深证成指')
  const view = position.build(sz, data.asOf)
  return view.quadrants.find(q => q.xKey === 'pe' && q.yKey === 'amt').points
}

export function cnDeskData() {
  const { data, errors } = validateBundle(readBundleText())
  if (!data || errors.length) throw new Error(errors[0] || '缺少指数全景')
  const rates = new Map(json(archive + 'em-cgb10y.json'))
  for (const [date, value] of json('public/data/cn-market-data.json').series.cnTenYear.history) {
    if (!rates.has(date)) rates.set(date, value)
  }
  const forward = json('public/data/erp-rsrs-forward/l140.json')
  // 交易所已发布、跟踪账本尚未收录的收盘快照。账本补齐后同日以账本为准。
  const extra = json('vite-plugins/csi300-2026-12-18.json').rows
  const dividend = dividendSeries(json(archive + 'csindex-000300.json').rows, json(archive + 'csindex-H00300.json').rows,
    forward, rates, extra)
  return { dividend, quadrant: quadrantPoints(data) }
}

// 浏览器只取两项精简数据，避免再次下载整份指数全景。
export function cnDeskPlugin() {
  const file = 'data/cn-desk-context.json'
  return {
    name: 'cn-desk-context',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.split('?')[0].endsWith('/' + file)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify(cnDeskData()))
      })
    },
    writeBundle({ dir }) {
      if (!dir) return
      fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
      fs.writeFileSync(path.join(dir, file), JSON.stringify(cnDeskData()))
    },
  }
}
