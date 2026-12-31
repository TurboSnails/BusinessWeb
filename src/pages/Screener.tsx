import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Callout, EmptyState, LoadError, Page, PageDataFreshness } from '../components/ui'
import { companyPath } from '../data/siteMap'
import { REVENUE_LINKED_KEYS, revenueUnverified } from '../features/screener/metrics'
import { buildScreenerCsv, downloadCsv } from '../features/screener/csv'
import { DEFAULT_COLS, PAGE_SIZE, parseScreenerQuery, writeScreenerQuery, type ScreenerQuery } from '../features/screener/query'
import { METRIC_LABEL, compareMetric, expandRows, filterRows, formatMetric, missingReason, sortRows, type ScreenerRow, type ToUsd } from '../features/screener/rows'
import { MVP_METRIC_KEYS, type FundamentalsFile, type MvpMetricKey } from '../features/screener/types'
import { loadDataJson, loadDataset } from '../utils/dataJson'
import type { DatasetFreshness } from '../utils/datasetEnvelope'
import { fxRate, loadFxTable, type FxTablePayload } from '../utils/fx'
import '../styles/screener.css'

interface CompanyIndexFile { items?: Array<{ c: string; m: string }> }

const QUICK: Array<{ label: string; patch: Partial<ScreenerQuery> | ((q: ScreenerQuery) => ScreenerQuery) }> = [
  { label: '营收 > 100 亿美元', patch: q => ({ ...q, filters: upsert(q.filters, { key: 'revenue', op: 'gt', a: 1e10 }) }) },
  { label: '净利率 > 15%', patch: q => ({ ...q, filters: upsert(q.filters, { key: 'netMargin', op: 'gt', a: 0.15 }) }) },
  { label: '营收同比 > 10%', patch: q => ({ ...q, filters: upsert(q.filters, { key: 'revenueYoY', op: 'gt', a: 0.1 }) }) },
]

function upsert(filters: ScreenerQuery['filters'], next: ScreenerQuery['filters'][number]): ScreenerQuery['filters'] {
  return [...filters.filter(f => f.key !== next.key), next]
}

function hrefFor(row: ScreenerRow, research: Set<string>): string {
  const code = row.tickers[0]
  if (code && research.has(code)) return companyPath({ c: code, m: 'us' })
  return `/invest/us-data?tab=stock&s=${encodeURIComponent(code ?? row.id)}`
}

