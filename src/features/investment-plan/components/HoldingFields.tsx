// 持仓行附加字段：定价币种 / 市场 / 行业，原币市值·成本·份额，研究持仓「关联候选」。
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { latestDecision } from '../../candidates/alertRules'
import { findCandidate } from '../../candidates/identity'
import { MARKET_LABEL as CANDIDATE_MARKET_LABEL } from '../../candidates/markets'
import { DECISION_ACTIONS, type CandidateItem } from '../../candidates/validation'
import { candidateOptionText, type CandidateNames } from '../candidateNames'
import { cnyPer, fxSourceLabel, loadFxTable } from '../../../utils/fx'
import {
  CURRENCY_LABEL,
  MARKET_LABEL,
  resolveExposure,
  SOURCE_LABEL,
  candidateVenue,
  type SectorLookup,
} from '../exposure'
import {
  formatFxRate,
  holdingFxFromRate,
  markFromHolding,
  pnlCnyFen,
  pnlOriginalFen,
  perSharePrice,
} from '../holdingMath'
import { fenToYuan, normalizeYuanInput } from '../money'
import type {
  Allocation,
  Day,
  Exposure,
  ExposureCurrency,
  ExposureMarket,
  Holding,
  HoldingCurrency,
  Instant,
  ResearchPosition,
} from '../types'
import { EXPOSURE_CURRENCIES, EXPOSURE_MARKETS, HOLDING_CURRENCIES } from '../types'

type Row = Pick<Allocation, 'id' | 'label' | 'exposure'> &
  Partial<Pick<ResearchPosition, 'instrument' | 'candidateRef'>> & { riskTags?: string[] }

const HOLDING_CCY_LABEL: Record<HoldingCurrency, string> = { CNY: '人民币', USD: '美元', HKD: '港币' }

