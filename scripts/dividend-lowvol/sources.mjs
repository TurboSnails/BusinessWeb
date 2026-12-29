import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { isTradingDay } from '../market-mood-lib.mjs'
import { csiPerfUrl, emPaginate, validDate } from '../ths-market-lib.mjs'
import { csiWeightUrl, parseCsiWeights } from '../ths-industry-lib.mjs'

const iso = s => s?.slice(0, 10).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') ?? null
const em = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
const f10 = 'https://datacenter.eastmoney.com/securities/api/data/v1/get'

export async function pool(items, fn) {
  const results = []
  let next = 0
  async function run() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all([run(), run(), run()])
  return results
}

async function request(url, parse, referer) {
  const headers = { 'User-Agent': 'Mozilla/5.0' }
  if (referer) headers.Referer = referer
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return await parse(res)
    } catch (e) {
      if (i === 3) throw new Error(`${url.slice(0, 100)}：${e.message}`, { cause: e })
      await delay(500 * 2 ** i)
    }
  }
}

// 同日多家公司可能跨页，排序字段必须能唯一确定一条记录。
const reportKeys = {
  RPT_F10_FINANCE_MAINFINADATA: ['SECUCODE', 'REPORT_DATE'],
  RPT_F10_FINANCE_GCASHFLOW: ['SECUCODE', 'REPORT_DATE'],
  RPT_SHAREBONUS_DET: ['SECURITY_CODE', 'PLAN_NOTICE_DATE', 'REPORT_DATE', 'EX_DIVIDEND_DATE'],
  RPT_VALUEANALYSIS_DET: ['SECURITY_CODE', 'TRADE_DATE'],
  RPTA_WEB_TREASURYYIELD: ['SOLAR_DATE'],
}

export async function report(reportName, columns, filter, pageSize, base = em, order = reportKeys[reportName]) {
  const keys = reportKeys[reportName]
  const sortColumns = order.join(','), sortTypes = order.map(() => 1).join(',')
  async function collect() {
    let count
    const rows = await emPaginate(async pageNumber => {
      const params = new URLSearchParams({ reportName, columns, filter, sortColumns, sortTypes, pageSize, pageNumber,
        ...(base === f10 && { source: 'HSF10', client: 'PC' }) })
      const body = await request(base + '?' + params, async res => {
        const body = await res.json()
        if (reportName === 'RPT_SHAREBONUS_DET' && body.code === 9201) return body
        if (!body.success || !Array.isArray(body.result?.data)) throw new Error(body.message || '无数据')
        return body
      })
      if (body.success && !body.result.data.length) throw new Error(`${reportName} 第 ${pageNumber} 页为空`)
      if (pageNumber === 1) count = body.result?.count
      else if (count !== body.result?.count) throw new Error(reportName + ' 翻页时 count 变化')
      return body
    }, reportName)
    // emPaginate 已比对总条数；重复一条、漏掉一条时总数仍对，须另查唯一键。
    const seen = new Set()
    for (const row of rows) {
      const key = keys.map(field => row[field]).join('|')
      if (seen.has(key)) throw new Error(reportName + ' 重复键 ' + key)
      seen.add(key)
    }
    return rows
  }
  try { return await collect() } catch (error) {
    // 请求本身已在 request 内重试；分页不完整才从第一页重取一次。
    if (error.cause) throw error
    console.warn(error.message + '，重新分页')
    return collect()
  }
}

export function parseHoldings(html) {
  const reports = []
  for (const [, date, table] of html.matchAll(/截止至：<font[^>]*>(\d{4}-(?:06-30|12-31))<\/font>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/g)) {
    const rows = []
    for (const [, row] of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].replace(/<[^>]*>|&nbsp;/g, '').trim())
      // 星号来自上市公司的流通股东表，没有基金披露权重，可能与持仓重复。
      if (cells[0]?.endsWith('*') && cells.includes('---')) continue
      const [, code, name] = cells
      const weight = Number(cells.find(x => x.endsWith('%'))?.slice(0, -1))
      if (!/^\d{6}$/.test(code) || !name || !Number.isFinite(weight)) throw new Error(date + ' 持仓异常 ' + cells)
      rows.push({ code, name, weight })
    }
    reports.push({ date, rows })
  }
  return reports
}

