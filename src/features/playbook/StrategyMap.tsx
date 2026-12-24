// 站内研究过的策略按作用归类；数字来自 docs/research/analysis-system-2026-12-23/reports/A-strategies.json。
import { Link } from 'react-router-dom'
import { STRATEGY_SUMMARY } from '../strategy-lab/data/strategy-summary'
import raw from './data/strategies.json'
import type { AvoidGroup, StrategyRow, Tier } from './types'

export const STRATEGIES = raw.rows as StrategyRow[]
export const AVOID = raw.avoid as AvoidGroup[]
export const TIER_LABEL: Record<Tier, string> = { use: '现在就用', small: '少量或只作参考', watch: '等新数据，不投钱', info: '只看环境' }
const DOT: Record<Tier, string> = { use: 'rf-dot rf-dot--good', small: 'rf-dot rf-dot--warn', watch: 'rf-dot', info: 'rf-dot' }

/** 分类顺序与一句话说明：钱从哪来、什么时候会失效 */
export const ROLES: readonly { role: string; note: string }[] = [
  { role: '市场底仓', note: '靠企业盈利增长赚钱，不靠判断。长熊市全额承受。' },
  { role: '长熊市少跌', note: '大跌拖得够久时先减股票。急跌、浅熊市和单边牛市里帮不上忙，平时会少赚。' },
  { role: '比同类指数多赚', note: '靠便宜、高股息或低价转债。成长股大涨时落后，2008 年级别照样大跌。' },
  { role: '分散', note: '顺着股票、债券、商品的趋势做多或做空。急跌和反复震荡里没用。' },
  { role: '选股线索', note: '只当研究公司时的加分项。要买几百只才拿得到，还没有一条确认到能投钱。' },
  { role: '下单习惯', note: '本来就要买卖时顺手省一点，不为它交易。' },
  { role: '大跌后抓反弹', note: '次数太少，分不清是不是运气。' },
  { role: '环境信息', note: '帮你理解现在处在什么环境，不据此下单。' },
]

const linkOf = (row: StrategyRow): string | null => {
  const link = row.ledgerIds.map(id => STRATEGY_SUMMARY.find(s => s.id === id)?.link).find(Boolean)
  return link ? `${link.path}${link.search ?? ''}${link.hash ? `#${link.hash}` : ''}` : null
}

function Row({ row }: { row: StrategyRow }): JSX.Element {
  const to = linkOf(row)
  return (
    <li className="rf-row pb-strategy">
      <div className="pb-strategy__head"><strong>{to ? <Link to={to}>{row.title}</Link> : row.title}</strong><span className="pb-tier"><i className={DOT[row.tier]} aria-hidden="true" />{TIER_LABEL[row.tier]}</span></div>
      <p>{row.action}</p>
      <details className="pb-strategy__more"><summary>什么时候有用、什么时候失效</summary><dl>
        <div><dt>有用</dt><dd>{row.worksWhen}</dd></div>
        <div><dt>失效</dt><dd>{row.failsWhen}</dd></div>
        <div><dt>数字</dt><dd>{row.numbers}</dd></div>
        <div><dt>可靠度</dt><dd>{row.confidence}</dd></div>
      </dl></details>
    </li>
  )
}

export function StrategyMap(): JSX.Element {
  return (
    <>
      {ROLES.map(({ role, note }) => {
        const all = STRATEGIES.filter(s => s.role === role)
        const main = all.filter(s => s.tier === 'use' || s.tier === 'small')
        const rest = all.filter(s => s.tier === 'watch' || s.tier === 'info')
        return (
          <section key={role} className="rf-panel pb-role" aria-label={role}>
            <div className="rf-panel__bar"><h3>{role}</h3><span className="rf-sub">{note}</span></div>
            {main.length > 0 && <ul>{main.map(r => <Row key={r.id} row={r} />)}</ul>}
            {rest.length > 0 && <details className="pb-more"><summary>{main.length ? '还有' : '共'} {rest.length} 条不投钱：{rest.map(r => r.title).join('、')}</summary><ul>{rest.map(r => <Row key={r.id} row={r} />)}</ul></details>}
          </section>
        )
      })}
    </>
  )
}
