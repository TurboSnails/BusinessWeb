import React, { FormEvent, useId, useMemo, useState } from 'react'
import type { Cash, Currency, Ledger, Mark, Position, Report } from './types'
import './closingMarks.css'

const AMOUNT_MAX = 999_999_999_999_99n
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DIGITS = /^[0-9]+$/

type MarkDraft = Record<string, string>
type RateDraft = Partial<Record<Currency, string>>

function posKey(currency: Currency, symbol: string): string {
  return `${currency}|${symbol}`
}

function latestEntryDate(ledger: Ledger): string | null {
  if (ledger.entries.length === 0) return null
  return ledger.entries[ledger.entries.length - 1]!.date
}

function clampAsOf(preferred: string, minDate: string, today: string): string {
  if (preferred < minDate) return minDate
  if (preferred > today) return today
  return preferred
}

function openPositions(positions: Position[]): Position[] {
  return positions.filter(p => p.shares !== '0')
}

function nonZeroForeignCash(cash: Cash[]): Cash[] {
  return cash.filter(c => c.currency !== 'CNY' && c.balance !== 0n)
}

function rateCurrencies(positions: Position[], cash: Cash[]): Currency[] {
  const needed = new Set<Currency>()
  for (const p of openPositions(positions)) {
    if (p.currency !== 'CNY') needed.add(p.currency)
  }
  for (const c of nonZeroForeignCash(cash)) needed.add(c.currency)
  return (['USD', 'HKD'] as const).filter(c => needed.has(c))
}

function fmtFen(fen: bigint): string {
  const neg = fen < 0n
  const abs = neg ? -fen : fen
  const yuan = abs / 100n
  const rem = abs % 100n
  return `${neg ? '-' : ''}${yuan.toString()}.${rem.toString().padStart(2, '0')}`
}

