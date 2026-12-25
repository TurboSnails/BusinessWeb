import React from 'react'
import { Link } from 'react-router-dom'
import PlainCard, { type PlainRow } from '../components/PlainCard'
import { LeadText, Page } from '../components/ui'
import StrategySpecView from '../features/strategy-spec/StrategySpecView'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'

/** 数字取自现行版 v1.3.4「一、概要」的历史表现一行；换版本时一起核对（有测试） */
export const SPEC_PLAIN_ROWS: PlainRow[] = [
  { id: 'annual', label: '过去平均每年赚', word: '10.3%（一直拿着：11.1%）', tone: 'mid' },
  { id: 'drop', label: '最惨时跌过', word: '33%（一直拿着：55%）', tone: 'good' },
  { id: 'weak', label: '它躲不开的', word: '一个月内的突然大跌', tone: 'bad' },
]

export default function StrategySpec(): JSX.Element {
  return (
    <Page className="cs-page ss-page">
      <header className="page-head cs-head">
        <h1>综合策略说明书</h1>
        <Link className="cs-head__desk" to="/invest/strategy">查看当前策略 →</Link>
        <LeadText className="cs-head__lead" data-testid="ss-lead">
          股票放多少的完整规矩、怎么做、过去管不管用。
        </LeadText>
      </header>
      <PlainCard
        testId="spec-plain"
        title="少赚一点，换少跌很多"
        action={<>每月头三天看一次<Link to="/invest/strategy">综合策略</Link>，只把「按月调整」那份钱调到页面写的比例。个股和一直拿着的标普不动。</>}
        rows={SPEC_PLAIN_ROWS}
        note="这是 1973 年以来按规矩倒着算的，以后不保证一样。下面是完整规矩，查细节时再看。"
      />
      <StrategySpecView />
      <footer className="cs-footer" role="note">
        <p>规矩先定好再检验，不是看着结果改的。文中 L- 开头的编号，可以在「研究中」和「通过检验」里查到同一项研究。不构成买卖建议。</p>
      </footer>
    </Page>
  )
}
