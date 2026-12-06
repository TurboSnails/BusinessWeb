// 「我的计划」三地股票合计读数旁的一行：L-117 A 股 / 港股按票数的研究读数（INTEGRATION.md §8.4）。
// 只是旁注：研究规则（历史未证伪），不是综合策略，不改说明书和美股 v2.2 档位。
import { Link } from 'react-router-dom'
import { buildMarketVotesView, type MarketVotesView, type ThreeMarketVotes } from './threeMarketVotes'
import { useThreeMarketVotes } from './threeMarketVotesLoad'

function marketPart(view: MarketVotesView): string {
  const votes = view.favorable == null ? view.shareText : `${view.favorable}/4 票有利 → ${view.shareText}`
  return `${view.marketLabel} ${votes}`
}

/** 一句话读数；两地都没有读数时返回 null。 */
export function threeMarketVotesHintText(data: ThreeMarketVotes): string | null {
  const views = (['cn', 'hk'] as const)
    .map(m => buildMarketVotesView(data, m))
    .filter((v): v is MarketVotesView => v != null)
  if (views.length === 0) return null
  const first = views[0]
  const when = `${first.monthLabel}${first.estimate ? '预估' : '月末'}`
  return `A 股 / 港股研究读数（${when}）：${views.map(marketPart).join('；')}。意思是各自那份钱里拿多少、其余放人民币现金；研究规则（L-117，历史未证伪），不是综合策略，不改美股档位。`
}

export default function ThreeMarketVotesHint(): JSX.Element | null {
  const state = useThreeMarketVotes()
  if (state.status !== 'ready') return null
  const text = threeMarketVotesHintText(state.data)
  if (!text) return null
  return (
    <p className="ip-muted" data-testid="ip-three-market-votes">
      {text}{' '}
      <Link to="/invest/macro-posture?market=cn">看四张票</Link>
    </p>
  )
}