export default function Screener(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => parseScreenerQuery(params), [params])
  const [file, setFile] = useState<FundamentalsFile | null>(null)
  const [freshness, setFreshness] = useState<DatasetFreshness | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [research, setResearch] = useState<Set<string>>(new Set())
  const [fx, setFx] = useState<FxTablePayload | null>(null)
  const [fxReady, setFxReady] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const moreRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let live = true
    loadDataset<FundamentalsFile>('screener/us-fundamentals.json').then(result => {
      if (!live) return
      setFile(result.data)
      setFreshness(result.freshness)
    }).catch(err => { if (live) setError(err instanceof Error ? err.message : '读取失败') })
    loadFxTable().then(result => {
      if (live) setFx(result.data)
    }).catch(() => {}).finally(() => { if (live) setFxReady(true) })
    loadDataJson<CompanyIndexFile>('company-index.json').then(data => {
      if (!live) return
      setResearch(new Set((data.items ?? []).filter(i => i.m === 'us').map(i => i.c)))
    }).catch(() => {})
    return () => { live = false }
  }, [])

  const toUsd = useMemo<ToUsd>(() => ccy => {
    if (ccy === 'USD') return 1
    if (!fx) return null
    return fxRate(fx, ccy, 'USD')?.rate ?? null
  }, [fx])

  const commit = (next: ScreenerQuery | ((current: ScreenerQuery) => ScreenerQuery)) => {
    setParams(prev => writeScreenerQuery(typeof next === 'function' ? next(parseScreenerQuery(prev)) : next), { replace: true })
  }

  const rows = useMemo(() => file && fxReady ? sortRows(filterRows(expandRows(file), query, toUsd), query.sort, toUsd) : [], [file, fxReady, query, toUsd])
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const page = Math.min(query.page, pageCount)
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const compared = rows.filter(r => query.cmp.includes(r.id) || r.tickers.some(t => query.cmp.includes(`US.${t}`) || query.cmp.includes(t)))
  const cutoff = file?.edgarCutoff ?? freshness?.asOf ?? ''

  const toggleCompare = (row: ScreenerRow) => {
    commit(current => {
      const has = current.cmp.includes(row.id)
      const cmp = has ? current.cmp.filter(id => id !== row.id) : [...current.cmp, row.id].slice(0, 5)
      return { ...current, cmp }
    })
  }

  const exportCsv = () => {
    downloadCsv(`screener-us-${cutoff || 'unknown'}.csv`, buildScreenerCsv(rows, query.cols, cutoff))
  }

  return (
    <Page className="screener-page" title="全市场选股">
      <p className="screener-note">美股 SEC 财务列。数据截止 {cutoff || '读取中'}。行业为 SIC 大类，非 GICS。不构成投资建议。</p>
      <PageDataFreshness datasets={[{ label: '美股财报', freshness, error }]} />
      <div className="screener-toolbar">
        <label>市场
          <select value="us" aria-label="市场" disabled>
            <option value="us">美股</option>
          </select>
        </label>
        <label>搜索
          <input value={query.q} onChange={e => commit(current => ({ ...current, q: e.target.value, page: 1 }))} placeholder="名称或代码" />
        </label>
        <label>营收口径
          <select value={query.unverified} onChange={e => commit(current => ({ ...current, unverified: e.target.value as ScreenerQuery['unverified'], page: 1 }))}>
            <option value="all">全部</option>
            <option value="only">只看口径待核</option>
            <option value="hide">排除口径待核</option>
          </select>
        </label>
      </div>
      <div className="screener-chips" aria-label="常用条件">
        {QUICK.map(item => (
          <button key={item.label} type="button" className="screener-chip" onClick={() => {
            commit(current => {
              const next = typeof item.patch === 'function' ? item.patch(current) : { ...current, ...item.patch }
              return { ...next, page: 1 }
            })
          }}>{item.label}</button>
        ))}
        <button ref={moreRef} type="button" className="screener-chip" onClick={() => setDrawer(true)}>更多条件</button>
      </div>
      {query.ignored.length > 0 && <Callout>该指标暂未开放：{query.ignored.join('、')}。其余条件仍生效。</Callout>}
      <p className="screener-note">市值与估值倍数待行情数据许可确认后开放；规模可用营收或公众流通市值筛选。金额列仍显示报告币种；排序和金额门槛按站内汇率表折成美元后比较{fx?.date ? `（汇率表日期 ${fx.date}）` : ''}。各币种按表内该币种最新汇率，日期可以早于表日期。缺汇率的非美元行不进入金额筛选，排序靠后。</p>
      {error && <LoadError detail={error} onRetry={() => window.location.reload()} />}
      {!error && (!file || !fxReady) && <p>正在读取全市场财报…</p>}
      {file && fxReady && query.view === 'compare' ? (
        <CompareView rows={compared.length ? compared : pageRows.slice(0, 5)} cols={query.cols} research={research} toUsd={toUsd} />
      ) : file && fxReady && (
        <>
          <p>{rows.length} 家 · 第 {page} / {pageCount} 页</p>
          {rows.length === 0 ? <EmptyState title="没有符合条件的公司" /> : (
            <div className="screener-table-wrap">
              <table className="screener-table">
                <thead>
                  <tr>
                    <th><button type="button" onClick={() => commit(current => ({ ...current, sort: current.sort === 'ticker' ? '-ticker' : 'ticker' }))}>公司</button></th>
                    {query.cols.map(col => (
                      <th key={col}>
                        <button type="button" onClick={() => commit(current => ({ ...current, sort: current.sort === `-${col}` ? col : `-${col}` }))}>{METRIC_LABEL[col]}</button>
                      </th>
                    ))}
                    <th>比较</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map(row => (
                    <tr key={row.id}>
                      <td>
                        <Link to={hrefFor(row, research)}>{row.tickers[0] ?? row.id}</Link>
                        {' '}{row.name}
                      </td>
                      {query.cols.map(col => (
                        <td key={col} title={row.v[col] == null ? missingReason(row, col) : undefined}>
                          {formatMetric(col, row.v[col], row.reportCcy)}
                          {revenueUnverified(row.flags) && REVENUE_LINKED_KEYS.has(col) && <span className="screener-flag">口径待核</span>}
                        </td>
                      ))}
                      <td>
                        <button type="button" aria-pressed={query.cmp.includes(row.id)} onClick={() => toggleCompare(row)}>
                          {query.cmp.includes(row.id) ? '已选' : '比较'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="screener-pager">
            <button type="button" disabled={page <= 1} onClick={() => commit(current => ({ ...current, page: Math.max(1, current.page - 1) }))}>上一页</button>
            <button type="button" disabled={page >= pageCount} onClick={() => commit(current => ({ ...current, page: current.page + 1 }))}>下一页</button>
          </div>
        </>
      )}
      {query.cmp.length > 0 && (
        <div className="screener-compare-bar">
          <span>已选 {query.cmp.length} / 5</span>
          <button type="button" onClick={() => commit(current => ({ ...current, view: current.view === 'compare' ? 'table' : 'compare' }))}>
            {query.view === 'compare' ? '返回表格' : '打开比较'}
          </button>
        </div>
      )}
      <div className="screener-actions">
        <button type="button" onClick={exportCsv} disabled={!file || !fxReady}>导出 CSV</button>
        <label>显示列
          <select multiple value={query.cols} onChange={e => {
            const cols = [...e.target.selectedOptions].map(o => o.value).filter((k): k is MvpMetricKey => (MVP_METRIC_KEYS as readonly string[]).includes(k))
            commit(current => ({ ...current, cols: cols.length ? cols : DEFAULT_COLS, page: 1 }))
          }}>
            {MVP_METRIC_KEYS.map(k => <option key={k} value={k}>{METRIC_LABEL[k]}</option>)}
          </select>
        </label>
      </div>
      {drawer && file && fxReady && (
        <div className="screener-drawer" role="dialog" aria-label="更多条件">
          <fieldset>
            <legend>行业</legend>
            {file.sectors.map((name, i) => (
              <label key={name}>
                <input type="checkbox" checked={query.sector.includes(i)} onChange={() => {
                  commit(current => ({ ...current, sector: current.sector.includes(i) ? current.sector.filter(s => s !== i) : [...current.sector, i], page: 1 }))
                }} /> {name}
              </label>
            ))}
          </fieldset>
          <label>
            <input type="checkbox" checked={query.shells} onChange={e => commit(current => ({ ...current, shells: e.target.checked, page: 1 }))} /> 包含空壳公司
          </label>
          <button type="button" onClick={() => { setDrawer(false); moreRef.current?.focus() }}>关闭</button>
        </div>
      )}
    </Page>
  )
}

function CompareView({ rows, cols, research, toUsd }: { rows: ScreenerRow[]; cols: MvpMetricKey[]; research: Set<string>; toUsd: ToUsd }): JSX.Element {
  const keys = cols.length ? cols : DEFAULT_COLS
  return (
    <div className="screener-compare">
      <table>
        <thead>
          <tr>
            <th>指标</th>
            {rows.map(row => <th key={row.id}><Link to={hrefFor(row, research)}>{row.tickers[0] ?? row.id}</Link></th>)}
          </tr>
        </thead>
        <tbody>
          {keys.map(key => {
            const values = rows.map(r => compareMetric(r, key, toUsd)).filter((v): v is number => v != null)
            const best = values.length ? Math.max(...values) : null
            const worst = values.length ? Math.min(...values) : null
            return (
              <tr key={key}>
                <th>{METRIC_LABEL[key]}</th>
                {rows.map(row => {
                  const v = row.v[key]
                  const score = compareMetric(row, key, toUsd)
                  const cls = score != null && best != null && worst != null && best !== worst ? (score === best ? 'screener-best' : score === worst ? 'screener-worst' : '') : ''
                  return (
                    <td key={row.id} className={cls}>
                      {formatMetric(key, v, row.reportCcy)}
                      {revenueUnverified(row.flags) && REVENUE_LINKED_KEYS.has(key) && <span className="screener-flag">口径待核</span>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
          <tr>
            <th>年报营收</th>
            {rows.map(row => <td key={row.id}><Bars values={[row.v.revenueFy3, row.v.revenueFy2, row.v.revenueFy1, row.v.revenueFy0]} /></td>)}
          </tr>
          <tr>
            <th>年报利润</th>
            {rows.map(row => <td key={row.id}><Bars values={[row.v.netIncomeFy3, row.v.netIncomeFy2, row.v.netIncomeFy1, row.v.netIncomeFy0]} /></td>)}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function Bars({ values }: { values: Array<number | null | undefined> }): JSX.Element {
  const nums = values.map(v => v ?? 0)
  const max = Math.max(...nums.map(v => Math.abs(v)), 1)
  return (
    <svg className="screener-bars" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">
      {nums.map((v, i) => {
        const h = Math.round(Math.abs(v) / max * 44)
        return <rect key={i} x={i * 12} y={48 - h} width="8" height={h} />
      })}
    </svg>
  )
}
