// 把 scripts/factset-earnings-insight.py 抽出的 FactSet Earnings Insight 周报读数并入 us-market-data.json 的序列。
// 盈利读数每期一个点（同日以周报为准，覆盖早先手工录入的同日值）；前瞻市盈率只追加已有最新日期之后的周报，
// 2026-09 以前每月只取一期的历史（scripts/factset-forward-pe.py 回补）不动，市场雷达的周度口径因此不变。
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const FACTSET_INSIGHT_FILE = fileURLToPath(new URL('../../data-raw/market-radar/factset-earnings-insight.json', import.meta.url))
const QUARTER_CN = { Q1: '一季度', Q2: '二季度', Q3: '三季度', Q4: '四季度' }
const ORDINAL_CN = { first: '一季度', second: '二季度', third: '三季度', fourth: '四季度' }
const MONTH = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 }
const day = date => { const [y, m, d] = date.split('-').map(Number); return `${y} 年 ${m} 月 ${d} 日` }
const quarterCn = label => { const [q, y] = String(label).split(' '); return `${y} 年${QUARTER_CN[q] ?? ''}` }

export function readFactsetInsight(file = FACTSET_INSIGHT_FILE) {
  if (!existsSync(file)) return []
  const rows = JSON.parse(readFileSync(file, 'utf8'))
  return Array.isArray(rows) ? rows.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r?.date)).sort((a, b) => a.date.localeCompare(b.date)) : []
}

function merge(previous, points, meta, { appendOnly = false } = {}) {
  if (!points.length) return previous
  const history = new Map((previous?.history ?? []).map(([d, v]) => [d, v]))
  const after = previous?.history?.at(-1)?.[0] ?? ''
  for (const [d, v] of points) if (!appendOnly || d > after) history.set(d, v)
  const sorted = [...history].sort((a, b) => a[0].localeCompare(b[0]))
  const latest = sorted.at(-1)[0]
  // 最新点不是周报给的（例如更晚的手工录入）时，沿用原有说明
  const own = points.some(([d]) => d === latest)
  const { refreshError, ...rest } = previous ?? {}
  return { ...rest, ...(own ? meta : {}), history: sorted }
}

/** 返回新的 series；rows 为 readFactsetInsight() 的结果。 */
export function applyFactsetInsight(series, rows) {
  if (!rows.length) return series
  const out = { ...series }
  const base = (row, name, scope) => ({ name, unit: '%', source: row.url, scope, frequency: '周频', releasedAt: row.date })
  const latest = pick => [...rows].reverse().find(pick)
  const num = v => typeof v === 'number' && Number.isFinite(v)

  const now = rows.filter(r => num(r.growth) && r.quarter)
  const lastNow = now.at(-1)
  if (lastNow) {
    const blended = lastNow.kind === 'blended'
    out.spxEarningsNow = merge(out.spxEarningsNow, now.map(r => [r.date, r.growth]), base(lastNow,
      `标普 500 ${QUARTER_CN[lastNow.quarter.split(' ')[0]]}盈利同比${blended ? '' : '（预估）'}`,
      `标普 500；FactSet ${day(lastNow.date)}周报，${quarterCn(lastNow.quarter)}${blended ? '已报告与未报告公司预测的混合盈利同比' : '盈利同比预估（财报季开始前全部为分析师预估）'}。每期取周报头条季度，财报季结束后切换到下一季度。`))
  }
  const next = rows.filter(r => num(r.nextGrowth) && r.nextQuarter)
  const lastNext = next.at(-1)
  if (lastNext) {
    out.spxEarningsNextQuarter = merge(out.spxEarningsNextQuarter, next.map(r => [r.date, r.nextGrowth]), base(lastNext,
      `标普 500 ${QUARTER_CN[lastNext.nextQuarter.split(' ')[0]]}盈利增长预期`,
      `标普 500；FactSet ${day(lastNext.date)}周报，${quarterCn(lastNext.nextQuarter)}盈利同比预测（头条季度的下一季）`))
  }
  for (const [key, offset] of [['spxEarningsThisYear', 0], ['spxEarningsNextYear', 1]]) {
    const year = r => String(Number(r.date.slice(0, 4)) + offset)
    const points = rows.filter(r => num(r.cy?.[year(r)])).map(r => [r.date, r.cy[year(r)]])
    const last = latest(r => num(r.cy?.[year(r)]))
    if (last) out[key] = merge(out[key], points, base(last, `标普 500 ${year(last)} 年盈利增长预期`,
      `标普 500；FactSet ${day(last.date)}周报，${year(last)} 年日历年盈利同比预测（每年 1 月起切换到新的一年）`))
  }
  const eps = rows.filter(r => num(r.epsChange?.value))
  const lastEps = eps.at(-1)
  if (lastEps) {
    const { quarter, since } = lastEps.epsChange
    const [month, date] = since.split(' ')
    const year = Number(lastEps.date.slice(0, 4)) - (MONTH[month] > Number(lastEps.date.slice(5, 7)) ? 1 : 0)
    out.spxForwardEpsChange = merge(out.spxForwardEpsChange, eps.map(r => [r.date, r.epsChange.value]), base(lastEps,
      `标普 500 预期 EPS 较${ORDINAL_CN[quarter]}末变化`,
      `标普 500；FactSet ${day(lastEps.date)}周报，未来 12 个月 EPS 估计较 ${year} 年 ${MONTH[month]} 月 ${date} 日变化（每季换一次基准）`))
  }
  const fpe = rows.filter(r => num(r.fpe) && r.fpe > 0)
  const lastFpe = fpe.at(-1)
  if (lastFpe && out.spxFactSetFpe) {
    const { name, unit, scope, frequency } = out.spxFactSetFpe
    out.spxFactSetFpe = merge(out.spxFactSetFpe, fpe.map(r => [r.date, r.fpe]),
      { name, unit, scope, frequency, source: lastFpe.url, releasedAt: lastFpe.date }, { appendOnly: true })
  }
  return out
}
