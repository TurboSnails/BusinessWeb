import React, { useState } from 'react'
import FutureCompanyLink from '../FutureCompanyLink'
import { ResearchSummary } from '../../data/futureTrendsResearch'
import { presentation, priorityNames, priceLabel, percentLabel, dateLabel, displayText, winLabel, CAUTION } from '../../data/futureTrendsPresentation'

function mobileQuote(r: ResearchSummary): React.ReactNode {
  if (r.price === null) return '报价待补充'
  const date = dateLabel(r.priceDate.slice(0, 10))
  return <>{date === '报价待补充' ? '报价日期待补充' : date + ' 报价'}：<span className="nowrap-unit">{priceLabel(r.price, r.currency)}</span></>
}

/** action：可选的行内操作（如「加入我的池」），放在公司名下方，不改变列宽。
 * note：旧研究之后又有新结论时的提醒；有它就不再摆旧的盈亏比和旧条件价。
 * fold：手机上每家先只露名字和现价一行，理由、价格、隐忧点开再看（电脑表格不变） */
export default function CompanyComparison({ rows, action, note, fold = false }: { rows: ResearchSummary[]; action?: (r: ResearchSummary) => React.ReactNode; note?: (r: ResearchSummary) => React.ReactNode; fold?: boolean }): JSX.Element {
  const [open, setOpen] = useState<readonly string[]>([])
  return <table className={fold ? 'ft-table ft-table--fold' : 'ft-table'}><caption className="visually-hidden">公司比较：原研究理由、报价与条件价、情景盈亏比与隐忧</caption>
    <thead><tr>{['公司 / 业务', '原研究理由与跟踪条件', '价格条件', '情景盈亏比', '主要隐忧'].map(t => <th scope="col" key={t}>{t}</th>)}</tr></thead>
    <tbody>{rows.map(r => { const p = presentation(r); const isOpen = open.includes(r.key); const newer = note?.(r); return <tr key={r.key} className={fold && isOpen ? 'is-open' : undefined}>
      <th scope="row"><span className={`ft-badge ft-badge--${p.priority}`}>{priorityNames[p.priority]}</span><strong className="ft-company"><FutureCompanyLink name={r.name} code={r.code} /></strong><small>{r.code}</small><small>{p.industry}</small>{CAUTION[r.key] && <small className="ft-wait"><span>注意</span>{CAUTION[r.key]}</small>}{newer}{fold && <span className="ft-brief">{mobileQuote(r)}{!newer && r.ratio !== null && <>，涨的空间是跌的 <span className="nowrap-unit">{r.ratio.toFixed(1)} 倍</span></>}</span>}{action && <div className="ft-row-action">{action(r)}</div>}{fold && <button type="button" className="ft-unfold" aria-expanded={isOpen} aria-label={`${isOpen ? '收起' : '看理由和隐忧'} ${r.name}`} onClick={() => setOpen(isOpen ? open.filter(k => k !== r.key) : [...open, r.key])}>{isOpen ? '收起' : '看理由和隐忧'}</button>}</th>
      <td data-label="原研究理由与跟踪条件"><p>{displayText(p.reason)}</p><p className="ft-wait"><span>等什么</span>{p.watch}</p></td>
      <td data-label="价格条件" className="ft-number"><strong>{priceLabel(r.price, r.currency)}</strong><small>{dateLabel(r.priceDate)}{r.price !== null && ' · 报价快照'}</small>{!newer && <div className="ft-target">2:1 条件价<small>{priceLabel(r.threshold, r.currency)}</small></div>}</td>
      <td data-label="情景盈亏比" className="ft-number">{newer ? <small>旧的算法不算数了，看新结论</small> : <><strong>{r.ratio === null ? '暂不适用' : `${r.ratio.toFixed(2)} : 1`}</strong><small>基准 {percentLabel(r.up)}</small><small>悲观 {percentLabel(r.down === null ? null : -r.down)}</small></>}</td>
      <td data-label="主要隐忧"><p className="ft-concern">{displayText(r.concern)}</p><small>{winLabel(r)}</small><small>{r.depth}</small></td>
    </tr> })}</tbody>
  </table>
}
