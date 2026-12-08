// 美联储 H.10（外汇汇率）原页兜底。FRED 的 DEX* 序列就是 H.10，但 FRED 偶尔几周不同步
// （2026-12：FRED DEXHKUS 停在 11-23，美联储 12-07 发布的 H.10 已到 12-04）。
// 这里只读 H.10 周报网页表格里某一国家的一行，用来补 FRED 最后一天之后的日子；同一来源、同一口径（纽约中午买入价）。
//
// 当期页：https://www.federalreserve.gov/releases/h10/current/default.htm
// 往期页：https://www.federalreserve.gov/releases/h10/YYYYMMDD/（YYYYMMDD 为发布日，通常周一，遇假日顺延）

export const H10_CURRENT_URL = 'https://www.federalreserve.gov/releases/h10/current/default.htm'
export const h10ReleaseUrl = ymd => `https://www.federalreserve.gov/releases/h10/${ymd.replaceAll('-', '')}/`

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const pad = n => String(n).padStart(2, '0')
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

/** 发布日（ISO）；页内写作 "Release Date: December 7, 2026" */
export function parseH10ReleaseDate(html) {
  const m = text(html).match(/Release Date:\s*([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4})/)
  const month = m && MONTHS[m[1].slice(0, 3).toLowerCase()]
  if (!month) throw new Error('H.10 页面无发布日期')
  return `${m[3]}-${pad(month)}-${pad(Number(m[2]))}`
}

/**
 * 读 H.10 周报表格中某国家（如 'HONG KONG'）一行，返回 [[date, value], ...]（升序）。
 * 表头日期只有月日（"Nov. 30"），年份按发布日推：月份晚于发布月的属上一年（1 月发布的表里含 12 月）。
 * 'ND'（无数据，如美国假日）跳过。
 */
export function parseH10Row(html, country) {
  const release = parseH10ReleaseDate(html)
  const [ry, rm] = release.split('-').map(Number)
  const head = html.match(/<thead>([\s\S]*?)<\/thead>/i)?.[1] ?? ''
  const dates = [...head.matchAll(/<th[^>]*id="(a\d+)"[^>]*>([\s\S]*?)<\/th>/gi)].flatMap(([, id, cell]) => {
    const m = text(cell).match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})$/)
    const month = m && MONTHS[m[1].toLowerCase()]
    if (!month) return []
    const year = month > rm ? ry - 1 : ry
    return [[id, `${year}-${pad(month)}-${pad(Number(m[2]))}`]]
  })
  if (!dates.length) throw new Error('H.10 表头无日期列')
  const rowRe = new RegExp(`<th[^>]*>\\s*\\*?${country.replace(/\s+/g, '\\s+')}\\s*</th>([\\s\\S]*?)</tr>`, 'i')
  const row = html.match(rowRe)?.[1]
  if (!row) throw new Error(`H.10 页面无 ${country} 一行`)
  const cells = new Map([...row.matchAll(/<td[^>]*headers="(a\d+)[^"]*"[^>]*>([\s\S]*?)<\/td>/gi)].map(([, id, v]) => [id, text(v)]))
  return dates.flatMap(([id, date]) => {
    const value = Number(cells.get(id))
    return cells.get(id) && Number.isFinite(value) ? [[date, value]] : []
  })
}

/**
 * 从当期 H.10 往回取，直到覆盖 after（不含）之后的所有日子，最多 maxReleases 期。
 * get(url) 返回网页文本；往期页按「本期发布日 −7 天」试，再试 −8、−6、−5 天（任一期遇假日顺延）。
 * 返回 after 之后的 [[date, value], ...]（升序、去重）。
 */
export async function fetchH10Since(get, country, after, { maxReleases = 4 } = {}) {
  const found = new Map()
  let html = await get(H10_CURRENT_URL)
  for (let i = 0; i < maxReleases; i++) {
    const rows = parseH10Row(html, country)
    for (const [d, v] of rows) if (d > after) found.set(d, v)
    if (!rows.length || rows[0][0] <= after || i === maxReleases - 1) break
    const release = parseH10ReleaseDate(html)
    html = null
    for (const shift of [7, 8, 6, 5]) {
      const d = new Date(`${release}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() - shift)
      try {
        const page = await get(h10ReleaseUrl(d.toISOString().slice(0, 10)))
        if (/Release Date:/i.test(page)) { html = page; break }
      } catch { /* 该日无发布，试下一天 */ }
    }
    if (!html) break
  }
  return [...found].sort((a, b) => a[0].localeCompare(b[0]))
}

/** FRED 行（[[date, value]]）之后接上 H.10 原页的新日子；FRED 已有的日子不动 */
export function appendAfter(rows, extra) {
  const last = rows.at(-1)?.[0] ?? ''
  return [...rows, ...extra.filter(([d]) => d > last)]
}
