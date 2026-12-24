// 投资分析流程（/invest/playbook）：九个阶段各判断什么、个股 13 道门槛、有效策略分类、行情对照、教训、建议、论文。
// 内容依据：docs/research/analysis-system-2026-12-23/RESULTS.md。只整理已有研究和论文，不改任何策略判定。
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import InvestmentOutline from '../components/InvestmentOutline'
import { Page, TableWrap } from '../components/ui'
import { useMonthTodo } from '../features/investment-plan/components/OwnerRulesCard'
import { ADVICE, LESSONS, OUTSIDE, PRIORITY, REGIMES, TWO_PATHS } from '../features/playbook/content'
import { GateCheck } from '../features/playbook/GateCheck'
import { PAPER_CHECKED, PAPERS, shortCite } from '../features/playbook/papers'
import { StageList } from '../features/playbook/StageList'
import { STAGES } from '../features/playbook/stages'
import { AVOID, STRATEGIES, StrategyMap } from '../features/playbook/StrategyMap'
import '../styles/refine.css'
import '../styles/playbook.css'

const RELATION = { agree: '和本站检验一致', conflict: '和本站检验不一致', untested: '本站没检验过' } as const
const ITEMS = [
  { id: 'pb-stages', label: '九个阶段' }, { id: 'pb-gates', label: '买入门槛' }, { id: 'pb-advice', label: '建议' },
  { id: 'pb-strategies', label: '有效策略' }, { id: 'pb-regimes', label: '行情对照' }, { id: 'pb-lessons', label: '别再试' }, { id: 'pb-papers', label: '论文' },
]

const PAPERS_SHOWN = 5

