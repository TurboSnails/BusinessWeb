import React from 'react'
import { ArrowRight, Map, Footprints, Sunrise, Video, NotebookPen, BriefcaseBusiness } from 'lucide-react'
import { Link } from 'react-router-dom'
import '../styles/hub-pages.css'
import '../styles/lab-paths.css'
import { Fold, InkHero, Note, Page } from '../components/ui'
import { COURSE_STAGES, DESK_NOTES, OPC_TOTAL_WEEKS, OPC_WEEKS_DONE, THIS_WEEK, THREE_ROLES, currentStage } from '../data/onePersonCompany'

/** 整条路：只有「现在」一站在进行，工作和一人公司是同一阶段里的两条并行线 */
const ROUTE: readonly { name: string; note: string; now?: boolean }[] = [
  { name: '现在', note: `全职工作攒本金，同时每周 8–10 小时试做一人公司（第 ${OPC_WEEKS_DONE + 1} / ${OPC_TOTAL_WEEKS} 周）`, now: true },
  { name: '本金到 400 万', note: '这是我个人的目标，计划中' },
  { name: '离开全职工作', note: '计划中 · 前三个月只休息' },
  { name: '自由生活第一年', note: '计划中 · 让有生命力的事自然长大' },
]

/** 日常：具体而简短，都是正在做的 */
const DAILY: readonly { name: string; text: string }[] = [
  { name: '运动', text: '规律运动，重视作息与睡眠。' },
  { name: '冥想', text: '每日正念冥想与呼吸觉察。' },
  { name: '前端全栈', text: '打磨 Web 前端与全栈，是一人公司里自动化服务和垂直软件的底子。' },
  { name: '读书与写作', text: '读经典，公开写作与投资复盘；写下的研究也是一人公司的母稿。' },
]

/** 长期方向：还没发生的计划 */
const FUTURE: readonly { title: string; desc: string }[] = [
  { title: '离开全职工作', desc: '到达 400 万后，从“最大化工资”换成“时间自主”。前三个月只休息，不要求赚钱；一人公司照自己的节奏走，不靠它交房租。' },
  { title: '自由生活第一年', desc: '记录花了多少钱、投资怎么样、每天做什么、有没有后悔。' },
]

function CompanyCard(): JSX.Element {
  const stage = currentStage()
  return (
    <section className="life-section life-company" aria-labelledby="life-company-title">
      <div className="life-section__head">
        <h2 id="life-company-title"><BriefcaseBusiness aria-hidden="true" />一人公司</h2>
        <p className="life-section__desc">如果有一天不用上班，我想把时间花在哪里？我给自己 24 周，试着把一个想法做成有人愿意用的产品。</p>
      </div>
      <div className="life-company__progress">
        <p><strong>第 {OPC_WEEKS_DONE + 1} / {OPC_TOTAL_WEEKS} 周</strong> · 第 {stage.no} 阶段「{stage.title}」</p>
        <progress className="lab-bar" aria-label="课程进度" value={OPC_WEEKS_DONE} max={OPC_TOTAL_WEEKS} />
        <p className="lab-bar__cap">已上完 {OPC_WEEKS_DONE} 周</p>
      </div>
      <p className="life-company__week">这周在学「{THIS_WEEK.title}」。{THIS_WEEK.doing}</p>
      <Note className="life-company__note" label="贴在桌前的话"><p>{DESK_NOTES[0]}</p></Note>
      <Fold summary="24 周课程概览：三个角色与六个阶段">
        <ol className="life-company__roles" aria-label="只学三样东西">
          {THREE_ROLES.map(r => (
            <li key={r.name}><strong>当{r.name}</strong><span>{r.line}</span></li>
          ))}
        </ol>
        <ol className="life-company__stages" aria-label="六个阶段">
          {COURSE_STAGES.map(s => (
            <li key={s.no} className={s.no < stage.no ? 'is-done' : s.no === stage.no ? 'is-current' : undefined}>
              <span>{s.no}</span>{s.title}{s.no === stage.no && <em className="lab-here"> · 本阶段</em>}
            </li>
          ))}
        </ol>
      </Fold>
      <p className="life-actions"><Link className="tool-btn tool-btn--primary" to="/life/one-person-company">翻开我的一人公司笔记 →</Link></p>
    </section>
  )
}

export default function LifeLab(): JSX.Element {
  return (
    <Page className="hub-page life-hub">
      <InkHero
        variant="sub" artwork="life"
        title="自由之路"
        line="从攒下第一笔本金，到能自由安排每一天。"
        hand="这里记录我一边工作，一边尝试经营一人公司的过程。"
        acts={<>
          <a className="ss-btn ss-btn--primary" href="#life-company-title">一人公司 <ArrowRight size={16} aria-hidden="true" /></a>
          <a className="ss-btn ss-btn--ghost" href="#life-planning-title">人生规划</a>
        </>}
      />
      <ol className="life-route" aria-label="整条路">
        {ROUTE.map(r => (
          <li key={r.name} className={r.now ? 'is-now' : 'is-plan'} aria-current={r.now ? 'step' : undefined}>
            <strong>{r.name}</strong>
            <span>{r.note}</span>
          </li>
        ))}
      </ol>

      <CompanyCard />

      <div className="lab-paths">
        <section className="lab-path" aria-labelledby="life-dual-track-title">
          <h2 id="life-dual-track-title"><Map aria-hidden="true" />双线职业计划</h2>
          <p>回国后，我计划找一份远程 AI 内容工程工作，同时用业余时间做财经内容、原创音乐 MV 和 AI 漫剧。</p>
          <p className="life-actions"><Link className="tool-btn tool-btn--primary" to="/life/dual-track">看 12 个月路线 →</Link></p>
        </section>

        <section className="lab-path" aria-labelledby="life-planning-title">
          <h2 id="life-planning-title"><NotebookPen aria-hidden="true" />人生规划</h2>
          <p>从想要的一天出发，用真实经历梳理四象限，再确定 90 天的行动。</p>
          <p className="life-actions">
            <Link className="tool-btn" to="/life/human-3">开始 Human 3.0 访谈</Link>
            <Link className="tool-btn" to="/life/my-analysis">阅读我的人生解析（需密码）</Link>
          </p>
        </section>

        <section className="lab-path" aria-labelledby="life-tools-title">
          <h2 id="life-tools-title"><Video aria-hidden="true" />工具蓝图</h2>
          <p>AI 视频工作室：从一篇文档自动做出完整视频，本地优先、商业模型补充。现在只是工程蓝图，还没装机实测。</p>
          <p className="life-actions"><Link className="tool-btn" to="/life/ai-video-studio">打开 AI 视频工作室蓝图</Link></p>
        </section>
      </div>

      <div className="lab-split">
        <section className="lab-block" aria-labelledby="sec-on-the-road">
          <h2 id="sec-on-the-road"><Footprints aria-hidden="true" />日常在做</h2>
          <dl className="lab-daily">
            {DAILY.map(d => <React.Fragment key={d.name}><dt>{d.name}</dt><dd>{d.text}</dd></React.Fragment>)}
          </dl>
        </section>

        <section className="lab-block" aria-labelledby="sec-distant-horizon">
          <h2 id="sec-distant-horizon"><Sunrise aria-hidden="true" />长期方向 <span className="tag">计划，尚未发生</span></h2>
          <ul className="lab-future">
            {FUTURE.map(f => <li key={f.title}><h3>{f.title}</h3><p>{f.desc}</p></li>)}
          </ul>
        </section>
      </div>
    </Page>
  )
}
