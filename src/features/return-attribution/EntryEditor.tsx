import React, { FormEvent, useId, useMemo, useState } from 'react'
import { readLocalCandidates } from '../research-review/myReview'
import { currencies, kindLabels, type Currency, type DecisionLink, type Entry, type Kind } from './types'
import { money } from './book'
import { decisionLinkKey, linkMatchesSymbol, listDecisionOptions, parseDecisionLinkKey, sameDecisionLink } from './decisionLink'
import './entryEditor.css'

const AMOUNT_MAX = 999_999_999_999_99n
const KINDS = Object.keys(kindLabels) as Kind[]
const FEE_TAX_KINDS = new Set<Kind>(['buy', 'sell', 'dividend', 'exchange'])
const SYMBOL_SHARE_KINDS = new Set<Kind>(['buy', 'sell', 'opening'])
const SYMBOL_ONLY_KINDS = new Set<Kind>(['dividend'])
const SYMBOL_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,23}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DIGITS = /^[0-9]+$/

type Draft = {
  date: string
  kind: Kind
  currency: Currency
  amount: string
  rate: string
  fee: string
  tax: string
  symbol: string
  shares: string
  toCurrency: Currency
  toAmount: string
  toRate: string
  note: string
  decisionKey: string
}

const AMOUNT_HINT: Record<Kind, string> = {
  deposit: '入金毛额（现金增加）',
  withdraw: '出金毛额（现金减少）',
  opening: '期初市值（计入本金，不动现金）',
  buy: '买入毛额（不含手续费/税费）',
  sell: '卖出毛额（不含手续费/税费）',
  dividend: '分红毛额（扣税前）',
  exchange: '转出金额（原币，不含手续费/税费）',
  fee: '手续费金额（单独流水）',
  tax: '税费金额（单独流水）',
}

