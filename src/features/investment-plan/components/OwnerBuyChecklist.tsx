// /invest/my-rules「加仓前检查清单」：作者发现自己「在股市低位重仓便宜股、甚至加点杠杆，像用短线玩长线」（2026-12-14），
// 认可分开两本账后加的。清单是固定的，底下两条读数（波段合计、超主题上限）按 ownerPortfolio / ownerTheses 现算。
import React from 'react'
import { Link } from 'react-router-dom'
import { OWNER_LINES, OWNER_THEME_CAP_BPS } from '../ownerPortfolio'
import { OWNER_SWING_CAP_PCT, bookTotals, themesOverCap } from '../ownerTheses'

const ITEMS: { title: string; body: React.ReactNode }[] = [
  {
    title: '先定是哪本账',
    body: <>长线不设卖出价；波段合计不超过 {OWNER_SWING_CAP_PCT}%，买之前写好卖出价或时间止损。定了就不中途换：跌了不把波段改成长线，涨了不把长线当波段卖。</>,
  },
  {
    title: '「便宜」要看估值，不看跌了多少',
    body: <>对照<Link to="/invest/my-plan#ip-owner-valuation-title">估值与财报</Link>：远期市盈率和标普 500、和它自己的过去比。还在亏损的公司没有「便宜」可言，跌得多只是比自己以前的价格便宜。</>,
  },
  {
    title: '写下买入理由和「什么情况说明我错了」',
    body: <>一两句理由，加一条下次财报能核对的事实。写不出来就先不买。</>,
  },
  {
    title: '加完不超上限',
    body: <>单只不超过所在档位的目标（第一档 12–13%）；同一主题合计不超过 {OWNER_THEME_CAP_BPS / 100}%，超了要在理由里写为什么。</>,
  },
  {
    title: '市场低位加仓只走第③条',
    body: <>出现谷底信号才补，分几个月把股票补回 100%，用现金不借钱。看着便宜但没有信号，就按原来的目标比例，不额外加。</>,
  },
  {
    title: '不加杠杆',
    body: <>底部加杠杆的三个方案（L-049 K2、L-060 C1、L-074）都没通过检验；2008 年在跌了 20% 时加到 1.3 倍，后面还会再亏约 60%。在有底部信号通过检验之前，1.3 倍只当对照。</>,
  },
]

export function OwnerBuyChecklist(): JSX.Element {
  const totals = bookTotals(OWNER_LINES)
  const cap = OWNER_THEME_CAP_BPS / 100
  const over = themesOverCap(OWNER_LINES, cap)
  return (
    <section className="ip-buy-checklist" aria-labelledby="ip-buy-checklist-title" data-testid="ip-buy-checklist">
      <h2 id="ip-buy-checklist-title" className="ip-h2">加仓前检查清单</h2>
      <p className="ip-muted">低位想重仓、想加杠杆的时候，先过一遍这六条。每只持仓的账本、理由和证伪条件见<Link to="/invest/my-plan#ip-owner-books-title">两本账</Link>。</p>
      <ol className="ip-checklist">
        {ITEMS.map(i => (
          <li key={i.title}>
            <strong>{i.title}</strong>
            <span>{i.body}</span>
          </li>
        ))}
      </ol>
      <p data-testid="ip-checklist-now">
        现在：波段合计 {totals.swing}%（上限 {OWNER_SWING_CAP_PCT}%{totals.swing > OWNER_SWING_CAP_PCT ? '，已超' : ''}）；
        {over.length ? `超过 ${cap}% 主题上限的：${over.map(o => `${o.theme} ${o.total}%`).join('、')}。` : `没有主题超过 ${cap}% 上限。`}
      </p>
    </section>
  )
}
