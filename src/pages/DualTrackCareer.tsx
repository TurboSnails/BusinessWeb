import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import '../styles/ai-video-studio.css'
import { AnchorNav, Note, Page, TableWrap } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'
import {
  ASSUMPTIONS, BOUNDARIES, DT_CHECKED, DT_CORE, DT_VERSION, EDGE, EXIT_NOTE, EXIT_RULES, FOCUS, INCOME_GOALS, JOB_CONDITIONS,
  JOB_WARNING, LEARN_LINKS, MARKET_CHECK, MARKET_SOURCES, MONTHLY_REVIEW, PIPELINE, PIPELINE_CORE, PORTFOLIO, PREMISE,
  REVIEW_METRICS, ROLES, STACK, THIS_WEEK, TIME_NOTE, TRACKS, TWELVE_MONTHS, TWELVE_WEEKS, WEEKLY_TIME, WHY_FIT,
} from '../data/dualTrack'

const SECTIONS = [
  { id: 'dt-strategy', label: '核心战略' },
  { id: 'dt-roles', label: '岗位选择' },
  { id: 'dt-weeks', label: '求职前 12 周' },
  { id: 'dt-portfolio', label: '作品集' },
  { id: 'dt-months', label: '12 个月路线' },
  { id: 'dt-rules', label: '经营纪律' },
] as const

const CN_NUM = ['一', '二', '三', '四', '五', '六']

function Chapter({ id, no, title, plain, lead, children }: { id: string; no: number; title: string; plain: string; lead?: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <PlainFold id={id} title={`${CN_NUM[no - 1]}、${title}`} plain={plain}>
      {lead && <div className="opc-head"><p>{lead}</p></div>}
      {children}
    </PlainFold>
  )
}

