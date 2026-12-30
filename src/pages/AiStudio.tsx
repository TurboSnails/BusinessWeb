import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, Blocks, BookOpen, Calculator, ChevronRight, Compass, Download, FlaskConical,
  GraduationCap, Grid3x3, LayoutGrid, ListChecks, MessagesSquare, PanelsTopLeft, type LucideIcon,
} from 'lucide-react'
import PlainFold from '../components/PlainFold'
import AskLab from '../components/lab/AskLab'
import LabDirectionTile, { LabStars } from '../components/lab/LabDirectionTile'
import { Fold, Page } from '../components/ui'
import {
  LAB_DIRECTIONS, LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, findDirection,
  recommendedDirections, type LabDirection, type LabLogEntry,
} from '../data/aiLab'
import { Lake } from '../features/sky/Lake'
import { useSky } from '../features/sky/useSky'
import '../styles/ai-studio.css'
import '../styles/ai-lab-home.css'

const WORK_ICONS: Record<string, LucideIcon> = {
  '/ai/ai-skills': Blocks, '/valuation': Calculator, '/grid-trading': Grid3x3, '/about': PanelsTopLeft,
}

const SECTIONS = [
  { id: 'lab-now', name: '正在做', Icon: FlaskConical },
  { id: 'lab-works', name: '作品集', Icon: LayoutGrid },
  { id: 'lab-directions', name: '候选方向', Icon: Compass },
  { id: 'lab-principle', name: '实验规则', Icon: ListChecks },
  { id: 'lab-ask', name: '试问 AI', Icon: MessagesSquare },
]

function LabHeader({ running, hasAsk }: { running: number; hasAsk: boolean }) {
  const { phase } = useSky()
  return (
    <header className="lake-mast">
      <div className="lake-view alh-view" data-sky={phase}>
        <Lake phase={phase} landmark="observatory" />
        <div className="alh-intro">
          <h1>AI实验室</h1>
          <p>{running} 个方向进行中 · {LAB_SHOWCASE.length} 个作品 · {LAB_DIRECTIONS.length} 个实验方向</p>
          <div className="alh-actions">
            <a className="ss-btn ss-btn--primary" href="#lab-skills">
              <Download size={16} aria-hidden="true" />下载工具
            </a>
            <Link to="/ai/fullstack-roadmap" className="alh-learn">
              <GraduationCap size={19} aria-hidden="true" />8 周学习路线
            </Link>
          </div>
        </div>
      </div>
      <nav className="alh-toc" aria-label="AI实验室页内目录">
        {SECTIONS.map(({ id, name, Icon }) => (id !== 'lab-ask' || hasAsk) && (
          <a key={id} href={`#${id}`}><Icon size={18} aria-hidden="true" />{name}</a>
        ))}
      </nav>
    </header>
  )
}

function latestLog(d: LabDirection): LabLogEntry | undefined {
  let latest: LabLogEntry | undefined
  for (const entry of d.logs) {
    if (!latest || entry.date > latest.date) latest = entry
  }
  return latest
}

type Experiment = { direction: LabDirection; log: LabLogEntry | undefined }

function RunningExperiment({ direction: d, log, intro }: Experiment & { intro: boolean }) {
  return (
    <li>
      <Link to={`/ai/${d.slug}`} className="alh-now">
        <span className="alh-now__head">
          <b>{d.title}</b>
          {intro ? <LabStars fit={d.fit} /> : log && <time dateTime={log.date}>{log.date}</time>}
          {d.hoursPerWeek !== undefined && <small>每周 {d.hoursPerWeek} 小时</small>}
          <ChevronRight size={16} aria-hidden="true" />
        </span>
        <span className="alh-now__log">{intro ? d.reason : log?.did ?? '还没有日志'}</span>
      </Link>
    </li>
  )
}

