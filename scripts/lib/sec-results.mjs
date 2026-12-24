// 美国公司最近一次业绩公布日：美国证监会 submissions 里 8-K 第 2.02 项（经营业绩）的提交日。
// 外国公司交 6-K，没有分项，认不出业绩，返回 null（页面继续写「日期未知」）。
const DAY_MS = 86_400_000
const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const UA = process.env.SEC_USER_AGENT || 'research-script admin@example.com'
export const submissionsUrl = cik => `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`

/**
 * 有的公司每月经营数据、业绩预告也走 2.02，所以先对准最近一份季报 / 年报（10-Q、10-K）：取它提交前 45 天内最后一次 2.02；
 * 没有就用季报提交日。再往后隔了 60 天以上的 2.02，算下一季业绩已出、季报还没交。
 */
export function latestResultDate(submissions, today) {
  const r = submissions?.filings?.recent
  if (!Array.isArray(r?.form)) return null
  const rows = r.form.map((form, i) => ({ form, date: r.filingDate[i], items: String(r.items?.[i] ?? '') })).filter(x => x.date <= today)
  const newest = list => list.map(x => x.date).sort().at(-1) ?? null
  const results = rows.filter(x => x.form === '8-K' && /\b2\.02\b/.test(x.items))
  const periodic = newest(rows.filter(x => x.form === '10-Q' || x.form === '10-K'))
  if (!periodic) return newest(results)
  const matched = newest(results.filter(x => x.date <= periodic && x.date >= shift(periodic, -45))) ?? periodic
  return newest(results.filter(x => x.date >= shift(matched, 60))) ?? matched
}

/** 逐家查，单家失败跳过；全部失败才算这个源失败。每秒不超过 5 次（证监会上限 10 次） */
export async function fetchSecResults({ companies, today, fetchJson, sleep }) {
  const rows = []
  let failed = 0, lastError
  for (const { code, cik } of companies) {
    try {
      const date = latestResultDate(await fetchJson(submissionsUrl(cik), { headers: { 'User-Agent': UA } }), today)
      if (date) rows.push({ code, date })
    } catch (e) { failed++; lastError = e }
    await sleep(200)
  }
  if (companies.length && failed === companies.length) throw lastError
  return { rows, failed }
}