export const getHoldings = year => request(
  'https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=512890&topline=100&year=' + year + '&month=6,12',
  async res => {
    const reports = parseHoldings(await res.text())
    if (reports.some(r => !r.rows.length || !r.date.startsWith(String(year)))) throw new Error(year + ' 持仓异常')
    return reports
  }, 'https://fundf10.eastmoney.com/ccmx_512890.html')

async function xls(url) {
  const input = await request(url, async res => {
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length < 1000 || buf.readUInt32BE(0) !== 0xd0cf11e0) throw new Error('中证权重或成分文件不是 xls')
    return buf
  })
  const py = fileURLToPath(new URL('../ths-industry-xls.py', import.meta.url))
  const python = process.env.MARKET_CYCLE_PYTHON || 'python3'
  if (!process.env.MARKET_CYCLE_PYTHON && spawnSync(python, ['-I', '-c', 'import xlrd']).status !== 0) {
    // 本地没有激活 Python 环境时，可直接复用 uv 缓存里的同版 xlrd。
    return JSON.parse(execFileSync('uv', ['run', '--offline', '--no-project', '--with', 'xlrd==2.0.2', 'python3', '-I', py], { input }))
  }
  return JSON.parse(execFileSync(python, ['-I', py], { input }))
}

export async function getWeights() {
  const { date, list } = parseCsiWeights(await xls(csiWeightUrl('H30269')), 'H30269')
  return { date, rows: list }
}

export async function getMembers() {
  const { head, rows } = await xls('https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/H30269cons.xls')
  const i = head.findIndex(h => h.startsWith('成份券代码'))
  const codes = rows.map(r => r[i]).filter(code => /^\d{6}$/.test(code))
  if (!codes.length) throw new Error('中证成分名单异常')
  return codes
}

export function parseBasket(xml) {
  const tag = (text, key) => text.match(new RegExp('<' + key + '>(.*?)</' + key + '>'))?.[1].trim()
  const date = iso(tag(xml, 'PreTradingDay'))
  const rows = Array.from(xml.matchAll(/<Component>([\s\S]*?)<\/Component>/g), ([, body]) => ({
    code: tag(body, 'InstrumentID'), name: tag(body, 'InstrumentName'),
    quantity: Number(tag(body, 'Quantity')), amount: Number(tag(body, 'SubstitutionCashAmount') ?? 0),
  }))
  if (!validDate(date) || !rows.length || rows.length !== Number(tag(xml, 'RecordNumber')) ||
    rows.some(r => !/^\d{6}$/.test(r.code) || !r.name || !(r.quantity > 0) || !(r.amount >= 0))) throw new Error('申赎清单异常')
  return { date, rows }
}

export async function getBasket() {
  const { date, rows } = await request('https://query.sse.com.cn/etfDownload/downloadETF2Bulletin.do?fundCode=512890',
    async res => parseBasket(await res.text()), 'https://www.sse.com.cn/')
  const missing = rows.filter(r => !r.amount)
  if (missing.length) {
    const codes = missing.map(r => '"' + r.code + '"').join(',')
    const quotes = await report('RPT_VALUEANALYSIS_DET', 'SECURITY_CODE,TRADE_DATE,CLOSE_PRICE', `(SECURITY_CODE in (${codes}))(TRADE_DATE='${date}')`, 100)
    return basketWeights(date, rows, quotes)
  }
  return basketWeights(date, rows, [])
}

export function basketWeights(date, rows, quotes) {
  const prices = new Map(quotes.map(q => [q.SECURITY_CODE, q.CLOSE_PRICE]))
  const amounts = rows.map(r => {
    const amount = r.amount || r.quantity * prices.get(r.code)
    if (!(amount > 0)) throw new Error(r.code + ' 申赎清单缺收盘价')
    return amount
  })
  const sum = amounts.reduce((a, b) => a + b, 0)
  return { date, rows: rows.map(({ code, name, quantity }, i) => ({ code, name, quantity, weight: 100 * amounts[i] / sum })) }
}

export async function getDaily(today) {
  const get = code => request(csiPerfUrl(code, '2018-12-01', today), async res => {
    const { data } = await res.json()
    if (!data?.length) throw new Error(code + ' 无数据')
    return data
  })
  const index = await get('H30269')
  return indexRows(index, await get('H20269'))
}

