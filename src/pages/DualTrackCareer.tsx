import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import '../styles/ai-video-studio.css'
import '../styles/guide-plain.css'
import '../styles/opportunities.css'
import { AnchorNav, Note, Page, TableWrap } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { OPPORTUNITIES } from '../data/opportunities'
import { Sources } from '../features/life/Sources'
import {
  BOUNDARIES, DIRECTIONS, DT_CHECKED, EDGE, EXIT_NOTE, EXIT_RULES, INCOME_GOALS, INCOME_REALITY, JOB_CONDITIONS, JOB_WARNING,
  LEARN_LINKS, MONTHLY_REVIEW, NEXT, OLD_VERSION, PHASES, PIPELINE, PIPELINE_CORE, PORTFOLIO, READY_WORK, REMOTE_DOUBT, REVIEW_METRICS,
  ROLES, STACK, STEPS, TIME_RULE, TWELVE_WEEKS, VIDEO_WORK, WORK_USES,
} from '../data/dualTrack'

const SECTIONS = [
  { id: 'dt-market', label: '三个方向' },
  { id: 'dt-steps', label: '先试再学' },
  { id: 'dt-works', label: '作品两头用' },
  { id: 'dt-months', label: '12 个月' },
  { id: 'dt-rules', label: '底线' },
  { id: 'dt-old', label: '原计划' },
] as const

