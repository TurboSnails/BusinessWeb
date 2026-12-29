// node scripts/dividend-lowvol/fetch.mjs [--full]。中证 xls 复用 scripts/requirements-market-cycle.txt 的 xlrd。
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as sources from './sources.mjs'
import { classify } from './model.mjs'

const root = fileURLToPath(new URL('../../data-raw/dividend-lowvol/', import.meta.url))
const read = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null

export function mergeReports(previous, fresh) {
  const reports = new Map(previous.map(r => [r.date, r]))
  const sorted = fresh.toSorted((a, b) => a.date.localeCompare(b.date))
  for (const r of sorted) {
    // 跨年补入新一期，历史持仓保持原样。季报先公布前十名，等完整报告再更新。
    if (r.date < (previous.at(-1)?.date ?? '') || r.rows.length <= 10) continue
    if (r.rows.reduce((sum, row) => sum + row.weight, 0) < 90) throw new Error(r.date + ' 持仓披露不完整')
    reports.set(r.date, r)
  }
  const result = [...reports.values()]
  if (!result.length) throw new Error('没有完整持仓')
  for (let i = 1; i < result.length; i++) {
    const prev = result[i - 1].date
    const expected = prev.endsWith('06-30') ? prev.slice(0, 4) + '-12-31' : (Number(prev.slice(0, 4)) + 1) + '-06-30'
    if (result[i].date !== expected) throw new Error('持仓缺期 ' + expected)
  }
  return result
}

export function stockCodes(holdings, official, basket, full) {
  if (!full) return (official.date >= basket.date ? official : basket).rows.map(r => r.code)
  return [...new Set([...basket.rows, ...official.rows,
    ...holdings.reports.flatMap(r => r.rows.filter(x => x.weight >= 0.2))].map(r => r.code))]
}

export function memberWarning(members, basket) {
  const codes = new Set(basket.rows.map(r => r.code))
  const missing = members.filter(code => !codes.has(code))
  const extra = [...codes].filter(code => !members.includes(code))
  if (members.length !== 50 || basket.rows.length !== 50 || codes.size !== 50 || missing.length || extra.length)
    return `中证名单 ${members.length} 只，申赎清单 ${codes.size} 只，缺 ${missing.join(',')}，多 ${extra.join(',')}`
}

export function validateStock(stock, old, listed) {
  if (!stock.mv.length || !stock.fin.length) throw new Error('市值或财报缺失')
  if (old?.mv?.at(-1)?.[0] > stock.mv.at(-1)[0]) throw new Error('市值数据回退')
  for (const key of ['fin', 'cash', 'div']) {
    const rows = stock[key] ?? []
    const record = key === 'div' ? row => [row.period, row.planNotice, row.exDate].join('|') : row => row.period
    const ids = new Set(rows.map(record))
    if (ids.size !== rows.length) throw new Error(key + ' 重复记录')
    for (const prev of old?.[key] ?? []) {
      if (ids.has(record(prev))) continue
      // 预案后续补齐除息日仍是同一条分红。
      if (key === 'div' && !prev.exDate && rows.some(r => r.period === prev.period && r.planNotice === prev.planNotice)) continue
      throw new Error(key + ' 丢失历史记录 ' + record(prev))
    }
  }
  if (['银行', '保险', '证券'].includes(stock.orgType) || /银行|证券|保险|多元金融/.test(stock.board)) return
  const annual = rows => new Set(rows.map(r => r.period).filter(d => d.endsWith('-12-31') && d >= '2015-12-31' && (!listed || d >= listed)))
  const fin = annual(stock.fin), cash = annual(stock.cash ?? [])
  for (const period of fin) if (!cash.has(period)) throw new Error('缺现金流年报 ' + period)
  for (const period of cash) if (!fin.has(period)) throw new Error('缺财报 ' + period)
}

function saveAll(dir, files) {
  mkdirSync(join(dir, 'stocks'), { recursive: true })
  const temp = []
  try {
    for (const [key, value] of files) {
      const file = join(dir, key + '.json')
      const path = file + '.' + process.pid + '.tmp'
      temp.push([path, file])
      writeFileSync(path, JSON.stringify(value) + '\n')
    }
    for (const [path, file] of temp) renameSync(path, file)
  } finally {
    for (const [path] of temp) rmSync(path, { force: true })
  }
}

export async function refresh({ full = false, dir = root, api = sources,
  today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) } = {}) {
  const year = Number(today.slice(0, 4))
  const previous = full ? [] : read(join(dir, 'holdings.json'))?.reports
  if (!previous) throw new Error('首次采集请加 --full')
  const start = full ? 2019 : Number(previous.at(-1).date.slice(0, 4))
  const years = Array.from({ length: year - start + 1 }, (_, i) => start + i)
  const [daily, bonds, official, basket, members, ...fresh] = await sources.pool([
    () => api.getDaily(today), api.getBonds, api.getWeights, api.getBasket, api.getMembers,
    ...years.map(y => () => api.getHoldings(y)),
  ], task => task())
  const dates = sources.weekEnds(daily)
  const reports = mergeReports(previous, fresh.flat())
  const holdings = { asOf: dates.at(-1), reports }
  if (full && reports[0].date !== '2019-06-30') throw new Error('缺 2019 年半年报持仓')
  if (official.rows.length !== 50 || new Set(official.rows.map(r => r.code)).size !== 50)
    throw new Error('官方权重文件不完整')
  const warning = memberWarning(members, basket)
  if (warning) {
    if (memberWarning(members, official)) throw new Error(warning + '，官方权重也不匹配，未写入本批数据')
    console.warn('::warning::' + warning + '，改采与中证名单一致的官方成分')
  }
  for (const [key, data] of [['index-daily', daily], ['cgb10y', bonds]]) {
    const old = read(join(dir, key + '.json'))
    if (!data.rows.length || data.rows.at(-1)[0] < old?.rows.at(-1)[0] || data.rows.length < old?.rows.length)
      throw new Error(key + ' 数据回退')
  }
  const files = new Map([['index-daily', daily], ['cgb10y', bonds], ['index-weights', official],
    ['basket', warning ? { ...basket, matchesMembers: false } : basket], ['holdings', holdings]])
  const codes = stockCodes(holdings, official, warning ? official : basket, full)
  const cache = await api.preload(codes, dates)
  const classes = read(new URL('./classes.json', import.meta.url))
  const failures = [], invalidClasses = []
  await sources.pool(codes, async code => {
    try {
      const { listed, ...stock } = await api.getStock(code, dates, cache)
      try { classify(stock, classes) } catch (error) {
        invalidClasses.push(error.message)
        return
      }
      const old = read(join(dir, 'stocks', code + '.json'))
      validateStock(stock, old, listed)
      files.set('stocks/' + code, stock)
    } catch (e) {
      failures.push({ code, message: e.message })
    }
  })
  if (invalidClasses.length) throw new Error('请核对 classes.json，未写入本批数据\n' + invalidClasses.sort().join('\n'))
  const weights = warning || official.date >= basket.date ? official : basket
  const lost = weights.rows.filter(r => failures.some(f => f.code === r.code)).reduce((s, r) => s + r.weight, 0)
  console.log(`持仓 ${reports.length} 期，市值 ${dates.length} 周，股票 ${codes.length} 只，失败 ${failures.length} 只（${lost.toFixed(3)}%）`)
  for (const { code, message } of failures) console.warn(`::warning::${code} 保留原文件，${message}`)
  if (lost > 5 || (full && failures.length)) throw new Error('采集不完整，未写入本批数据')
  saveAll(dir, files)
}

if (import.meta.main) await refresh({ full: process.argv.includes('--full') })
