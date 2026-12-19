import { z } from 'zod'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { object } from './structure'
import type { Datasets } from './types'

const fields = ['gap','impulse','firm','home','ppi','m1','m2'] as const
type Key = typeof fields[number]
const monthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  ...Object.fromEntries(fields.map(k => [k,z.number().finite().optional()])) as Record<Key,z.ZodOptional<z.ZodNumber>>,
})
export const moneySchema = z.object({
  months: z.array(monthSchema).min(1).max(24),
  failed: z.boolean(),
  flow: z.string().regex(/^https:\/\/www\.pbc\.gov\.cn\/diaochatongjisi\/attachDir\/[\d/]+\.htm$/).optional(),
  loans: z.string().regex(/^https:\/\/www\.pbc\.gov\.cn\/diaochatongjisi\/attachDir\/[\d/]+\.htm$/).optional(),
})
export type MoneyCredit = z.infer<typeof moneySchema>
type Month = MoneyCredit['months'][number]
const creditRow = z.tuple([monthSchema.shape.month, z.number().finite(), z.number().positive(), z.number().positive()])
const shift = (ym: string, n: number) => new Date(Date.UTC(+ym.slice(0,4), +ym.slice(5)-1+n, 1)).toISOString().slice(0,7)
const round = (n: number) => Math.round(n * 100) / 100

export function buildMoneyCredit(data: Datasets, day: string): MoneyCredit | undefined {
  const market = object(object(data['cn-market-data']).series)
  const credit = object(data['cn-money-credit'])
  const years = object(credit.years)
  const amounts = new Map<string,z.infer<typeof creditRow>>()
  let failed = false
  for (const [year, source] of Object.entries(years)) {
    const rows = z.array(creditRow).safeParse(object(source).months)
    if (!rows.success) { failed = true; continue }
    for (const row of rows.data) if (row[0].startsWith(year + '-') && row[0] < day.slice(0,7)) amounts.set(row[0], row)
  }
  function monthly(key: string) {
    const source = object(market[key])
    if (source.refreshError) failed = true
    const map = new Map<string,number>()
    if (Array.isArray(source.history)) for (const row of source.history) {
      if (Array.isArray(row) && isCalendarDate(row[0]) && row[0] <= day && Number.isFinite(row[1])) map.set(row[0].slice(0,7),row[1])
    }
    return map
  }
  const m1 = monthly('cnM1Yoy'), m2 = monthly('cnM2Yoy'), ppi = monthly('cnPpi')
  const end = [...m1.keys(), ...m2.keys(), ...ppi.keys(), ...amounts.keys()].sort().at(-1)
  if (!end) return
  const months: Month[] = Array.from({length:24}, (_, i) => {
    const month = shift(end, i-23)
    // 2025 年起 M1 修订，旧口径不与新口径连线。
    const a = month >= '2025-01' ? m1.get(month) : undefined
    const b = m2.get(month)
    const item: Month = { month, m1:a, m2:b, ppi:ppi.get(month) }
    if (a !== undefined && b !== undefined) item.gap = round(a-b)
    const now = amounts.get(month), base = amounts.get(shift(month,-12))
    if (now && base) {
      item.firm = round((now[2]/base[2]-1)*100)
      item.home = round((now[3]/base[3]-1)*100)
    }
    const gdp = object(credit.gdp)[Number(month.slice(0,4))-1]
    const flows = Array.from({length:24}, (_, j) => amounts.get(shift(month,-j))?.[1])
    if (typeof gdp === 'number' && gdp > 0 && flows.every((v): v is number => v !== undefined)) {
      item.impulse = round(flows.reduce((sum, v, j) => sum + (j<12 ? v : -v),0)/gdp*100)
    }
    return item
  })
  const latest = object(years[end.slice(0,4)])
  const validated = moneySchema.safeParse({ months, failed, flow: latest.flow, loans: latest.loans })
  return validated.success ? validated.data : undefined
}

export function difference(rows: Month[], key: Key, n: number) {
  const now = rows.at(-1)?.[key], previous = rows.at(-1-n)?.[key]
  if (now !== undefined && previous !== undefined) return round(now-previous)
}

export function gapState(rows: Month[]) {
  const value = rows.at(-1)?.gap
  const d = difference(rows,'gap',1)
  const prev = difference(rows.slice(0,-1),'gap',1)
  if (value === undefined || d === undefined || prev === undefined) return { tone:'unknown', label:'等待完整数据' } as const
  if (d < 0 && prev < 0 && value < 0) return { tone:'risk', label:'负差连续扩大' } as const
  if (d > 0 && prev > 0 && value > 0) return { tone:'support', label:'正差连续扩大' } as const
  if (d < 0 && prev < 0 && value > 0) return { tone:'watch', label:'正差连续收窄' } as const
  if (d > 0 && prev > 0 && value < 0) return { tone:'watch', label:'负差连续收窄' } as const
  if (value < 0) return { tone:'watch', label:d < 0 ? '负差再度扩大' : d > 0 ? '负差有所收窄' : '负差持平' } as const
  return { tone:'neutral', label:value === 0 ? '增速持平' : '正差波动' } as const
}
