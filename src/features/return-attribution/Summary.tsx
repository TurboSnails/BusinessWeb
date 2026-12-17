import React from 'react'
import { money } from './book'
import type { Ledger, Report, Totals } from './types'

const sign = (value: bigint | null) => !value ? '' : value > 0n ? 'ra-profit' : 'ra-loss'

function Breakdown({ totals: t, children }: React.PropsWithChildren<{ totals: Totals }>) {
  const rows: [string, bigint][] = [
    ['已实现价差', t.realized], ['未实现价差', t.unrealized], ['现金分红', t.dividends],
    ['证券汇兑', t.securityFx], ['现金汇兑', t.cashFx], ['换汇差额', t.exchangeFx],
    ['手续费', -t.fees], ['税费', -t.taxes],
  ]
  const max = rows.reduce((m, [, n]) => n > m ? n : -n > m ? -n : m, 1n)
  return <>
    <div className="ra-kpis">
      <div><span>累计净收益</span><strong className={sign(t.profit)}>{money(t.profit, true)}</strong></div>
      <div><span>期末总资产</span><strong>{money(t.ending)}</strong></div>
      <div><span>累计净投入</span><strong>{money(t.netCapital)}</strong></div>
    </div>
    {children}
    <div className="ra-breakdown">
      <section className="ra-box">
        <h2>收益来自哪里</h2>
        <div className="ra-bars">{rows.map(([name, n]) => {
          const width = Math.abs(Number(n * 1000n / max)) / 10
          return <div className={'ra-bar ' + sign(n)} key={name}>
            <span>{name}</span>
            <svg aria-hidden="true" viewBox="0 0 200 16" preserveAspectRatio="none">
              <path d="M100 0V16" stroke="var(--text-secondary)" strokeWidth="0.7" />
              <rect x={n < 0n ? 100 - width : 100} y="3" width={width} height="10" rx="2" fill="currentColor" />
            </svg>
            <b>{money(n, true)}</b>
          </div>
        })}</div>
      </section>
      <section className="ra-box">
        <h2>账户对账</h2>
        <dl className="ra-math">
          <div><dt>期末证券市值</dt><dd>{money(t.securities)}</dd></div>
          <div><dt>期末现金</dt><dd>{money(t.cash)}</dd></div>
          <div><dt>入金和期初持仓</dt><dd>{money(t.deposits)}</dd></div>
          <div><dt>出金</dt><dd>{money(t.withdrawals)}</dd></div>
          <div><dt>期末总资产 − 净投入</dt><dd>{money(t.profit, true)}</dd></div>
          <div><dt>八项收益合计</dt><dd>{money(rows.reduce((s, [, n]) => s + n, 0n), true)}</dd></div>
        </dl>
        <p className="ra-ok">账内差额 {money(t.residual)} 元</p>
        <p className="ra-muted">两种算法使用同一份流水。请再与券商对账单核对余额和份额，检查有无漏记。</p>
      </section>
    </div>
  </>
}

export function Summary({ report, ledger, children }: React.PropsWithChildren<{ report: Report; ledger: Ledger }>) {
  return <>
    {report.totals ? <Breakdown totals={report.totals}>{children}</Breakdown> : <section className="ra-box ra-warn">
      <h2>补齐期末估值后显示总收益</h2>
      <ul>{report.missing.map(s => <li key={s}>{s}</li>)}</ul>
      <p>下方已列出可核对的余额和份额。破折号表示数据不足。</p>
    </section>}
    {!report.totals && children}
    <section className="ra-box" id="positions">
      <h2>现金与证券明细</h2>
      <div className="ra-cash">{report.cash.map(c => <div key={c.currency}>
        <b>{c.currency} {money(c.balance)}</b>
        <span>折合 ¥{money(c.valueCny)}{c.currency !== 'CNY' && ledger.rates[c.currency] && ' · 汇率 ' + ledger.rates[c.currency]}</span>
      </div>)}</div>
      {!!report.positions.length && <>
        <div className="ra-scroll" tabIndex={0} role="region" aria-label="按证券查看收益">
          <table>
            <thead><tr>{['证券', '剩余份额', '成本（原币）', '市值（原币）', '折合市值', '已实现', '未实现', '分红', '汇兑', '手续费', '税费', '净收益'].map(x => <th key={x}>{x}</th>)}</tr></thead>
            <tbody>{report.positions.map(p => <tr key={p.currency + ':' + p.symbol}>
              <th scope="row">{p.symbol} <small>{p.currency}</small></th>
              <td>{p.shares}</td><td>{money(p.cost)}</td><td>{money(p.value)}</td><td>{money(p.valueCny)}</td>
              {[p.realized, p.unrealized, p.dividends, p.fx, -p.fees, -p.taxes, p.profit].map((v, i) =>
                <td key={i} className={sign(v)}>{money(v, true)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <p className="ra-muted">成本为剩余份额的原币本金。单只证券只扣随该证券流水记录的费用和税款，另记的账单费用、现金汇兑和换汇差额计入账户总收益。</p>
      </>}
    </section>
  </>
}
