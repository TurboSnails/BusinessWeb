import React, { useEffect, useRef, useState } from 'react'
import type { Market } from '../../data/companies.ts'
import { TableWrap } from '../../components/ui'
import { DASH, fmtCompactCn, fmtPct } from '../../utils/format.ts'
import {
  lookupFinancialHistory,
  type FinancialHistoryView,
  type HistoryPeriod,
} from './financialHistory.ts'
import './financialHistory.css'

type LoadState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'ready'; view: FinancialHistoryView }
  | { phase: 'aborted' }

/** 进入视口附近才拉预填库；不支持 IO 时点「加载」 */
function useNearViewport(ref: React.RefObject<Element | null>, resetKey: string): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => { setSeen(false) }, [resetKey])
  useEffect(() => {
    const el = ref.current
    if (!el || seen || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true)
        io.disconnect()
      }
    }, { rootMargin: '240px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, seen, resetKey])
  return seen
}

function money(v: number | null, ccy: string | null): string {
  if (v == null) return DASH
  const symbol = ccy === 'USD' ? '$' : ccy === 'HKD' ? 'HK$' : ccy === 'CNY' ? '' : ccy ? `${ccy} ` : ''
  const body = fmtCompactCn(v, { symbol })
  return ccy === 'CNY' ? `${body}元` : body
}

function margin(v: number | null): string {
  return v == null ? DASH : fmtPct(v, { ratio: true, digits: 1 })
}

function Cell({ value, missing }: { value: string; missing: boolean }): JSX.Element {
  return <td className={missing ? 'is-missing' : undefined}>{value}</td>
}

function sourceHost(url: string | null): string | null {
  if (!url) return null
  try { return new URL(url).host } catch { return url.slice(0, 48) }
}

function PeriodHead({ period }: { period: HistoryPeriod }): JSX.Element {
  if (period.kind === 'ttm') {
    return (
      <th scope="col" className="fh-ttm">
        TTM
        {period.end ? <span className="fh-sub">截至 {period.end}</span> : null}
      </th>
    )
  }
  return (
    <th scope="col">
      {period.label}
      {period.end && period.end !== period.label ? <span className="fh-sub">{period.end}</span> : null}
    </th>
  )
}