export default function DualTrackCareer(): JSX.Element {
  return (
    <Page className="hub-page opc-page avs-page gp-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero">
        <h1 data-scene="journey">回国后的双线发展</h1>
        <p className="avs-actions">
          <Link className="tool-btn" to="/life/one-person-company">我的一人公司</Link>
          <Link className="tool-btn" to="/life/ai-video-studio">AI 视频工作室蓝图</Link>
          <Link className="tool-btn" to="/life/ai-short-drama">AI 短剧工作台</Link>
        </p>
      </header>

      <PlainCard
        testId="dt-card"
        title="一边找远程工作，一边做自己的事：还没开始"
        action={<>启动后第一周：{THIS_WEEK}</>}
        rows={[
          { id: 'main', label: '主线', word: '远程做 AI 视频类工作', tone: 'mid' },
          { id: 'side', label: '副线', word: '自己的内容和产品', tone: 'mid' },
          { id: 'time', label: '准备期每周', word: '15–20 小时', tone: 'mid' },
        ]}
        note="岗位和收入数字都是规划值，不是预测。"
      />

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <PlainFold id="dt-about" title="这页是什么" plain="回国后 12 个月的学习、作品和求职计划">
        <p>AI 远程就业与个人事业：12 个月学习路径、作品集与求职执行方案。主线找一份远程 AI 内容工程岗位拿现金流和行业经验，副线经营自己的内容、代码和产品。</p>
        <Note>
          <p>这是 {DT_VERSION} 写下的个人规划（市场信息检索于 {DT_CHECKED}），还没开始执行。岗位和收入数字都是规划值，不是预测；每月复盘一次，按实际情况改。</p>
        </Note>
      <blockquote className="opc-motto" data-testid="dt-core">{DT_CORE}</blockquote>

      </PlainFold>

      <Chapter id="dt-strategy" no={1} title="核心战略：两条线一起走" plain="主线找远程工作挣钱，副线做自己的东西" lead={<>工作是跳板，不是束缚。</>}>
        <div className="avs-modes" data-testid="dt-tracks">
          {TRACKS.map(t => (
            <article key={t.id} className="avs-mode">
              <h3><span className="avs-mode__id">{t.id}</span>{t.name}</h3>
              <p className="avs-mode__use">{t.roles}</p>
              <p>收益：{t.gain}</p>
            </article>
          ))}
        </div>
        <h3 className="opc-sub">为什么适合我</h3>
        <p className="avs-p">{WHY_FIT}</p>
        <h3 className="opc-sub">约束与前提</h3>
        <p className="avs-p">{PREMISE}</p>
</Chapter>

      <Chapter id="dt-roles" no={2} title="职业定位：优先做工程，再争取带组" plain="先应聘做工程的岗位，以后再争取带组">
        <TableWrap label="岗位选择">
          <table className="ui-table avs-table" data-testid="dt-roles-table">
            <thead><tr><th scope="col">岗位</th><th scope="col">优先级</th><th scope="col">核心要求与定位</th></tr></thead>
            <tbody>
              {ROLES.map(r => <tr key={r.role}><th scope="row">{r.role}</th><td>{r.tier}</td><td>{r.need}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <h3 className="opc-sub">市场验证（{DT_CHECKED} 检索）</h3>
        <p className="avs-p">{MARKET_CHECK}</p>
        <p className="opc-fine">参考：{MARKET_SOURCES.join('；')}。</p>
        <h3 className="opc-sub">选择工作的六个条件</h3>
        <ol className="avs-steps" data-testid="dt-conditions">{JOB_CONDITIONS.map(c => <li key={c}>{c}</li>)}</ol>
        <Note label="别踩的坑"><p>{JOB_WARNING}</p></Note>
</Chapter>

      <Chapter id="dt-weeks" no={3} title="求职前 12 周：先形成最小可就业能力" plain="每周 15–20 小时，12 周后开始投简历" lead={<>按每周 15–20 小时设计，边学边产出。不用等全栈课程全部学完再开始做 AI 视频。</>}>
        <TableWrap label="求职前 12 周">
          <table className="ui-table avs-table" data-testid="dt-weeks-table">
            <thead><tr><th scope="col">周次</th><th scope="col">学习与实践</th><th scope="col">可验收成果</th></tr></thead>
            <tbody>
              {TWELVE_WEEKS.map(w => <tr key={w.weeks}><th scope="row">第 {w.weeks} 周</th><td>{w.learn}</td><td>{w.deliver}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <h3 className="opc-sub">技术栈：先掌握能力，再选择模型</h3>
        <p className="avs-p">{STACK}</p>
        <p className="opc-fine" data-testid="dt-learn">
          学习入口：
          {LEARN_LINKS.map((l, i) => (
            <React.Fragment key={l.url}>
              {i > 0 && ' · '}
              <a href={l.url} target="_blank" rel="noopener noreferrer">{l.name}</a>
            </React.Fragment>
          ))}
        </p>
</Chapter>

      <Chapter id="dt-portfolio" no={4} title="作品集：把个人内容做成求职证明" plain={`做 ${PORTFOLIO.length} 个作品，拿去证明自己会做`}>
        <TableWrap label="作品集">
          <table className="ui-table avs-table" data-testid="dt-portfolio-table">
            <thead><tr><th scope="col">项目</th><th scope="col">交付内容</th><th scope="col">展示的能力</th></tr></thead>
            <tbody>
              {PORTFOLIO.map(p => <tr key={p.name}><th scope="row">{p.name}</th><td>{p.deliver}</td><td>{p.shows}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <h3 className="opc-sub">生产系统结构</h3>
        <p className="avs-p"><strong>{PIPELINE.join(' → ')}</strong></p>
        <p className="avs-p"><strong>核心能力：</strong>{PIPELINE_CORE}</p>
        <h3 className="opc-sub">每个项目都附量化复盘</h3>
        <p className="avs-p">{REVIEW_METRICS}</p>
        <Note label="求职差异化"><p>{EDGE}</p></Note>
</Chapter>

      <Chapter id="dt-months" no={5} title="12 个月路线：就业与创业同步推进" plain="一年里：先学和求职，再找首笔收入">
        <TableWrap label="12 个月路线">
          <table className="ui-table avs-table" data-testid="dt-months-table">
            <thead><tr><th scope="col">阶段</th><th scope="col">就业主线</th><th scope="col">个人事业副线</th></tr></thead>
            <tbody>
              {TWELVE_MONTHS.map(m => <tr key={m.months}><th scope="row">{m.months}</th><td>{m.job}</td><td>{m.own}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <h3 className="opc-sub">在职后每周时间</h3>
        <TableWrap label="在职每周时间建议">
          <table className="ui-table avs-table" data-testid="dt-time-table">
            <thead><tr><th scope="col">模块</th><th scope="col">建议投入</th><th scope="col">安排</th></tr></thead>
            <tbody>
              {WEEKLY_TIME.map(t => <tr key={t.part}><th scope="row">{t.part}</th><td>{t.hours}</td><td>{t.how}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="avs-p">{TIME_NOTE}</p>
        <Note label="主攻方向"><p>{FOCUS}</p></Note>
</Chapter>

      <Chapter id="dt-rules" no={6} title="经营纪律与决策关卡" plain={`${EXIT_RULES.length} 个条件全满足，才考虑辞职`}>
        <h3 className="opc-sub">个人经营目标（不是收益预测）</h3>
        <TableWrap label="个人经营目标">
          <table className="ui-table avs-table" data-testid="dt-income-table">
            <thead><tr><th scope="col">时间</th><th scope="col">月经营收入目标</th><th scope="col">关键验证</th></tr></thead>
            <tbody>
              {INCOME_GOALS.map(g => <tr key={g.when}><th scope="row">{g.when}</th><td>{g.target}</td><td>{g.proof}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <h3 className="opc-sub">每月复盘五项指标</h3>
        <ol className="avs-steps" data-testid="dt-review">{MONTHLY_REVIEW.map(m => <li key={m}>{m}</li>)}</ol>
        <h3 className="opc-sub">何时考虑退出远程全职工作</h3>
        <p className="avs-p">建议同时满足：</p>
        <ul className="avs-list" data-testid="dt-exit">{EXIT_RULES.map(r => <li key={r}>{r}</li>)}</ul>
        <p className="avs-p">{EXIT_NOTE}</p>
        <h3 className="opc-sub">必须明确的边界</h3>
        <p className="avs-p">{BOUNDARIES}</p>
        <Note label="启动后的第一周"><p>{THIS_WEEK}</p></Note>
        <p className="opc-fine">{ASSUMPTIONS}</p>
</Chapter>
    </Page>
  )
}