function Papers(): JSX.Element {
  const [stage, setStage] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  const matched = PAPERS.filter(p => stage === null || p.stages.includes(stage))
  // 全部摊开在手机上有二十多屏，先列几篇，要看再展开
  const list = all ? matched : matched.slice(0, PAPERS_SHOWN)
  return (
    <>
      <div className="rf-seg" role="group" aria-label="按阶段筛选论文">
        <button type="button" aria-pressed={stage === null} onClick={() => setStage(null)}>全部 {PAPERS.length}</button>
        {STAGES.map(s => <button key={s.id} type="button" aria-pressed={stage === s.id} onClick={() => setStage(s.id)}>{s.name} {PAPERS.filter(p => p.stages.includes(s.id)).length}</button>)}
      </div>
      <ul className="rf-panel pb-papers">
        {list.map(p => (
          <li key={p.id} className="rf-row">
            <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a>
            <small className="rf-sub">{shortCite(p)} · {p.venue} · {PAPER_CHECKED[p.checked]} · {RELATION[p.siteRelation]}</small>
            <p>{p.finding}</p>
            <p className="rf-sub">要打折的地方：{p.caveat}</p>
          </li>
        ))}
      </ul>
      {matched.length > PAPERS_SHOWN && <p><button type="button" className="rf-btn pb-papers-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `看全部 ${matched.length} 篇`}</button></p>}
    </>
  )
}

export default function Playbook(): JSX.Element {
  const rows = useMonthTodo()
  const { hash } = useLocation()
  useEffect(() => {
    if (!/^#pb-[\w-]+$/.test(hash)) return
    const el = document.getElementById(hash.slice(1))
    if (el instanceof HTMLDetailsElement) el.open = true
    el?.scrollIntoView?.({ block: 'start' })
  }, [hash])
  const use = STRATEGIES.filter(s => s.tier === 'use').length

  return (
    <Page className="rf pb-page">
      <section className="rf-hero">
        <div className="rf-hero__body">
          <h1 className="rf-hero__title">投资分析流程</h1>
          <p className="rf-hero__text">从定规则到复盘共九步，每一步写明判断什么、怎么定、什么时候停。没有一条策略被证明能稳定跑赢市场，所以流程先管住亏损和乱动，再谈多赚。</p>
        </div>
        <div className="rf-hero__cells pb-paths">
          {TWO_PATHS.map(p => (
            <div key={p.id}>
              <b>{p.title}</b>
              <ol>{p.path.map(i => <li key={i}><a href={`#pb-stage-${i}`}>{STAGES[i].name}</a></li>)}</ol>
              <span className="rf-sub">{p.note}</span>
            </div>
          ))}
        </div>
      </section>

      <InvestmentOutline label="投资分析流程目录" items={ITEMS} />

      <section id="pb-stages" className="rf-section" aria-labelledby="pb-stages-title">
        <div className="rf-head"><h2 id="pb-stages-title" className="rf-h2">九个阶段，各判断什么</h2></div>
        <p className="pb-lead">每条后面标了判断线的来源。标「经验值，未检验」的数只是方便执行，不要当成研究结论。</p>
        <StageList rows={rows} />
        <div className="rf-grid2 pb-rules">
          <div className="rf-panel rf-panel--pad"><h3>规则打架时听谁的</h3><p>上一条压过下一条。</p><ol>{PRIORITY.map(x => <li key={x}>{x}</li>)}</ol></div>
          <div className="rf-panel rf-panel--pad"><h3>什么时候什么都不做</h3><ul><li>数据过期，或者门槛里还有「不知道」</li><li>规则没触发，只是涨跌很大</li><li>急跌那几天：不看盘中，不加杠杆，不临时改规则，只执行已经写好的换仓和止损</li></ul><p>「不动」也记一行，算完成。</p></div>
        </div>
        <div className="rf-panel rf-panel--pad pb-outside"><h3>开始之前先确认的三件事</h3><ul>{OUTSIDE.map(x => <li key={x.title}><strong>{x.title}</strong>{x.text}<a href={x.href} target="_blank" rel="noreferrer">{x.source}</a></li>)}</ul><p className="rf-sub">具体到自己怎么办，要问税务或法律专业人士。</p></div>
      </section>

      <section id="pb-gates" className="rf-section" aria-labelledby="pb-gates-title">
        <div className="rf-head"><h2 id="pb-gates-title" className="rf-h2">个股买入前的 13 道门槛</h2></div>
        <GateCheck />
      </section>

      <section id="pb-advice" className="rf-section" aria-labelledby="pb-advice-title">
        <div className="rf-head"><h2 id="pb-advice-title" className="rf-h2">给作者的十条建议</h2><span className="rf-sub">按重要性排</span></div>
        <ol className="rf-panel pb-advice">
          {ADVICE.map(a => (
            <li key={a.title} className="rf-row"><div><strong>{a.title}</strong><span className="rf-tag">依据{a.strength}</span></div><p>{a.why}</p><p><b>怎么检查</b>{a.how}</p></li>
          ))}
        </ol>
      </section>

      <section id="pb-strategies" className="rf-section" aria-labelledby="pb-strategies-title">
        <div className="rf-head"><h2 id="pb-strategies-title" className="rf-h2">有效的策略，按作用分</h2></div>
        <p className="pb-lead">登记过的 160 项研究里，现在就能用的有 {use} 项。它们多半是「长熊市少跌」，不是「多赚」。同一类里的规则常常来自同一个信号，不要各算一份分散。数字写成「年化 / 最大回撤」。</p>
        <StrategyMap />
      </section>

      <section id="pb-regimes" className="rf-section" aria-labelledby="pb-regimes-title">
        <div className="rf-head"><h2 id="pb-regimes-title" className="rf-h2">什么行情靠谁</h2></div>
        <TableWrap label="行情与策略对照">
          <table className="ui-table pb-table">
            <thead><tr><th scope="col">行情</th><th scope="col">靠谁</th><th scope="col">历史上</th><th scope="col">靠不住的</th></tr></thead>
            <tbody>{REGIMES.map(r => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.who ?? <b className="pb-none">没有办法</b>}</td><td>{r.fact}</td><td>{r.not}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </section>

      <section id="pb-lessons" className="rf-section" aria-labelledby="pb-lessons-title">
        <div className="rf-head"><h2 id="pb-lessons-title" className="rf-h2">别再试的，和从中学到的</h2></div>
        <ul className="rf-panel pb-lessons">{LESSONS.map(l => <li key={l.text} className="rf-row"><strong>{l.text}</strong><p>{l.why}</p><small className="rf-sub">{l.studies.join('、')}</small></li>)}</ul>
        <details className="rf-panel pb-more">
          <summary>试过、没用的 {AVOID.length} 类做法</summary>
          <ul>{AVOID.map(a => <li key={a.id} className="rf-row"><strong>{a.title}</strong><p>{a.action}</p><p className="rf-sub">{a.numbers}{a.ledgerIds.length ? `（${a.ledgerIds.join('、')}）` : ''}</p></li>)}</ul>
        </details>
      </section>

      <section id="pb-papers" className="rf-section" aria-labelledby="pb-papers-title">
        <div className="rf-head"><h2 id="pb-papers-title" className="rf-h2">论文依据</h2></div>
        <p className="pb-lead">论文结论不等于本站检验过。多数研究用的是美国数据，A 股和港股的证据少得多。研究页面在<Link to="/invest/strategy-lab">策略研究</Link>。</p>
        <Papers />
      </section>
    </Page>
  )
}
