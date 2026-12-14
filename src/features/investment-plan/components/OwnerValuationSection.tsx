// /invest/my-plan「估值与财报」：作者每只持仓的市盈率、远期市盈率、相对标普 500，下次财报日；底部是按市值的组合综合读数。
// 数据：public/data/owner-valuation.json（scripts/owner-valuation.mjs 每个交易日收盘后更新），算法见 ownerValuation.ts。
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../../components/ui'
import { loadDataJson } from '../../../utils/dataJson'
import { OWNER_LINES } from '../ownerPortfolio'
import { buildValuationRows, compositePe, daysUntil, parseOwnerValuation, premiumVs, type OwnerValuationFile, type PeValue, type ValuationRow } from '../ownerValuation'

type Link_ = { href: string; title: string } | null
type SortKey = 'weight' | 'trailing' | 'forward' | 'earnings'
const SOON_DAYS = 14

const times = (v: number | null): string => (v === null ? '—' : `${v.toFixed(1)}×`)
const peText = (p: PeValue): string => (p === null ? '—' : p.kind === 'loss' ? '亏损' : times(p.value))
const peNum = (p: PeValue): number | null => (p && p.kind === 'pe' ? p.value : null)
const share = (v: number | null): string => (v === null ? '—' : `${(v * 100).toFixed(1)}%`)
const signed = (v: number | null): string => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(0)}%`)
// 相对标普只分「贵 / 便宜」两档（±10% 以外），不用页面的涨红跌绿
const premTone = (v: number | null): string | undefined => (v === null ? undefined : v > 0.1 ? 'ip-val-rich' : v < -0.1 ? 'ip-val-cheap' : undefined)

const localToday = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function sortValue(r: ValuationRow, key: SortKey): number | null {
  if (key === 'weight') return r.weight
  if (key === 'trailing') return peNum(r.trailing) ?? (r.trailing?.kind === 'loss' ? Number.POSITIVE_INFINITY : null)
  if (key === 'forward') return peNum(r.forward) ?? (r.forward?.kind === 'loss' ? Number.POSITIVE_INFINITY : null)
  return r.nextEarnings ? Date.parse(r.nextEarnings) : null
}

export function OwnerValuationSection({ linkFor, today: todayProp }: { linkFor?: (code: string) => Link_; today?: string }): JSX.Element {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'done'; file: OwnerValuationFile }>({ status: 'loading' })
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'weight', dir: -1 })
  const today = todayProp ?? localToday()

  useEffect(() => {
    let alive = true
    loadDataJson<unknown>('owner-valuation.json').then(
      raw => {
        const file = parseOwnerValuation(raw)
        if (alive) setState(file ? { status: 'done', file } : { status: 'error' })
      },
      () => { if (alive) setState({ status: 'error' }) },
    )
    return () => { alive = false }
  }, [])

  const view = useMemo(() => {
    if (state.status !== 'done') return null
    const { file } = state
    // 加密资产没有市盈率，不进这张表
    const lines = OWNER_LINES.filter(l => !('kind' in l && l.kind === 'crypto'))
    const rows = buildValuationRows(lines, file)
    const trailing = compositePe(lines, file, 'trailingEps')
    const forward = compositePe(lines, file, 'forwardEps')
    return { file, rows, trailing, forward }
  }, [state])

  const title = (
    <h2 id="ip-owner-valuation-title" className="ip-h2">
      估值与财报：每只的市盈率、组合对比标普 500
    </h2>
  )
  if (!view) {
    return (
      <section className="ip-owner-valuation" aria-labelledby="ip-owner-valuation-title">
        {title}
        <p className="ip-muted" role="status">{state.status === 'error' ? '估值数据读取失败，稍后再试。' : '正在读取估值数据…'}</p>
      </section>
    )
  }

  const { file, rows, trailing, forward } = view
  const spx = file.spx
  const sorted = [...rows].sort((a, b) => {
    const x = sortValue(a, sort.key), y = sortValue(b, sort.key)
    if (x === null && y === null) return 0
    if (x === null) return 1
    if (y === null) return -1
    return (x - y) * sort.dir
  })
  const toggle = (key: SortKey): void => setSort(cur => (cur.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: key === 'weight' ? -1 : 1 }))
  const upcoming = rows.filter(r => r.nextEarnings).sort((a, b) => (a.nextEarnings! < b.nextEarnings! ? -1 : 1))
  const next = upcoming[0]
  const losers = rows.filter(r => r.trailing?.kind === 'loss').map(r => r.code)
  const stale = rows.filter(r => r.status !== 'ok').map(r => r.code)
  const headers: { key: SortKey | null; label: string; num: boolean }[] = [
    { key: null, label: '公司', num: false },
    { key: 'weight', label: '占股票', num: true },
    { key: 'trailing', label: '市盈率', num: true },
    { key: null, label: '相对标普', num: true },
    { key: 'forward', label: '远期市盈率', num: true },
    { key: null, label: '相对标普', num: true },
    { key: 'earnings', label: '下次财报', num: false },
  ]

  return (
    <section className="ip-owner-valuation" aria-labelledby="ip-owner-valuation-title">
      {title}
      <p data-testid="ip-valuation-summary">
        按现价市值算，股票部分的综合市盈率 <strong>{times(trailing.all)}</strong>
        {spx ? <>，标普 500 是 {times(spx.trailing)}，{premiumText(premiumVs(trailing.all, spx.trailing))}</> : null}；
        远期市盈率 <strong>{times(forward.all)}</strong>
        {spx ? <>，标普 500 是 {times(spx.forward)}，{premiumText(premiumVs(forward.all, spx.forward))}</> : null}。
        {next ? <> 最近一次财报：{next.code} {next.name} {next.nextEarnings}{next.nextEarningsEstimate ? '（预计）' : ''}，{daysUntil(next.nextEarnings!, today)} 天后。</> : null}
      </p>
      <TableWrap label="估值与财报" className="ip-table-wrap">
        <table className="ip-table ip-valuation-table ip-stack-table ip-compact-cards" data-testid="ip-valuation-table">
          <caption className="ip-sr-only">作者每只持仓的市盈率、远期市盈率、相对标普 500 的溢价和下次财报日</caption>
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={i} scope="col" className={h.num ? 'ip-num' : undefined} aria-sort={h.key && sort.key === h.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  {h.key ? (
                    <button type="button" className="ip-sort" onClick={() => toggle(h.key!)}>
                      {h.label}
                      {sort.key === h.key ? <span aria-hidden="true">{sort.dir === 1 ? ' ↑' : ' ↓'}</span> : null}
                    </button>
                  ) : (
                    h.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => {
              const link = linkFor?.(r.code) ?? null
              const name = (
                <>
                  <span className="ip-code">{r.code}</span>
                  <span className="ip-holding-name">{r.name}</span>
                </>
              )
              const tPrem = spx ? premiumVs(peNum(r.trailing), spx.trailing) : null
              const fPrem = spx ? premiumVs(peNum(r.forward), spx.forward) : null
              const days = r.nextEarnings ? daysUntil(r.nextEarnings, today) : null
              return (
                <tr key={r.code}>
                  <th scope="row">{link ? <Link className="ip-holding-link" to={link.href} title={link.title}>{name}</Link> : name}</th>
                  <td className="ip-num" data-label="占股票">{share(r.weight)}</td>
                  <td className="ip-num" data-label="市盈率">{peText(r.trailing)}</td>
                  <td className={`ip-num ${premTone(tPrem) ?? ''}`} data-label="市盈率比标普">{signed(tPrem)}</td>
                  <td className="ip-num" data-label="远期市盈率">{peText(r.forward)}</td>
                  <td className={`ip-num ${premTone(fPrem) ?? ''}`} data-label="远期比标普">{signed(fPrem)}</td>
                  <td data-label="下次财报" className={days !== null && days <= SOON_DAYS ? 'ip-val-soon' : undefined}>
                    {r.nextEarnings ? (
                      <>
                        {r.nextEarnings}
                        <span className="ip-muted"> · {days} 天后{r.nextEarningsEstimate ? ' · 预计' : ''}</span>
                      </>
                    ) : (
                      <span className="ip-muted">未公布</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="ip-valuation-total">
              <th scope="row">组合综合（亏损也计入）</th>
              <td className="ip-num" data-label="占股票">100%</td>
              <td className="ip-num" data-label="市盈率">{times(trailing.all)}</td>
              <td className={`ip-num ${premTone(premiumVs(trailing.all, spx?.trailing)) ?? ''}`} data-label="市盈率比标普">{signed(premiumVs(trailing.all, spx?.trailing))}</td>
              <td className="ip-num" data-label="远期市盈率">{times(forward.all)}</td>
              <td className={`ip-num ${premTone(premiumVs(forward.all, spx?.forward)) ?? ''}`} data-label="远期比标普">{signed(premiumVs(forward.all, spx?.forward))}</td>
              <td data-label="下次财报" />
            </tr>
            <tr>
              <th scope="row">组合综合（只算盈利公司）</th>
              <td className="ip-num ip-muted" data-label="占股票">{share(trailing.profitableShare)} / {share(forward.profitableShare)}</td>
              <td className="ip-num" data-label="市盈率">{times(trailing.profitable)}</td>
              <td className={`ip-num ${premTone(premiumVs(trailing.profitable, spx?.trailing)) ?? ''}`} data-label="市盈率比标普">{signed(premiumVs(trailing.profitable, spx?.trailing))}</td>
              <td className="ip-num" data-label="远期市盈率">{times(forward.profitable)}</td>
              <td className={`ip-num ${premTone(premiumVs(forward.profitable, spx?.forward)) ?? ''}`} data-label="远期比标普">{signed(premiumVs(forward.profitable, spx?.forward))}</td>
              <td data-label="下次财报" />
            </tr>
            <tr>
              <th scope="row">标普 500（SPY）</th>
              <td className="ip-num" data-label="占股票">—</td>
              <td className="ip-num" data-label="市盈率">{spx ? times(spx.trailing) : '—'}</td>
              <td className="ip-num" data-label="市盈率比标普">—</td>
              <td className="ip-num" data-label="远期市盈率">{spx ? times(spx.forward) : '—'}</td>
              <td className="ip-num" data-label="远期比标普">—</td>
              <td data-label="下次财报" />
            </tr>
          </tfoot>
        </table>
      </TableWrap>
      <details className="ip-note">
        <summary>口径与来源</summary>
        <p>
          市盈率 = 现价 ÷ 过去 12 个月每股盈利；远期市盈率 = 现价 ÷ 下一财年一致预期每股盈利；盈利为负记「亏损」。个股数据和下次财报日来自 Yahoo Finance，
          标「预计」的是 Yahoo 按往年推算、公司还没正式公告的日期。数据 {file.asOf} 更新（每个交易日收盘后）。
        </p>
        <p>
          综合市盈率 = 股票市值合计 ÷ 这些股数对应的盈利合计，和指数的算法一样，按现价市值加权；不含现金。亏损公司的负盈利也计入，所以会把综合读数抬高
          {losers.length ? `（目前过去 12 个月亏损的有 ${losers.join('、')}）` : ''}；「只算盈利公司」一行去掉了亏损股，括号里是它们占股票市值的比例（市盈率 / 远期）。
        </p>
        <p>
          标普 500：History of Market（historyofmarket.com，CC BY 4.0）。市盈率按 500 只成分股市值加权逐日计算（{spx?.trailingAsOf ?? '—'}）；
          远期是它自算的 FY1/FY2 混合一致预期（{spx?.forwardAsOf ?? '—'}），和 Yahoo 个股的「下一财年」不完全同口径，相差 1–2 个倍数点以内别太当真。
          {spx?.stale ? ' 这次标普数据没取到，显示的是上一次的值。' : ''}
        </p>
        {stale.length ? <p>这次没取到最新数据、沿用上一次的：{stale.join('、')}。</p> : null}
      </details>
    </section>
  )
}

function premiumText(v: number | null): string {
  if (v === null) return '没法比较'
  if (Math.abs(v) < 0.005) return '和标普持平'
  return `比标普${v > 0 ? '贵' : '便宜'} ${Math.abs(v * 100).toFixed(0)}%`
}
