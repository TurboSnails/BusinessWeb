import { calculate } from './engine'
import { parseBackup, readLedger, serializeBackup, writeLedger } from './storage'
import { emptyLedger, kindLabels, type Entry, type Ledger } from './types'

export function money(n: bigint | null, signed = false): string {
  if (n === null) return '—'
  const abs = n < 0n ? -n : n
  return (n < 0n ? '−' : signed && n > 0n ? '+' : '') + (abs / 100n).toLocaleString('en-US') + '.' + String(abs % 100n).padStart(2, '0')
}

export function validateBook(ledger: Ledger, today: string) {
  if (ledger.asOf > today) throw new Error('估值日和流水日期不能晚于今天。')
  const report = calculate(ledger)
  const error = report.errors[0]
  if (error) {
    const row = ledger.entries.find(e => e.id === error.entryId)
    throw new Error((row ? row.date + ' ' + kindLabels[row.kind] + ' ' : '') + error.message)
  }
  if (report.totals && report.totals.residual !== 0n) throw new Error('分项与资产变动未对平，请复查账本。')
  const open = report.positions.filter(p => /[1-9]/.test(p.shares))
  const shares = new Map(open.map(p => [p.currency + ':' + p.symbol, p.shares]))
  for (const m of ledger.marks) {
    const quantity = shares.get(m.currency + ':' + m.symbol)
    const fixed = (q: string) => q.includes('.') ? q.replace(/0+$/, '').replace(/\.$/, '') : q
    if (!quantity || fixed(quantity) !== fixed(m.shares)) throw new Error(m.symbol + ' 期末份额与流水不一致，请重新估值。')
  }
  return report
}

export interface Book { ledger: Ledger; raw: string | null; error?: string }

export function readBook(today: string): Book {
  let raw = null
  try {
    const stored = readLedger(window.localStorage)
    raw = stored.raw
    if (stored.ledger) validateBook(stored.ledger, today)
    else if (raw !== null) throw new Error('本机账本格式有误。')
    return { ledger: stored.ledger ?? emptyLedger(today), raw }
  } catch (e) {
    return { ledger: emptyLedger(today), raw, error: e instanceof Error ? e.message : '读取失败' }
  }
}

export function saveBook(next: Ledger, expected: string | null, today: string): Book {
  const ledger = parseBackup(serializeBackup(next))
  validateBook(ledger, today)
  return { ledger, raw: writeLedger(window.localStorage, ledger, expected) }
}

// 历史变动只保留未受影响的流水前估值。只改备注或关联判断不会改变余额。
export function preserveFlowValues(book: Ledger, entries: Entry[]): Pick<Ledger, 'flowValues'> {
  if (!book.flowValues?.length) return {}
  const safe = new Set<string>()
  for (let i = 0; i < entries.length && i < book.entries.length; i++) {
    const a = book.entries[i], b = entries[i]
    if (a !== b && (Object.keys({ ...a, ...b }) as (keyof Entry)[]).some(k => k !== 'note' && k !== 'decision' && a[k] !== b[k])) break
    safe.add(a.id)
  }
  return { flowValues: book.flowValues.filter(row => safe.has(row.id)) }
}

// 同日按录入顺序，编辑保留相对顺序。跨估值日不能把旧报价改标为新报价。
export function revise(book: Ledger, id: string, row: Entry | null): Ledger {
  const old = book.entries.find(e => e.id === id)
  const entries = book.entries.flatMap(e => e.id !== id ? [e] : row ? [row] : [])
  if (!old && row) entries.push(row)
  entries.sort((a, b) => a.date.localeCompare(b.date))
  if (!entries.length) return emptyLedger(book.asOf)
  const latest = entries[entries.length - 1].date
  const asOf = !book.entries.length || latest > book.asOf ? latest : book.asOf
  const preserved = preserveFlowValues(book, entries)
  if (asOf !== book.asOf) return { ...emptyLedger(asOf), entries, ...preserved }
  const changed = [old, row].filter(e => e?.shares)
  const same = old && row && old.symbol === row.symbol && old.currency === row.currency &&
    old.kind === row.kind && old.shares === row.shares
  const marks = same ? book.marks : book.marks.filter(m => !changed.some(e => e?.symbol === m.symbol && e.currency === m.currency))
  return { ...book, entries, marks, ...preserved }
}

const defaults = { fee: '0.00', tax: '0.00' }
export const example: Ledger = {
  version: 1, asOf: '2026-06-30', rates: { USD: '7.3' },
  marks: [{ currency: 'USD', symbol: 'ABC', shares: '6', amount: '600.00' }],
  entries: [
    { ...defaults, id: 'a', date: '2026-01-05', kind: 'deposit', currency: 'CNY', rate: '1', amount: '10000.00' },
    { ...defaults, id: 'b', date: '2026-01-05', kind: 'exchange', currency: 'CNY', rate: '1', amount: '7000.00', toCurrency: 'USD', toAmount: '1000.00', toRate: '7' },
    { ...defaults, id: 'c', date: '2026-01-06', kind: 'buy', symbol: 'ABC', currency: 'USD', rate: '7', amount: '800.00', shares: '10', fee: '1.00' },
    { ...defaults, id: 'd', date: '2026-03-10', kind: 'dividend', symbol: 'ABC', currency: 'USD', rate: '7.1', amount: '20.00', tax: '2.00' },
    { ...defaults, id: 'e', date: '2026-05-15', kind: 'sell', symbol: 'ABC', currency: 'USD', rate: '7.2', amount: '360.00', shares: '4', fee: '1.00' },
  ],
}
