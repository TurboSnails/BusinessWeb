import React from 'react'
import { Link } from 'react-router-dom'
import { holdingLink, type CompanyRefIndex } from './links'

/** 持仓表里的公司名：能对上站内个股详情页的，代码可点击进入（研究页或个股分析） */
export default function HoldingName({ ticker, tickers, issuer, refs }: {
  ticker: string | null
  tickers?: (string | null)[] | null
  issuer: string
  refs: CompanyRefIndex | null | undefined
}): JSX.Element {
  const link = holdingLink({ ticker, tickers: (tickers ?? []).filter((t): t is string => Boolean(t)) }, refs)
  const label = ticker ?? issuer
  return (
    <span className="mh-company">
      {link
        ? <Link to={link.href} title={link.title} className="mh-company__link"><strong>{label}</strong></Link>
        : <strong>{label}</strong>}
      <small>
        {ticker ? issuer : <span className="mh-pending">代码待核</span>}
        {link && <span className="mh-company__kind">{link.kind === 'research' ? ' · 研究页' : ' · 个股分析'}</span>}
      </small>
    </span>
  )
}
