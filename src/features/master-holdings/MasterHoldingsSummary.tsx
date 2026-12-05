import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { freshnessOf } from './freshness'
import { useMasterHoldings } from './load'
import { CONFIDENTIAL_HINT, FreshnessBadge, MasterDates, Warnings, edgarFilingsUrl, fmtWeight, freshnessDetail, listText, masterNotes, rowAction, stockRows, todayLocal } from './MasterCards'
import '../../styles/master-holdings.css'

const TOP_N = 10

/** 大师详情页「最新 13F 持仓」：前 10 大、本季新进与清仓、三个日期与新鲜度；已去世的写一句原因 */
export default function MasterHoldingsSummary({ slug }: { slug: string }): JSX.Element | null {
  const holdings = useMasterHoldings()
  if (holdings.state !== 'ok') return null
  const { data } = holdings
  const deceased = data.deceased.find(d => d.slug === slug)
  if (deceased) {
    return (
      <section className="mm-detail__section mh-summary" aria-labelledby="mh-summary-title">
        <h2 id="mh-summary-title">最新 13F 持仓</h2>
        <p className="mh-deceased">{deceased.name}{deceased.reason}，所以大师持仓页里没有这一位。</p>
      </section>
    )
  }
  const master = data.masters.find(m => m.slug === slug)
  if (!master) return null

  const today = todayLocal()
  const freshness = freshnessOf(master, data.checkedAt, today)
  const rows = stockRows(master).slice(0, TOP_N)
  const added = stockRows(master).filter(row => row.action === 'new')
  const notes = masterNotes(master)

  return (
    <section className={`mm-detail__section mh-summary${freshness.level === 'stale' ? ' mh-detail--stale' : ''}`} aria-labelledby="mh-summary-title">
      <h2 id="mh-summary-title">最新 13F 持仓</h2>
      <p className="mm-detail__intro">{master.filer} 申报的 13F 季度快照：持仓只代表报告期末那一天，之后可能已经买卖；只含美股多头与上市期权。不是当前仓位，不构成买卖建议。</p>
      <MasterDates master={master} freshness={freshness} />
      <p className={`mh-fresh mh-fresh--${freshness.level}`}><FreshnessBadge level={freshness.level} /> {freshnessDetail(master, freshness.level)}</p>
      <Warnings master={master} />
      {notes.map(text => <p key={text} className="mh-note" role="note">{text}</p>)}
      {rows.length > 0 ? (
        <TableWrap label={`${master.name}前 ${TOP_N} 大 13F 持仓`} className="mh-table-wrap">
          <table className="ui-table mh-table">
            <thead>
              <tr>
                <th scope="col">公司</th>
                <th scope="col" className="mh-num">占比</th>
                <th scope="col">本季动作</th>
                <th scope="col" className="mh-num">连续持有</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.key}>
                  <th scope="row">
                    <span className="mh-company">
                      <strong>{row.ticker ?? row.issuer}</strong>
                      {row.ticker ? <small>{row.issuer}</small> : <small className="mh-pending">代码待核</small>}
                    </span>
                  </th>
                  <td className="mh-num">{fmtWeight(row.weight)}</td>
                  <td>{rowAction(master, row)}</td>
                  <td className="mh-num">{row.quartersHeld} 季</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : <p className="mh-empty">这一期没有股票持仓可显示。</p>}
      <div className="mh-changes">
        <p><strong>本季新进</strong> {listText(added.map(row => `${row.ticker ?? row.issuer} ${fmtWeight(row.weight)}`))}</p>
        <p><strong>本季清仓</strong> {listText(master.exits.map(e => `${e.ticker ?? e.issuer}（上期 ${fmtWeight(e.prevWeight)}）`))}</p>
        {master.confidentialOmitted && master.exits.length > 0 && <p className="mh-warn" role="note">{CONFIDENTIAL_HINT}</p>}
      </div>
      <p className="mh-links">
        <Link to={`/invest/macro-masters?view=holdings&master=${master.slug}`}>查看全部持仓与跨大师汇总</Link>
        {master.edgarUrl && <a href={master.edgarUrl} target="_blank" rel="noopener noreferrer">EDGAR 原件</a>}
        {freshness.level !== 'latest' && <a href={edgarFilingsUrl(master.cik)} target="_blank" rel="noopener noreferrer">去 EDGAR 查新申报</a>}
      </p>
    </section>
  )
}