export function indexRows(index, totalReturn) {
  const tr = new Map(totalReturn.map(r => [r.tradeDate, r.close]))
  const rows = index.map(r => [iso(r.tradeDate), r.close, r.peg, tr.get(r.tradeDate)])
    .filter(([date]) => isTradingDay(date))
  if (!rows.length || rows.some(([date, close, pe, total], i) => !validDate(date) || date <= rows[i - 1]?.[0] ||
    !(close > 0 && pe > 0 && total > 0))) throw new Error('指数行情或全收益数据异常')
  return { rows }
}

export async function getBonds() {
  const data = await report('RPTA_WEB_TREASURYYIELD', 'SOLAR_DATE,EMM00166466', "(SOLAR_DATE>='2017-06-01')", 500)
  return { rows: data.filter(r => Number.isFinite(r.EMM00166466)).map(r => [iso(r.SOLAR_DATE), r.EMM00166466]) }
}

export function weekEnds(daily) {
  const dates = new Map()
  for (const [date] of daily.rows) dates.set(Math.floor((Date.parse(date) / 86400000 + 3) / 7), date)
  return [...dates.values()]
}

export function weeklyValues(quotes, dates) {
  const mv = [], carriedFrom = {}
  let last, i = 0
  for (const date of dates) {
    while (i < quotes.length && iso(quotes[i].TRADE_DATE) <= date) {
      const q = quotes[i++]
      if (q.TOTAL_MARKET_CAP > 0 && q.CLOSE_PRICE > 0) last = q
    }
    if (!last) continue
    if (iso(last.TRADE_DATE) < date) carriedFrom[date] = iso(last.TRADE_DATE)
    mv.push([date, last.TOTAL_MARKET_CAP, last.CLOSE_PRICE])
  }
  return weeklyQuotes(mv, carriedFrom)
}

// 周点日期保留在 mv，停牌另存实际成交日，不把沿用的价格当成当天行情。
function weeklyQuotes(mv, carriedFrom) {
  const carried = Object.keys(carriedFrom)
  return carried.length ? { mv, carried, carriedFrom } : { mv, carried }
}

const delisted = new Set(['600466', '000961'])
const skipCash = type => ['银行', '证券', '保险'].includes(type)
const quoteCols = 'SECURITY_CODE,TRADE_DATE,TOTAL_MARKET_CAP,CLOSE_PRICE,BOARD_NAME'
const financialCols = 'SECUCODE,ORG_TYPE,SECURITY_NAME_ABBR,REPORT_DATE,NOTICE_DATE,PARENTNETPROFIT,ROEJQ,BPS,TOTAL_SHARE,EPSJB,GROSSLOANS,NONPERLOAN,BLDKBBL,HXYJBCZL,NET_INTEREST_MARGIN'
const cashCols = 'SECUCODE,REPORT_DATE,NOTICE_DATE,NETCASH_OPERATE,CONSTRUCT_LONG_ASSET,ASSIGN_DIVIDEND_PORFIT'
const divCols = 'SECURITY_CODE,REPORT_DATE,PLAN_NOTICE_DATE,EX_DIVIDEND_DATE,PRETAX_BONUS_RMB,TOTAL_SHARES'

export function financials(data, bank) {
  return data.map(r => ({
    period: iso(r.REPORT_DATE), notice: iso(r.NOTICE_DATE), epsBasic: r.EPSJB, bps: r.BPS,
    shares: r.TOTAL_SHARE, profit: r.PARENTNETPROFIT, roe: r.ROEJQ,
    grossLoans: bank ? r.GROSSLOANS : null, npl: bank ? r.NONPERLOAN : null,
    coverage: bank ? r.BLDKBBL : null, cet1: bank ? r.HXYJBCZL : null, nim: bank ? r.NET_INTEREST_MARGIN : null,
  }))
}

