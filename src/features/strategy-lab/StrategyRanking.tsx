import React from 'react'
import { TableWrap } from '../../components/ui'
import { BET_INFO, PLAN, RANKING, RANKING_AS_OF, REVIEW_NOTES, TIER_INFO, TIER_RULE, WEIGHTS, placeText, type RankEntry, type Tier } from './data/strategy-ranking'

const TIER_SHORT: Record<Tier, string> = { base: '基准', A: 'A', B: 'B', C: 'C', D: 'D' }
const moved = (r: RankEntry): string | null => (r.prevTier == null ? null : r.prevTier === 'new' ? '2026-12-06 新加' : `2026-12-06 由 ${TIER_SHORT[r.prevTier]} 档调到 ${TIER_SHORT[r.tier]} 档`)

const TIERS: Tier[] = ['base', 'A', 'B', 'C', 'D']

const SCORES = [['回测', 'backtest'], ['逻辑', 'logic'], ['稳健', 'robust'], ['可执行', 'exec']] as const
const scoreLevel = (v: string): string => (v.startsWith('强') || v === '中强' ? 'hi' : v === '中' ? 'mid' : v === '—' ? 'na' : 'lo')

function RankCard({ r }: { r: RankEntry }): JSX.Element {
  const isBase = r.tier === 'base'
  const note = moved(r)
  return (
    <li id={`lab-rank-${r.id}`} className={`lab-rank-row lab-card${isBase ? ' is-base' : ''}`} data-testid={`lab-ranking-row-${r.id}`}>
      <div className="lab-card__head">
        <div className="lab-card__name">
          <strong>{r.name}</strong>
          <span className="lab-th-sub">{r.ledger}{r.bet ? ` · ${BET_INFO[r.bet].label}` : ''}</span>
        </div>
        <span className="lab-card__status">{r.status}</span>
      </div>
      <div className="lab-card__meta">
        <span className="lab-card__place" data-testid={`lab-ranking-place-${r.id}`}>
          <b>{placeText(r)}</b>
          <span>{r.use}</span>
        </span>
        <span className="lab-scores" aria-label="四个维度打分">
          {SCORES.map(([label, key]) => (
            <span key={key} className="lab-score" data-level={scoreLevel(r[key])}>{label}<b>{r[key]}</b></span>
          ))}
        </span>
      </div>
      <dl className="lab-card__body">
        <div className="lab-card__cell is-obj" data-testid={`lab-ranking-obj-${r.id}`}>
          <dt>{isBase ? '新目标怎么和它比' : '按新目标'}</dt>
          <dd>{r.objective}{note ? <span className="lab-card__moved">{note}</span> : null}</dd>
        </div>
        <div className="lab-card__cell is-num">
          <dt>关键数字</dt>
          <dd>{r.numbers}<span className="lab-th-sub">出处：{r.source}</span></dd>
        </div>
        <div className="lab-card__cell is-verdict">
          <dt>一句话</dt>
          <dd>{r.verdict}</dd>
        </div>
      </dl>
    </li>
  )
}

export default function StrategyRanking(): JSX.Element {
  return (
    <section id="lab-ranking" className="ss-section lab-ranking" aria-labelledby="lab-ranking-title" data-testid="lab-ranking">
      <p className="lab-status">{RANKING_AS_OF} · 综合排名（按新目标重新分档）· 不改任何研究的原判定</p>
      <h2 id="lab-ranking-title">全部策略综合排名：先看新目标，再看证据</h2>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-ranking-answer">
          按新目标（和一直满仓持有比，年化多出的大于回撤加深的，年化最多少 1 个百分点）重新分档后：<strong>A 档只剩港股用高股息代替恒指</strong>；现行 v2.2 压在护栏上，留在 B；美股上限 80% 被年化护栏挡住，降到 D（说明书已改为不设上限）；五月卖出半仓过线但证据弱，升到 B；板块轮动 + 管理期货（L-141）和比特币均线（L-039）字面过线，但都在前推，放 C。回测年化越高的往往越不可靠，大部分资金仍应被动持有、只留一层降仓，前推确认前不投钱。
        </p>
      </div>

      <h3 className="ss-h3">怎么分档</h3>
      <p className="ss-p" data-testid="lab-ranking-rule">{TIER_RULE}</p>
      <p className="ss-p">四个维度仍按下表打分，用来在同一档里比证据强弱：</p>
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
          <div key={tier} className="lab-tier" data-tier={tier} data-testid={`lab-ranking-tier-${tier}`}>
            <h3 className="ss-h3 lab-tier__title">
              <span className="lab-tier__badge">{TIER_SHORT[tier]}</span>
              {tier === 'base' ? '一直持有：所有策略的对照' : TIER_INFO[tier].label.replace(/^[A-D] · /, '')}
              {tier !== 'base' ? <span className="lab-tier__count">{rows.length} 项</span> : null}
            </h3>
            <p className="ss-p lab-tier__text">{TIER_INFO[tier].text}</p>
            <ol className="lab-rank-list" aria-label={`${TIER_INFO[tier].label}的策略`}>
              {rows.map(r => <RankCard key={r.id} r={r} />)}
            </ol>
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
