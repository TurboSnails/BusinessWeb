// 熊市期权策略对比（2026-12-07）：用户 Notion 笔记里 16 张幻灯片的综合整理，加本站核对与提醒。
// 第二版：先问两个问题给出建议，行情可切换，术语点开有白话，口吻改成说话。
import React from 'react'
import { Page, TableWrap } from '../components/ui'
import {
  ACCOUNT_SIZE, BOTTOM_LINE, PHASES, PLANS, PLAN_NAME, REVIEW, RULES, S1_DETAIL, SCENARIOS, SOURCE, type PlanId, type Scenario,
} from '../features/bear-options/data'
import { ExposureBars, Picker, Rich, ScenarioSwitch } from '../features/bear-options/parts'
import '../features/bear-options/bear-options.css'

const ROW_ORDER: Array<PlanId | 'stock'> = ['dca', 'csp', 'leaps', 'pmcc', 'stock']

const fmt = (v: number | undefined): string => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`)

/** 同一剧本里四套方案（不含参照）的名次：剧本三按回撤，越浅越好 */
function rankOf(s: Scenario, id: PlanId | 'stock'): number | null {
  if (id === 'stock' || s.values[id] == null) return null
  const xs = (Object.entries(s.values) as Array<[PlanId | 'stock', number]>).filter(([k]) => k !== 'stock').map(([, v]) => v).sort((a, b) => b - a)
  return xs.indexOf(s.values[id]!) + 1
}

export default function BearMarketOptions(): JSX.Element {
  return (
    <Page className="bo-page" title="熊市期权策略对比">
      <header className="bo-head">
        <p className="bo-kicker">笔记整理 · {SOURCE.organizedOn} · 来自一份 16 张幻灯片的 Notion 笔记</p>
        <h2 className="bo-title">熊市里手上有 10 万美元，期权能帮上什么忙？</h2>
        <p className="bo-lead">
          笔记的作者拿 QQQ（纳指 100 ETF）和 10 万美元，把四种做法放进三种行情里各跑了一遍。数字都是 Black-Scholes 模型推出来的，不是实盘。
          我们把每一笔账都复算了一遍，觉得不对劲的地方写在最后。
        </p>
        <div className="bo-bottom" data-testid="bo-bottom-line">
          <p className="bo-bottom__title">赶时间的话，看这三句就够了</p>
          <ul>{BOTTOM_LINE.map(t => <li key={t}>{t}</li>)}</ul>
        </div>
      </header>

      <Picker />

      <section className="bo-section" aria-labelledby="bo-plans-title">
        <h2 id="bo-plans-title" className="bo-h2">四种做法，用大白话说</h2>
        <p className="bo-p">带下划虚线的词点一下，会冒出一句解释。</p>
        <ol className="bo-plans">
          {PLANS.map((p, i) => (
            <li key={p.id} className="bo-card" data-plan={p.id} data-testid={`bo-plan-${p.id}`}>
              <p className="bo-card__no">方案{'一二三四'[i]}</p>
              <h3 className="bo-card__name"><span className="bo-dot" aria-hidden="true" />{p.name}</h3>
              <ul className="bo-card__list">{p.how.map(h => <li key={h}><Rich text={h} /></li>)}</ul>
              <p className="bo-card__exp"><span>开仓时约等于持有：</span>{p.exposure}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bo-section" aria-labelledby="bo-score-title">
        <h2 id="bo-score-title" className="bo-h2">如果接下来是……谁笑到最后？</h2>
        <p className="bo-p">点一种行情，看四种做法各自的结果。</p>
        <ScenarioSwitch />
        <details className="bo-details">
          <summary>一张表看全部三种行情</summary>
          <TableWrap label="三种行情下各方案的结果" stickyFirst>
            <table className="bo-table" data-testid="bo-scoreboard">
              <thead>
                <tr>
                  <th scope="col">方案</th>
                  {SCENARIOS.map(s => <th scope="col" key={s.id} className="num">{s.name.split('：')[0]}<span className="bo-th-sub">{s.name.split('：')[1]} · {s.metric}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {ROW_ORDER.map(id => (
                  <tr key={id} data-plan={id} className={id === 'stock' ? 'bo-row--ref' : undefined}>
                    <th scope="row"><span className="bo-dot" aria-hidden="true" />{PLAN_NAME[id]}</th>
                    {SCENARIOS.map(s => {
                      const r = rankOf(s, id)
                      return (
                        <td key={s.id} className={`num${r === 1 ? ' bo-best' : ''}`} data-testid={`bo-cell-${s.id}-${id}`}>
                          {fmt(s.values[id])}{r != null && <span className="bo-rank">第 {r}</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="bo-note">剧本一、二是总回报，剧本三是最大回撤（越浅越好）。数字照原图抄录。</p>
        </details>
        <details className="bo-details">
          <summary>剧本一的账是怎么算的</summary>
          <dl className="bo-dl">
            {S1_DETAIL.leaps.map(([k, v]) => <React.Fragment key={k}><dt>LEAPS · {k}</dt><dd>{v}</dd></React.Fragment>)}
            {S1_DETAIL.csp.map(([k, v]) => <React.Fragment key={k}><dt>卖 Put · {k}</dt><dd>{v}</dd></React.Fragment>)}
          </dl>
        </details>
      </section>

      <section className="bo-section" aria-labelledby="bo-exp-title">
        <h2 id="bo-exp-title" className="bo-h2">最容易被忽略的一点：你到底拿了多少股票</h2>
        <p className="bo-p">
          四种做法看起来花样很多，但换算成「开仓时相当于买了多少 QQQ」，差别一下就清楚了。
          LEAPS 杠铃几乎等于满仓，所以涨的时候赢；卖 1 张 Put 只相当于 14% 的仓位，所以跌的时候扛得住、涨的时候踏空。
        </p>
        <ExposureBars />
        <p className="bo-note">按开仓时的 Delta 折算，是我们估的，原图没有这一项。</p>
      </section>

      <section className="bo-section" aria-labelledby="bo-rules-title">
        <h2 id="bo-rules-title" className="bo-h2">原作者反复强调的三条铁律</h2>
        {RULES.map(r => (
          <article key={r.id} className="bo-rule" data-testid={`bo-rule-${r.id}`}>
            <h3 className="bo-h3">{r.title}</h3>
            <ul className="bo-list">{r.points.map(p => <li key={p}><Rich text={p} /></li>)}</ul>
          </article>
        ))}
      </section>

      <section className="bo-section" aria-labelledby="bo-cheat-title">
        <h2 id="bo-cheat-title" className="bo-h2">原图的一键对照表</h2>
        <p className="bo-p">上面「先问你两个问题」就是照这张表答的，这里放原样，方便对照。</p>
        <details className="bo-details" data-testid="bo-phases">
          <summary>第一步：看市场处于哪个阶段，决定出哪张牌</summary>
          <ol className="bo-phases">
            {PHASES.map(p => (
              <li key={p.name} className="bo-card">
                <h4 className="bo-card__name">{p.name}</h4>
                <ul className="bo-card__list">{p.items.map(x => <li key={x}>{x}</li>)}</ul>
              </li>
            ))}
          </ol>
        </details>
        <details className="bo-details">
          <summary>第二步：看账户体量，选最顺手的标的</summary>
          <div className="bo-sizes">
            {ACCOUNT_SIZE.map(a => (
              <div key={a.name} className="bo-card">
                <h4 className="bo-card__name">{a.name}</h4>
                <ul className="bo-card__list">{a.items.map(x => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
          </div>
        </details>
      </section>

      <section className="bo-section bo-review-wrap" aria-labelledby="bo-review-title" data-testid="bo-review">
        <h2 id="bo-review-title" className="bo-h2">我们复算之后，想跟你说的几句话</h2>
        <p className="bo-p bo-checked"><strong>先说好消息：</strong>{REVIEW.checked}</p>
        <ol className="bo-review">
          {REVIEW.points.map(p => (
            <li key={p.title}>
              <h3 className="bo-h3">{p.title}</h3>
              <p>{p.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <p className="bo-foot">整理自用户的 Notion 笔记「{SOURCE.title}」（16 张幻灯片截图）。原图是个人观点，本页只供研究参考，不构成投资建议。</p>
    </Page>
  )
}
