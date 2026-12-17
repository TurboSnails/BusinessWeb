import React, { FormEvent, useId, useMemo, useState } from 'react'
import { kindLabels, type Entry, type ExternalFlow, type Ledger } from './types'
import './returns.css'
import './flowEditor.css'

const AMOUNT_MAX = 999_999_999_999_99n
const DIGITS = /^[0-9]+$/
const EDITABLE = new Set<ExternalFlow['source']>(['manual', 'missing'])

type Draft = Record<string, string>

function fmtFen(fen: bigint): string {
  const neg = fen < 0n
  const abs = neg ? -fen : fen
  const yuan = abs / 100n
  const rem = abs % 100n
  return `${neg ? '−' : ''}${yuan.toString()}.${rem.toString().padStart(2, '0')}`
}

/** 非负人民币两位小数（含 0.00）；空串表示缺项／移除。 */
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

function amountToFen(amount: string): bigint {
  const [intPart, frac] = amount.split('.')
  return BigInt(intPart) * 100n + BigInt(frac)
}

function seedDraft(flows: ExternalFlow[], ledger: Ledger): Draft {
  const saved = new Map(ledger.flowValues?.map(row => [row.id, row.amount]) ?? [])
  const draft: Draft = Object.create(null)
  for (const flow of flows) {
    if (!EDITABLE.has(flow.source)) continue
    draft[flow.id] = saved.get(flow.id) ?? (flow.before !== null ? fmtFen(flow.before).replace('−', '') : '')
  }
  return draft
}

function sameDayOrder(flows: ExternalFlow[]): Map<string, number> {
  const counts = new Map<string, number>()
  const order = new Map<string, number>()
  for (const flow of flows) {
    const n = (counts.get(flow.date) ?? 0) + 1
    counts.set(flow.date, n)
    order.set(flow.id, n)
  }
  return order
}

function buildLedger(
  ledger: Ledger,
  flows: ExternalFlow[],
  draft: Draft,
): { ledger: Ledger } | { error: string } {
  const editable = flows.filter(f => EDITABLE.has(f.source))
  const flowValues: NonNullable<Ledger['flowValues']> = []

  for (const flow of editable) {
    const normalized = normalizeNonNegativeAmount(draft[flow.id] ?? '')
    if (normalized === null) {
      return { error: `${flow.date} ${kindLabels[flow.kind]} 的进出前总资产须为非负两位小数（可 0.00）` }
    }
    if (normalized === undefined) continue

    const fen = amountToFen(normalized)
    if (fen < flow.minimum) {
      return {
        error: `${flow.date} ${kindLabels[flow.kind]} 进出前总资产不能低于当时已知现金 ${fmtFen(flow.minimum)}`,
      }
    }
    if (flow.kind === 'withdraw') {
      const out = flow.amount < 0n ? -flow.amount : flow.amount
      if (fen < out) {
        return {
          error: `${flow.date} 出金前总资产不能低于本次出金 ${fmtFen(out)}`,
        }
      }
    }
    flowValues.push({ id: flow.id, amount: normalized })
  }

  const next: Ledger = { ...ledger }
  if (flowValues.length) next.flowValues = flowValues
  else delete next.flowValues
  return { ledger: next }
}

function sourceHint(source: ExternalFlow['source']): string {
  switch (source) {
    case 'initial':
      return '起始本金，无需填写'
    case 'cash':
      return '可由账本现金推算'
    case 'manual':
      return '已有手填值，可改或清空'
    case 'missing':
      return '需要补充'
  }
}