// 财报和分红按多只股票合并查询；批次失败、缺行时由单股请求兜底。
export async function preload(codes, dates) {
  codes = codes.filter(c => !delisted.has(c))
  const batches = []
  for (let i = 0; i < codes.length; i += 12) batches.push(codes.slice(i, i + 12))
  const cache = new Map()
  await pool(batches, async group => {
    const filter = codes => `(SECUCODE in (${codes.map(c => '"' + c + (c.startsWith('6') ? '.SH"' : '.SZ"')).join(',')}))(REPORT_DATE>='2009-01-01')`
    try {
      const finance = await report('RPT_F10_FINANCE_MAINFINADATA', financialCols, filter(group), 2000, f10)
      const nonBanks = group.filter(code => !skipCash(finance.findLast(r => r.SECUCODE.startsWith(code))?.ORG_TYPE))
      const cash = nonBanks.length ? await report('RPT_F10_FINANCE_GCASHFLOW', cashCols, filter(nonBanks), 2000, f10) : []
      const stocks = `(SECURITY_CODE in (${group.map(c => '"' + c + '"').join(',')}))`
      const div = await report('RPT_SHAREBONUS_DET', divCols, stocks, 2000)
      const own = (rows, code) => rows.filter(r => (r.SECURITY_CODE ?? r.SECUCODE.slice(0, 6)) === code)
      for (const code of group) {
        cache.set(code, { finance: own(finance, code), cash: own(cash, code), div: own(div, code), quotes: [] })
      }
      // 先只查指数周末交易日，缺周的个股另取日线，以便找到停牌前最后一笔。
      const quotes = []
      for (let i = 0; i < dates.length; i += 140) {
        const days = dates.slice(i, i + 140).map(d => "'" + d + "'").join(',')
        quotes.push(...await report('RPT_VALUEANALYSIS_DET', quoteCols,
          stocks + `(TRADE_DATE in (${days}))`, 5000))
      }
      for (const code of group) cache.get(code).quotes = own(quotes, code)
    } catch (error) {
      console.warn('批量读取失败，改为逐只请求', error.message)
    }
  })
  return cache
}

// 单股已限定代码，只按交易日排序即可唯一定位。长区间连续超时时拆成两个不相交的区间。
export async function stockQuotes(code, listed, end, query = report) {
  const start = '2018-12-01'
  const read = range => query('RPT_VALUEANALYSIS_DET', quoteCols, `(SECURITY_CODE="${code}")` + range, 5000, em, ['TRADE_DATE'])
  try {
    return await read(`(TRADE_DATE>='${start}')`)
  } catch (error) {
    if (error.cause?.name !== 'TimeoutError') throw error
    const mid = new Date((Date.parse(listed > start ? listed : start) + Date.parse(end)) / 2).toISOString().slice(0, 10)
    if (mid <= start) throw error
    console.warn(code + ' 单股市值连续超时，按 ' + mid + ' 分段查询')
    const first = await read(`(TRADE_DATE>='${start}')(TRADE_DATE<'${mid}')`)
    return first.concat(await read(`(TRADE_DATE>='${mid}')`))
  }
}

export async function getStock(code, dates, cache) {
  const cached = cache?.get(code)
  const exchange = code.startsWith('6') ? 'SH' : 'SZ'
  const filter = `(SECUCODE="${code}.${exchange}")(REPORT_DATE>='2009-01-01')`
  const finance = cached?.finance.length ? cached.finance : await report('RPT_F10_FINANCE_MAINFINADATA', financialCols, filter, 80, f10)
  const { ORG_TYPE: orgType, SECURITY_NAME_ABBR: name } = finance.at(-1)
  const fin = financials(finance, orgType === '银行')
  const flow = skipCash(orgType) ? [] :
    cached?.cash.length ? cached.cash : await report('RPT_F10_FINANCE_GCASHFLOW', cashCols, filter, 80, f10)
  const cash = flow.filter(r => iso(r.REPORT_DATE).endsWith('-12-31')).map(r => ({
    period: iso(r.REPORT_DATE), notice: iso(r.NOTICE_DATE), cfo: r.NETCASH_OPERATE,
    capex: r.CONSTRUCT_LONG_ASSET, distPaid: r.ASSIGN_DIVIDEND_PORFIT,
  }))
  const { em2016, listed } = await request('https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/PageAjax?code=' + exchange + code, async res => {
    const survey = await res.json()
    const info = survey.jbzl?.[0]
    if (info?.SECURITY_CODE !== code || !info.EM2016) throw new Error(code + ' 缺行业')
    return { em2016: info.EM2016, listed: iso(survey.fxxg?.[0]?.LISTING_DATE) }
  })
  if (delisted.has(code)) {
    const replacement = await historicalQuotes(code, dates, fin)
    return { code, name, orgType, board: em2016.split('-').at(-1), em2016, fin, cash, ...replacement, listed }
  }
  const stock = `(SECURITY_CODE="${code}")`
  const bonus = cached?.div.length ? cached.div : await report('RPT_SHAREBONUS_DET', divCols, stock, 50)
  const div = bonus.map(r => ({
    period: iso(r.REPORT_DATE), planNotice: iso(r.PLAN_NOTICE_DATE), exDate: iso(r.EX_DIVIDEND_DATE),
    per10: r.PRETAX_BONUS_RMB, shares: r.TOTAL_SHARES,
  }))
  const complete = cached?.quotes.length === dates.length && cached.quotes.every((r, i) =>
    iso(r.TRADE_DATE) === dates[i] && r.TOTAL_MARKET_CAP > 0 && r.CLOSE_PRICE > 0)
  const quotes = complete ? cached.quotes : await stockQuotes(code, listed, dates.at(-1))
  const board = quotes.at(-1).BOARD_NAME
  return { code, name, orgType, board, em2016, fin, cash, div, ...weeklyValues(quotes, dates), listed }
}

