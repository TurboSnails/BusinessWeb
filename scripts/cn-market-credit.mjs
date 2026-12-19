// 央行社融流量、金融机构人民币贷款余额。保留原始月值供仪表盘按月对齐，单位均为亿元。
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const output = fileURLToPath(new URL('../public/data/cn-money-credit.json', import.meta.url))
const root = 'https://www.pbc.gov.cn'
const index = '/diaochatongjisi/116219/index.html'
const gdpUrl = 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_GDP&columns=ALL&pageSize=32&sortColumns=REPORT_DATE&sortTypes=-1'

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(16000) })
  if (!response.ok) throw Error(`HTTP ${response.status} · ${url}`)
  const bytes = await response.arrayBuffer()
  const html = new TextDecoder().decode(bytes)
  return /charset\s*=\s*["']?gb/i.test(html) ? new TextDecoder('gb18030').decode(bytes) : html
}

const clean = cell => cell.replace(/<[^>]*>|&nbsp;|\s/g, '')
function link(html, label) {
  const entry = [...html.matchAll(/<a\b[^>]*?href=["'](\/diaochatongjisi\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .find(([, , text]) => clean(text).startsWith(label))
  if (!entry) throw Error('央行目录缺少 ' + label)
  return entry[1]
}

function rows(html) {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
    [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => clean(cell)))
}

const month = (v, year) => new RegExp('^' + year + '\\.(0[1-9]|1[0-2])$').test(v)
function amount(cell) {
  if (!/^-?[\d,]+(?:\.\d+)?$/.test(cell)) throw Error('央行月表读数无效')
  const n = Number(cell.replaceAll(',', ''))
  if (!Number.isFinite(n)) throw Error('央行月表金额无效')
  return n
}

export function parseCreditYear(flowHtml, loanHtml, year) {
  const flow = rows(flowHtml)
  const loans = rows(loanHtml)
  if (!flow.some(r => r[0] === '社会融资规模增量统计表') || !loans.some(r => r[0] === '金融机构人民币信贷收支表')
    || ![flow, loans].every(table => table.slice(0, 5).flat().some(v => v.includes('亿元')))) throw Error(year + ' 央行表名或单位错误')
  const months = loans.find(r => r.some(v => month(v, year)))
  const household = loans.findIndex(r => r[0]?.includes('住户贷款'))
  const firm = loans.findIndex(r => r[0]?.includes('企（事）业单位贷款'))
  const long = r => r[0]?.includes('中长期贷款')
  const residents = loans.slice(household + 1, firm).find(long)
  const companies = loans.slice(firm + 1).find(long)
  if (!months || household < 0 || firm <= household || !residents || !companies) throw Error('央行贷款分项不完整')
  const result = []
  for (const [date, value] of flow) {
    if (!month(date, year) || !value) continue
    const i = months.indexOf(date)
    if (Number(date.slice(-2)) !== result.length + 1 || i < 0) throw Error('社融与贷款月份不连续')
    const enterprise = amount(companies[i])
    const home = amount(residents[i])
    if (enterprise <= 0 || home <= 0) throw Error('贷款余额异常')
    result.push([date.replace('.', '-'), amount(value), enterprise, home])
  }
  if (!result.length) throw Error('央行月表无有效数据')
  return result
}

async function yearData(directory, year) {
  const page = await get(root + link(directory, year + '年统计数据'))
  async function table(category, title) {
    const list = await get(root + link(page, category))
    const row = list.split(/<\/tr>/i).find(r => clean(r).includes(title))
    const path = row?.match(/href=["'](\/diaochatongjisi\/attachDir\/[\d/]+\.htm)["']/i)?.[1]
    if (!path) throw Error('央行缺少 ' + year + title)
    return { url: root + path, html: await get(root + path) }
  }
  const flow = await table('社会融资规模', '社会融资规模增量统计表')
  const loans = await table('金融机构信贷收支统计', '金融机构人民币信贷收支表')
  return { flow: flow.url, loans: loans.url, months: parseCreditYear(flow.html, loans.html, year) }
}

async function refresh() {
  const previous = await readFile(output, 'utf8').then(JSON.parse, e => {
    if (e.code !== 'ENOENT') throw e
  })
  const directory = await get(root + index)
  const current = new Date().getUTCFullYear()
  const years = {}
  for (let year = current - 4; year <= current; year++) {
    const old = previous?.years?.[year]
    if (old?.months.length === 12 && year < current - 1) { years[year] = old; continue }
    if (year === current && !directory.includes(year + '年统计数据')) break
    const next = await yearData(directory, year)
    if (next.months.length < (old?.months.length ?? 0) || (year < current - 1 && next.months.length !== 12)) {
      throw Error('央行历史数据不完整，保留旧文件')
    }
    years[year] = next
  }
  const last = Object.values(years).at(-1).months.at(-1)[0]
  const [y, m] = last.split('-').map(Number)
  const asOf = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const gdp = {}
  for (const r of JSON.parse(await get(gdpUrl)).result.data) {
    const year = Number(r.REPORT_DATE.slice(0, 4))
    if (year >= current - 5 && year < current && r.REPORT_DATE.slice(5, 7) === '12' && r.DOMESTICL_PRODUCT_BASE > 0) {
      gdp[year] = Number(r.DOMESTICL_PRODUCT_BASE)
    }
  }
  if (!gdp[y - 1] || asOf < previous?.asOf || asOf > new Date().toISOString().slice(0, 10)) throw Error('GDP 或月表日期异常')
  writeDatasetFile(output, { asOf, years, gdp })
  console.log('央行月度货币与信用数据', asOf)
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await refresh()
