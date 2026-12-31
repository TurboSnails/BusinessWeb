// /invest/my-plan「两本账」：每只持仓是长线还是波段、买入理由、什么情况说明我错了（波段写退出规则）、下次复查日（下次财报）。
// 内容在 ownerTheses.ts（草拟，作者改）；复查日读 owner-valuation.json 的下次财报日。
// 核对条件下面附最近一次已披露的营收、每股收益和预期差，不替作者判断「说明我错了」是否成立。
import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../../components/ui'
import { NotebookPen } from 'lucide-react'
import { TOO_EXPENSIVE, WRONG_EXIT } from '../../plan/decisionLines'
import { OwnerFold } from './OwnerFold'
import { OWNER_LINES } from '../ownerPortfolio'
import { EXIT_MISSING, OWNER_BOOK_LABEL, OWNER_THESES, bookTotals, exitMissing } from '../ownerTheses'
import { needsRecheck, newRuleFrom, THESIS_CHECKS, THESIS_CHECKS_AS_OF, VERDICT_LABEL } from '../thesisChecks'
import { daysUntil } from '../ownerValuation'
import { formatPct, formatValue, type MetricView } from '../../research-hub/earningsTrack'
import { latestReport, useEarningsTrack, type EarningsTrackState } from './OwnerBooksSectionReport'
import { localToday, useOwnerValuation } from './useOwnerValuation'

type LinkTo = { href: string; title: string } | null

function metricText({ kind, actual, last, surprise }: MetricView): string {
  const amount = (value: number, currency: string | null) => formatValue(kind, value) + (currency ? ' ' + currency : '')
  const name = kind === 'eps' ? '每股收益' : '营收'
  if (!actual) return `${name}：实际值站内未收录${last ? `，披露前预期 ${amount(last.value, last.currency)}` : ''}`
  const gap = !surprise ? '，预期差无法核对'
    : surprise.direction === 'inline' ? '，与预期持平'
      : `，${surprise.direction === 'above' ? '高于' : '低于'}预期 ${surprise.pct === null ? formatValue(kind, Math.abs(surprise.abs)) : formatPct(Math.abs(surprise.pct)).replace('+', '')}`
  return `${name}：实际 ${amount(actual.value, actual.currency)}${gap}`
}

/** 逐条对照：最近实际值 · 披露日 · 没碰到 / 碰到 / 说不清 / 没有数据 */
function ThesisChecks({ code, stale }: { code: string; stale: boolean }) {
  const from = newRuleFrom(code)
  return <>
    {stale ? <strong className="ip-books-line ip-books-stale">有新财报，待重新核对</strong>
      : from && <strong className="ip-books-line ip-books-stale">有新写的条件，从 {from} 的财报起算，对过之前先不加仓</strong>}
    {THESIS_CHECKS.filter(c => c.code === code).map(c => (
      <span key={c.item} className="ip-books-line ip-books-check" data-verdict={c.verdict}>
        <b>{VERDICT_LABEL[c.verdict]}</b> {c.item}：{c.latest}
        <a href={c.source} target="_blank" rel="noopener noreferrer">{c.reported} 披露</a>
      </span>
    ))}
  </>
}

function ReportCell({ code, track, today }: { code: string; track: EarningsTrackState; today: string }) {
  const report = track.status === 'done' ? latestReport(track.file, code) : null
  const checked = THESIS_CHECKS.some(c => c.code === code)
  const checks = checked && <ThesisChecks code={code} stale={needsRecheck(code, report?.date ?? null, today)} />
  if (checked && !report) return checks
  if (track.status === 'loading') return <span className="ip-muted">读取中</span>
  return (
    <>
      {checks}
      {report ? (
        <>
          <span className="ip-books-date">最近财报 {report.date} 披露</span>
          <span className="ip-books-line">{metricText(report.revenue)}</span>
          <span className="ip-books-line">{metricText(report.eps)}</span>
        </>
      ) : <span className="ip-muted">{track.status === 'error' ? '财报结果读取失败' : '站内暂无已披露结果'}</span>}
      {!checked && <span className="ip-books-line ip-books-source">需人工核对原文：核对条件涉及的分部与经营数据</span>}
    </>
  )
}

