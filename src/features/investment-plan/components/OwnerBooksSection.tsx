// /invest/my-plan「两本账」：每只持仓是长线还是波段、买入理由、什么情况说明我错了（波段写退出规则）、下次复查日（下次财报）。
// 内容在 ownerTheses.ts（草拟，作者改）；复查日读 owner-valuation.json 的下次财报日。
import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../../components/ui'
import { OWNER_LINES } from '../ownerPortfolio'
import { OWNER_BOOK_LABEL, OWNER_SWING_CAP_PCT, OWNER_THESES, bookTotals } from '../ownerTheses'
import { daysUntil } from '../ownerValuation'
import { localToday, useOwnerValuation } from './useOwnerValuation'

type LinkTo = { href: string; title: string } | null

export function OwnerBooksSection({ linkFor, today: todayProp }: { linkFor?: (code: string) => LinkTo; today?: string }): JSX.Element {
  const valuation = useOwnerValuation()
  const today = todayProp ?? localToday()
  const lines = OWNER_LINES.filter(l => OWNER_THESES[l.code])
  const totals = bookTotals(lines, OWNER_THESES)
  const count = (b: 'long' | 'swing') => lines.filter(l => OWNER_THESES[l.code].book === b).length
  const sorted = [...lines].sort((a, b) => {
    const ba = OWNER_THESES[a.code].book, bb = OWNER_THESES[b.code].book
    return ba === bb ? b.target - a.target : ba === 'long' ? -1 : 1
  })
  const missing = OWNER_LINES.filter(l => !OWNER_THESES[l.code]).map(l => l.code)
  const overSwing = totals.swing > OWNER_SWING_CAP_PCT

  return (
    <section className="ip-owner-books" aria-labelledby="ip-owner-books-title" data-testid="ip-owner-books">
      <h2 id="ip-owner-books-title" className="ip-h2">两本账：长线与波段</h2>
      <p data-testid="ip-books-summary">
        长线 {count('long')} 只、目标合计 <strong>{totals.long}%</strong>：不设卖出价，只在偏离目标太多时再平衡，出现「说明我错了」的情况才卖。
        波段 {count('swing')} 只、合计 <strong className={overSwing ? 'ip-books-over' : undefined}>{totals.swing}%</strong>（上限 {OWNER_SWING_CAP_PCT}%{overSwing ? '，已超' : ''}）：可以设买卖价，到退出规则就走。
        每只先定好属于哪本账，不中途换。
      </p>
      <TableWrap label="两本账" className="ip-table-wrap">
        <table className="ip-table ip-books-table ip-stack-table" data-testid="ip-books-table">
          <caption className="ip-sr-only">每只持仓属于长线还是波段、买入理由、什么情况说明我错了或退出规则、下次复查日</caption>
          <thead>
            <tr>
              <th scope="col">公司</th>
              <th scope="col">账本</th>
              <th scope="col" className="ip-num">目标</th>
              <th scope="col">买入理由</th>
              <th scope="col">什么情况说明我错了 / 退出规则</th>
              <th scope="col">下次复查</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(l => {
              const t = OWNER_THESES[l.code]
              const link = linkFor?.(l.code) ?? null
              const name = (
                <>
                  <span className="ip-code">{l.code}</span>
                  <span className="ip-holding-name">{l.name}</span>
                </>
              )
              const next = valuation.status === 'done' ? valuation.file.items[l.code]?.nextEarnings ?? null : null
              return (
                <tr key={l.code} data-book={t.book}>
                  <th scope="row">{link ? <Link className="ip-holding-link" to={link.href} title={link.title}>{name}</Link> : name}</th>
                  <td data-label="账本"><span className={`ip-book-tag is-${t.book}`}>{OWNER_BOOK_LABEL[t.book]}</span></td>
                  <td className="ip-num" data-label="目标">{l.target}%</td>
                  <td data-label="买入理由">{t.thesis}</td>
                  <td data-label={t.book === 'long' ? '什么情况说明我错了' : '退出规则'}>{t.check}</td>
                  <td data-label="下次复查">
                    {next ? (
                      <>
                        <span className="ip-books-date">{next}</span>
                        <span className="ip-muted"> 财报后 · {daysUntil(next, today)} 天</span>
                      </>
                    ) : (
                      <span className="ip-muted">{valuation.status === 'loading' ? '读取中' : '财报日未公布'}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ip-muted">
        理由和门槛是草拟的检查点，不是研究结论，作者可以改；每次财报后对照一次。{missing.length ? `还没定账本：${missing.join('、')}。` : ''}
        加仓前的检查清单见<Link to="/invest/my-rules#ip-buy-checklist-title">我的策略</Link>。
      </p>
    </section>
  )
}
