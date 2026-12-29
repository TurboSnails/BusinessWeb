// 投资分析流程（/invest/playbook）：九个阶段各判断什么、个股 13 道门槛、有效策略分类、行情对照、教训、建议、论文。
// 内容依据：docs/research/analysis-system-2026-12-23/RESULTS.md。只整理已有研究和论文，不改任何策略判定。
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import InvestmentOutline from '../components/InvestmentOutline'
import PlainCard from '../components/PlainCard'
import PlainFold, { openAround } from '../components/PlainFold'
import { Page, TableWrap } from '../components/ui'
import { useMonthTodo } from '../features/investment-plan/components/OwnerRulesCard'
import { ADVICE, LESSONS, OUTSIDE, PRIORITY, REGIMES, TWO_PATHS } from '../features/playbook/content'
import { GATES } from '../features/playbook/gates'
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
    openAround(el)
    el?.scrollIntoView?.({ block: 'start' })
  }, [hash])
  const use = STRATEGIES.filter(s => s.tier === 'use').length

  return (
    <Page className="rf pb-page">
      <header className="page-head">
        <h1>投资分析流程</h1>
        <p className="pb-lead">买之前怎么想、买多少、什么时候卖，一共九步。</p>
      </header>
      <PlainCard testId="pb-plain" title="没有稳赢的办法，先管住亏钱和乱动"
        action={<>不想研究公司？先做<Link to="/invest/start#start-assessment">入门自测</Link>，再看指数基金。每月看一次<Link to="/invest/strategy">综合策略</Link>。想自己挑公司，先答完 <a href="#pb-gates"><span className="nowrap-unit">{GATES.length} 个</span>问题</a>。有一个答不上就先不买。</>}
        rows={[
          { id: 'use', label: '试过 160 多种做法，现在能用的', word: `${use} 种`, tone: 'mid' },
          { id: 'good', label: '它们多半的好处', word: '熊市拖得久时少跌一点', tone: 'good' },
          { id: 'none', label: '一两个月的急跌', word: '没有办法躲', tone: 'bad' },
        ]} />

      <InvestmentOutline label="投资分析流程目录" items={ITEMS} />

      <PlainFold id="pb-stages" title="九个阶段，各判断什么" plain="从定规矩、挑公司到复盘，一步一步写清看什么、什么时候停。">
        <p className="pb-lead">每条后面标了判断线的来源。标「经验值，未检验」的数只是方便执行，不要当成研究结论。</p>
        <div className="rf-grid2 pb-paths">
          {TWO_PATHS.map(p => (
            <div key={p.id} className="rf-panel rf-panel--pad">
              <h3>{p.title}</h3>
              <ol>{p.path.map(i => <li key={i}><a href={`#pb-stage-${i}`}>{STAGES[i].name}</a></li>)}</ol>
              <span className="rf-sub">{p.note}</span>
            </div>
          ))}
        </div>
        <StageList rows={rows} />
        <div className="rf-grid2 pb-rules">
          <div className="rf-panel rf-panel--pad"><h3>规则打架时听谁的</h3><p>上一条压过下一条。</p><ol>{PRIORITY.map(x => <li key={x}>{x}</li>)}</ol></div>
          <div className="rf-panel rf-panel--pad"><h3>什么时候什么都不做</h3><ul><li>数据过期，或者门槛里还有「不知道」</li><li>规则没触发，只是涨跌很大</li><li>急跌那几天：不看盘中，不加杠杆，不临时改规则，只执行已经写好的换仓和止损</li></ul><p>「不动」也记一行，算完成。</p></div>
        </div>
        <div className="rf-panel rf-panel--pad pb-outside"><h3>开始之前先确认的三件事</h3><ul>{OUTSIDE.map(x => <li key={x.title}><strong>{x.title}</strong>{x.text}<a href={x.href} target="_blank" rel="noreferrer">{x.source}</a></li>)}</ul><p className="rf-sub">具体到自己怎么办，要问税务或法律专业人士。</p></div>
      </PlainFold>

      <PlainFold id="pb-gates" title="个股买入前的 13 道门槛" plain="自己挑公司，先答 13 个问题；答不上就先不买。">
        <GateCheck />
      </PlainFold>

      <PlainFold id="pb-advice" title="给作者的十条建议" plain={`第一条：${ADVICE[0].title}。`}>
        <ol className="rf-panel pb-advice">
          {ADVICE.map(a => (
            <li key={a.title} className="rf-row"><div><strong>{a.title}</strong><span className="rf-tag">依据{a.strength}</span></div><p>{a.why}</p><p><b>怎么检查</b>{a.how}</p></li>
          ))}
        </ol>
      </PlainFold>

      <PlainFold id="pb-strategies" title="有效的策略，按作用分" plain={`${use} 种现在就能用，多半是熊市少跌，不是多赚。`}>
        <p className="pb-lead">登记过的 160 多项研究里，现在就能用的有 {use} 项。它们多半是「长熊市少跌」，不是「多赚」。同一类里的规则常常来自同一个信号，不要各算一份分散。数字写成「年化 / 最大回撤」。</p>
        <StrategyMap />
      </PlainFold>

      <PlainFold id="pb-regimes" half title="什么行情靠谁" plain={`${REGIMES.filter(r => r.who === null).length} 种行情没有办法，其中就有一两个月的急跌。`}>
        <TableWrap label="行情与策略对照">
          <table className="ui-table pb-table">
            <thead><tr><th scope="col">行情</th><th scope="col">靠谁</th><th scope="col">历史上</th><th scope="col">靠不住的</th></tr></thead>
            <tbody>{REGIMES.map(r => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.who ?? <b className="pb-none">没有办法</b>}</td><td>{r.fact}</td><td>{r.not}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </PlainFold>

      <PlainFold id="pb-lessons" half title="别再试的，和从中学到的" plain="想少跌，最直接的办法是少放点股票。">
        <ul className="rf-panel pb-lessons">{LESSONS.map(l => <li key={l.text} className="rf-row"><strong>{l.text}</strong><p>{l.why}</p><small className="rf-sub">{l.studies.join('、')}</small></li>)}</ul>
        <details className="rf-panel pb-more">
          <summary>试过、没用的 {AVOID.length} 类做法</summary>
          <ul>{AVOID.map(a => <li key={a.id} className="rf-row"><strong>{a.title}</strong><p>{a.action}</p><p className="rf-sub">{a.numbers}{a.ledgerIds.length ? `（${a.ledgerIds.join('、')}）` : ''}</p></li>)}</ul>
        </details>
      </PlainFold>

      <PlainFold id="pb-papers" note title="论文依据" plain={`${PAPERS.length} 篇论文，想深究再看。`}>
        <p className="pb-lead">论文结论不等于本站检验过。多数研究用的是美国数据，A 股和港股的证据少得多。研究页面在<Link to="/invest/strategy-lab">策略研究</Link>。</p>
        <Papers />
      </PlainFold>
    </Page>
  )
}
