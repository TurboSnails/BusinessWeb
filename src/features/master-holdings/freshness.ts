import type { HoldingAction, MasterEntry } from './types'

export type MasterFreshness = {
  level: 'latest' | 'awaiting' | 'stale'
  daysSincePeriod: number | null
}

const DAY_MS = 86_400_000
const utcTime = (date: string): number => Date.parse(`${date}T00:00:00.000Z`)

function addDays(date: string, days: number): string {
  return new Date(utcTime(date) + days * DAY_MS).toISOString().slice(0, 10)
}

/** checkedAt 为整份数据的核验时间；该机构自带核验时间（失败时保留上次成功值）时以机构为准 */
export function freshnessOf(m: MasterEntry, payloadCheckedAt: string, today: string): MasterFreshness {
  const checkedAt = m.checkedAt ?? payloadCheckedAt
  const daysSincePeriod = m.period ? Math.round((utcTime(today) - utcTime(m.period)) / DAY_MS) : null
  if (!m.nextDeadline) return { level: 'awaiting', daysSincePeriod }
  if (today <= m.nextDeadline) return { level: 'latest', daysSincePeriod }
  if (checkedAt >= m.nextDeadline || today <= addDays(m.nextDeadline, 3)) {
    return { level: 'awaiting', daysSincePeriod }
  }
  return { level: 'stale', daysSincePeriod }
}

export function quarterLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(period)
  if (!match) return period
  return `${match[1]}Q${Math.ceil(Number(match[2]) / 3)}`
}

export function actionLabel(prevPeriod: string, period: string, kind: HoldingAction): string {
  if (kind === 'new') return '新进'
  if (kind === 'hold') return '持平'
  const previous = quarterLabel(prevPeriod)
  const current = quarterLabel(period)
  const currentLabel = current.slice(0, 4) === previous.slice(0, 4) ? current.slice(4) : current
  return `${previous}→${currentLabel} ${kind === 'add' ? '加仓' : '减仓'}`
}
