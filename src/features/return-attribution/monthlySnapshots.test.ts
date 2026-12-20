// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { example } from './book'
import { calculate } from './engine'
import { historicalLedger, ledgerFingerprint, monthlyReturns, readSnapshots, saveSnapshot, SNAPSHOT_KEY } from './monthlySnapshots'
import { STORAGE_KEY } from './storage'
import type { Entry, Ledger } from './types'

const deposit = (id: string, date: string, amount: string): Entry =>
  ({ id, date, amount, kind: 'deposit', currency: 'CNY', rate: '1', fee: '0.00', tax: '0.00' })
const jan: Ledger = {
  version: 1, asOf: '2026-01-31', rates: {}, entries: [deposit('a', '2026-01-01', '1000.00')], marks: [],
}
function write(ledger: Ledger, overwrite = false) {
  const ledgerRaw = JSON.stringify(ledger)
  localStorage.setItem(STORAGE_KEY, ledgerRaw)
  return saveSnapshot(localStorage, ledger, { ledgerRaw, archiveRaw: localStorage.getItem(SNAPSHOT_KEY), today: '2026-12-31', overwrite })
}
beforeEach(() => localStorage.clear())

describe('月末估值快照', () => {
  it('按精确人民币分保存证券、现金、份额、原币单价及汇率，可还原历史估值', () => {
    const snapshot = write(example).snapshots[0]
    expect(snapshot.totals).toEqual({ securities: '438000', cash: '720480', ending: '1158480' })
    expect(snapshot.positions).toEqual([{ symbol: 'ABC', currency: 'USD', shares: '6', price: '100.00000000', valueFen: '60000', valueCnyFen: '438000' }])
    expect(snapshot.fx).toEqual({ CNY: '1', USD: '7.3' })
    expect(snapshot.savedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    const later = { ...example, asOf: '2026-07-31', entries: [...example.entries, deposit('later', '2026-07-01', '123.00')] }
    const back = historicalLedger(later, snapshot)
    expect(calculate(back).totals).toEqual(calculate(example).totals)
    expect(readSnapshots(localStorage).snapshots).toEqual([snapshot])
  })

  it('同月仅在确认时替换，校验失败、原账本或快照已变化时保留原文', () => {
    const original = write(jan)
    expect(() => write({ ...jan, asOf: '2026-01-30' })).toThrow(/确认覆盖/)
    expect(localStorage.getItem(SNAPSHOT_KEY)).toBe(original.raw)
    const saved = write({ ...jan, asOf: '2026-01-30' }, true)
    expect(saved.snapshots.map(s => s.asOf)).toEqual(['2026-01-30'])
    expect(() => write({ ...example, marks: [] })).toThrow(/补齐/)
    const ledgerRaw = localStorage.getItem(STORAGE_KEY)
    expect(() => saveSnapshot(localStorage, jan, { ledgerRaw, archiveRaw: original.raw, today: jan.asOf, overwrite: true })).toThrow(/更改/)
    expect(() => saveSnapshot(localStorage, jan, { ledgerRaw: 'outdated', archiveRaw: saved.raw, today: jan.asOf, overwrite: true })).toThrow(/更改/)
    expect(localStorage.getItem(SNAPSHOT_KEY)).toBe(saved.raw)
  })

  it('240 个月满额仍可重核已有月份，新增月份不会挤掉历史', () => {
    const first = write(jan).snapshots[0]
    const months = Array.from({ length: 240 }, (_, i) => {
      const month = new Date(Date.UTC(2006, i, 1)).toISOString().slice(0, 7)
      return { ...first, month, asOf: month + '-28' }
    })
    const full = JSON.stringify({ version: 1, snapshots: months })
    localStorage.setItem(SNAPSHOT_KEY, full)
    expect(() => write(jan)).toThrow(/240/)
    expect(localStorage.getItem(SNAPSHOT_KEY)).toBe(full)
    const last = { ...jan, asOf: '2025-12-31', entries: [deposit('start', '2025-12-01', '1000.00')] }
    expect(write(last, true).snapshots).toHaveLength(240)
  })

  it('损坏 JSON、重复月份、汇总不符及无效持仓均拒绝覆盖', () => {
    const row = write(example).snapshots[0]
    for (const bad of ['{', JSON.stringify({ version: 2, snapshots: [] }),
      JSON.stringify({ version: 1, snapshots: [row, row] }),
      JSON.stringify({ version: 1, snapshots: [{ ...row, totals: { ...row.totals, ending: '1' } }] }),
      JSON.stringify({ version: 1, snapshots: [{ ...row, positions: [{ ...row.positions[0], valueCnyFen: '10' }] }] }),
    ]) {
      localStorage.setItem(SNAPSHOT_KEY, bad)
      expect(() => write(example, true)).toThrow(/损坏/)
      expect(localStorage.getItem(SNAPSHOT_KEY)).toBe(bad)
    }
  })

  it('按实际估值日和期中入金计权，含闰月、期末出金，缺月不跨月拼接', () => {
    const start = { ...jan, asOf: '2024-01-31', entries: [deposit('a', '2024-01-30', '1000.00')] }
    write(start)
    const feb = {
      ...start, asOf: '2024-02-29', entries: [...start.entries, deposit('b', '2024-02-14', '600.00'),
        { ...deposit('c', '2024-02-28', '80.00'), kind: 'dividend' as const, symbol: 'ABC' },
        { ...deposit('d', '2024-02-29', '20.00'), kind: 'withdraw' as const }],
    }
    const saved = write(feb)
    const rows = monthlyReturns(feb, saved.snapshots, calculate(feb).flows)
    expect(rows).toHaveLength(12)
    expect(rows[0]).toMatchObject({ month: '2024-02', beginning: 100000n, net: 58000n, ending: 166000n, status: '已核对' })
    expect(rows[0].rate).toBeCloseTo(80 / (1000 + 600 * 15 / 29), 12)
    expect(rows[1]).toMatchObject({ month: '2024-01', beginning: null, ending: 100000n, rate: null, status: '缺' })
    const april = { ...feb, asOf: '2024-04-30' }
    const missing = monthlyReturns(april, write(april).snapshots, calculate(april).flows)
    expect(missing.slice(0, 2).map(r => r.rate)).toEqual([null, null])
    expect(missing[1].ending).toBeNull()
  })

  it('按流水前缀标记待重核，后续流水不会使前月失效，历史持仓价格不从当前估值回填', () => {
    write(jan)
    const feb = { ...jan, asOf: '2026-02-28', entries: [...jan.entries, deposit('b', '2026-02-01', '99.00')] }
    const { snapshots } = write(feb)
    const backfilled = { ...feb, entries: [...feb.entries, deposit('c', '2026-02-28', '1.00')] }
    const review = monthlyReturns(backfilled, snapshots, calculate(backfilled).flows)
    expect(review[0]).toMatchObject({ status: '待重核', rate: null, staleEnd: true })
    expect(review[1].staleEnd).toBe(false)
    const edit = { ...feb, entries: [{ ...jan.entries[0], amount: '1.00' }, feb.entries[1]] }
    expect(monthlyReturns(edit, snapshots, calculate(edit).flows).slice(0, 2).every(s => s.staleEnd)).toBe(true)
    expect(ledgerFingerprint({ ...jan, rates: { USD: '7.1' } }, jan.asOf)).toBe(snapshots[0].ledgerFingerprint)
    expect(ledgerFingerprint({ ...feb, entries: [feb.entries[1]] }, feb.asOf)).not.toBe(snapshots[1].ledgerFingerprint)
  })
})
