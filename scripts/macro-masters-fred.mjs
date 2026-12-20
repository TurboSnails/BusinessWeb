import './lib/fred-user-agent.mjs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseCsv, round } from '../server/macro.mjs'
import { writeDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'

const FRED = 'https://fred.stlouisfed.org'
const NAME = 'macro-masters-fred.json'
const OUTPUT = fileURLToPath(new URL(`../public/data/${NAME}`, import.meta.url))
const DAY_MS = 86_400_000
const START_1990 = '1990-01-01'

const SERIES = {
  fedFunds: { fred: 'FEDFUNDS', name: '联邦基金有效利率', frequency: 'monthly', start: START_1990 },
  nominalGdpYoy: { fred: 'GDP', name: '美国名义 GDP 同比', frequency: 'quarterly', start: START_1990, transform: yearOverYear },
  dotMedian: { fred: 'FEDTARMD', name: 'SEP 联邦基金利率中位数', frequency: 'quarterly', note: 'SEP 联邦基金利率中位数；history 的日期是预测目标年份' },
  privateCreditGdp: { fred: 'QUSPAM770A', name: '美国私人非金融部门信贷占 GDP', frequency: 'quarterly', start: START_1990 },
  govDebtGdp: { fred: 'GFDEGDQ188S', name: '美国联邦政府债务占 GDP', frequency: 'quarterly', start: START_1990 },
  hyYield: { fred: 'BAMLH0A0HYM2EY', name: '美国高收益债有效收益率', frequency: 'daily' },
  cccSpread: { fred: 'BAMLH0A3HYC', name: '美国 CCC 及以下高收益债期权调整利差', unit: 'bp', frequency: 'daily', transform: rows => rows.map(([date, value]) => [date, Math.round(value * 100)]) },
  m2Yoy: { fred: 'M2SL', name: '美国 M2 同比', frequency: 'monthly', start: START_1990, transform: yearOverYear },
  inflationExp: { fred: 'T10YIE', name: '美国 10 年盈亏平衡通胀率', frequency: 'daily', start: '2006-01-01' },
  primeRate: { fred: 'MPRIME', name: '美国优惠贷款利率', frequency: 'monthly', start: START_1990 },
  discountRate: { fred: 'DPCREDIT', name: '美联储一级信贷利率', frequency: 'daily' },
  consumerCreditYoy: { fred: 'NONREVSL', name: '美国非循环消费信贷同比', frequency: 'monthly', start: START_1990, transform: yearOverYear },
  profitGdp: { fred: 'CP ÷ GDP', name: '美国税后企业利润占 GDP', frequency: 'quarterly', start: '1947-01-01', ids: ['CP', 'GDP'], transform: profitToGdp },
}

export function parseFredCsv(text) {
  return [...new Map(parseCsv(text))].sort(([a], [b]) => a.localeCompare(b))
}

export function yearOverYear(rows) {
  const values = new Map(rows)
  return rows.flatMap(([date, value]) => {
    const priorDate = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`
    const prior = values.get(priorDate)
    return prior ? [[date, round((value / prior - 1) * 100, 2)]] : []
  })
}

export function profitToGdp(profitRows, gdpRows) {
  const gdp = new Map(gdpRows)
  return profitRows.flatMap(([date, profit]) => {
    const denominator = gdp.get(date)
    return denominator ? [[date, round(profit / denominator * 100, 2)]] : []
  })
}

// Keep the last observation in each older Monday–Sunday week. Input is in date order.
export function downsampleDaily(rows, today) {
  const cutoff = Date.parse(today) - 399 * DAY_MS
  const weeks = new Map()
  const daily = []
  for (const row of rows) {
    const date = new Date(row[0])
    if (date.getTime() >= cutoff) {
      daily.push(row)
    } else {
      const daysSinceMonday = (date.getUTCDay() + 6) % 7
      weeks.set(date.getTime() - daysSinceMonday * DAY_MS, row)
    }
  }
  return [...weeks.values(), ...daily]
}

export function parseSepUpdated(html) {
  const match = html.match(/\bUpdated:\s*(?:<span[^>]*>\s*)?<span\s+class="series-meta-updated-date(?: [^"]*)?">\s*([A-Z][a-z]{2} (\d{1,2}), \d{4})\s*<\/span>/)
  if (!match) return undefined
  const date = new Date(`${match[1]} UTC`)
  if (date.getUTCDate() === Number(match[2])) return date.toISOString().slice(0, 10)
}

async function fetchFred(fetcher, url, id, parse) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(20_000) })
      if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`)
      return parse(await response.text())
    } catch (error) {
      if (attempt === 1) throw error
    }
  }
}

// FRED CSV 偶尔返回 403。备用表格须核实原始单位，转换仍由 SERIES 中的 transform 统一处理。
const TABLE_UNITS = {
  FEDFUNDS: 'Percent', FEDTARMD: 'Percent', BAMLH0A0HYM2EY: 'Percent', BAMLH0A3HYC: 'Percent',
  T10YIE: 'Percent', MPRIME: 'Percent', DPCREDIT: 'Percent',
  QUSPAM770A: 'Percentage of GDP', GFDEGDQ188S: 'Percent of GDP',
  GDP: 'Billions of Dollars', CP: 'Billions of Dollars', M2SL: 'Billions of Dollars',
  NONREVSL: 'Millions of U.S. Dollars',
}

