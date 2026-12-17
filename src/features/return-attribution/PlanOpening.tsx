import React, { useMemo } from 'react'
import { getPlanRepository } from '../investment-plan/repository'
import { isCashRow } from '../investment-plan/tracking'
import type { ResearchPosition } from '../investment-plan/types'
import type { Currency, Entry, Ledger } from './types'
import './planOpening.css'

const AMOUNT_RE = /^(0|[1-9]\d{0,11})\.\d{2}$/
const SHARES_RE = /^(?:0\.\d{1,4}|[1-9]\d*(?:\.\d{1,4})?)$/
const RATE_RE = /^(?:0\.\d{1,8}|[1-9]\d*(?:\.\d{1,8})?)$/
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.-]{0,23}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_FEN = 999_999_999_999_99n

export type PlanOpeningProps = {
  ledger: Ledger
  today: string
  onPick: (initial: Entry) => void
  onCancel: () => void
}

type Candidate = {
  id: string
  label: string
  symbol: string | null
  currency: Currency | null
  shares: string | null
  amount: string | null
  asOf: string | null
  rate: string | null
  eligible: boolean
  reason: string | null
  entry: Entry | null
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

function isPositiveAmount(value: string): boolean {
  if (!AMOUNT_RE.test(value)) return false
  const [intPart, frac] = value.split('.')
  const fen = BigInt(intPart) * 100n + BigInt(frac)
  return fen > 0n && fen <= MAX_FEN
}

function posKey(currency: Currency, symbol: string): string {
  return `${currency}|${symbol}`
}

/** 账本里已出现过同币同代码（任一含 symbol 的流水）。 */
function ledgerHeldKeys(ledger: Ledger): Set<string> {
  const keys = new Set<string>()
  for (const e of ledger.entries) {
    if (!e.symbol) continue
    keys.add(posKey(e.currency, e.symbol.toUpperCase()))
  }
  return keys
}

function assessRow(
  row: ResearchPosition,
  today: string,
  held: Set<string>,
  seenInPlan: Set<string>,
): Candidate {
  const label = row.label || row.id
  const base: Omit<Candidate, 'eligible' | 'reason' | 'entry'> = {
    id: row.id,
    label,
    symbol: null,
    currency: null,
    shares: null,
    amount: null,
    asOf: null,
    rate: null,
  }

  const fail = (reason: string, partial: Partial<typeof base> = {}): Candidate => ({
    ...base,
    ...partial,
    eligible: false,
    reason,
    entry: null,
  })

  if (isCashRow(row)) {
    return fail('现金行，非证券持仓')
  }

  const codeRaw = row.instrument?.code?.trim() ?? ''
  if (!codeRaw) return fail('缺证券代码')
  const symbol = codeRaw.toUpperCase()
  if (!SYMBOL_RE.test(symbol)) return fail('证券代码格式不合规', { symbol })

  const holding = row.holding
  if (!holding) return fail('缺原币持仓明细', { symbol })

  const currency = holding.currency
  base.currency = currency
  base.symbol = symbol

  if (!holding.shares) return fail('缺份额', { symbol, currency })
  if (!SHARES_RE.test(holding.shares) || !/[1-9]/.test(holding.shares)) return fail('份额格式不合规', { symbol, currency, shares: holding.shares })
  base.shares = holding.shares

  // 只用原币市值；成本即使有也不冒充
  if (holding.amount == null || holding.amount === '') {
    return fail('缺原币市值（不使用成本）', {
      symbol, currency, shares: holding.shares,
    })
  }
  if (!isPositiveAmount(holding.amount)) {
    return fail('原币市值须为正数两位小数', {
      symbol, currency, shares: holding.shares, amount: holding.amount,
    })
  }
  base.amount = holding.amount

  const asOf = row.mark.asOf
  if (!asOf || !isCalendarDate(asOf)) {
    return fail('缺市值日', {
      symbol, currency, shares: holding.shares, amount: holding.amount,
    })
  }
  base.asOf = asOf
  if (asOf > today) {
    return fail('市值日晚于今天', {
      symbol, currency, shares: holding.shares, amount: holding.amount, asOf,
    })
  }

  let rate: string
  if (currency === 'CNY') {
    rate = '1'
  } else {
    const fx = holding.fx
    if (!fx || !fx.rate) {
      return fail('缺同日汇率', {
        symbol, currency, shares: holding.shares, amount: holding.amount, asOf,
      })
    }
    if (!isCalendarDate(fx.asOf) || fx.asOf !== asOf) {
      return fail('汇率日与市值日不一致', {
        symbol, currency, shares: holding.shares, amount: holding.amount, asOf,
      })
    }
    if (!RATE_RE.test(fx.rate) || !/[1-9]/.test(fx.rate)) {
      return fail('汇率格式不合规', {
        symbol, currency, shares: holding.shares, amount: holding.amount, asOf, rate: fx.rate,
      })
    }
    rate = fx.rate
  }
  base.rate = rate

  const key = posKey(currency, symbol)
  if (held.has(key)) {
    return fail('账本已有同币同代码持仓', { ...base, rate })
  }
  if (seenInPlan.has(key)) {
    return fail('本机计划中已有同币同代码', { ...base, rate })
  }
  seenInPlan.add(key)

  const entry: Entry = {
    id: newId(),
    date: asOf,
    kind: 'opening',
    currency,
    amount: holding.amount,
    rate,
    fee: '0.00',
    tax: '0.00',
    symbol,
    shares: holding.shares,
  }

  return {
    ...base,
    rate,
    eligible: true,
    reason: null,
    entry,
  }
}

function buildCandidates(research: ResearchPosition[], ledger: Ledger, today: string): Candidate[] {
  const held = ledgerHeldKeys(ledger)
  const seenInPlan = new Set<string>()
  return research.map(row => assessRow(row, today, held, seenInPlan))
}

export function PlanOpening({ ledger, today, onPick, onCancel }: PlanOpeningProps): JSX.Element {
  const snap = useMemo(() => getPlanRepository().getSnapshot(), [])
  const research = snap.document?.research
  const candidates = useMemo(
    () => (snap.mode === 'ready' && research ? buildCandidates(research, ledger, today) : []),
    [snap.mode, research, ledger, today],
  )
  const eligibleCount = candidates.filter(c => c.eligible).length

  let status: string | null = null
  if (snap.mode === 'empty') status = '本机尚无投资计划。'
  else if (snap.mode === 'corrupt') status = '本机计划数据损坏，无法读取。'
  else if (snap.mode === 'unavailable') status = '本机存储不可用，无法读取计划。'
  else if (!research || research.length === 0) status = '研究持仓为空。'

  return (
    <section className="ra-planopen" aria-labelledby="ra-planopen-title">
      <header className="ra-planopen__head">
        <h2 id="ra-planopen-title" className="ra-planopen__title">从本机计划带入期初持仓</h2>
        <p className="ra-planopen__lead">
          选择一只证券，核对份额、原币市值和当日汇率后再保存。期初市值计入本金，不会还原过去收益，也不会更改本机计划。
        </p>
      </header>

      {status ? (
        <p className="ra-planopen__status" role="status">{status}</p>
      ) : (
        <>
          <p className="ra-planopen__summary" role="status">
            共 {candidates.length} 行研究持仓，其中 {eligibleCount} 行可带入。
          </p>
          <ul className="ra-planopen__list" aria-label="本机研究持仓">
            {candidates.map(c => (
              <li
                key={c.id}
                className={c.eligible ? 'ra-planopen__row ra-planopen__row--ok' : 'ra-planopen__row ra-planopen__row--blocked'}
              >
                <div className="ra-planopen__meta">
                  <span className="ra-planopen__label">{c.label}</span>
                  {c.symbol ? <span className="ra-planopen__symbol">{c.symbol}</span> : null}
                  {c.currency ? <span className="ra-planopen__ccy">{c.currency}</span> : null}
                  {c.shares ? <span className="ra-planopen__shares">份额 {c.shares}</span> : null}
                  {c.amount ? <span className="ra-planopen__amount">市值 {c.amount}</span> : null}
                  {c.asOf ? <span className="ra-planopen__asof">市值日 {c.asOf}</span> : null}
                  {c.rate ? <span className="ra-planopen__rate">汇率 {c.rate}</span> : null}
                </div>
                {c.eligible && c.entry ? (
                  <button
                    type="button"
                    className="tool-btn ra-planopen__pick"
                    onClick={() => onPick(c.entry!)}
                  >
                    带入期初
                  </button>
                ) : (
                  <p className="ra-planopen__reason">{c.reason}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="ra-planopen__actions">
        <button type="button" className="tool-btn ra-planopen__cancel" onClick={onCancel}>
          取消
        </button>
      </div>
    </section>
  )
}
