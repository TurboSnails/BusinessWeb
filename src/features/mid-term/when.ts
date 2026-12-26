// 仅对精确到日的计划比较日期。月份、估计日期与待公告项均按研究原文展示。
export function eventDay(when: string, asOf: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return when
  if (/^\d{2}-\d{2}$/.test(when)) return asOf.slice(0, 4) + '-' + when
  return null
}

const pad = (n: number | string) => String(n).padStart(2, '0')
const monthLast = (y: string, m: string) => new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate()
/** 上旬、中旬、下旬、月底各从几号到几号 */
const PART: [RegExp, number, number][] = [[/^上中旬/, 1, 20], [/^中下旬/, 11, 31], [/^上旬/, 1, 10], [/^中旬/, 11, 20], [/^中/, 11, 20], [/^下旬/, 21, 31], [/^底/, 21, 31]]

/** 事情大概落在哪几天：只用来排先后、挑「下一件大事」，不当成准确日期写给读者。看不出范围的返回 null */
export function eventWindow(when: string, asOf: string): { from: string; to: string } | null {
  const day = eventDay(when, asOf)
  if (day) return { from: day, to: day }
  const dated = when.match(/^(\d{4}-\d{2}-)(\d{2})(?: 至 (\d{2}))?/)
  if (dated) return { from: dated[1] + dated[2], to: dated[1] + (dated[3] ?? dated[2]) }
  const yearEnd = when.match(/^(\d{4}) 年底$/)
  if (yearEnd) return { from: `${yearEnd[1]}-12-21`, to: `${yearEnd[1]}-12-31` }
  const month = when.match(/^(\d{4})(?:-(\d{2})| 年 (\d{1,2}) 月) ?(.*)$/)
  if (!month || /^ ?(至|–|-)/.test(month[4])) return null
  const y = month[1], m = pad(month[2] ?? month[3]), last = monthLast(y, m)
  const [, from, to] = PART.find(([re]) => re.test(month[4])) ?? [null, 1, 31]
  return { from: `${y}-${m}-${pad(from)}`, to: `${y}-${m}-${pad(Math.min(to, last))}` }
}

/** 「2027-01-06 至 09」→「1 月 6 日至 9 日」；「2027-01 下旬（日期未确认）」→「1 月下旬」。没写死日子的不补成准确日期 */
export function plainWhen(when: string, asOf: string) {
  const text = (eventDay(when, asOf) ?? when).replace(/（[^）]*）/g, '').trim()
  return text
    .replace(/^\d{4}-(\d{2})-(\d{2})/, (_, m: string, d: string) => `${Number(m)} 月 ${Number(d)} 日`)
    .replace(/^\d{4}-(\d{2})(?= |$)/, (_, m: string) => `${Number(m)} 月`)
    .replace(/^\d{4} 年 /, '')
    .replace(/ 至 (\d{2})$/, (_, d: string) => `至 ${Number(d)} 日`)
    .replace(/月 (?=[上中下底])/, '月')
}