export function ExposureFields({
  row,
  onChange,
  sectorLookup,
}: {
  row: Row
  onChange: (next: Exposure) => void
  sectorLookup?: SectorLookup
}): JSX.Element {
  const auto = resolveExposure({ ...row, exposure: { currency: null, market: null, sector: null } }, sectorLookup)
  const autoText = (value: string | null, source: keyof typeof SOURCE_LABEL): string =>
    value ? `自动：${value}（${SOURCE_LABEL[source]}）` : '未标注'
  return (
    <div className="ip-exposure-fields">
      <label className="ip-field">
        <span>定价币种（组合视图用）</span>
        <select
          value={row.exposure.currency ?? ''}
          onChange={e => onChange({ ...row.exposure, currency: (e.target.value || null) as ExposureCurrency | null })}
        >
          <option value="">{autoText(auto.currency && CURRENCY_LABEL[auto.currency], auto.currencySource)}</option>
          {EXPOSURE_CURRENCIES.map(c => (
            <option key={c} value={c}>
              {CURRENCY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="ip-field">
        <span>市场</span>
        <select
          value={row.exposure.market ?? ''}
          onChange={e => onChange({ ...row.exposure, market: (e.target.value || null) as ExposureMarket | null })}
        >
          <option value="">{autoText(auto.market && MARKET_LABEL[auto.market], auto.marketSource)}</option>
          {EXPOSURE_MARKETS.map(m => (
            <option key={m} value={m}>
              {MARKET_LABEL[m]}
            </option>
          ))}
        </select>
      </label>
      <label className="ip-field">
        <span>行业</span>
        <input
          value={row.exposure.sector ?? ''}
          placeholder={auto.sector ? autoText(auto.sector, auto.sectorSource) : '未标注'}
          maxLength={32}
          onChange={e => {
            const raw = e.target.value.trim()
            onChange({ ...row.exposure, sector: raw.length >= 1 ? raw.slice(0, 32) : null })
          }}
        />
      </label>
    </div>
  )
}

type HoldingRow = { id: string; label: string; holding: Holding | null; mark: Allocation['mark'] }

/** 原币市值 / 成本 / 份额；「保存并折算」按汇率表写入人民币 mark。 */
export function HoldingDetailFields({
  row,
  today,
  now,
  onSave,
}: {
  row: HoldingRow
  today: Day
  now: Instant
  onSave: (holding: Holding | null, mark: Allocation['mark']) => Promise<void>
}): JSX.Element {
  const h = row.holding
  const [currency, setCurrency] = useState<HoldingCurrency>(h?.currency ?? 'CNY')
  const [amount, setAmount] = useState(h?.amount ?? '')
  const [cost, setCost] = useState(h?.cost ?? '')
  const [shares, setShares] = useState(h?.shares ?? '')
  const [asOf, setAsOf] = useState(row.mark.asOf ?? today)
  const [manualRate, setManualRate] = useState(h?.fx?.source === 'manual' ? h.fx.rate : '')
  const [forceStaleFx, setForceStaleFx] = useState(false)
  const [pendingFxHint, setPendingFxHint] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const avg = h?.cost && h.shares ? perSharePrice(h.cost, h.shares) : null
  const last = h?.amount && h.shares ? perSharePrice(h.amount, h.shares) : null
  const atCurrentFxFen = pnlCnyFen(row.mark, h)
  const originalPnlFen = pnlOriginalFen(h)
  const signedYuan = (fen: bigint | null): string => {
    if (fen === null) return '—'
    const abs = fen < 0n ? -fen : fen
    return `${fen > 0n ? '+' : fen < 0n ? '−' : ''}${fenToYuan(abs)}`
  }

  const clearHolding = async (): Promise<void> => {
    setError('')
    setPendingFxHint('')
    await onSave(null, row.mark)
  }

  const save = async (): Promise<void> => {
    setError('')
    const amountYuan = amount.trim() ? normalizeYuanInput(amount) : null
    if (amount.trim() && !amountYuan) {
      setError('原币市值无效')
      return
    }
    const costYuan = cost.trim() ? normalizeYuanInput(cost) : null
    if (cost.trim() && !costYuan) {
      setError('成本无效')
      return
    }
    const sharesVal = shares.trim() || null
    if (sharesVal && !/^(0|[1-9]\d{0,11})(\.\d{1,4})?$/.test(sharesVal)) {
      setError('份额最多 4 位小数')
      return
    }
    if (amountYuan && !asOf) {
      setError('请填写估值日期')
      return
    }
    if (asOf && asOf > today) {
      setError('估值日期不能晚于今天')
      return
    }
    if (!amountYuan && !costYuan && !sharesVal) {
      await clearHolding()
      return
    }
    setBusy(true)
    try {
      let fx: Holding['fx'] = null
      if (currency !== 'CNY') {
        if (manualRate.trim()) {
          const raw = manualRate.trim()
          const rate = /^(0|[1-9]\d{0,3})(\.\d{1,8})?$/.test(raw) && /[1-9]/.test(raw) ? raw : formatFxRate(Number(raw))
          if (!rate) {
            setError('手填汇率无效')
            return
          }
          fx = holdingFxFromRate(rate, asOf || today, 'manual')
          setPendingFxHint(`将用手填汇率 1 ${HOLDING_CCY_LABEL[currency]} = ${rate} 元（估值日 ${asOf || today}）落盘。`)
        } else {
          const loaded = await loadFxTable()
          if (loaded.freshness?.stale && !forceStaleFx) {
            setError(
              `汇率表已过期（asOf ${loaded.meta?.asOf ?? '未知'}）。请手填汇率，或勾选「确认使用过期汇率表」后再保存。`,
            )
            return
          }
          const quote = cnyPer(loaded.data, currency, asOf || null)
          if (!quote) {
            setError(
              asOf
                ? `汇率表没有不晚于 ${asOf} 的 ${currency} 中间价（可能早于历史首日，或该币种无历史）。请改估值日或手填汇率。`
                : `汇率表没有 ${currency}`,
            )
            return
          }
          const rate = formatFxRate(quote.cny)
          if (!rate) {
            setError('汇率无法格式化')
            return
          }
          const source = quote.source === 'identity' ? 'manual' : (quote.source as NonNullable<Holding['fx']>['source'])
          const fxDay = (quote.date as Day) || asOf || today
          const matchNote =
            quote.match === 'prior-session'
              ? `（估值日 ${asOf} 无中间价，改用上一交易日 ${fxDay}）`
              : `（汇率日 ${fxDay}）`
          setPendingFxHint(`将用表内汇率 1 ${HOLDING_CCY_LABEL[currency]} = ${rate} 元${matchNote}落盘。`)
          fx = holdingFxFromRate(rate, fxDay, source)
        }
      } else {
        setPendingFxHint('')
      }
      const holding: Holding = {
        currency,
        amount: amountYuan,
        cost: costYuan,
        shares: sharesVal,
        fx,
      }
      const marked = markFromHolding(holding, (asOf || today) as Day, now)
      if (!marked.ok) {
        setError(marked.reason === 'missing-fx' ? '外币市值需要汇率' : '折算失败')
        return
      }
      await onSave(holding, marked.mark)
      setForceStaleFx(false)
    } catch {
      setError('读取汇率表失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ip-holding-fields">
      <p className="ip-muted">
        原币明细可选。填了外币市值后点「保存并折算」，按统一汇率表写入人民币市值（仍可在上方改人民币市值）。
        {h?.fx ? ` 折算汇率 1 ${HOLDING_CCY_LABEL[h.currency]} = ${h.fx.rate} 元（${fxSourceLabel(h.fx.source)}，${h.fx.asOf}）。` : ''}
        {avg ? ` 均价 ${avg}。` : ''}
        {last ? ` 现价 ${last}。` : ''}
        {originalPnlFen !== null ? ` 原币盈亏 ${signedYuan(originalPnlFen)} ${h?.currency ?? ''}。` : ''}
        {atCurrentFxFen !== null
          ? ` 按当前汇率折算 ${signedYuan(atCurrentFxFen)} 元（不含汇兑损益，不是人民币盈亏）。`
          : ''}
      </p>
      {pendingFxHint && <p className="ip-muted">{pendingFxHint}</p>}
      <label className="ip-field">
        <span>原币</span>
        <select value={currency} onChange={e => setCurrency(e.target.value as HoldingCurrency)}>
          {HOLDING_CURRENCIES.map(c => (
            <option key={c} value={c}>
              {HOLDING_CCY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="ip-field">
        <span>原币市值</span>
        <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
      </label>
      <label className="ip-field">
        <span>原币成本（含费用）</span>
        <input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} />
      </label>
      <label className="ip-field">
        <span>份额 / 股数</span>
        <input inputMode="decimal" value={shares} onChange={e => setShares(e.target.value)} />
      </label>
      <label className="ip-field">
        <span>原币估值日期</span>
        <input type="date" value={asOf} max={today} onChange={e => setAsOf(e.target.value)} />
      </label>
      {currency !== 'CNY' && (
        <>
          <label className="ip-field">
            <span>手填汇率（留空则用汇率表；1 原币 = ? 元）</span>
            <input inputMode="decimal" value={manualRate} onChange={e => setManualRate(e.target.value)} placeholder="例如 7.10" />
          </label>
          <label className="ip-check">
            <input type="checkbox" checked={forceStaleFx} onChange={e => setForceStaleFx(e.target.checked)} />
            <span>确认使用过期汇率表（默认拒绝自动折算）</span>
          </label>
        </>
      )}
      <div className="ip-actions">
        <button type="button" className="tool-btn ip-btn" disabled={busy} onClick={() => void save()}>
          保存并折算
        </button>
        {h && (
          <button type="button" className="tool-btn ip-btn" disabled={busy} onClick={() => void clearHolding()}>
            清除原币明细
          </button>
        )}
      </div>
      {error && (
        <p className="ip-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

// 与 PlanDocument 的 CODE_RE 一致：存不进计划的代码不出现在下拉里
const LINKABLE_CODE = /^[A-Za-z0-9.-]{1,24}$/

const refKey = (ref: { market: string; code: string } | null | undefined): string => (ref ? `${ref.market}:${ref.code}` : '')

/** 「关联候选」下拉 + 最新决策记录里的「什么情况说明我错了」与下次检查日 */
export function CandidateLinkField({
  row,
  candidates,
  today,
  onLink,
  names,
  onWantNames,
}: {
  row: ResearchPosition
  candidates: CandidateItem[]
  today: Day
  onLink: (item: CandidateItem | null) => void
  /** 公司名（公司库，按需载入）；没有时只显示市场 + 代码 */
  names?: CandidateNames | null
  /** 点到下拉时请求载入公司名 */
  onWantNames?: () => void
}): JSX.Element {
  const linked = findCandidate(candidates, row.candidateRef)
  const key = refKey(linked ?? row.candidateRef)
  const decision = linked ? latestDecision(linked) : undefined
  const due = !!decision && decision.nextCheck <= today
  return (
    <div className="ip-candidate-link">
      <label className="ip-field">
        <span>关联候选（候选池里的公司，带出决策记录）</span>
        <select
          value={key}
          onFocus={onWantNames}
          onPointerDown={onWantNames}
          onChange={e => {
            const next = candidates.find(c => `${c.market}:${c.code}` === e.target.value) ?? null
            onLink(next)
          }}
        >
          <option value="">不关联</option>
          {row.candidateRef && !linked && <option value={key}>{`${candidateOptionText(row.candidateRef, names)}（已不在候选池）`}</option>}
          {candidates.filter(c => LINKABLE_CODE.test(c.code)).map(c => (
            <option key={`${c.market}:${c.code}`} value={`${c.market}:${c.code}`}>
              {`${candidateOptionText(c, names)}${c.decisions?.length ? '' : '（无决策记录）'}`}
            </option>
          ))}
        </select>
      </label>
      {!candidates.length && (
        <p className="ip-muted" data-testid="ip-candidate-empty">
          这台设备上的候选池是空的，下拉里没有可选的公司。候选池如果存在云端（在别的设备上加过并开了同步），先打开
          <Link to="/candidates">候选池页面</Link>
          同步一次再回来（在新标签页同步也行，这里会自动刷新）；还没有候选的话，在候选池加入公司并写决策记录，这里就能关联。
        </p>
      )}
      {row.candidateRef && !linked && candidates.length > 0 && (
        <p className="ip-muted">关联的 {CANDIDATE_MARKET_LABEL[row.candidateRef.market]} {row.candidateRef.code} 不在这台设备的候选池里，读不到决策记录。</p>
      )}
      {linked && !decision && (
        <p className="ip-muted">
          这家还没有决策记录。去<Link to="/candidates">候选池</Link>写下「为什么买、什么情况说明我错了、下次检查日」。
        </p>
      )}
      {decision && (
        <div className={due ? 'ip-decision is-due' : 'ip-decision'} data-testid="ip-decision">
          <p>
            <strong>什么情况说明我错了：</strong>
            {decision.wrong.trim() || '（没写）'}
          </p>
          <p>
            <strong>下次检查日：</strong>
            {decision.nextCheck}
            {due ? '（已到，该复查了）' : ''}
          </p>
          <p className="ip-muted">
            来自 {decision.at.slice(0, 10)} 的「{DECISION_ACTIONS[decision.action]}」记录 · 在<Link to="/candidates">候选池</Link>追加新版本
          </p>
        </div>
      )}
    </div>
  )
}

/** 关联候选后的行：candidateRef 与候选池键一致，instrument 记交易地；标签还是默认值时换成代码 */
export function linkCandidate(row: ResearchPosition, item: CandidateItem | null): ResearchPosition {
  if (!item) return { ...row, candidateRef: null, instrument: null }
  return {
    ...row,
    candidateRef: { market: item.market, code: item.code },
    instrument: { market: candidateVenue(item.market), code: item.code },
    label: row.label === '研究持仓' || !row.label.trim() ? item.code.slice(0, 80) : row.label,
  }
}
