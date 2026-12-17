// 研究库 · 前推日历（原「监控」页签）：先讲为什么只有前推算数，再列各判定的时间，最后是按下一个复核日排好的全部记录。
import React from 'react'
import { Link } from 'react-router-dom'
import { FORWARD_JUDGE } from './ObjectiveOverview'
import StrategyMonitor from './StrategyMonitor'

/** 「2029-12 第一次判」之类的说明里最早的年月；没有时排最后 */
const firstMonth = (s: string): string => /(\d{4}-\d{2})/.exec(s)?.[1] ?? '9999-99'

export const JUDGE_BY_DATE = [...FORWARD_JUDGE].sort((a, b) => firstMonth(a.when).localeCompare(firstMonth(b.when)))

export default function ForwardCalendar({ now }: { now?: Date } = {}): JSX.Element {
  return (
    <>
      <section className="lab-overview lab-intro" aria-labelledby="lab-forward-title" data-testid="lab-forward-lead">
        <h2 id="lab-forward-title" className="lab-overview__title">这些是唯一真正没见过的数据</h2>
        <p className="lab-intro__p">
          历史回测再好，数据也已经被看过很多遍了。下面每条记录都从某天起往后记，规则事先写死、不再调。到了日子，按写好的条件判。
        </p>
        <p className="lab-intro__p"><Link to="/invest/strategy-health">查看策略失效监测与回撤恢复 ↗</Link></p>
        <p className="lab-intro__p">先看几项会改变结论的判定：</p>
        <ol className="ss-list" data-testid="lab-forward-judge">
          {JUDGE_BY_DATE.map(f => (
            <li key={f.id}>{f.what}：{f.when}。<span className="lab-th-sub lab-inline-sub">{f.id}</span></li>
          ))}
        </ol>
        <p className="lab-intro__p lab-intro__small">全部记录按下一个复核日排，最近的在前；没写复核日的在最后。</p>
      </section>
      <StrategyMonitor order="due" now={now} />
    </>
  )
}