function Directions(): JSX.Element {
  return (
    <table className="opp-active opp-active--5" data-testid="dt-directions">
      <caption className="visually-hidden">三个求职方向，按建议的先后排列</caption>
      <thead>
        <tr>
          <th scope="col">方向</th><th scope="col">查到什么</th><th scope="col" className="is-key">最大的疑问</th>
          <th scope="col">看到什么继续</th><th scope="col" className="is-key">看到什么停</th>
        </tr>
      </thead>
      <tbody>
        {DIRECTIONS.map((d, i) => (
          <tr key={d.id}>
            <th scope="row"><span className="opp-active__no">{i + 1}</span>{d.name}<span className="opp-tag">{d.place}</span></th>
            <td data-label="查到什么">{d.seen}<Sources items={d.sources} /></td>
            <td data-label="最大的疑问" className="is-key">{d.doubt}</td>
            <td data-label="看到什么继续">{d.go}</td>
            <td data-label="看到什么停" className="is-key">{d.stop}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function OldPlan(): JSX.Element {
  return (
    <>
      <p className="opp-lead">哪天第一节里 AI 视频那条的「看到什么继续」成立了，再拿这份出来重看，照不照做由我定。市场情况以第一节为准。</p>
      <h3 id="dt-roles" className="opp-sub">岗位选择</h3>
      <TableWrap label="原计划的岗位选择">
        <table className="ui-table avs-table" data-testid="dt-roles-table">
          <thead><tr><th scope="col">岗位</th><th scope="col">优先级</th><th scope="col">核心要求与定位</th></tr></thead>
          <tbody>{ROLES.map(r => <tr key={r.role}><th scope="row">{r.role}</th><td>{r.tier}</td><td>{r.need}</td></tr>)}</tbody>
        </table>
      </TableWrap>
      <h3 id="dt-weeks" className="opp-sub">求职前 12 周，每周 15–20 小时</h3>
      <TableWrap label="原计划的求职前 12 周">
        <table className="ui-table avs-table" data-testid="dt-weeks-table">
          <thead><tr><th scope="col">周次</th><th scope="col">学习与实践</th><th scope="col">可验收成果</th></tr></thead>
          <tbody>{TWELVE_WEEKS.map(w => <tr key={w.weeks}><th scope="row">第 {w.weeks} 周</th><td>{w.learn}</td><td>{w.deliver}</td></tr>)}</tbody>
        </table>
      </TableWrap>
      <p className="avs-p">技术栈：{STACK}</p>
      <p className="opc-fine" data-testid="dt-learn">
        学习入口：
        {LEARN_LINKS.map((l, i) => (
          <React.Fragment key={l.url}>
            {i > 0 && ' · '}
            <a href={l.url} target="_blank" rel="noopener noreferrer">{l.name}</a>
          </React.Fragment>
        ))}
      </p>
      <h3 id="dt-portfolio" className="opp-sub">作品集</h3>
      <TableWrap label="原计划的作品集">
        <table className="ui-table avs-table" data-testid="dt-portfolio-table">
          <thead><tr><th scope="col">项目</th><th scope="col">交付内容</th><th scope="col">展示的能力</th></tr></thead>
          <tbody>{PORTFOLIO.map(p => <tr key={p.name}><th scope="row">{p.name}</th><td>{p.deliver}</td><td>{p.shows}</td></tr>)}</tbody>
        </table>
      </TableWrap>
      <p className="avs-p">生产流程：{PIPELINE.join(' → ')}</p>
      <p className="avs-p">核心能力：{PIPELINE_CORE}</p>
      <p className="avs-p">每个项目都附量化复盘：{REVIEW_METRICS}</p>
      <p className="avs-p">求职差异化：{EDGE}</p>
    </>
  )
}

export default function DualTrackCareer(): JSX.Element {
  const steps = OPPORTUNITIES.practice.steps
  return (
    <Page className="hub-page opc-page avs-page gp-page opp-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero"><h1 data-scene="journey">回国后的双线发展</h1></header>

      <PlainCard
        testId="dt-card"
        title="还没开始。查完市场，建议先换主线"
        action={<>{NEXT.title}。</>}
        rows={[
          { id: 'main', label: '找工作，建议主攻', word: 'AI Agent 应用开发', tone: 'mid' },
          { id: 'drop', label: '原来的主线', word: 'AI 视频，降为兴趣', tone: 'mid' },
          { id: 'time', label: '每周时间', word: '8–10 小时，两条线合用', tone: 'mid' },
        ]}
        note={<>市场情况查于 {DT_CHECKED}。这些都是建议，换不换由我定，现在还没定。</>}
      />
      <dl className="opp-next">
        <div><dt>为什么先投再学</dt><dd>{NEXT.why}</dd></div>
        <div><dt>没人回怎么办</dt><dd>{NEXT.noReply}</dd></div>
      </dl>

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <PlainFold id="dt-market" title="一、三个方向比一比" plain="AI 视频的执行岗在降薪；AI Agent 岗位在变多，肯远程的有多少还不清楚" defaultOpen>
        <Directions />
        <Note label="三个方向共同的疑问"><p>{REMOTE_DOUBT}</p></Note>
      </PlainFold>

      <PlainFold id="dt-steps" title="二、先试再学，过一关才多花一份时间" plain="看招聘、投简历、聊、签合同，每关都写好过和不过">
        <ol className="opp-gates opp-gates--4" data-testid="dt-steps-list">
          {STEPS.map((s, i) => (
            <li key={s.name}>
              <strong>第 {i + 1} 关：{s.name}</strong>
              <p>{s.doing}</p>
              <p><b>过：</b>{s.pass}</p>
              <p><b>没过：</b>{s.fail}</p>
            </li>
          ))}
        </ol>
        <p className="opc-fine">几份、几家是先估的，没验证过，跑完一轮再调。</p>
      </PlainFold>

      <PlainFold id="dt-works" title="三、三个作品，找工作和找生意都用得上" plain="和「找生意」页的三个练习是同一套，只花一份时间">
        <p className="opp-lead">{READY_WORK}</p>
        <TableWrap label="三个作品">
          <table className="ui-table avs-table" data-testid="dt-works-table">
            <thead><tr><th scope="col">作品</th><th scope="col">做到什么算过</th><th scope="col">找工作时</th><th scope="col">找生意时</th></tr></thead>
            <tbody>
              {steps.map(s => {
                const use = WORK_USES.find(w => w.name === s.name)
                return <tr key={s.name}><th scope="row">{s.name}</th><td>{s.pass}</td><td>{use?.job}</td><td>{use?.own}</td></tr>
              })}
            </tbody>
          </table>
        </TableWrap>
        <p className="avs-p">{VIDEO_WORK}</p>
        <p className="avs-actions">
          <Link className="tool-btn" to="/life/opportunities#opp-practice">看「找生意」里的三个练习</Link>
          <Link className="tool-btn" to="/life/ai-video-studio">AI 视频工作室蓝图</Link>
          <Link className="tool-btn" to="/life/ai-short-drama">AI 短剧工作台</Link>
        </p>
      </PlainFold>

      <PlainFold id="dt-months" title="四、12 个月怎么走" plain="从启动那天算起，每一段都写好到时候看什么、什么情况停">
        <TableWrap label="12 个月怎么走">
          <table className="ui-table avs-table" data-testid="dt-months-table">
            <thead><tr><th scope="col">什么时候</th><th scope="col">找工作</th><th scope="col">自己的事</th><th scope="col">到时候看</th></tr></thead>
            <tbody>
              {PHASES.map(p => <tr key={p.when}><th scope="row">{p.when}</th><td>{p.job}</td><td>{p.own}</td><td>{p.check}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="avs-p"><strong>时间：</strong>{TIME_RULE}</p>
      </PlainFold>

      <PlainFold id="dt-rules" title="五、底线和目标" plain={`工作要满足 ${JOB_CONDITIONS.length} 个条件才签，${EXIT_RULES.length} 个条件全满足才考虑辞职`}>
        <div className="opp-split">
          <div>
            <h3 className="opp-sub">六个条件，缺一个就不签</h3>
            <ol className="avs-steps" data-testid="dt-conditions">{JOB_CONDITIONS.map(c => <li key={c}>{c}</li>)}</ol>
          </div>
          <div>
            <h3 className="opp-sub">什么时候考虑辞掉远程全职</h3>
            <ul className="avs-list" data-testid="dt-exit">{EXIT_RULES.map(r => <li key={r}>{r}</li>)}</ul>
            <p className="avs-p">{EXIT_NOTE}</p>
          </div>
        </div>
        <Note label="别踩的坑"><p>{JOB_WARNING}</p></Note>
        <h3 className="opp-sub">自己的事，每月收入目标（不是预测）</h3>
        <TableWrap label="个人经营目标">
          <table className="ui-table avs-table" data-testid="dt-income-table">
            <thead><tr><th scope="col">时间</th><th scope="col">每月经营收入</th><th scope="col">凭什么算站住了</th></tr></thead>
            <tbody>
              {INCOME_GOALS.map(g => <tr key={g.when}><th scope="row">{g.when}</th><td>{g.target}</td><td>{g.proof}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="avs-p">{INCOME_REALITY.text}</p>
        <Sources items={[INCOME_REALITY.source]} />
        <h3 className="opp-sub">每月复盘看五样</h3>
        <ol className="avs-steps" data-testid="dt-review">{MONTHLY_REVIEW.map(m => <li key={m}>{m}</li>)}</ol>
        <h3 className="opp-sub">必须明确的边界</h3>
        <p className="avs-p">{BOUNDARIES}</p>
      </PlainFold>

      <PlainFold id="dt-old" note title={`六、原计划（${OLD_VERSION} 版）`} plain="主攻 AI 短剧和 AI 视频工程师，先学 12 周再投简历。岗位、学习表和作品集留着备查，点开看">
        <OldPlan />
      </PlainFold>
    </Page>
  )
}
