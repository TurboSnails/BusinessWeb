import React, { useMemo, useState } from 'react'
import { ArrowRight, Map, Footprints, Sunrise, Video, NotebookPen, BriefcaseBusiness, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import '../styles/hub-pages.css'
import '../styles/lab-paths.css'
import '../styles/opportunities.css'
import { Fold, InkHero, Note, Page } from '../components/ui'
import { buildRisk } from '../features/invest-desk/riskModel'
import { selectPlanStatus } from '../features/investment-plan/selectors'
import { usePlan } from '../features/investment-plan/usePlan'
import { freedomProgress } from '../features/life/freedomProgress'
import { WeeklyReview } from '../features/life/WeeklyReview'
import { localDay } from '../utils/date'
import { COURSE_STAGES, DESK_NOTES, OPC_TOTAL_WEEKS, OPC_WEEKS_DONE, THREE_ROLES, courseStatus, currentStage } from '../data/onePersonCompany'
import { OPPORTUNITIES, stoppedWord, totalLeads } from '../data/opportunities'

/** 整条路：只有「现在」一站在进行，工作和一人公司是同一阶段里的两条并行线 */
const ROUTE: readonly { name: string; note: string; now?: boolean; goal?: boolean }[] = [
  { name: '现在', note: `全职工作攒本金，同时每周 8–10 小时试做一人公司（已上完 ${OPC_WEEKS_DONE} / ${OPC_TOTAL_WEEKS} 课）`, now: true },
  { name: '本金到 400 万', note: '这是我个人的目标，计划中', goal: true },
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
  const course = courseStatus(localDay())
  return (
    <section className="life-section life-company" aria-labelledby="life-company-title">
      <div className="life-section__head">
        <h2 id="life-company-title"><BriefcaseBusiness aria-hidden="true" />一人公司</h2>
        <p className="life-section__desc">如果有一天不用上班，我想把时间花在哪里？我给自己 24 周，试着把一个想法做成有人愿意用的产品。</p>
      </div>
      <div className="life-company__progress">
        <p><strong>已上完 {course.done} / {course.total} 课</strong>{!course.finished && <> · 第 {stage.no} 阶段「{stage.title}」</>}</p>
        <progress className="lab-bar" aria-label="课程进度" value={course.done} max={course.total} />
        <p className="lab-bar__cap">进度记录于 {course.asOf}{course.stale && '，之后还没更新'}</p>
      </div>
      <p className="life-company__week">{course.next ? <>下一课「{course.next.title}」。{course.nextDoing ?? course.next.task}</> : '24 课已全部上完。'}</p>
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

/** 找生意：只放结论和每条什么时候停，细节在新页 */
function OpportunityCard(): JSX.Element {
  const { active, counts, next, talks } = OPPORTUNITIES
  const stopped = stoppedWord()
  return (
    <section className="life-section" aria-labelledby="life-opportunity-title">
      <div className="life-section__head">
        <h2 id="life-opportunity-title"><Search aria-hidden="true" />找生意</h2>
        <p className="life-section__desc">查了 {totalLeads()} 条路，放下 {counts.dropped} 条，{stopped && `细查后停下 ${stopped}，`}{talks === 0 ? '还没和一个客户聊过' : `和真人聊过 ${talks} 次`}。</p>
      </div>
      <p className="opp-home__next"><strong>建议先做：</strong>{next.title}。{next.how}</p>
      <ul className="opp-home" aria-label="现在在看的">
        {active.map(a => <li key={a.id}><strong>{a.name}</strong><span>什么时候停：{a.stop}</span></li>)}
      </ul>
      <p className="life-actions"><Link className="tool-btn tool-btn--primary" to="/life/opportunities">看全部：每条是谁要、卖多少、最大的疑问 →</Link></p>
    </section>
  )
}

/** 本金靠投资计划按期核对：只给检查日，不给金额；没有本机计划就指去建立 */
function PlanCheck(): JSX.Element {
  const { snapshot } = usePlan()
  const doc = snapshot.document
  const line = !doc
    ? '还没有本机投资计划'
    : (() => {
      const status = selectPlanStatus(doc, localDay())
      if (!doc.review) return '投资计划还没设检查日'
      return status.review.due ? `投资计划检查日 ${status.review.due} 已到` : `下次投资计划检查日 ${status.review.next}`
    })()
  return <Link className="life-route__plan" to="/invest/my-plan?view=local">{line} →</Link>
}

/**
 * 本金目标的本机进度：只读浏览器里的收益账本，只给百分比，金额留在账本页。
 * 目标公开写着 400 万，百分比也能反推出资产，所以默认收起，本人点开才算；不记住展开状态。
 */
function GoalProgress(): JSX.Element {
  const [open, setOpen] = useState(false)
  const progress = useMemo(() => (open ? freedomProgress(buildRisk(localDay())) : null), [open])
  return (
    <span className="life-route__goal">
      {progress ? <>
        {progress.status === 'ok' && <progress className="lab-bar" aria-label="本金目标进度" value={Math.min(progress.ratio, 1)} max={1} />}
        <span aria-live="polite">{progress.text}</span>
        {progress.status === 'ok' && <span className="life-route__scope">只算收益账本里的证券和现金，账外存款、应急金和负债不在内。</span>}
        <button type="button" className="life-route__toggle" onClick={() => setOpen(false)}>收起</button>
      </> : <button type="button" className="life-route__toggle" onClick={() => setOpen(true)}>查看本机进度</button>}
      <span className="life-route__links">
        <Link to="/invest/returns">收益账本</Link> · <Link to="/money-freedom">算算我的自由数字</Link>
      </span>
      <PlanCheck />
    </span>
  )
}

export default function LifeLab(): JSX.Element {
  return (
    <Page className="hub-page life-hub">
      <InkHero
        variant="sub" artwork="life"
        title="自由之路"
        line="从攒下第一笔本金，到能自由安排每一天。"
        hand="这里记录我一边工作，一边找一门小生意、试做一人公司的过程。"
        acts={<>
          <Link className="ss-btn ss-btn--primary" to="/life/opportunities">找生意 <ArrowRight size={16} aria-hidden="true" /></Link>
          <a className="ss-btn ss-btn--ghost" href="#life-company-title">一人公司</a>
          <a className="ss-btn ss-btn--ghost" href="#life-planning-title">人生规划</a>
        </>}
      />
      <ol className="life-route" aria-label="整条路">
        {ROUTE.map(r => (
          <li key={r.name} className={r.now ? 'is-now' : 'is-plan'} aria-current={r.now ? 'step' : undefined}>
            <strong>{r.name}</strong>
            <span>{r.note}</span>
            {r.goal && <GoalProgress />}
          </li>
        ))}
      </ol>

      <OpportunityCard />

      <CompanyCard />

      <WeeklyReview today={localDay()} />

      <div className="lab-paths">
        <section className="lab-path" aria-labelledby="life-dual-track-title">
          <h2 id="life-dual-track-title"><Map aria-hidden="true" />双线职业计划</h2>
          <p>回国后，我计划找一份远程 AI 内容工程工作，同时用业余时间做财经内容、原创音乐 MV 和 AI 漫剧。</p>
          <p className="life-path__note">还没开始。它和一人公司用的是同一份业余时间：准备期按每周 15–20 小时写，现在一人公司是 8–10 小时，两份计划不能同时照做，启动前要先定谁先。</p>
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
          <p>AI 视频工作室：从一篇文档自动做出完整视频，本地优先、商业模型补充。短剧线用 LibTV 桌面端出镜头。现在都只是蓝图和策划，还没装机实测。</p>
          <p className="life-actions">
            <Link className="tool-btn" to="/life/ai-video-studio">打开 AI 视频工作室蓝图</Link>
            <Link className="tool-btn" to="/life/ai-short-drama">AI 短剧工作台（LibTV）</Link>
          </p>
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