/** 非负金额两位小数（含 0.00）；空串表示缺项。 */
function normalizeNonNegativeAmount(raw: string): string | null | undefined {
  const s = raw.trim()
  if (s === '') return undefined
  if (/[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') return null
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const [intPart, frac = ''] = s.split('.')
  if (!DIGITS.test(intPart) || (frac !== '' && !DIGITS.test(frac))) return null
  if (frac.length > 2) return null
  const fen = BigInt(intPart) * 100n + BigInt(frac.padEnd(2, '0'))
  if (fen < 0n || fen > AMOUNT_MAX) return null
  const yuan = fen / 100n
  const rem = fen % 100n
  return `${yuan.toString()}.${rem.toString().padStart(2, '0')}`
}

/** 正数最多 8 位小数；空串表示缺项。 */
function normalizePositiveRate(raw: string): string | null | undefined {
  const s = raw.trim()
  if (s === '') return undefined
  if (/[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') return null
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const [intRaw, frac = ''] = s.split('.')
  if (!DIGITS.test(intRaw) || (frac !== '' && !DIGITS.test(frac))) return null
  if (frac.length > 8) return null
  const intNorm = intRaw.replace(/^0+(?=\d)/, '') || '0'
  if (intNorm === '0' && /^0*$/.test(frac)) return null
  return frac === '' ? intNorm : `${intNorm}.${frac}`
}

function seedMarks(ledger: Ledger, opens: Position[]): MarkDraft {
  const byKey = new Map(ledger.marks.map(m => [posKey(m.currency, m.symbol), m]))
  const draft: MarkDraft = {}
  for (const p of opens) {
    const key = posKey(p.currency, p.symbol)
    const m = byKey.get(key)
    draft[key] = m && m.shares === p.shares ? m.amount : ''
  }
  return draft
}

function seedRates(ledger: Ledger, needed: Currency[]): RateDraft {
  const draft: RateDraft = {}
  for (const c of needed) {
    draft[c] = ledger.rates[c] ?? ''
  }
  return draft
}

function emptyMarks(opens: Position[]): MarkDraft {
  const draft: MarkDraft = {}
  for (const p of opens) draft[posKey(p.currency, p.symbol)] = ''
  return draft
}

function emptyRates(needed: Currency[]): RateDraft {
  const draft: RateDraft = {}
  for (const c of needed) draft[c] = ''
  return draft
}

function buildLedger(
  ledger: Ledger,
  asOf: string,
  opens: Position[],
  markDraft: MarkDraft,
  rateDraft: RateDraft,
  neededRates: Currency[],
): { ledger: Ledger } | { error: string } {
  if (!DATE_RE.test(asOf)) return { error: '估值日须为 YYYY-MM-DD' }

  const marks: Mark[] = []
  for (const p of opens) {
    const key = posKey(p.currency, p.symbol)
    const amount = normalizeNonNegativeAmount(markDraft[key] ?? '')
    if (amount === null) {
      return { error: `${p.currency} ${p.symbol} 期末市值须为非负两位小数（可 0.00），且不超过 999999999999.99` }
    }
    if (amount === undefined) continue
    marks.push({
      currency: p.currency,
      symbol: p.symbol,
      shares: p.shares,
      amount,
    })
  }

  const rates: Ledger['rates'] = {}
  for (const c of neededRates) {
    const rate = normalizePositiveRate(rateDraft[c] ?? '')
    if (rate === null) {
      return { error: `${c} 期末汇率须为正数，最多 8 位小数` }
    }
    if (rate === undefined) continue
    rates[c] = rate
  }

  return {
    ledger: {
      ...ledger,
      asOf,
      entries: ledger.entries,
      marks,
      rates,
    },
  }
}

export function ClosingMarks({
  ledger,
  report,
  today,
  onSave,
  onCancel,
  snapshotReview = false,
}: {
  ledger: Ledger
  report: Report
  today: string
  snapshotReview?: boolean
  onSave: (next: Ledger) => string | null
  onCancel: () => void
}): JSX.Element {
  const baseId = useId()
  const opens = useMemo(() => openPositions(report.positions), [report.positions])
  const foreignCash = useMemo(() => nonZeroForeignCash(report.cash), [report.cash])
  const neededRates = useMemo(
    () => rateCurrencies(report.positions, report.cash),
    [report.positions, report.cash],
  )

  const minDate = useMemo(() => latestEntryDate(ledger) ?? today, [ledger, today])
  const initialAsOf = useMemo(
    () => clampAsOf(ledger.asOf, minDate, today),
    [ledger.asOf, minDate, today],
  )

  const [asOf, setAsOf] = useState(initialAsOf)
  const [markDraft, setMarkDraft] = useState<MarkDraft>(() => seedMarks(ledger, opens))
  const [rateDraft, setRateDraft] = useState<RateDraft>(() => seedRates(ledger, neededRates))
  const [error, setError] = useState('')

  const onAsOfChange = (next: string) => {
    setAsOf(next)
    setMarkDraft(emptyMarks(opens))
    setRateDraft(emptyRates(neededRates))
    if (error) setError('')
  }

  const setMark = (key: string, value: string) => {
    setMarkDraft(prev => ({ ...prev, [key]: value }))
    if (error) setError('')
  }

  const setRate = (currency: Currency, value: string) => {
    setRateDraft(prev => ({ ...prev, [currency]: value }))
    if (error) setError('')
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const built = buildLedger(ledger, asOf, opens, markDraft, rateDraft, neededRates)
    if ('error' in built) {
      setError(built.error)
      return
    }
    const msg = onSave(built.ledger)
    if (msg) {
      setError(msg)
      return
    }
    setError('')
  }

  const softMissing: string[] = []
  for (const p of opens) {
    if (!(markDraft[posKey(p.currency, p.symbol)] ?? '').trim()) {
      softMissing.push(`${p.currency} ${p.symbol} 期末市值`)
    }
  }
  for (const c of neededRates) {
    if (!(rateDraft[c] ?? '').trim()) softMissing.push(`${c} 期末汇率`)
  }

  return (
    <form className="ra-closing" onSubmit={submit} noValidate>
      <header className="ra-closing__head">
        <h2 className="ra-closing__title">期末估值</h2>
        <p className="ra-closing__lead">
          {snapshotReview ? '请按历史估值日核对每只持仓的原币总市值和外币汇率。' : '请按同一天填写每只证券的原币总市值和外币汇率。可留空暂存，改日期后需重新填写。'}
        </p>
      </header>

      <div className="ra-closing__toolbar">
        <div className="ra-closing__asof">
          <label className="ra-closing__field" htmlFor={`${baseId}-asOf`}>
            <span>估值日</span>
            <input
              id={`${baseId}-asOf`}
              type="date"
              disabled={snapshotReview}
              value={asOf}
              min={minDate}
              max={today}
              onChange={e => onAsOfChange(e.target.value)}
              required
            />
          </label>
          {!snapshotReview && <small className="ra-closing__hint">可选范围：最新流水日 {minDate} 至今天 {today}</small>}
        </div>
      </div>

      {report.errors.length > 0 ? (
        <ul className="ra-closing__issues" aria-label="账本错误">
          {report.errors.map((err, i) => (
            <li key={`e-${i}`}>{err.message}</li>
          ))}
        </ul>
      ) : null}

      <section className="ra-closing__section" aria-labelledby={`${baseId}-marks-h`}>
        <h3 id={`${baseId}-marks-h`} className="ra-closing__section-title">未平仓市值</h3>
        {opens.length === 0 ? (
          <p className="ra-closing__empty">当前无未平仓证券。</p>
        ) : (
          <ul className="ra-closing__list">
            {opens.map(p => {
              const key = posKey(p.currency, p.symbol)
              const id = `${baseId}-m-${key}`
              return (
                <li key={key} className="ra-closing__row">
                  <div className="ra-closing__meta">
                    <span className="ra-closing__symbol">{p.symbol}</span>
                    <span className="ra-closing__ccy">{p.currency}</span>
                    <span className="ra-closing__shares">份额 {p.shares}</span>
                  </div>
                  <label className="ra-closing__field" htmlFor={id}>
                    <span>期末总市值（原币）</span>
                    <input
                      id={id}
                      inputMode="decimal"
                      autoComplete="off"
                      value={markDraft[key] ?? ''}
                      onChange={e => setMark(key, e.target.value)}
                      placeholder="可留空，市值可为 0"
                    />
                  </label>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="ra-closing__section" aria-labelledby={`${baseId}-rates-h`}>
        <h3 id={`${baseId}-rates-h`} className="ra-closing__section-title">期末汇率</h3>
        {neededRates.length === 0 ? (
          <p className="ra-closing__empty">无需外币期末汇率（人民币固定为 1）。</p>
        ) : (
          <>
            {foreignCash.length > 0 ? (
              <p className="ra-closing__hint">
                非零外币现金：
                {foreignCash.map(c => `${c.currency} ${fmtFen(c.balance)}`).join('；')}
              </p>
            ) : null}
            <ul className="ra-closing__list">
              {neededRates.map(c => {
                const id = `${baseId}-r-${c}`
                return (
                  <li key={c} className="ra-closing__row ra-closing__row--rate">
                    <label className="ra-closing__field" htmlFor={id}>
                      <span>{c} 兑人民币</span>
                      <input
                        id={id}
                        inputMode="decimal"
                        autoComplete="off"
                        value={rateDraft[c] ?? ''}
                        onChange={e => setRate(c, e.target.value)}
                        placeholder="可留空，最多 8 位小数"
                      />
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>

      {softMissing.length > 0 ? (
        <p className="ra-closing__soft" role="status">
          还需补充 {softMissing.join('、')}{snapshotReview ? '。' : '，可先暂存。'}
        </p>
      ) : null}

      {error ? (
        <p className="ra-closing__error" role="alert">{error}</p>
      ) : null}

      <div className="ra-closing__actions">
        <button type="submit" className="tool-btn ra-closing__save">{snapshotReview ? '确认覆盖历史快照' : '保存'}</button>
        <button type="button" className="tool-btn ra-closing__cancel" onClick={onCancel}>取消</button>
      </div>
    </form>
  )
}
