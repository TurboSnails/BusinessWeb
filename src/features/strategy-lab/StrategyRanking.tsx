import React from 'react'
import { TableWrap } from '../../components/ui'
import { BET_INFO, PLAN, RANKING, RANKING_AS_OF, REVIEW_NOTES, TIER_INFO, WEIGHTS, type Tier } from './data/strategy-ranking'

const TIERS: Tier[] = ['base', 'A', 'B', 'C', 'D']

export default function StrategyRanking(): JSX.Element {
  return (
    <section className="ss-section" aria-labelledby="lab-ranking-title" data-testid="lab-ranking">
      <p className="lab-status">{RANKING_AS_OF} · 综合排名 · 不改任何研究的原判定</p>
      <h2 id="lab-ranking-title">全部策略综合排名：回测 × 逻辑 × 稳健 × 可执行</h2>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-ranking-answer">
          把现行规则、已通过、待判定和不通过的策略放在一起排：<strong>真正可靠的东西都很朴素</strong>——一直持有指数、控制仓位、港股用高股息代替恒指；回测年化越高的往往越不可靠。最接近「几条策略拼起来」的 L-106 组合已判不通过，所以建议大部分资金被动持有、只留一层降仓，策略只用小仓位，前推确认前不投钱。
        </p>
      </div>

      <h3 className="ss-h3">怎么排</h3>
      <TableWrap label="四个维度与权重" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-ranking-weights">
          <thead><tr><th scope="col" className="lab-sticky">维度</th><th scope="col" className="num">权重</th><th scope="col">看什么</th></tr></thead>
          <tbody>
            {WEIGHTS.map(w => <tr key={w.label}><th scope="row" className="lab-sticky">{w.label}</th><td className="num">{w.weight}%</td><td>{w.text}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>

      {TIERS.map(tier => {
        const rows = RANKING.filter(r => r.tier === tier)
        return (
          <div key={tier} data-testid={`lab-ranking-tier-${tier}`}>
            <h3 className="ss-h3">{TIER_INFO[tier].label}</h3>
            <p className="ss-p">{TIER_INFO[tier].text}</p>
            <TableWrap label={`${TIER_INFO[tier].label}的策略`} className="lab-wrap">
              <table className="cs-table lab-table">
                <thead>
                  <tr>
                    <th scope="col" className="lab-sticky">策略</th>
                    <th scope="col">状态</th>
                    <th scope="col">回测</th><th scope="col">逻辑</th><th scope="col">稳健</th><th scope="col">可执行</th>
                    <th scope="col">关键数字</th>
                    <th scope="col">一句话</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} data-testid={`lab-ranking-row-${r.id}`}>
                      <th scope="row" className="lab-sticky">{r.name}<span className="lab-th-sub">{r.ledger}{r.bet ? ` · ${BET_INFO[r.bet].label}` : ''}</span></th>
                      <td>{r.status}</td>
                      <td>{r.backtest}</td><td>{r.logic}</td><td>{r.robust}</td><td>{r.exec}</td>
                      <td>{r.numbers}<span className="lab-th-sub">出处：{r.source}</span></td>
                      <td>{r.verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        )
      })}

      <h3 className="ss-h3">不要叠加的「同一个赌注」</h3>
      <ul className="ss-list" data-testid="lab-ranking-bets">
        {Object.values(BET_INFO).map(b => <li key={b.label}><strong>{b.label}：</strong>{b.text}</li>)}
      </ul>

      <h3 className="ss-h3">如果拿来投资：一个示例（不是个人建议）</h3>
      <p className="ss-p" data-testid="lab-ranking-profile"><strong>{PLAN.profile}</strong></p>
      <ol className="ss-list">
        {PLAN.principles.map(p => <li key={p}>{p}</li>)}
      </ol>
      <TableWrap label="示例组合" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-ranking-plan">
          <thead><tr><th scope="col" className="lab-sticky">部分</th><th scope="col" className="num">比例</th><th scope="col">怎么做</th></tr></thead>
          <tbody>
            {PLAN.rows.map(r => <tr key={r.part}><th scope="row" className="lab-sticky">{r.part}</th><td className="num">{r.share}</td><td>{r.how}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p lab-th-sub" data-testid="lab-ranking-plan-source">数字出处：{PLAN.source}</p>
      <p className="ss-p"><strong>风险提示</strong></p>
      <ul className="ss-list" data-testid="lab-ranking-risks">
        {PLAN.risks.map(r => <li key={r}>{r}</li>)}
      </ul>
      <p className="ss-p">比例要按资金能用多久、最多能接受亏多少和已有持仓调整；本页仅供研究参考，不构成个人投资建议。</p>

      <h3 className="ss-h3">这份排名怎么来的</h3>
      <ul className="ss-list" data-testid="lab-ranking-review">
        {REVIEW_NOTES.map(n => <li key={n}>{n}</li>)}
      </ul>
    </section>
  )
}
