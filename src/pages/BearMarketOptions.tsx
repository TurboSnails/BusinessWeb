// 熊市期权策略对比（2026-12-07）：用户 Notion 笔记里 16 张幻灯片的综合整理，加本站核对与提醒。
import React from 'react'
import { Callout, Page, TableWrap } from '../components/ui'
import {
  ACCOUNT_SIZE, BOTTOM_LINE, PHASES, PLANS, PLAN_NAME, REVIEW, RULES, S1_DETAIL, SCENARIOS, SOURCE, type PlanId, type Scenario,
} from '../features/bear-options/data'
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
        <p className="bo-kicker">笔记整理 · {SOURCE.organizedOn} · 来源：{SOURCE.kind}</p>
        <h2 className="bo-title">熊市里四套方案怎么选：正股定投、卖 Put、LEAPS 杠铃、PMCC</h2>
        <p className="bo-lead">{SOURCE.note}</p>
        <ul className="bo-bottom" data-testid="bo-bottom-line">
          {BOTTOM_LINE.map(t => <li key={t}>{t}</li>)}
        </ul>
      </header>

      <section className="bo-section" aria-labelledby="bo-plans-title">
        <h2 id="bo-plans-title" className="bo-h2">四套方案同时跑</h2>
        <ol className="bo-plans">
          {PLANS.map((p, i) => (
            <li key={p.id} className="bo-card" data-plan={p.id} data-testid={`bo-plan-${p.id}`}>
              <p className="bo-card__no">方案{'一二三四'[i]}</p>
              <h3 className="bo-card__name">{p.name}</h3>
              <ul className="bo-card__list">{p.how.map(h => <li key={h}>{h}</li>)}</ul>
              <p className="bo-card__exp"><span>开仓时约等于持有：</span>{p.exposure}</p>
            </li>
          ))}
        </ol>
        <p className="bo-note">「开仓时约等于持有」按 Delta 折算，是本站估算，原图没有。</p>
      </section>

      <section className="bo-section" aria-labelledby="bo-score-title">
        <h2 id="bo-score-title" className="bo-h2">三种行情下的成绩单</h2>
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
                <tr key={id} className={id === 'stock' ? 'bo-row--ref' : undefined}>
                  <th scope="row">{PLAN_NAME[id]}</th>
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
        <p className="bo-note">剧本一、二是总回报，剧本三是最大回撤（越浅越好）；剧本三原图没给 PMCC 和满仓正股。数字照原图抄录，Black-Scholes 模型推演，不是实盘。</p>
        <div className="bo-scenarios">
          {SCENARIOS.map(s => (
            <article key={s.id} className="bo-scn" data-testid={`bo-scn-${s.id}`}>
              <h3 className="bo-h3">{s.name}</h3>
              <p className="bo-scn__path">{s.path}</p>
              <p><strong>赢家：{s.winner}。</strong>{s.takeaway}</p>
            </article>
          ))}
        </div>
        <details className="bo-details">
          <summary>剧本一现场算账（LEAPS 杠铃对卖 Put）</summary>
          <dl className="bo-dl">
            {S1_DETAIL.leaps.map(([k, v]) => <React.Fragment key={k}><dt>LEAPS · {k}</dt><dd>{v}</dd></React.Fragment>)}
            {S1_DETAIL.csp.map(([k, v]) => <React.Fragment key={k}><dt>卖 Put · {k}</dt><dd>{v}</dd></React.Fragment>)}
          </dl>
        </details>
      </section>

      <section className="bo-section" aria-labelledby="bo-rules-title">
        <h2 id="bo-rules-title" className="bo-h2">三条铁律</h2>
        {RULES.map(r => (
          <article key={r.id} className="bo-rule" data-testid={`bo-rule-${r.id}`}>
            <h3 className="bo-h3">{r.title}</h3>
            <ul className="bo-list">{r.points.map(p => <li key={p}>{p}</li>)}</ul>
          </article>
        ))}
      </section>

      <section className="bo-section" aria-labelledby="bo-cheat-title">
        <h2 id="bo-cheat-title" className="bo-h2">一键对照表</h2>
        <h3 className="bo-h3">第一步：看市场处于哪个阶段，决定出哪张牌</h3>
        <ol className="bo-phases" data-testid="bo-phases">
          {PHASES.map(p => (
            <li key={p.name} className="bo-card">
              <h4 className="bo-card__name">{p.name}</h4>
              <ul className="bo-card__list">{p.items.map(x => <li key={x}>{x}</li>)}</ul>
            </li>
          ))}
        </ol>
        <h3 className="bo-h3">第二步：看账户体量，选最顺手的标的</h3>
        <div className="bo-sizes">
          {ACCOUNT_SIZE.map(a => (
            <div key={a.name} className="bo-card">
              <h4 className="bo-card__name">{a.name}</h4>
              <ul className="bo-card__list">{a.items.map(x => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>

      <section className="bo-section" aria-labelledby="bo-review-title" data-testid="bo-review">
        <h2 id="bo-review-title" className="bo-h2">本站核对与提醒</h2>
        <Callout tone="info" title="算账核对">{REVIEW.checked}</Callout>
        <ol className="bo-review">
          {REVIEW.points.map(p => (
            <li key={p.title}>
              <h3 className="bo-h3">{p.title}</h3>
              <p>{p.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <p className="bo-foot">整理自用户的 Notion 笔记「{SOURCE.title}」（16 张幻灯片截图）。原图为个人观点，本页仅供研究参考，不构成投资建议。</p>
    </Page>
  )
}
