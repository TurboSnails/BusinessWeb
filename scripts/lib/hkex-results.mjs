// 港交所披露易「公告标题搜索」：全市场的业绩公告（全年 / 中期 / 季度），每类一次请求，不逐家查。
// 只取公告日期，用来判断公司研究是不是写在最近一次财报之前；不读公告内容。
const SEARCH = 'https://www1.hkexnews.hk/search/titleSearchServlet.do'
/** 披露易二级分类：Final Results / Interim Results / Quarterly Results */
export const RESULT_CODES = ['13300', '13400', '13600']
const ROWS = 5000
/** 母公司代子公司、联营公司发的业绩不算自己的 */
const OTHERS = /subsidiar|associated? compan|controlled/i

export const resultsUrl = (code, from, to) => `${SEARCH}?${new URLSearchParams({
  sortDir: '0', sortByOptions: 'DateTime', category: '0', market: 'SEHK', stockId: '-1', documentType: '-1',
  fromDate: from.replaceAll('-', ''), toDate: to.replaceAll('-', ''), title: '', searchType: '1',
  t1code: '10000', t2Gcode: '3', t2code: code, rowRange: String(ROWS), lang: 'E',
})}`

/** @returns {{ code: string, date: string }[]} 一条公告可能对应两个代码（港元、人民币柜台） */
export function parseHkexResults(text) {
  const body = JSON.parse(text)
  const rows = typeof body.result === 'string' && body.result !== 'null' ? JSON.parse(body.result) : []
  if (body.hasNextRow || rows.length < (body.recordCnt ?? 0)) throw new Error(`披露易业绩公告没有取全：${rows.length} / ${body.recordCnt}`)
  return rows.flatMap(r => {
    const d = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(r.DATE_TIME ?? '')
    if (!d || OTHERS.test(r.TITLE ?? '')) return []
    return (String(r.STOCK_CODE ?? '').match(/\d{5}/g) ?? []).map(code => ({ code, date: `${d[3]}-${d[2]}-${d[1]}` }))
  })
}

export async function fetchHkexResults({ from, to, fetchText }) {
  const out = []
  for (const code of RESULT_CODES) out.push(...parseHkexResults(await fetchText(resultsUrl(code, from, to))))
  if (!out.length) throw new Error('披露易业绩公告为空或格式变化')
  return out
}
