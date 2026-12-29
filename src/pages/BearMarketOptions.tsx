// 熊市期权策略对比（2026-12-07）：用户 Notion 笔记里 16 张幻灯片的综合整理，加本站核对与提醒。
// 第二版：先问两个问题给出建议，行情可切换，术语点开有白话，口吻改成说话。
import { glueNumbers } from '../utils/plainWrap'
import { Details } from '../components/ui/Details'
import React from 'react'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { Page, TableWrap } from '../components/ui'
import {
  ACCOUNT_SIZE, BOTTOM_LINE, EXPOSURE, PHASES, PLANS, PLAN_NAME, REVIEW, RULES, S1_DETAIL, SCENARIOS, SOURCE, type PlanId, type Scenario,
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

const SCENARIO_PLAIN: Record<Scenario['id'], string> = { s1: '一个月内快速反弹', s2: '跌完磨两年', s3: '跌、假反弹、再跌' }
const WINNER_PLAIN: Record<PlanId, string> = { dca: '分批买股', csp: '承诺跌到约定价就买入', leaps: '长期看涨权', pmcc: '看涨权收租' }

/** 这个剧本里四种做法（不含满仓参照）数字最好的那个；剧本三是回撤，越浅越好 */
function bestWord(s: Scenario): string {
  const best = (Object.entries(s.values) as Array<[PlanId | 'stock', number]>).filter((e): e is [PlanId, number] => e[0] !== 'stock').reduce((a, b) => (b[1] > a[1] ? b : a))
  const percent = Math.abs(best[1]).toFixed(1) + '%'
  return s.id === 's3'
    ? `${WINNER_PLAIN[best[0]]}。这次模拟中，账户从高点一度下跌 ${percent}。实际可能跌得更多。`
    : `${WINNER_PLAIN[best[0]]}，赚 ${percent}`
}

export default function BearMarketOptions(): JSX.Element {
  return (
    <Page className="bo-page" title="熊市期权策略对比">
      <header className="bo-head">
        <p className="bo-kicker">笔记整理 · {SOURCE.organizedOn} · 来自一份 16 张幻灯片的 Notion 笔记</p>
        <h2 className="bo-title">{glueNumbers('熊市里手上有 10 万美元，期权能帮上什么忙？')}</h2>
      </header>

      <PlainCard
        testId="bo-plain"
        title={`这里比较 ${PLANS.length} 种做法在 ${SCENARIOS.length} 种假想行情里的表现。`}
        action="今天不用照着下单。"
        rows={SCENARIOS.map(s => ({ id: s.id, label: SCENARIO_PLAIN[s.id], word: bestWord(s), tone: 'mid' as const }))}
        note="名次主要取决于实际拿了多少股票，不是哪种工具更聪明；这些数字全是模型推演，不是实盘。本页的做法不进综合策略。"
      />

      <PlainFold id="bo-summary" half title="三句话总结" plain="先看市场在哪一段，再看手里有多少钱，然后才选做法。">
        <p className="bo-lead">
          笔记的作者拿 QQQ（纳指 100 ETF）和 10 万美元，把四种做法放进三种行情里各跑了一遍。数字都是 Black-Scholes 模型推出来的，不是实盘。
          我们把每一笔账都复算了一遍，觉得不对劲的地方写在最后。
        </p>
        <div className="bo-bottom" data-testid="bo-bottom-line">
          <p className="bo-bottom__title">赶时间的话，看这三句就够了</p>
          <ul>{BOTTOM_LINE.map(t => <li key={t}>{t}</li>)}</ul>
        </div>
      </PlainFold>

      <PlainFold id="bo-picker" half testId="bo-picker" title="先问你两个问题" plain="选市场处在哪一段、打算拿多少钱，就能看到原作者会怎么做。">
        <Picker />
      </PlainFold>

      <PlainFold id="bo-plans" half title="四种做法，用大白话说" plain="分批买股票、卖“跌到价就买”的承诺、长期看涨权加现金、在它上面再每月收租。">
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
      </PlainFold>

      <PlainFold id="bo-score" half title="如果接下来是……谁笑到最后？" plain="三种行情，三种做法分别胜出。">
        <p className="bo-p">点一种行情，看四种做法各自的结果。</p>
        <ScenarioSwitch />
        <Details foldId="bo-a" className="bo-details">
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
        </Details>
        <Details foldId="bo-b" className="bo-details">
          <summary>剧本一的账是怎么算的</summary>
          <dl className="bo-dl">
            {S1_DETAIL.leaps.map(([k, v]) => <React.Fragment key={k}><dt>LEAPS · {k}</dt><dd>{v}</dd></React.Fragment>)}
            {S1_DETAIL.csp.map(([k, v]) => <React.Fragment key={k}><dt>卖 Put · {k}</dt><dd>{v}</dd></React.Fragment>)}
          </dl>
        </Details>
      </PlainFold>

      <PlainFold id="bo-exp" half title="最容易被忽略的一点：你到底拿了多少股票" plain={`开仓时实际拿的股票，从约 ${Math.min(...EXPOSURE.filter(e => e.id !== 'stock').map(e => e.pct))}% 到约 ${Math.max(...EXPOSURE.filter(e => e.id !== 'stock').map(e => e.pct))}%，差别很大。`}>
        <p className="bo-p">
          四种做法看起来花样很多，但换算成「开仓时相当于买了多少 QQQ」，差别一下就清楚了。
          LEAPS 杠铃几乎等于满仓，所以涨的时候赢；卖 1 张 Put 只相当于 14% 的仓位，所以跌的时候扛得住、涨的时候踏空。
        </p>
        <ExposureBars />
        <p className="bo-note">按开仓时的 Delta 折算，是我们估的，原图没有这一项。</p>
      </PlainFold>

      <PlainFold id="bo-rules" half title="原作者反复强调的三条铁律" plain="买长期看涨权要选哪种、不能全押、卖期权的期限和价位怎么定。">
        {RULES.map(r => (
          <article key={r.id} className="bo-rule" data-testid={`bo-rule-${r.id}`}>
            <h3 className="bo-h3">{r.title}</h3>
            <ul className="bo-list">{r.points.map(p => <li key={p}><Rich text={p} /></li>)}</ul>
          </article>
        ))}
      </PlainFold>

      <PlainFold id="bo-cheat" title="原图的一键对照表" plain="按市场阶段和账户大小，原图各写了怎么做。">
        <p className="bo-p">「先问你两个问题」就是照这张表答的，这里放原样，方便对照。</p>
        <Details foldId="bo-phases" className="bo-details" data-testid="bo-phases">
          <summary>第一步：看市场处于哪个阶段，决定出哪张牌</summary>
          <ol className="bo-phases">
            {PHASES.map(p => (
              <li key={p.name} className="bo-card">
                <h4 className="bo-card__name">{p.name}</h4>
                <ul className="bo-card__list">{p.items.map(x => <li key={x}>{x}</li>)}</ul>
              </li>
            ))}
          </ol>
        </Details>
        <Details foldId="bo-c" className="bo-details">
          <summary>第二步：看账户体量，选最顺手的标的</summary>
          <div className="bo-sizes">
            {ACCOUNT_SIZE.map(a => (
              <div key={a.name} className="bo-card">
                <h4 className="bo-card__name">{a.name}</h4>
                <ul className="bo-card__list">{a.items.map(x => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
          </div>
        </Details>
      </PlainFold>

      <PlainFold id="bo-review" testId="bo-review" title="我们复算之后，想跟你说的几句话" plain="抽查的算账都对得上；但只有三条假想路线，没有长期历史检验。">
        <p className="bo-p bo-checked"><strong>先说好消息：</strong>{REVIEW.checked}</p>
        <ol className="bo-review">
          {REVIEW.points.map(p => (
            <li key={p.title}>
              <h3 className="bo-h3">{p.title}</h3>
              <p>{p.text}</p>
            </li>
          ))}
        </ol>
      </PlainFold>

      <p className="bo-foot">整理自用户的 Notion 笔记「{SOURCE.title}」（16 张幻灯片截图）。原图是个人观点，本页只供研究参考，不构成投资建议。</p>
    </Page>
  )
}
