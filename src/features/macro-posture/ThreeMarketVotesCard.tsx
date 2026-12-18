import React from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui'
import { buildMarketVotesView, type VoteState } from './threeMarketVotes'
import { useThreeMarketVotes, type ThreeMarketVotesState } from './threeMarketVotesLoad'

export const THREE_MARKET_VERIFIED_PATH = '/invest/verified?tab=three-market#lab-three-market-sizing'

// 攻守语义（利好 / 利空），沿用旧版攻守卡的 is-good / is-bad，不借用涨跌色 Badge
const STATE_CLASS: Record<VoteState, string> = {
  favorable: 'is-good',
  unfavorable: 'is-bad',
  missing: 'is-unknown',
}

const TITLE_ID = 'mp-votes-title'

function Shell({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <section className="mp-review mp-votes" aria-labelledby={TITLE_ID} data-testid="mp-three-market-votes">
      <h2 id={TITLE_ID}>三地分仓位读数（研究规则 L-117）</h2>
      {children}
    </section>
  )
}

/** A股 / 港股页签顶部：L-117 C1 四票仓位读数。只展示，不进综合策略。 */
export function ThreeMarketVotesCard({
  market,
  state,
  onRetry,
}: {
  market: 'cn' | 'hk'
  state: ThreeMarketVotesState
  onRetry?: () => void
}): JSX.Element {
  if (state.status === 'loading') {
    return <Shell><p className="mp-status" role="status">三地分仓位读数加载中…</p></Shell>
  }
  if (state.status === 'missing' || state.status === 'error') {
    return (
      <Shell>
        <p className="mp-partial" role="status">
          {state.status === 'missing' ? '三地分仓位读数还没生成。' : '三地分仓位读数现在拿不到，下面的宏观指标不受影响。'}
          {state.status === 'error' && onRetry ? (
            <>
              {' '}
              <button type="button" className="mp-votes__retry" onClick={onRetry}>重试</button>
            </>
          ) : null}
        </p>
      </Shell>
    )
  }

  const view = buildMarketVotesView(state.data, market)
  if (!view) {
    return <Shell><p className="mp-partial" role="status">这个市场暂时没有三地分仓位读数。</p></Shell>
  }

  return (
    <Shell>
      <ul className="mp-votes__tags" aria-label="这条读数的性质">
        <li><Badge tone="accent">研究规则「历史未证伪」</Badge></li>
        <li><Badge tone="muted">不进综合策略</Badge></li>
        <li><Badge tone="muted">余量很薄（好处主要来自 2008）</Badge></li>
        <li><Badge tone="muted">不是买卖指令</Badge></li>
      </ul>
      <div className="mp-votes__share" data-tone={view.favorable == null ? 'unknown' : view.estimate ? 'watch' : 'info'}>
        <p className="mp-signal__eyebrow">
          {view.monthLabel} · {view.estimate ? '本月预估，月末收盘后才冻结' : '月末冻结读数'}
        </p>
        <p className="mp-votes__share-line">
          {view.favorable == null ? null : view.marketLabel + '股票部分 · 研究仓位 '}
          <strong className="mp-votes__share-value" data-testid="mp-votes-share">{view.shareText}</strong>
        </p>
        <p className="mp-votes__share-detail">
          {view.favorable != null ? `有利 ${view.favorable} / 4 张。` : `有 ${view.missing} 张票还没有数据，等齐了再算。`}
          {view.portfolioText}
        </p>
        {view.frozen ? (
          <p className="mp-votes__share-detail" data-testid="mp-votes-frozen">
            上次月末冻结（{view.frozen.month}）：
            {view.frozen.share != null ? `有利 ${view.frozen.favorable} / 4 张，建议拿 ${view.frozen.shareText}` : view.frozen.shareText}。
          </p>
        ) : null}
      </div>

      <ul className="mp-votes__list" aria-label={`${view.marketLabel}四张票`}>
        {view.rows.map(row => (
          <li key={row.key} className={`mp-votes__item ${STATE_CLASS[row.state]}`} data-testid={`mp-vote-${row.key}`}>
            <div className="mp-votes__item-head">
              <span className="mp-votes__item-label">{row.label}</span>
              <span className={`mp-votes__state ${STATE_CLASS[row.state]}`}>{row.stateLabel}</span>
            </div>
            <p className="mp-votes__item-detail">{row.detail}</p>
          </li>
        ))}
      </ul>

      <details className="mp-expand">
        <summary>四票如何换算？查看历史检验与局限</summary>
        <p className="mp-votes__lead">
          每月末给{view.marketLabel}数四张票，有利几张就拿几成（0 / 25 / 50 / 75 / 100%），其余放人民币现金。
        </p>
        <p className="mp-votes__note">
          「历史未证伪」：用 2007 年以来的数据检验，没有被推翻；但这些数据研究时都看过，不等于以后一定有效。
          它主要帮三地组合少亏（好处大半来自 2008 年），近几年是少亏也少赚。
        </p>
        <p className="mp-votes__note">
          前推记录从 {view.since ?? '2026-12'} 起每月末冻结一次，只记录、不操作；名义上 {view.firstJudge ?? '2030-01'} 第一次判定
          {view.latestFirstJudge ? `（有缺月会顺延，最晚 ${view.latestFirstJudge}）` : ''}。
          {' '}<Link to={THREE_MARKET_VERIFIED_PATH}>通过检验 · 三地分仓位</Link>
        </p>
      </details>
    </Shell>
  )
}

/** 自带取数的版本，供宏观攻守页 A股 / 港股页签使用。 */
export default function ThreeMarketVotesSection({ market }: { market: 'cn' | 'hk' }): JSX.Element {
  const { retry, ...state } = useThreeMarketVotes()
  return <ThreeMarketVotesCard market={market} state={state} onRetry={retry} />
}
