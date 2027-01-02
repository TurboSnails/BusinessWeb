// L-058 F2 的持股资料。与公开榜单共用来源定义，单独查询完整截面，不取行情和收益。
import { createHash } from 'node:crypto'
import { holdUrl, latestHoldDate, validDate } from '../ths-hk-lib.mjs'

const PAGE_SIZE = 200
const FIELDS = 'MUTUAL_TYPE,INTERVAL_TYPE,SECURITY_CODE,HOLD_DATE,TRADE_DATE,HOLD_SHARES,HOLD_SHARES_RATIO'

function holdingsUrl(day, page) {
  const url = new URL(holdUrl(day, page, day ? PAGE_SIZE : 1))
  url.searchParams.set('columns', day ? FIELDS : 'HOLD_DATE,TRADE_DATE')
  if (day) {
    url.searchParams.set('sortColumns', 'SECURITY_CODE')
    url.searchParams.set('sortTypes', '1')
  }
  return url.href
}

async function request(url, fetchImpl) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' })
  if (!response.ok) throw new Error('东财持股 HTTP ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  let body
  try { body = JSON.parse(bytes.toString('utf8')) } catch { throw new Error('东财持股未返回 JSON') }
  if (body?.success !== true || !Array.isArray(body.result?.data)) throw new Error('东财持股返回异常')
  return { bytes, body }
}

// 只供探测端点。正式存档直接请求港时当天，不能用最新可见的旧日期补档。
export async function latestHoldingsDate(fetchImpl = fetch) {
  return latestHoldDate((await request(holdingsUrl(null, 1), fetchImpl)).body)
}

function normalize(row, day, lastCode) {
  if (row?.MUTUAL_TYPE !== '002' || row.INTERVAL_TYPE !== '1') throw new Error('持股通道或统计区间错误')
  const { SECURITY_CODE: code, HOLD_SHARES: shares, HOLD_SHARES_RATIO: ratioPct } = row
  if (![row.HOLD_DATE, row.TRADE_DATE].every(value => value === day || value === day + ' 00:00:00')) {
    throw new Error('持股日期或交易日期不一致')
  }
  if (typeof code !== 'string' || !/^\d{5}$/.test(code) || code === '00000' || code <= lastCode) {
    throw new Error('持股代码无效、重复或非递增')
  }
  if (!Number.isSafeInteger(shares) || shares < 0) throw new Error('持股股数无效')
  if (ratioPct !== null && (!Number.isFinite(ratioPct) || ratioPct < 0 || ratioPct > 100)) {
    throw new Error('持股比例须为空或介于 0 至 100 之间')
  }
  return { code, shares, ratioPct }
}

export async function fetchHoldings(day, { fetchImpl = fetch, clock = () => new Date() } = {}) {
  if (!validDate(day)) throw new Error('持股日期无效')
  const rows = [], responses = []
  let count, pages
  for (let page = 1; page === 1 || page <= pages; page++) {
    const url = holdingsUrl(day, page)
    const { bytes, body } = await request(url, fetchImpl)
    const result = body.result
    if (page === 1) {
      count = result.count
      // 沿用现有持股展示的最低完整性要求，异常大截面先查接口口径。
      if (!Number.isSafeInteger(count) || count < 300 || count > 5000) throw new Error('持股总数异常或当天尚未发布')
      pages = Math.ceil(count / PAGE_SIZE)
    }
    if (result.count !== count || result.pages !== pages || result.data.length !== Math.min(PAGE_SIZE, count - rows.length)) {
      throw new Error('持股分页总数变化或返回行数不全')
    }
    responses.push({ url, fetchedAt: clock().toISOString(), bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), bodyBase64: bytes.toString('base64') })
    for (const raw of result.data) rows.push(normalize(raw, day, rows.at(-1)?.code ?? ''))
  }
  if (rows.length !== count || rows.every(row => row.ratioPct === null)) throw new Error('持股截面不完整或比例全部为空')
  return { source: 'RPT_MUTUAL_STOCK_HOLDRANKS', asOf: day, rows, responses }
}
