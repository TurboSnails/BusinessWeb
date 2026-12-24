// /invest/my-rules「加仓前检查清单」：作者发现自己「在股市低位重仓便宜股、甚至加点杠杆，像用短线玩长线」（2026-12-14），
// 认可分开两本账后加的。清单是固定的，长线和波段合计按 ownerPortfolio / ownerTheses 现算。
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import PlainFold from '../../../components/PlainFold'
import { OWNER_LINES } from '../ownerPortfolio'
import { COOLING_RULE, NO_PRICE_STOP, PREMIUM_RULE, SINGLE_CAP, THEME_CAP, TOO_EXPENSIVE, WRONG_EXIT } from '../../plan/decisionLines'
import { bookTotals } from '../ownerTheses'

const ITEMS: { title: string; body: React.ReactNode }[] = [
  {
    title: '先定是哪本账',
    body: <>{NO_PRICE_STOP}。长线{TOO_EXPENSIVE}。定了就不中途换：跌了不把波段改成长线，涨了不把长线当波段卖。</>,
  },
  {
    title: '「便宜」要看估值，不看跌了多少',
    body: <>对照<Link to="/invest/my-plan#ip-owner-valuation-title">估值与财报</Link>：远期市盈率和标普 500、和它自己的过去比。还在亏损的公司没有「便宜」可言，跌得多只是比自己以前的价格便宜。</>,
  },
  {
    title: '写下买入理由和「什么情况说明我错了」',
    body: <>一两句理由，加一条下次财报能核对的事实。写不出来就先不买。{WRONG_EXIT}。</>,
  },
  {
    title: '核对单只和题材上限',
    body: <>{SINGLE_CAP}。{THEME_CAP}。凯利算出来的档位只能往下调。同一仓位有多只证券时，按组内比例拆分预算。</>,
  },
  {
    title: '低位加仓：指数只走第③条，个股看新证据',
    body: <>大盘跌了想加仓，只看<Link to="#rule-refill">第③条</Link>有没有叫补仓。补仓只用现金，股票最多补到 100%。个股低于成本再买，要有一条上次买入之后才出现的经营证据，而且没超上限。</>,
  },
  {
    title: '等满 3 天，再看溢价',
    body: <>{COOLING_RULE}，从记下想法那天算起。{PREMIUM_RULE}。完整的 13 道门槛在<Link to="/invest/playbook#pb-gates">投资分析流程</Link>。</>,
  },
  {
    title: '不加杠杆',
    body: <>底部加杠杆的三个方案（L-049 K2、L-060 C1、L-074）都没通过检验；2008 年在跌了 20% 时加到 1.3 倍，后面还会再亏约 60%。在有底部信号通过检验之前，1.3 倍只当对照。</>,
  },
]

export function OwnerBuyChecklist(): JSX.Element {
  const totals = bookTotals(OWNER_LINES)
  const [done, setDone] = useState<number[]>([])
  const [remaining, setRemaining] = useState(false)
  const left = ITEMS.length - done.length
  return (
    <PlainFold id="ip-buy-checklist" title="加仓前检查清单" plain={`个股加仓前先过 ${ITEMS.length} 条，有一条过不了就先不加。`} className="ip-buy-checklist" testId="ip-buy-checklist">
      <div className="rules-head">
        <div className="rules-tools">
          <span role="status">已核对 {done.length} / {ITEMS.length}</span>
          <progress aria-label="检查进度" value={done.length} max={ITEMS.length} />
          <button type="button" aria-pressed={remaining} onClick={() => setRemaining(!remaining)}>{remaining ? '显示全部' : '只看未核对'}</button>
          <button type="button" disabled={!done.length} onClick={() => { setDone([]); setRemaining(false) }}>重置</button>
        </div>
      </div>
      <p className="ip-muted" data-testid="ip-checklist-now">
        模拟目标中，长线合计 {totals.long}%，波段合计 {totals.swing}%。<Link to="/invest/my-plan#ip-owner-books-title">查看两本账</Link> · 勾选仅本次有效
      </p>
      <ol className="rules-checks">
        {ITEMS.map((item, i) => {
          const checked = done.includes(i)
          if (remaining && checked) return null
          return <li key={item.title} data-done={checked}>
            <label><input type="checkbox" checked={checked} onChange={() => setDone(prev =>
              prev.includes(i) ? prev.filter(n => n !== i) : [...prev,i])} />
              <strong>{item.title}</strong>
            </label>
            <span>{item.body}</span>
          </li>
        })}
      </ol>
      {left === 0 && <p className="rules-complete">{ITEMS.length} 项已核对。清单只记录检查进度，不生成交易指令。</p>}
    </PlainFold>
  )
}