function parseFredTable(html, id) {
  const cells = [...html.matchAll(/<th\b[^>]*>\s*([^<]+?)\s*<\/th>\s*<td\b[^>]*>\s*([^<]+?)\s*<\/td>/gi)]
  const fields = new Map(cells.map(([, label, value]) => [label, value]))
  if (!TABLE_UNITS[id] || fields.get('Series ID') !== id || fields.get('Units') !== TABLE_UNITS[id]) {
    throw new Error(`${id}: 序列或单位不符`)
  }
  // 超过 1000 条时，FRED 把剩余的观测放在 extra-rows 中。
  const extra = html.match(/<div\b[^>]*id="extra-rows"[^>]*>([^<]*)<\/div>/i)?.[1] ?? ''
  for (const [, date, value] of extra.matchAll(/#(\d{4}-\d{2}-\d{2})\|\s*([^\s#]+)/g)) fields.set(date, value)
  const [first, last] = (fields.get('Date Range') ?? '').split(' to ')
  const dates = [...fields.keys()].filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date))
  if (!dates.length || dates[0] !== first || dates.at(-1) !== last) throw new Error('观测区间不完整')
  const lines = dates.map(date => {
    const value = fields.get(date)
    if (value !== '.' && !/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error('观测值格式错误')
    return `${date},${value}`
  })
  return parseFredCsv([`observation_date,${id}`, ...lines].join('\n'))
}

async function fetchObservations(fetcher, id, key, today, previous = []) {
  const rolling = key === 'cccSpread' || key === 'hyYield'
  function checked(rows, fromTable = false) {
    const valid = rows.filter(([date]) => key === 'dotMedian' || date <= today)
    if (!valid.length) throw new Error(`${id}: 无有效观测`)
    if (key !== 'dotMedian' && valid.at(-1)[0] < previous.at(-1)?.[0]) throw new Error(`${id}: 数据日期倒退`)
    if ((rolling || fromTable) && previous.length && key !== 'dotMedian') {
      // 两条 ICE 序列仅提供滚动三年的历史。点阵图的预测年份则会随发布更新。
      const dates = new Set(valid.map(([date]) => date))
      const start = rolling ? (Number(today.slice(0, 4)) - 3) + today.slice(4) : ''
      if (previous.some(([date]) => date >= start && !dates.has(date))) throw new Error('缺少已有观测')
    }
    return valid
  }
  try {
    return await fetchFred(fetcher, `${FRED}/graph/fredgraph.csv?id=${id}`, id, csv => {
      const header = csv.trim().split(/\r?\n/, 1)[0].split(',')
      if (header.length !== 2 || header[1].trim() !== id) throw new Error(`${id}: 序列不符`)
      return checked(parseFredCsv(csv))
    })
  } catch (csvError) {
    try {
      return await fetchFred(fetcher, `${FRED}/data/${id}`, id, html => checked(parseFredTable(html, id), true))
    } catch (tableError) {
      throw new Error(`${csvError.message}，官方表格: ${tableError.message}`)
    }
  }
}

async function collectSeries(key, definition, today, fetcher, previous) {
  const { fred, name, unit = '%', frequency, note, start, ids = [fred], transform } = definition
  const projection = key === 'dotMedian'
  const inputs = ids.map(id => fetchObservations(fetcher, id, key, today, previous?.history))
  // FEDTARMD dates mark forecast years. Its release date comes from the series page.
  const release = projection ? fetchFred(fetcher, `${FRED}/series/${fred}`, fred, html => {
    const updated = parseSepUpdated(html)
    if (!updated || updated > today) throw new Error(`${fred}: 未能核实 SEP 更新时间`)
    return updated
  }) : undefined
  const [updated, ...rows] = await Promise.all([release, ...inputs])
  let history = (transform ? transform(...rows) : rows[0])
    .map(([date, value]) => [date, round(value, 3)])
    .filter(([date, value]) => (!start || date >= start) && Number.isFinite(value))
  if (frequency === 'daily') history = downsampleDaily(history, today)
  if (!history.length) throw new Error(`${fred}: 无可用历史数据`)
  return { fred, name, unit, frequency, note, updated, history }
}

export async function updateFredFile({
  output = OUTPUT, today = new Date().toISOString().slice(0, 10), fetcher = fetch, warn = console.warn,
} = {}) {
  let previous
  try {
    previous = JSON.parse(await readFile(output, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  const definitions = Object.entries(SERIES)
  const results = await Promise.allSettled(definitions.map(([key, definition]) =>
    collectSeries(key, definition, today, fetcher, previous?.series?.[key])))
  const series = {}
  for (const [index, result] of results.entries()) {
    const [key] = definitions[index]
    if (result.status === 'fulfilled') {
      series[key] = result.value
    } else {
      const refreshError = result.reason?.message ?? String(result.reason)
      const old = previous?.series?.[key]
      const retain = old?.history?.length && (key !== 'dotMedian' || old.updated)
      if (retain) series[key] = { ...old, refreshError }
      warn(`${key}: ${refreshError}（${retain ? '沿用旧数据' : '省略该序列'}）`)
    }
  }
  if (results.every(result => result.status === 'rejected')) throw new Error('FRED 序列全部刷新失败，未写入数据文件')

  const data = { sourceNote: 'FRED, Federal Reserve Bank of St. Louis', series }
  // 统一外壳按 macro-masters-fred.json 的登记规则生成（测试写临时文件，文件名不同，所以按登记名取规则）；
  // 每个观测点一行（见规则里的 serialize），除生成时间外内容没变就不动文件
  const envelope = envelopeFor(NAME, data)
  const content = serializeDataset(NAME, envelope)
  writeDataset(output, envelope, { serialize: () => content })
  return { data: envelope, bytes: Buffer.byteLength(content) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { data, bytes } = await updateFredFile()
    for (const [key, series] of Object.entries(data.series)) {
      const [date, value] = series.history.at(-1)
      const updated = series.updated ? `；SEP 更新 ${series.updated}` : ''
      console.log(`${key}: ${value} ${series.unit} (${date}${updated})`)
    }
    console.log(`macro-masters-fred.json: ${bytes} bytes`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