export function FlowEditor({
  ledger,
  flows,
  onSave,
  onCancel,
}: {
  ledger: Ledger
  flows: ExternalFlow[]
  onSave: (next: Ledger) => string | null
  onCancel: () => void
}): JSX.Element {
  const baseId = useId()
  const entries = useMemo(() => {
    const map = new Map<string, Entry>()
    for (const e of ledger.entries) map.set(e.id, e)
    return map
  }, [ledger.entries])
  const dayOrder = useMemo(() => sameDayOrder(flows), [flows])
  const editable = useMemo(() => flows.filter(f => EDITABLE.has(f.source)), [flows])
  const [draft, setDraft] = useState<Draft>(() => seedDraft(flows, ledger))
  const [error, setError] = useState('')

  const setValue = (id: string, value: string) => {
    setDraft(prev => ({ ...prev, [id]: value }))
    if (error) setError('')
  }

  const softMissing = editable
    .filter(f => !(draft[f.id] ?? '').trim())
    .map(f => `${f.date} ${kindLabels[f.kind]}`)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const built = buildLedger(ledger, flows, draft)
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

  return (
    <form className="ra-box ra-flow" onSubmit={submit} noValidate>
      <header className="ra-flow__head">
        <h2 className="ra-flow__title">进出前总资产</h2>
        <p className="ra-flow__lead">
          在已有证券后再入金或出金时，请填写该笔发生前全账户折合人民币的总资产，用来分段计算时间加权收益。
          例如账户有 8,000 元证券和 2,000 元现金，准备追加 3,000 元时，填 10,000 元，不含这一笔入金。可留空暂存，也可清空旧值。
        </p>
      </header>

      {flows.length === 0 ? (
        <p className="ra-flow__empty">当前没有外部资金进出。</p>
      ) : (
        <ul className="ra-flow__list">
          {flows.map(flow => {
            const entry = entries.get(flow.id)
            const canEdit = EDITABLE.has(flow.source)
            const order = dayOrder.get(flow.id) ?? 1
            const fieldId = `${baseId}-${flow.id}`
            const outAbs = flow.kind === 'withdraw'
              ? (flow.amount < 0n ? -flow.amount : flow.amount)
              : null
            return (
              <li key={flow.id} className="ra-flow__row">
                <div className="ra-flow__meta">
                  <div className="ra-line">
                    <strong>{flow.date}</strong>
                    <span className="ra-tag">当日第 {order} 笔</span>
                    <span>{kindLabels[flow.kind]}</span>
                  </div>
                  <p className="ra-muted">
                    原币 {entry ? `${entry.currency} ${entry.amount}` : '—'}
                    {entry?.note ? ` · ${entry.note}` : ''}
                  </p>
                  <p className="ra-muted">
                    最低已知现金 {fmtFen(flow.minimum)}
                    {outAbs !== null ? ` · 本次出金 ${fmtFen(outAbs)}` : ''}
                    {` · ${sourceHint(flow.source)}`}
                  </p>
                </div>
                {canEdit ? (
                  <label className="ra-flow__field" htmlFor={fieldId}>
                    <span>进出前总资产（人民币）</span>
                    <input
                      id={fieldId}
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft[flow.id] ?? ''}
                      onChange={e => setValue(flow.id, e.target.value)}
                      placeholder="可留空，允许 0.00"
                      aria-describedby={`${fieldId}-hint`}
                    />
                    <small id={`${fieldId}-hint`}>
                      不能低于已知现金{outAbs !== null ? '或本次出金' : ''}，最多两位小数
                    </small>
                  </label>
                ) : (
                  <p className="ra-flow__fixed">
                    {flow.before === null ? '—' : `${fmtFen(flow.before)} 元`}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {softMissing.length > 0 ? (
        <p className="ra-flow__soft" role="status">
          还可补充 {softMissing.join('、')}，可先暂存。
        </p>
      ) : null}

      {error ? (
        <p className="ra-flow__error" role="alert">{error}</p>
      ) : null}

      <div className="ra-actions ra-flow__actions">
        <button type="submit" className="ra-btn ra-primary">保存</button>
        <button type="button" className="ra-btn" onClick={onCancel}>取消</button>
      </div>
    </form>
  )
}
