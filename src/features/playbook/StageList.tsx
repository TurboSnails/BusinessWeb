// 九个阶段，一段一个折叠块；第 1 阶段带现行规则的当前读数。
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { TodoRow } from '../investment-plan/components/OwnerRulesCard'
import { BASIS_LABEL, STAGES } from './stages'
import { paperById, PAPER_CHECKED, shortCite } from './papers'
import type { Stage } from './types'

function Sources({ stage }: { stage: Stage }): JSX.Element {
  return (
    <details className="pb-sources">
      <summary>依据：{stage.papers.length} 篇论文{stage.studies.length ? `，本站 ${stage.studies.join('、')}` : ''}</summary>
      <ul>
        {stage.papers.map(paperById).map(p => (
          <li key={p.id}><a href={p.url} target="_blank" rel="noreferrer">{shortCite(p)}</a>：{p.finding}<small>{p.caveat}（{PAPER_CHECKED[p.checked]}）</small></li>
        ))}
      </ul>
    </details>
  )
}

function Now({ rows }: { rows: TodoRow[] }): JSX.Element {
  return (
    <div className="pb-now">
      <h4>现在的读数</h4>
      <ul>{rows.filter(r => r.id !== 'rule-cbond').map(r => <li key={r.id}><Link to={`/invest/my-rules#${r.id}`}>{r.rule}</Link><span>{r.reading}</span></li>)}</ul>
    </div>
  )
}

export function StageList({ rows }: { rows: TodoRow[] }): JSX.Element {
  return (
    <div className="pb-stages">
      {STAGES.map(s => (
        <Details foldId={`stage-${s.id}`} key={s.id} id={`pb-stage-${s.id}`} className="rf-panel rf-fold pb-stage" open={s.id === 0}>
          <summary className="summary-plain">
            <span className="rf-mono pb-num" aria-hidden="true">{s.id}</span>
            <span className="pb-stage__head"><h3>{s.name}</h3><span>{s.question}</span><small className="rf-sub">{s.when}</small></span>
            <ChevronRight className="rf-chevron" size={16} aria-hidden="true" />
          </summary>
          <div className="rf-fold__body">
            <p className="pb-key">{s.key}</p>
            {s.id === 1 && <Now rows={rows} />}
            <ol className="pb-checks">
              {s.checks.map(c => (
                <li key={c.q}>
                  <strong>{c.q}</strong>
                  <span><b>看什么</b>{c.look}</span>
                  <span><b>怎么定</b>{c.rule}</span>
                  <small>{BASIS_LABEL[c.basis]}</small>
                </li>
              ))}
            </ol>
            <div className="pb-two">
              <div><h4>遇到这些就停</h4><ul>{s.stop.map(x => <li key={x}>{x}</li>)}</ul></div>
              <div><h4>常被看，但帮不上忙</h4><ul>{s.ignore.map(x => <li key={x}>{x}</li>)}</ul></div>
            </div>
            <nav className="pb-tools" aria-label={`${s.name}用到的页面`}>{s.tools.map(t => <Link key={t.to} className="rf-link" to={t.to}>{t.label}<ChevronRight size={14} aria-hidden="true" /></Link>)}</nav>
            <Sources stage={s} />
          </div>
        </Details>
      ))}
    </div>
  )
}
