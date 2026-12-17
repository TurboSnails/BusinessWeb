// 年报 / TTM 财务事实：有精确期末才出绝对值；唯一相邻上年（end 严格 null）可作同比基数，不猜期末、不单独出上年事实。
import type { FinancialHistoryView, HistoryPeriod, N } from '../research-hub/financialHistory'
import type { Fact, Metric, ReportSource } from './reportTypes'
import { validDay } from './types'

const CCY = new Set(['CNY', 'HKD', 'USD'])
const finite = (v: N): v is number => typeof v === 'number' && Number.isFinite(v)
const dayOf = (v: string | null | undefined): string | null => {
  if (typeof v !== 'string' || !v.trim()) return null
  if (validDay(v)) return v
  return /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v)) && validDay(v.slice(0,10)) ? v.slice(0,10) : null
}
const ccyOk = (v: string | null | undefined): v is string => typeof v === 'string' && CCY.has(v)

function validFx(
  fx: FinancialHistoryView['fx'],
  from: string,
  to: string,
): boolean {
  if (!fx) return false
  return fx.from === from
    && typeof fx.rate === 'number'
    && Number.isFinite(fx.rate)
    && fx.rate > 0
    && dayOf(fx.date) !== null
    && ccyOk(to)
}

type Row = {
  period: HistoryPeriod
  end: string
  window: 'annual' | 'ttm'
  key: string
  year: number | null
}

function sharedNote(view: FinancialHistoryView): string {
  const parts: string[] = []
  const filing = view.filingCurrency
  const amount = view.amountCurrency
  if (view.fx && filing && amount && filing !== amount) {
    const src = view.fx.src ? `，${view.fx.src}` : ''
    parts.push(`折算 1 ${view.fx.from} = ${view.fx.rate} ${amount}（${view.fx.date}${src}）`)
  }
  if (view.ah) parts.push(`A+H 财务取自 A 股 ${view.ah.code} 折算`)
  return parts.join('。')
}

function noteOf(view: FinancialHistoryView, metric: Metric, extras: string[] = []): string {
  const parts = [sharedNote(view), ...extras].filter(Boolean)
  if (metric === 'fcf') parts.push('按站内 FCFF 公式计算，含股权激励和利息调整。')
  return [...new Set(parts)].join('。')
}

function yoy(cur: number, base: number): { value: number; tip: string | null } | null {
  if (!(base > 0) || !Number.isFinite(cur)) return null
  const value = ((cur - base) / base) * 100
  if (!Number.isFinite(value)) return null
  return { value, tip: cur < 0 ? '本期转亏' : null }
}

function endMatchesLabel(end: string, label: string): boolean {
  return end.startsWith(`${label}-`) || end.slice(0, 4) === label
}

function pushAmount(
  facts: Fact[],
  base: Omit<Fact, 'metric' | 'value' | 'unit'>,
  metric: Metric,
  raw: N,
  ccy: string,
  view: FinancialHistoryView,
): void {
  if (!finite(raw)) return
  if (metric === 'fcf' && view.financial) return
  facts.push({
    ...base,
    metric,
    value: raw / 1e8,
    unit: `亿${ccy}`,
    note: noteOf(view, metric),
  })
}