export function OwnerBooksSection({ linkFor, today: todayProp }: { linkFor?: (code: string) => LinkTo; today?: string }): JSX.Element {
  const valuation = useOwnerValuation()
  const track = useEarningsTrack()
  const today = todayProp ?? localToday()
  const lines = OWNER_LINES.filter(l => OWNER_THESES[l.code])
  const totals = bookTotals(lines, OWNER_THESES)
  const count = (b: 'long' | 'swing') => lines.filter(l => OWNER_THESES[l.code].book === b).length
  const sorted = [...lines].sort((a, b) => {
    const ba = OWNER_THESES[a.code].book, bb = OWNER_THESES[b.code].book
    return ba === bb ? b.target - a.target : ba === 'long' ? -1 : 1
  })
  const missing = OWNER_LINES.filter(l => !OWNER_THESES[l.code]).map(l => l.code)
  const swingGap = lines.some(l => exitMissing(OWNER_THESES[l.code]))

  return (
    <OwnerFold id="ip-owner-books-title" icon={NotebookPen} title="两本账" className="ip-owner-books" testId="ip-owner-books"
      note={`长线 ${count('long')} 只、波段 ${count('swing')} 只，写明买入理由和「什么情况说明我错了」${missing.length ? `；${missing.length} 只还没定` : ''}`}>
      <p data-testid="ip-books-summary">
        长线 {count('long')} 只、目标合计 <strong>{totals.long}%</strong>：不设卖出价，{TOO_EXPENSIVE}，偏离目标太多时再平衡。{WRONG_EXIT}。
        波段 {count('swing')} 只、合计 <strong>{totals.swing}%</strong>：可以设买卖价，到退出规则就走{swingGap ? `；现在${EXIT_MISSING}` : ''}。
        每只先定好属于哪本账，不中途换。
      </p>
      <TableWrap label="两本账" className="ip-table-wrap">
        <table className="ip-table ip-books-table ip-stack-table" data-testid="ip-books-table">
          <caption className="ip-sr-only">每只持仓属于长线还是波段、买入理由、什么情况说明我错了或退出规则和最近财报、下次复查日</caption>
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
                  <td data-label={t.book === 'long' ? '什么情况说明我错了' : '退出规则'}>
                    {t.check}
                    {exitMissing(t) && <strong className="ip-books-line ip-books-stale">{EXIT_MISSING}。</strong>}
                    {l.kind !== 'silver' && <div className="ip-books-report"><ReportCell code={l.code} track={track} today={today} /></div>}
                  </td>
                  <td data-label="下次复查">
                    {l.kind === 'silver' ? (exitMissing(t) ? '还没定日期' : `到期日 ${t.exit!.due}`) : next ? (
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
        理由和门槛是草拟的检查点，不是研究结论，作者可以改；每次财报后对照一次。「没碰到、碰到、说不清」是 {THESIS_CHECKS_AS_OF} 按各公司最近一期披露整理的，下次财报后要更新。说不清的先不加仓。12 月 24 日把几家说不清的条件改成了数字，从各家下次财报起算，以前的结论不改。12 月 28 日又改了 Cerebras 两处：客户占比换了算法，补上 OpenAI 交付。12 月 31 日再核了一次：持仓都还没出新一季财报，对照数字没改。台积电 12 月营收 1 月 8 日公布，四季报 1 月 14 日。{missing.length ? `还没定账本：${missing.join('、')}。` : ''}
        加仓前的检查清单见<Link to="/invest/my-rules#ip-buy-checklist-title">我的策略</Link>。
      </p>
    </OwnerFold>
  )
}