const DIRECTION_HINT: Record<Kind, string> = {
  deposit: '记录从账户外转入的本金。已有证券可在类型中选择期初持仓。',
  withdraw: '转出到其他账户的本金会减少净投入。',
  opening: '以开始追踪日的持仓市值作为本金入账，不进出现金。',
  buy: '填写整笔成交金额。现金会扣除成交金额、手续费和税款。',
  sell: '填写整笔成交金额。扣除手续费和税款后计入现金。',
  dividend: '填写税前分红总额，预扣税款和手续费请分开填。',
  exchange: '分别填入两种货币的实际收付金额和当日参考汇率。费用按转出币种填写。',
  fee: '只填未随交易记录的手续费。',
  tax: '只填未随交易或分红记录的税款。',
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function defaultToCurrency(from: Currency): Currency {
  return from === 'CNY' ? 'USD' : 'CNY'
}

function defaultRate(currency: Currency): string {
  return currency === 'CNY' ? '1' : ''
}

function draftFrom(initial: Entry | undefined, today: string, kind: Kind): Draft {
  if (!initial) {
    return {
      date: today,
      kind,
      currency: 'CNY',
      amount: '',
      rate: '1',
      fee: '0.00',
      tax: '0.00',
      symbol: '',
      shares: '',
      toCurrency: 'USD',
      toAmount: '',
      toRate: '',
      note: '',
      decisionKey: '',
    }
  }
  return {
    date: initial.date,
    kind: initial.kind,
    currency: initial.currency,
    amount: initial.amount,
    rate: initial.currency === 'CNY' ? '1' : initial.rate,
    fee: initial.fee,
    tax: initial.tax,
    symbol: initial.symbol ?? '',
    shares: initial.shares ?? '',
    toCurrency: initial.toCurrency ?? defaultToCurrency(initial.currency),
    toAmount: initial.toAmount ?? '',
    toRate: initial.toCurrency === 'CNY' ? '1' : (initial.toRate ?? ''),
    note: initial.note ?? '',
    decisionKey: initial.decision ? decisionLinkKey(initial.decision) : '',
  }
}

/** 正金额两位小数；拒绝科学计数与浮点换算。 */
function normalizePositiveAmount(raw: string): string | null {
  const s = raw.trim()
  if (s === '' || /[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') return null
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const [intPart, frac = ''] = s.split('.')
  if (!DIGITS.test(intPart) || (frac !== '' && !DIGITS.test(frac))) return null
  if (frac.length > 2) return null
  const fen = BigInt(intPart) * 100n + BigInt(frac.padEnd(2, '0'))
  if (fen <= 0n || fen > AMOUNT_MAX) return null
  const yuan = fen / 100n
  const rem = fen % 100n
  return `${yuan.toString()}.${rem.toString().padStart(2, '0')}`
}

/** 非负金额两位小数（含 0.00）。 */
function normalizeNonNegativeAmount(raw: string): string | null {
  const s = raw.trim()
  if (s === '') return '0.00'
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

/** 正数，最多 maxFrac 位小数；去整部前导零，保留输入小数位（可尾零）。 */
function normalizePositiveDecimal(raw: string, maxFrac: number): string | null {
  const s = raw.trim()
  if (s === '' || /[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') return null
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const [intRaw, frac = ''] = s.split('.')
  if (!DIGITS.test(intRaw) || (frac !== '' && !DIGITS.test(frac))) return null
  if (frac.length > maxFrac) return null
  const intNorm = intRaw.replace(/^0+(?=\d)/, '') || '0'
  if (intNorm === '0' && /^0*$/.test(frac)) return null
  return frac === '' ? intNorm : `${intNorm}.${frac}`
}

function normalizeSymbol(raw: string): string | null {
  const s = raw.trim().toUpperCase()
  if (!SYMBOL_RE.test(s)) return null
  return s
}

function needsSymbol(kind: Kind): boolean {
  return SYMBOL_SHARE_KINDS.has(kind) || SYMBOL_ONLY_KINDS.has(kind)
}

function needsShares(kind: Kind): boolean {
  return SYMBOL_SHARE_KINDS.has(kind)
}

function allowsFeeTax(kind: Kind): boolean {
  return FEE_TAX_KINDS.has(kind)
}

// 预览只展示原币现金变化，不推算本次交易的投资收益。金额已由 buildEntry 规范到分。
function cashPreview(entry: Entry) {
  const cents = (value: string) => BigInt(value.replace('.', ''))
  if (entry.kind === 'opening') return '期初本金 ' + entry.currency + ' ' + entry.amount + ' · 现金不变'
  const incoming = ['deposit', 'sell', 'dividend'].includes(entry.kind)
  const delta = (incoming ? 1n : -1n) * cents(entry.amount) - cents(entry.fee) - cents(entry.tax)
  const exchanged = entry.toAmount ? ' ／ ' + entry.toCurrency + ' +' + entry.toAmount : ''
  return '本笔现金变化　' + entry.currency + ' ' + money(delta, true) + exchanged
}

function buildEntry(draft: Draft, id: string): { entry: Entry } | { error: string } {
  if (!DATE_RE.test(draft.date)) return { error: '日期须为 YYYY-MM-DD' }

  const amount = normalizePositiveAmount(draft.amount)
  if (!amount) return { error: `${AMOUNT_HINT[draft.kind]}须为正数，最多两位小数，且不超过 999999999999.99` }

  let rate: string
  if (draft.currency === 'CNY') {
    rate = '1'
  } else {
    const r = normalizePositiveDecimal(draft.rate, 8)
    if (!r) return { error: '汇率须为正数，最多 8 位小数（一单位原币兑人民币）' }
    rate = r
  }

  let fee = '0.00'
  let tax = '0.00'
  if (allowsFeeTax(draft.kind)) {
    const f = normalizeNonNegativeAmount(draft.fee)
    const t = normalizeNonNegativeAmount(draft.tax)
    if (!f) return { error: '手续费须为非负两位小数' }
    if (!t) return { error: '税费须为非负两位小数' }
    fee = f
    tax = t
  }

  const entry: Entry = {
    id,
    date: draft.date,
    kind: draft.kind,
    currency: draft.currency,
    amount,
    rate,
    fee,
    tax,
  }

  if (needsSymbol(draft.kind)) {
    const symbol = normalizeSymbol(draft.symbol)
    if (!symbol) return { error: '证券代码须为大写字母数字及点横线，首位字母或数字，长 1–24' }
    entry.symbol = symbol
  }

  if (needsShares(draft.kind)) {
    const shares = normalizePositiveDecimal(draft.shares, 4)
    if (!shares) return { error: '份额须为正数，最多 4 位小数' }
    entry.shares = shares
  }

  if (draft.kind === 'exchange') {
    if (draft.toCurrency === draft.currency) return { error: '换汇转入与转出币种须不同' }
    const toAmount = normalizePositiveAmount(draft.toAmount)
    if (!toAmount) return { error: '转入金额须为正数，最多两位小数' }
    let toRate: string
    if (draft.toCurrency === 'CNY') {
      toRate = '1'
    } else {
      const tr = normalizePositiveDecimal(draft.toRate, 8)
      if (!tr) return { error: '转入汇率须为正数，最多 8 位小数' }
      toRate = tr
    }
    entry.toCurrency = draft.toCurrency
    entry.toAmount = toAmount
    entry.toRate = toRate
  }

  const note = draft.note.trim()
  if (note) {
    if (note.length > 100) return { error: '备注最多 100 字' }
    entry.note = note
  }

  if ((draft.kind === 'buy' || draft.kind === 'sell') && draft.decisionKey) {
    const decision = parseDecisionLinkKey(draft.decisionKey)
    if (!decision) return { error: '关联判断不合法' }
    const symbol = entry.symbol ?? draft.symbol.trim()
    if (!linkMatchesSymbol(decision, symbol)) {
      return { error: `关联的判断是 ${decision.market} ${decision.code}，与证券代码 ${symbol} 不是同一只` }
    }
    entry.decision = decision
  }

  return { entry }
}

export function EntryEditor({
  initialKind = 'deposit',
  initial,
  today,
  onSave,
  onCancel,
}: {
  initial?: Entry
  initialKind?: Kind
  today: string
  onSave: (entry: Entry) => string | null
  onCancel: () => void
}): JSX.Element {
  const baseId = useId()
  const editId = useMemo(() => initial?.id ?? newId(), [initial?.id])
  const [draft, setDraft] = useState<Draft>(() => draftFrom(initial, today, initialKind))
  const [candidates] = useState(readLocalCandidates)
  const [error, setError] = useState('')

  const setField = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft(prev => {
      const next = { ...prev, [key]: value }
      if (key === 'kind') {
        const kind = value as Kind
        if (!allowsFeeTax(kind)) {
          next.fee = '0.00'
          next.tax = '0.00'
        }
        if (!needsSymbol(kind)) next.symbol = ''
        if (!needsShares(kind)) next.shares = ''
        if (kind !== 'exchange') {
          next.toAmount = ''
          next.toRate = ''
        } else if (!next.toCurrency || next.toCurrency === next.currency) {
          next.toCurrency = defaultToCurrency(next.currency)
        }
        next.decisionKey = ''
      }
      if (key === 'currency') {
        const ccy = value as Currency
        next.rate = defaultRate(ccy)
        if (next.kind === 'exchange' && next.toCurrency === ccy) {
          next.toCurrency = defaultToCurrency(ccy)
          next.toRate = defaultRate(next.toCurrency)
        }
      }
      if (key === 'toCurrency') {
        next.toRate = defaultRate(value as Currency)
      }
      if (key === 'symbol' && next.decisionKey) {
        const link = parseDecisionLinkKey(next.decisionKey)
        if (link && !linkMatchesSymbol(link, String(value))) next.decisionKey = ''
      }
      return next
    })
    if (error) setError('')
  }

  const preview = buildEntry(draft, editId)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if ('error' in preview) {
      setError(preview.error)
      return
    }
    const msg = onSave(preview.entry)
    if (msg) {
      setError(msg)
      return
    }
    setError('')
  }

  const showSymbol = needsSymbol(draft.kind)
  const showShares = needsShares(draft.kind)
  const showFeeTax = allowsFeeTax(draft.kind)
  const showExchange = draft.kind === 'exchange'
  const showDecision = draft.kind === 'buy' || draft.kind === 'sell'
  const rateLocked = draft.currency === 'CNY'
  const toRateLocked = draft.toCurrency === 'CNY'
  const keepDecision: DecisionLink | undefined = initial?.kind === draft.kind ? initial.decision : undefined
  const decisionChoices = useMemo(
    () => showDecision ? listDecisionOptions(candidates, draft.kind, draft.symbol, keepDecision) : { empty: false, options: [] },
    [showDecision, candidates, draft.kind, draft.symbol, keepDecision],
  )
  const selectedDecisionKey = (() => {
    const current = parseDecisionLinkKey(draft.decisionKey)
    if (!current) return draft.decisionKey
    return decisionChoices.options.find(option => sameDecisionLink(option.link, current))?.key ?? draft.decisionKey
  })()

  return (
    <form className="ra-entry" onSubmit={submit} noValidate>
      <header className="ra-entry__head">
        <h2 className="ra-entry__title">{initial ? '编辑流水' : '新建流水'}</h2>
        <p className="ra-entry__lead" data-kind={draft.kind}>{DIRECTION_HINT[draft.kind]}</p>
      </header>

      <div className="ra-entry__grid">
        <label className="ra-entry__field" htmlFor={`${baseId}-kind`}>
          <span>类型</span>
          <select
            id={`${baseId}-kind`}
            value={draft.kind}
            onChange={e => setField('kind', e.target.value as Kind)}
          >
            {KINDS.map(k => (
              <option key={k} value={k}>{kindLabels[k]}</option>
            ))}
          </select>
        </label>

        <label className="ra-entry__field" htmlFor={`${baseId}-date`}>
          <span>日期</span>
          <input
            id={`${baseId}-date`}
            type="date"
            value={draft.date}
            onChange={e => setField('date', e.target.value)}
            required
          />
        </label>

        <label className="ra-entry__field" htmlFor={`${baseId}-currency`}>
          <span>{showExchange ? '转出币种' : '币种'}</span>
          <select
            id={`${baseId}-currency`}
            value={draft.currency}
            onChange={e => setField('currency', e.target.value as Currency)}
          >
            {currencies.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>

        <label className="ra-entry__field" htmlFor={`${baseId}-amount`}>
          <span>{AMOUNT_HINT[draft.kind]}</span>
          <input
            id={`${baseId}-amount`}
            inputMode="decimal"
            autoComplete="off"
            value={draft.amount}
            onChange={e => setField('amount', e.target.value)}
            placeholder="0.00"
            aria-describedby={`${baseId}-amount-hint`}
          />
          <small id={`${baseId}-amount-hint`}>请填写正数，最多两位小数。</small>
        </label>

        <label className="ra-entry__field" htmlFor={`${baseId}-rate`}>
          <span>{showExchange ? '转出汇率' : '汇率'}（兑人民币）</span>
          <input
            id={`${baseId}-rate`}
            inputMode="decimal"
            autoComplete="off"
            value={rateLocked ? '1' : draft.rate}
            onChange={e => setField('rate', e.target.value)}
            disabled={rateLocked}
            placeholder={rateLocked ? '1' : '如 7.12345678'}
          />
          <small>{rateLocked ? '人民币汇率固定为 1' : '一单位原币兑人民币，最多 8 位小数'}</small>
        </label>

        {showSymbol && (
          <label className="ra-entry__field" htmlFor={`${baseId}-symbol`}>
            <span>证券代码</span>
            <input
              id={`${baseId}-symbol`}
              autoComplete="off"
              spellCheck={false}
              value={draft.symbol}
              onChange={e => setField('symbol', e.target.value)}
              placeholder="如 AAPL 或 00700"
            />
          </label>
        )}

        {showShares && (
          <label className="ra-entry__field" htmlFor={`${baseId}-shares`}>
            <span>份额</span>
            <input
              id={`${baseId}-shares`}
              inputMode="decimal"
              autoComplete="off"
              value={draft.shares}
              onChange={e => setField('shares', e.target.value)}
              placeholder="正数，最多 4 位小数"
            />
          </label>
        )}

        {showDecision && (
          <label className="ra-entry__field ra-entry__field--wide" htmlFor={`${baseId}-decision`}>
            <span>关联判断（可选）</span>
            <select
              id={`${baseId}-decision`}
              value={selectedDecisionKey}
              onChange={e => setField('decisionKey', e.target.value)}
            >
              <option value="">不关联</option>
              {decisionChoices.options.map(option => (
                <option key={option.key} value={option.key}>{option.label}</option>
              ))}
            </select>
            {decisionChoices.empty ? <small>候选池里还没有决策记录，可以不关联</small> : null}
          </label>
        )}

        {showExchange && (
          <>
            <label className="ra-entry__field" htmlFor={`${baseId}-toCurrency`}>
              <span>转入币种</span>
              <select
                id={`${baseId}-toCurrency`}
                value={draft.toCurrency}
                onChange={e => setField('toCurrency', e.target.value as Currency)}
              >
                {currencies.filter(c => c !== draft.currency).map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="ra-entry__field" htmlFor={`${baseId}-toAmount`}>
              <span>转入金额</span>
              <input
                id={`${baseId}-toAmount`}
                inputMode="decimal"
                autoComplete="off"
                value={draft.toAmount}
                onChange={e => setField('toAmount', e.target.value)}
                placeholder="0.00"
              />
            </label>

            <label className="ra-entry__field" htmlFor={`${baseId}-toRate`}>
              <span>转入汇率（兑人民币）</span>
              <input
                id={`${baseId}-toRate`}
                inputMode="decimal"
                autoComplete="off"
                value={toRateLocked ? '1' : draft.toRate}
                onChange={e => setField('toRate', e.target.value)}
                disabled={toRateLocked}
                placeholder={toRateLocked ? '1' : '如 7.12345678'}
              />
              <small>{toRateLocked ? '人民币汇率固定为 1' : '一单位转入币兑人民币，最多 8 位小数'}</small>
            </label>
          </>
        )}

        {showFeeTax && (
          <>
            <label className="ra-entry__field" htmlFor={`${baseId}-fee`}>
              <span>手续费（同币，可 0）</span>
              <input
                id={`${baseId}-fee`}
                inputMode="decimal"
                autoComplete="off"
                value={draft.fee}
                onChange={e => setField('fee', e.target.value)}
                placeholder="0.00"
                aria-describedby={`${baseId}-fee-hint`}
              />
            </label>
            <label className="ra-entry__field" htmlFor={`${baseId}-tax`}>
              <span>税费（同币，可 0）</span>
              <input
                id={`${baseId}-tax`}
                inputMode="decimal"
                autoComplete="off"
                value={draft.tax}
                onChange={e => setField('tax', e.target.value)}
                placeholder="0.00"
                aria-describedby={`${baseId}-fee-hint`}
              />
            </label>
            <p id={`${baseId}-fee-hint`} className="ra-entry__hint ra-entry__hint--wide">
              手续费/税费为附带扣款，不计入上方毛额；若已单独记「手续费」「税费」流水，此处填 0.00，避免双计。
            </p>
          </>
        )}

        <label className="ra-entry__field ra-entry__field--wide" htmlFor={`${baseId}-note`}>
          <span>备注（可选）</span>
          <input
            id={`${baseId}-note`}
            value={draft.note}
            onChange={e => setField('note', e.target.value)}
            maxLength={100}
            placeholder="最多 100 字"
          />
        </label>
      </div>

      {error ? (
        <p className="ra-entry__error" role="alert">{error}</p>
      ) : null}

      {'entry' in preview && <p role="status" className="ra-cash-preview">{cashPreview(preview.entry)}</p>}
      <div className="ra-entry__actions">
        <button type="submit" className="tool-btn ra-entry__save">保存</button>
        <button type="button" className="tool-btn ra-entry__cancel" onClick={onCancel}>取消</button>
      </div>
    </form>
  )
}