// 两只退市股东财无历史市值和分红；新浪这两家公司只有年度分配方案。
export function parseSinaBonus(html, fin) {
  const table = html.match(/<table[^>]+id="sharebonus_1"[\s\S]*?<\/table>/)?.[0]
  if (!table) throw new Error('缺新浪分红表')
  const div = [], splits = []
  for (const [, row] of table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].trim())
    const [planNotice, bonus, transfer, cash, status, ex] = cells
    if (!validDate(planNotice) || status === '不分配') continue
    const period = (Number(planNotice.slice(0, 4)) - 1) + '-12-31'
    if (period < '2009-12-31') continue
    const shares = fin.find(f => f.period === period)?.shares
    const exDate = validDate(ex) ? ex : null
    const extra = (Number(bonus) + Number(transfer)) / 10
    if (exDate && extra > 0) splits.push({ exDate, extra })
    if (!(shares > 0) || !Number.isFinite(Number(cash))) throw new Error(period + ' 分红或股本异常')
    div.push({ period, planNotice, exDate, per10: Number(cash), shares })
  }
  if (!div.length) throw new Error('新浪分红表为空')
  return { div: div.reverse(), splits }
}

function available(f) {
  const year = Number(f.period.slice(0, 4))
  const due = { '03-31': year + '-04-30', '06-30': year + '-08-31', '09-30': year + '-10-31', '12-31': (year + 1) + '-04-30' }[f.period.slice(5)]
  return f.notice && f.notice < due ? f.notice : due
}

export function reconstructedValues(daily, dates, fin, splits) {
  const mv = [], carriedFrom = {}
  const shares = fin.filter(f => f.shares > 0).map(f => ({ ...f, avail: available(f) }))
  let i = 0
  for (const date of dates) {
    if (date > daily.at(-1)[0]) break
    while (i < daily.length && daily[i][0] <= date) i++
    const f = shares.findLast(r => r.avail <= date)
    if (!i || !f) continue
    const [tradeDate, , price] = daily[i - 1]
    let count = f.shares
    for (const { exDate, extra } of splits) if (exDate > f.period && exDate <= date) count *= 1 + extra
    if (tradeDate < date) carriedFrom[date] = tradeDate
    mv.push([date, Math.round(count * Number(price) * 100) / 100, Number(price)])
  }
  return weeklyQuotes(mv, carriedFrom)
}

export async function historicalQuotes(code, dates, fin) {
  const ticker = (code.startsWith('6') ? 'sh' : 'sz') + code
  const end = delisted.has(code) ? '2024-12-31' : dates.at(-1)
  const quotes = 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?param=' + ticker + ',day,2018-12-01,' + end + ',2000,'
  const bonus = 'https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/' + code + '.phtml'
  const daily = await request(quotes, async res => {
    const rows = (await res.json()).data?.[ticker]?.day?.filter(r => r[0] >= '2018-12-01' && r[0] <= end)
    if (!rows?.length || rows.some(r => !(Number(r[2]) > 0))) throw new Error(code + ' 腾讯日线异常')
    return rows
  })
  const { div, splits } = await request(bonus, async res => parseSinaBonus(new TextDecoder('gb18030').decode(await res.arrayBuffer()), fin))
  const sources = { mv: quotes, div: bonus, board: '东财公司概况 EM2016', shares: '东财最近可用报告期股本，按已除权送转调整；分红按财年年报股本' }
  return { div, ...reconstructedValues(daily, dates, fin, splits), sources }
}