function HistoryTable({ view }: { view: FinancialHistoryView }): JSX.Element {
  const ccy = view.amountCurrency
  const rows: { key: string; label: string; value: (p: HistoryPeriod) => { text: string; missing: boolean } }[] = [
    { key: 'rev', label: '营收', value: (p) => ({ text: money(p.revenue, ccy), missing: p.revenue == null }) },
    { key: 'ni', label: '归母净利润', value: (p) => ({ text: money(p.netIncome, ccy), missing: p.netIncome == null }) },
    { key: 'nm', label: '净利率', value: (p) => ({ text: margin(p.netMargin), missing: p.netMargin == null }) },
    { key: 'ocf', label: '经营现金流', value: (p) => ({ text: money(p.ocf, ccy), missing: p.ocf == null }) },
    { key: 'capex', label: '资本开支', value: (p) => ({ text: money(p.capex, ccy), missing: p.capex == null }) },
    {
      key: 'fcf',
      label: view.financial ? '自由现金流（不适用）' : '自由现金流',
      value: (p) => ({
        text: view.financial ? DASH : money(p.fcf, ccy),
        missing: view.financial || p.fcf == null,
      }),
    },
  ]

  return (
    <TableWrap label="财务历史表" stickyFirst className="fh-wrap">
      <table className="ui-table fh-table">
        <thead>
          <tr>
            <th scope="col">指标</th>
            {view.periods.map((p) => <PeriodHead key={`${p.kind}-${p.label}-${p.end ?? ''}`} period={p} />)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {view.periods.map((p) => {
                const { text, missing } = row.value(p)
                return <Cell key={`${row.key}-${p.kind}-${p.label}`} value={text} missing={missing} />
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

function HistoryBody({ view }: { view: FinancialHistoryView }): JSX.Element {
  if (view.status === 'error') {
    return <p className="fh-status" role="status">{view.errorText ?? '数据读取失败'}</p>
  }
  if (view.status === 'empty' || view.periods.length === 0) {
    return <p className="fh-status" role="status">暂无财务历史（预填库未覆盖或年报序列为空）。</p>
  }

  const host = sourceHost(view.sourceUrl)
  return (
    <>
      <p className="fh-meta" role="note">
        {view.currencyNotes.join(' · ')}
        {view.fiscalYearEnd ? ` · 最近财年期末 ${view.fiscalYearEnd}` : ''}
        {view.financial && view.org ? ` · ${view.org}` : view.financial ? ' · 金融企业' : ''}
      </p>
      <HistoryTable view={view} />
      <ul className="fh-notes">
        {view.methodNotes.map((n) => <li key={n}>{n}</li>)}
        {view.gaps.map((n) => <li key={n}>{n}</li>)}
        <li>
          数据来自站内财务库
          {host && view.sourceUrl ? <>（<a href={view.sourceUrl} target="_blank" rel="noreferrer">{host}</a>）</> : null}
          {view.fetchedAt ? ` · 抓取 ${view.fetchedAt}` : ''}
          {view.asOf ? ` · 数据日 ${view.asOf}` : ''}
        </li>
      </ul>
    </>
  )
}

function FinancialHistoryInner({ market, code }: { market: Market; code: string }): JSX.Element {
  const rootRef = useRef<HTMLElement>(null)
  const resetKey = `${market}:${code}`
  const near = useNearViewport(rootRef, resetKey)
  const [force, setForce] = useState(false)
  const shouldLoad = near || force
  const [state, setState] = useState<LoadState>({ phase: 'idle' })

  useEffect(() => {
    setState({ phase: 'idle' })
    setForce(false)
  }, [resetKey])

  useEffect(() => {
    if (!shouldLoad) return
    const ac = new AbortController()
    setState({ phase: 'loading' })
    lookupFinancialHistory(market, code, { signal: ac.signal })
      .then((view) => {
        if (!ac.signal.aborted) setState({ phase: 'ready', view })
      })
      .catch((error: unknown) => {
        if ((error as { name?: string } | null)?.name === 'AbortError') {
          setState({ phase: 'aborted' })
          return
        }
        setState({
          phase: 'ready',
          view: {
            status: 'error',
            errorText: '数据读取失败',
            name: null,
            amountCurrency: null,
            filingCurrency: null,
            cashFlowCurrency: null,
            quoteCurrency: null,
            financial: false,
            org: null,
            fiscalYearEnd: null,
            sourceUrl: null,
            fetchedAt: null,
            asOf: null,
            fx: null,
            ah: null,
            fxGap: null,
            currencyNotes: [],
            methodNotes: [],
            gaps: [],
            periods: [],
            freshness: null,
          },
        })
      })
    return () => ac.abort()
  }, [shouldLoad, market, code])

  return (
    <section
      ref={rootRef}
      id="cd-financial-history"
      data-cd-title="财务历史"
      className="ui-card fh-section"
      aria-labelledby="cd-financial-history-title"
    >
      <div className="ui-card__head">
        <h2 id="cd-financial-history-title" className="ui-card__title">财务历史</h2>
      </div>
      {!shouldLoad && (
        <p className="fh-status">
          滑到此处或
          <button type="button" className="tool-btn" onClick={() => setForce(true)}>
            加载财务历史
          </button>
        </p>
      )}
      {shouldLoad && state.phase === 'loading' && <p className="fh-status" role="status">加载中…</p>}
      {shouldLoad && state.phase === 'ready' && <HistoryBody view={state.view} />}
    </section>
  )
}

/** 公司页财务历史：复用 dcf-prefill years/ttm；换股用 key 重置，避免串数据 */
export function FinancialHistory({ market, code }: { market: Market; code: string }): JSX.Element | null {
  if (!market || !code) return null
  return <FinancialHistoryInner key={`${market}:${code}`} market={market} code={code} />
}
