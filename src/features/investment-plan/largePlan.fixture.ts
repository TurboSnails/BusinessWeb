// 测试用：构造恰好 targetBytes 的有效 PlanDocument 原文（供 schema / backup / plan-sync 边界测试）。
import { createEmptyPlan } from './types'

type TextSlot = { current: number; max: number; write: (length: number) => void }

const NOW = '2026-11-14T12:00:00.000Z'

export function largeRawDocument(
  schemaVersion: 1 | 2 | 3,
  targetBytes: number,
  rowsPerHistory: number,
  now: string = NOW,
): Record<string, unknown> {
  const raw = JSON.parse(JSON.stringify(createEmptyPlan(now, `plan-large-v${schemaVersion}`))) as Record<string, unknown>
  const slots: TextSlot[] = []
  const slot = (obj: Record<string, unknown>, key: string, current: number, max: number): void => {
    slots.push({ current, max, write: length => { obj[key] = 'x'.repeat(length) } })
  }
  const allocation = (id: string): Record<string, unknown> => {
    const riskTags = Array.from({ length: 8 }, (_, i) => `t${i}`)
    riskTags.forEach((_value, i) => {
      slots.push({
        current: 2,
        max: 32,
        write: length => { riskTags[i] = `${'x'.repeat(length - 2)}t${i}` },
      })
    })
    const row: Record<string, unknown> = {
      id,
      label: 'x',
      targetBps: null,
      relativeBandBps: null,
      mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
      riskTags,
      ...(schemaVersion === 2
        ? { exposure: { currency: null, market: null } }
        : schemaVersion === 3
          ? { exposure: { currency: null, market: null, sector: null }, holding: null }
          : {}),
    }
    slot(row, 'label', 1, 80)
    return row
  }

  raw.schemaVersion = schemaVersion
  raw.core = Array.from({ length: 200 }, (_, i) => allocation(`core-${i}`))
  raw.research = []
  const annualReviews: Record<string, unknown>[] = Array.from({ length: 20 }, (_, i) => {
    const review: Record<string, unknown> = {
      id: `annual-${i}`,
      year: 2026,
      at: now,
      followedRules: '',
      changedNeeds: '',
      nextVerification: '',
    }
    for (const key of ['followedRules', 'changedNeeds', 'nextVerification']) slot(review, key, 0, 1000)
    return review
  })
  raw.annualReviews = annualReviews
  const history: Record<string, unknown>[] = []
  raw.history = history
  const bytes = (): number => new TextEncoder().encode(JSON.stringify(raw)).length
  const remaining = (): number => targetBytes - bytes()
  const capacity = (): number => slots.reduce((sum, s) => sum + s.max - s.current, 0)

  while (remaining() < 0 || remaining() > capacity()) {
    if (history.length >= 100 || remaining() < 0) {
      throw new Error(`无法构造指定大小的有效计划：${bytes()} / ${targetBytes}，可填充 ${capacity()}`)
    }
    const record: Record<string, unknown> = {
      id: `history-${history.length}`,
      scheduleId: null,
      scheduledDate: null,
      checkedAt: now,
      asOf: '2026-11-01',
      outcome: 'no-action',
      note: '',
      snapshot: {
        funding: { core: null, research: null, reserve: null, confirmedAt: null },
        core: Array.from({ length: rowsPerHistory }, (_, i) => allocation(`snapshot-core-${i}`)),
        coreTotalOnly: null,
        research: [],
        researchTotalOnly: null,
        reserve: { value: null, asOf: null, source: 'manual', verifiedAt: null },
      },
    }
    slot(record, 'note', 0, 1000)
    history.push(record)
  }

  let padding = remaining()
  for (const s of slots) {
    const next = s.current + Math.min(padding, s.max - s.current)
    s.write(next)
    padding -= next - s.current
    s.current = next
  }
  if (padding !== 0 || bytes() !== targetBytes) throw new Error('计划边界构造失败')
  return raw
}
