import React from 'react'
import { Link } from 'react-router-dom'
import { LIFE_DECISIONS, PLAN_CHECKS, PLAN_FIELDS, WANT_LEVELS, WANT_RULE } from '../../data/lifeDecisions'
import { EXIT_RULES } from '../../data/dualTrack'
import { Sources } from './Sources'

/** 人生规划页上的「大决定先小试」：四个决定、一把尺子、90 天规划怎么写 */
export function LifeDecisions(): JSX.Element {
  return (
    <section className="human-life__decisions" aria-labelledby="life-decisions-title">
      <h2 id="life-decisions-title">四个大决定，先小试再拍板</h2>
      <p className="opp-lead">和找生意一样：先看自己有没有为它花过时间，再花小代价试，动手前写好看到什么就改主意。这是试用的办法，准不准还不知道；做不做由我定。</p>
      <table className="opp-active opp-active--5" data-testid="life-decisions">
        <caption className="visually-hidden">四个大决定怎么小试</caption>
        <thead>
          <tr>
            <th scope="col">决定</th><th scope="col" className="is-key">最可能错在哪</th><th scope="col">先怎么小试</th>
            <th scope="col">看到什么继续</th><th scope="col" className="is-key">看到什么改主意</th>
          </tr>
        </thead>
        <tbody>
          {LIFE_DECISIONS.map(d => (
            <tr key={d.id}>
              <th scope="row">{d.name}</th>
              <td data-label="最可能错在哪" className="is-key">{d.doubt}{d.sources && <Sources items={d.sources} />}</td>
              <td data-label="先怎么小试">{d.trial}{d.link && <Link className="human-life__more" to={d.link.to}>{d.link.label} →</Link>}</td>
              <td data-label="看到什么继续">{d.go}</td>
              <td data-label="看到什么改主意" className="is-key">{d.stop}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="opp-lead">第一条说的是靠本金生活。想靠自己的业务辞职，对照双线发展里的<Link to="/life/dual-track#dt-rules">{EXIT_RULES.length} 个条件</Link>，全满足才考虑。</p>

      <h3 className="opp-sub">这件事，我是真想要吗</h3>
      <ol className="opp-named opp-named--4" data-testid="life-wants">
        {WANT_LEVELS.map((w, i) => <li key={w.name}><strong>{i}　{w.name}</strong><p>{w.need}</p></li>)}
      </ol>
      <p className="opp-lead">{WANT_RULE}</p>

      <h3 className="opp-sub">90 天只改一件事</h3>
      <p className="opp-lead">下面的访谈会帮我找出最该先改的那一件。生成的规划里，每件事都写清：{PLAN_FIELDS.join('；')}。到日子就对照：</p>
      <ol className="opp-named opp-named--4" data-testid="life-checks">
        {PLAN_CHECKS.map(c => <li key={c.day}><strong>第 {c.day} 天</strong><p>{c.ask}</p></li>)}
      </ol>
    </section>
  )
}