function LabOverview({ running }: { running: Experiment[] }) {
  const [intro, setIntro] = useState(false)
  return (
    <div className="alh-panel alh-overview">
      <section id="lab-now" aria-labelledby="lab-now-title">
        <div className="alh-now-head">
          <h2 id="lab-now-title"><FlaskConical aria-hidden="true" />正在做</h2>
          {running.length > 0 && (
            <div className="alh-switch" role="group" aria-label="实验信息">
              <button type="button" aria-pressed={!intro} onClick={() => setIntro(false)}>日志</button>
              <button type="button" aria-pressed={intro} onClick={() => setIntro(true)}>简介</button>
            </div>
          )}
        </div>
        {running.length ? (
          <ul className="alh-timeline">
            {running.map(item => <RunningExperiment key={item.direction.slug} {...item} intro={intro} />)}
          </ul>
        ) : <p>暂时没有正在进行的实验。<a href="#lab-directions">查看候选方向</a></p>}
      </section>
      <section id="lab-works" aria-labelledby="lab-works-title">
        <h2 id="lab-works-title"><LayoutGrid aria-hidden="true" />作品集</h2>
        <ul className="alh-works">
          {LAB_SHOWCASE.map(s => {
            const Icon = WORK_ICONS[s.path] ?? Blocks
            return (
              <li key={s.path}>
                <Link to={s.path}>
                  <span className="alh-works__icon"><Icon size={20} aria-hidden="true" /></span>
                  <span className="alh-works__text"><b>{s.title}</b><small>{s.desc}</small></span>
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

function LabTools() {
  return (
    <div className="alh-panel">
      <section id="lab-skills" className="alh-downloads" aria-labelledby="lab-skills-title">
        <h2 id="lab-skills-title"><Download aria-hidden="true" />工具下载</h2>
        <div className="alh-tools">
          <article className="alh-tool">
            <span className="alh-tool__tag">开发协作 Skill</span>
            <h3>Orca 开发团队 dev-team</h3>
            <p className="alh-tool__scope">Android · Web 前端 · 后端 · 全栈协作</p>
            <p>在 Orca 中用一个管理入口，协调 Codex、Claude、Kimi 等执行器，按平台拆解任务、派工、审查与验收。</p>
            <Fold summary="安装与细节">
              <p>完整 ZIP 含技能与 README，涵盖安装、自检、项目配置和日常使用。建议先从只读代码评审开始。</p>
              <p>可安装到其他项目，保留进度用于交接与替补。</p>
            </Fold>
            <div className="alh-tool__acts">
              <a className="ss-btn ss-btn--primary ss-btn--sm" href={`${import.meta.env.BASE_URL}ai-skills/dev-team.zip`} download="dev-team.zip" aria-label="下载 dev-team ZIP（Orca 开发团队）">
                <Download size={16} aria-hidden="true" /> 下载 dev-team ZIP
              </a>
              <Link to="/ai/dev-team">使用说明 README</Link>
              <Link to="/ai/ai-skills">全部 Skills</Link>
            </div>
          </article>

          <article className="alh-tool">
            <span className="alh-tool__tag">Chrome 扩展</span>
            <h3>Suno 音乐下载器</h3>
            <p className="alh-tool__scope">suno.com · 当前歌曲导出台 · M4A / MP3</p>
            <p>Suno 现在播的是加密流，普通抓包只能拿到密文。这个扩展挂在播放器已解密的分片上，攒满后导出。</p>
            <Fold summary="安装与细节">
              <p>解压后在 <code>chrome://extensions</code> 用「加载已解压的扩展程序」安装。</p>
            </Fold>
            <div className="alh-tool__acts">
              <a className="ss-btn ss-btn--primary ss-btn--sm" href={`${import.meta.env.BASE_URL}downloads/suno-music-downloader.zip`} download="suno-music-downloader.zip" aria-label="下载扩展 ZIP（Suno 音乐下载器）">
                <Download size={16} aria-hidden="true" /> 下载扩展 ZIP
              </a>
              <Link to="/ai/free-tools">免费工具方向</Link>
            </div>
          </article>
        </div>
      </section>

      <section id="lab-learning" className="alh-learning" aria-labelledby="lab-learning-title">
        <h3 id="lab-learning-title" className="visually-hidden">学习计划</h3>
        <Link to="/ai/fullstack-roadmap" className="alh-learning__link">
          <span className="alh-learning__icon" aria-hidden="true"><GraduationCap size={20} /></span>
          <span className="alh-learning__text">
            <b>AI 全栈 8 周学习路线</b>
            <small>用 56 天做一个 AI 应用，按天记录进度，也可下载完整计划。</small>
          </span>
          <span className="alh-learning__go">进入学习计划 <ArrowRight size={14} aria-hidden="true" /></span>
        </Link>
      </section>
    </div>
  )
}

export default function AiStudio(): JSX.Element {
  const avoided = avoidedDirections()
  const recommended = recommendedDirections()
  const running = recommended.filter(d => d.status === '进行中')
    .map(direction => ({ direction, log: latestLog(direction) }))
    .sort((a, b) => (b.log?.date ?? '').localeCompare(a.log?.date ?? ''))
  const candidates = recommended.filter(d => d.status !== '进行中')
  const hasAsk = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY)
  return (
    <Page className="lab-page alh-page">
      <LabHeader running={running.length} hasAsk={hasAsk} />
      <LabOverview running={running} />
      <LabTools />

      <PlainFold id="lab-directions" title={<><Compass aria-hidden="true" />候选方向</>} className="alh-fold"
        plain={`${candidates.length} 个方向，按我的技能和时间排序。`}>
        <ul className="alh-rows">
          {candidates.map(d => <LabDirectionTile key={d.slug} direction={d} />)}
        </ul>
        <Fold summary={`不推荐（${avoided.length}）`}>
          <ul className="alh-rows alh-rows--muted">
            {avoided.map(d => <LabDirectionTile key={d.slug} direction={d} />)}
          </ul>
        </Fold>
      </PlainFold>

      <PlainFold id="lab-principle" title={<><BookOpen aria-hidden="true" />商业原理与实验规则</>} className="alh-fold" plain="一次只开一个新实验，到期看数据，决定继续还是停。">
        <div className="alh-method">
          <div className="alh-method__main">
            <blockquote className="alh-quote">{LAB_PRINCIPLE.statement}</blockquote>
            <p className="alh-north"><strong>只盯一个数</strong><span>{LAB_PRINCIPLE.northStar}</span></p>
            <p className="alh-caveat">{LAB_PRINCIPLE.caveat}</p>
          </div>

          <section id="lab-rules" className="alh-rules" aria-labelledby="lab-rules-title">
            <h3 id="lab-rules-title"><ListChecks size={18} aria-hidden="true" />实验规则</h3>
            <p>开始前定好每周投入、预算上限和截止日期。每一步都记录过程和结果。</p>
            <ol className="alh-gates" aria-label="逐关验证">
              {LAB_PRINCIPLE.gates.map(g => <li key={g.stage}><b>{g.stage}</b><span>{g.pass}</span></li>)}
            </ol>
          </section>
        </div>
        <Fold summary="商业原理全文">
          <div className="ai-principle__grid">
            <div className="ai-principle__part">
              <h3>我的本钱</h3>
              <dl className="ai-limits">
                {LAB_PRINCIPLE.assets.map(a => <React.Fragment key={a.label}><dt>{a.label}</dt><dd>{a.detail}</dd></React.Fragment>)}
              </dl>
            </div>

            <div className="ai-principle__part">
              <h3>价值怎样变成收入</h3>
              <ol className="ai-loop">
                {LAB_PRINCIPLE.loop.map(l => <li key={l.step}><strong>{l.step}</strong><span>{l.text}</span></li>)}
              </ol>
            </div>

            <div className="ai-principle__part ai-principle__layers">
              <h3>三层结构</h3>
              <div className="ai-principle__layer-grid">
                {LAB_PRINCIPLE.layers.map(layer => (
                  <div key={layer.name} className="ai-principle__layer-item">
                    <span className="ai-principle__layer-name">{layer.name}</span>
                    <span className="ai-principle__layer-job">{layer.job}</span>
                    <ul className="ai-principle__layer-links">
                      {layer.directions.map(slug => {
                        const d = findDirection(slug)
                        return d ? <li key={slug}><Link to={`/ai/${slug}`}>{d.title}</Link></li> : null
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            <div className="ai-principle__part">
              <h3>六条规矩</h3>
              <dl className="ai-limits">
                {LAB_PRINCIPLE.rules.map(r => <React.Fragment key={r.title}><dt>{r.title}</dt><dd>{r.text}</dd></React.Fragment>)}
              </dl>
            </div>

          </div>
        </Fold>
      </PlainFold>

      {hasAsk && (
        <PlainFold id="lab-ask" title={<><MessagesSquare aria-hidden="true" />试问 AI</>} className="alh-fold ai-ask" plain="可以问投研方法和 AI 工具。">
          <AskLab />
        </PlainFold>
      )}
    </Page>
  )
}
