// The exchanges' full Southbound lists. Published adjustment notices take precedence.
import { createHash } from 'node:crypto'

const SSE_LIST = 'https://www.sse.com.cn/services/hkexsc/disclo/eligible/'
const SZSE_LIST = 'https://www.szse.cn/szhk/hkbussiness/underlylist/'
const SSE_QUERY = 'https://query.sse.com.cn/commonQuery.do'
const SZSE_QUERY = 'https://www.szse.cn/api/report/ShowReport/data'
const SSE_REPORT = 'COMMON_SSE_JYFW_HGT_XXPL_BDZQQD_L'
const SZSE_REPORT = 'SGT_GGTBDQD'

function shPageUrl(page) {
  return SSE_QUERY + '?' + new URLSearchParams({
    sqlId: SSE_REPORT,
    isPagination: 'true',
    'pageHelp.pageSize': '1000',
    'pageHelp.pageNo': String(page),
    'pageHelp.beginPage': String(page),
    'pageHelp.cacheSize': '1',
    'pageHelp.endPage': String(page),
    keyword: '',
  })
}

function szPageUrl(page) {
  return SZSE_QUERY + '?' + new URLSearchParams({
    SHOWTYPE: 'JSON',
    CATALOGID: SZSE_REPORT,
    TABKEY: 'tab1',
    PAGENO: String(page),
  })
}

function officialDate(value) {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('官方名单日期格式异常')
  }
  const date = new Date(value)
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('官方名单日期无效')
  }
  return value
}

function securityCode(value) {
  if (typeof value !== 'string' || !/^\d{5}$/.test(value) || value === '00000') {
    throw new Error('官方名单证券代码无效')
  }
  return value
}

const label = value => typeof value === 'string' ? value.trim() || null : null

function parseSh(body) {
  if (body?.sqlId !== SSE_REPORT || !Array.isArray(body.result) || !body.pageHelp) {
    throw new Error('沪市官方名单格式异常')
  }
  const { pageNo, pageCount, pageSize, total } = body.pageHelp
  const asOf = officialDate(body.result[0]?.UPDATE_DATE)
  const rows = body.result.map(row => {
    if (officialDate(row.UPDATE_DATE) !== asOf) throw new Error('沪市官方名单页内日期不一致')
    // The public full list currently reports flag 1 for every row. Stop on a
    // new flag until the exchange's buy-eligibility meaning can be verified.
    const tradeFlag = label(row.TRADE_FLAG)
    if (tradeFlag !== '1') throw new Error('沪市官方名单出现未验证的交易标志')
    return {
      code: securityCode(row.SECURITY_CODE),
      nameZh: label(row.ABBR_CN),
      nameEn: label(row.ABBR_EN),
      securityType: label(row.SECURITY_TYPE),
      tradeFlag,
    }
  })
  return { asOf, pageNo, pageCount, pageSize, total, rows }
}

function parseSz(body) {
  const tables = Array.isArray(body)
    ? body.filter(entry => entry?.metadata?.catalogid === SZSE_REPORT && entry.metadata.tabkey === 'tab1')
    : []
  const [table] = tables
  if (tables.length !== 1 || table.error || !Array.isArray(table.data) || table.metadata.cols?.zqdm !== '证券代码') {
    throw new Error('深市官方名单格式异常')
  }
  const { pageno: pageNo, pagecount: pageCount, pagesize: pageSize, recordcount: total, subname } = table.metadata
  const rows = table.data.map(row => ({
    code: securityCode(row.zqdm),
    nameZh: label(row.zqjc),
    nameEn: label(row.zqywjc),
    securityType: null,
  }))
  return { asOf: officialDate(subname), pageNo, pageCount, pageSize, total, rows }
}

async function fetchChannel({ source, pageUrl, parse }, fetchImpl, clock) {
  const url = pageUrl(1)
  const responses = []
  const rows = new Map()
  let first
  let fetchedAt = null
  try {
    for (let page = 1; page <= (first?.pageCount ?? 1); page++) {
      const requestUrl = pageUrl(page)
      const response = await fetchImpl(requestUrl, {
        headers: { accept: 'application/json', referer: source },
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) throw new Error(`官方名单第 ${page} 页 HTTP ${response.status}`)
      const expectedOrigin = new URL(requestUrl).origin
      if (response.url && new URL(response.url).origin !== expectedOrigin) {
        throw new Error('官方名单响应来自意外的站点')
      }
      const raw = Buffer.from(await response.arrayBuffer())
      fetchedAt = clock().toISOString()
      let body
      try {
        body = JSON.parse(raw.toString('utf8'))
      } catch {
        throw new Error(`官方名单第 ${page} 页没有返回 JSON`)
      }
      const current = parse(body)
      first ??= current
      const { pageNo, pageCount, pageSize, total, asOf } = current
      if (pageNo !== page || !Number.isInteger(pageSize) || pageSize < 1 ||
          !Number.isInteger(total) || total < 1 || pageCount !== Math.ceil(total / pageSize) || pageCount > 250 ||
          pageCount !== first.pageCount || pageSize !== first.pageSize || total !== first.total || asOf !== first.asOf ||
          current.rows.length !== Math.min(pageSize, total - (page - 1) * pageSize)) {
        throw new Error(`官方名单第 ${page} 页与分页元数据不一致`)
      }
      for (const row of current.rows) {
        if (rows.has(row.code)) throw new Error('官方名单证券代码重复')
        rows.set(row.code, row)
      }
      responses.push({
        url: requestUrl,
        fetchedAt,
        sha256: createHash('sha256').update(raw).digest('hex'),
        bytes: raw.length,
        bodyBase64: raw.toString('base64'),
      })
    }
    return {
      status: 'ok', source, url, asOf: first.asOf, fetchedAt, responses,
      rows: [...rows.values()].sort((a, b) => a.code.localeCompare(b.code)),
    }
  } catch (error) {
    return { status: 'failed', source, url, asOf: null, fetchedAt, rows: [], responses: [], error: error.message }
  }
}

/**
 * Return separate, current exchange observations. An observation's asOf is
 * the date reported by its exchange, not an inferred trading effective date.
 * An unavailable or inconsistent channel never returns a partial roster.
 */
export async function fetchEligibility({ fetchImpl = fetch, clock = () => new Date() } = {}) {
  const [sh, sz] = await Promise.all([
    fetchChannel({ source: SSE_LIST, pageUrl: shPageUrl, parse: parseSh }, fetchImpl, clock),
    fetchChannel({ source: SZSE_LIST, pageUrl: szPageUrl, parse: parseSz }, fetchImpl, clock),
  ])
  return { sh, sz }
}