export function annualFacts(view: FinancialHistoryView, today: string): ReportSource {
  if (!validDay(today) || view.status !== 'ok') return { facts: [] }

  const fetched = dayOf(view.fetchedAt)
  const asOf = dayOf(view.asOf)
  if (!fetched || !asOf || fetched > today || asOf > today) return { facts: [] }

  const amount = view.amountCurrency
  const filing = view.filingCurrency ?? amount
  if (!ccyOk(amount) || !filing || !/^[A-Z]{3}$/.test(filing)) return { facts: [], warning:'财报币种待核。' }
  if (view.fxGap || (view.fx && view.fx.date > today)) return { facts: [], warning:'汇率缺失或日期待核。' }
  if (filing !== amount && !validFx(view.fx, filing, amount)) return { facts: [] }

  // 年报标签计数：重复年份整组拒绝（含仅作基数的上年）。
  const annualByLabel = new Map<string, HistoryPeriod[]>()
  for (const p of view.periods) {
    if (p.kind !== 'annual' || !/^\d{4}$/.test(p.label)) continue
    const list = annualByLabel.get(p.label) ?? []
    list.push(p)
    annualByLabel.set(p.label, list)
  }
  const uniqueAnnual = new Map<string, HistoryPeriod>()
  for (const [label, list] of annualByLabel) {
    if (list.length !== 1) continue
    uniqueAnnual.set(label, list[0]!)
  }

  const rows: Row[] = []
  const ttmEnds = new Map<string, number>()
  for (const p of view.periods) {
    if (p.kind === 'ttm') {
      const end = dayOf(p.end)
      if (!end) continue
      ttmEnds.set(end, (ttmEnds.get(end) ?? 0) + 1)
    }
  }

  for (const p of view.periods) {
    const end = dayOf(p.end)
    if (!end) continue
    if (!(end <= fetched && fetched <= today && end <= asOf && asOf <= today)) continue

    if (p.kind === 'annual') {
      if (!/^\d{4}$/.test(p.label) || !uniqueAnnual.has(p.label)) continue
      if (!endMatchesLabel(end, p.label)) continue
      rows.push({ period: p, end, window: 'annual', key: p.label, year: Number(p.label) })
      continue
    }
    if (p.kind === 'ttm') {
      if ((ttmEnds.get(end) ?? 0) !== 1) continue
      rows.push({ period: p, end, window: 'ttm', key: end, year: null })
    }
  }

  const ccy = amount
  const source = view.sourceUrl?.trim() || 'dcf-prefill'
  const facts: Fact[] = []
  const acceptedAnnual = new Map<number, Row>()

  for (const row of rows) {
    const base = {
      window: row.window,
      period: row.key,
      end: row.end,
      disclosed: null as string | null,
      asOf,
      source,
      note: '',
    }
    const p = row.period
    pushAmount(facts, base, 'revenue', p.revenue, ccy, view)
    pushAmount(facts, base, 'profit', p.netIncome, ccy, view)
    pushAmount(facts, base, 'ocf', p.ocf, ccy, view)
    pushAmount(facts, base, 'fcf', p.fcf, ccy, view)

    if (finite(p.revenue) && p.revenue > 0) {
      const margin = finite(p.netMargin) ? p.netMargin : finite(p.netIncome) ? p.netIncome / p.revenue : null
      if (finite(margin)) {
        facts.push({
          ...base,
          metric: 'margin',
          value: margin * 100,
          unit: '%',
          note: noteOf(view, 'margin'),
        })
      }
    }
    if (row.window === 'annual' && row.year != null) acceptedAnnual.set(row.year, row)
  }

  // 同比：本期须有精确期末；基数为相邻唯一上年——有期末则用已接受行，否则仅当 end 严格为 null 时用标签年作基数。
  for (const [year, cur] of [...acceptedAnnual.entries()].sort((a, b) => a[0] - b[0])) {
    const prevYear = year - 1
    let prior: HistoryPeriod | null = null
    let labelOnly = false
    const prevRow = acceptedAnnual.get(prevYear)
    if (prevRow) {
      prior = prevRow.period
    } else {
      const cand = uniqueAnnual.get(String(prevYear))
      if (cand && cand.end === null) {
        prior = cand
        labelOnly = true
      }
    }
    if (!prior) continue

    const baseNote = labelOnly ? '上年只有年度标签，未推断期末' : null
    const mk = (metric: 'revenueGrowth' | 'profitGrowth', curV: N, priorV: N) => {
      if (!finite(curV) || !finite(priorV)) return
      const g = yoy(curV, priorV)
      if (!g) return
      const extras = [year+' 年与 '+prevYear+' 年对比，基数 '+(priorV/1e8).toLocaleString('zh-CN',{maximumSignificantDigits:10})+' 亿 '+amount, baseNote, g.tip].filter((x): x is string => Boolean(x))
      facts.push({
        window: 'annual',
        period: String(year),
        end: cur.end,
        disclosed: null,
        asOf,
        metric,
        value: g.value,
        unit: '%',
        source,
        note: noteOf(view, metric, extras),
      })
    }
    mk('revenueGrowth', cur.period.revenue, prior.revenue)
    mk('profitGrowth', cur.period.netIncome, prior.netIncome)
  }

  facts.sort(
    (a, b) =>
      a.window.localeCompare(b.window) ||
      a.period.localeCompare(b.period) ||
      a.metric.localeCompare(b.metric),
  )
  return { facts }
}
