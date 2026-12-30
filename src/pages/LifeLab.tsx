import { useMemo, useState } from 'react'
import {
  ArrowRight, ArrowUpRight, BriefcaseBusiness, Calculator, ClipboardPen,
  Eye, EyeOff, Footprints, Map, NotebookPen, Route, Search, Sunrise, Video, Wallet,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Fold, Page } from '../components/ui'
import { buildRisk } from '../features/invest-desk/riskModel'
import { selectPlanStatus } from '../features/investment-plan/selectors'
import { usePlan } from '../features/investment-plan/usePlan'
import { freedomProgress } from '../features/life/freedomProgress'
import { WeeklyReview } from '../features/life/WeeklyReview'
import { LakeHeader } from '../features/sky/LakeHeader'
import { useLocalDay } from '../features/invest-home/useLocalDay'
import { localDay } from '../utils/date'
import { COURSE_STAGES, DESK_NOTES, THREE_ROLES, courseStatus, currentStage } from '../data/onePersonCompany'
import { OPPORTUNITIES, stoppedWord, totalLeads } from '../data/opportunities'
import '../styles/life-home.css'

const SECTIONS = [
  { id: 'life-company-title', name: '一人公司', Icon: BriefcaseBusiness },
  { id: 'life-route-title', name: '路线图', Icon: Route },
  { id: 'life-dual-track-title', name: '双线职业', Icon: Map },
  { id: 'life-planning-title', name: '人生规划', Icon: NotebookPen },
  { id: 'life-tools-title', name: '工具蓝图', Icon: Video },
]

/** 只有「现在」在进行，工作和一人公司是同一阶段里的两条并行线。 */
const ROUTE = [
  { name: '现在', note: <>全职工作攒本金，每周花 <span className="life-hours">8–10 小时</span>试做一人公司。</>, now: true },
  { name: '本金到 400 万', note: '这是我个人的目标，计划中。' },
  { name: '离开全职工作', note: '计划中，前三个月只休息。' },
  { name: '自由生活第一年', note: '计划中，让有生命力的事自然长大。' },
]

const DAILY = [
  { name: '运动', text: '规律运动，重视作息与睡眠。' },
  { name: '冥想', text: '每日正念冥想与呼吸觉察。' },
  { name: '前端全栈', text: '打磨前端与全栈技能，为一人公司的自动化服务和垂直软件打基础。' },
  { name: '读书与写作', text: '读经典，公开写作和投资复盘。写下的研究也是一人公司的母稿。' },
]

function OpportunityCard(): JSX.Element {
  const { active, asOf, counts, next, talks } = OPPORTUNITIES
  const stopped = stoppedWord()
  return (
    <section aria-labelledby="life-opportunity-title">
      <div className="life-head">
        <h2 id="life-opportunity-title"><Search aria-hidden="true" />找生意</h2>
        <Link className="life-link" to="/life/opportunities" aria-label="看全部生意">看全部 <ArrowUpRight aria-hidden="true" /></Link>
      </div>
      <p className="life-stat">查了 {totalLeads()} 条路</p>
      <p className="life-meta">截至 {asOf}：放下 {counts.dropped} 条，{stopped && `细查后停下 ${stopped}，`}{talks === 0 ? '还没和客户聊过' : `和真人聊过 ${talks} 次`}。</p>
      <div className="life-next">
        <h3>下一步</h3>
        <p>{next.title}。{next.how}</p>
      </div>
      {active.length > 0 && (
        <Fold summary={`${active.length} 个备选方向，什么时候停手`}>
          <ul className="opp-home" aria-label="现在在看的">
            {active.map(a => <li key={a.id}><strong>{a.name}</strong><span>什么时候停：{a.stop}</span></li>)}
          </ul>
        </Fold>
      )}
    </section>
  )
}

function CompanyCard({ today }: { today: string }): JSX.Element {
  const stage = currentStage()
  const course = courseStatus(today)
  return (
    <section aria-labelledby="life-company-title">
      <div className="life-head">
        <h2 id="life-company-title"><BriefcaseBusiness aria-hidden="true" />一人公司</h2>
        <Link className="life-link" to="/life/one-person-company">一人公司笔记 <ArrowUpRight aria-hidden="true" /></Link>
      </div>
      <div className="life-course">
        <p className="life-stat">已上完 {course.done} / {course.total} 课</p>
        <progress className="life-meter" aria-label="课程进度" value={course.done} max={course.total} />
      </div>
      <p className="life-meta">进度记录于 {course.asOf}{course.stale && '，之后还没更新'}。</p>
      <div className="life-next">
        {course.next ? <>
          <h3>下一课「{course.next.title}」</h3>
          <p>{course.nextDoing ?? course.next.task}</p>
        </> : <><h3>全部课程已学完</h3><p>{DESK_NOTES[0]}</p></>}
      </div>
      <Fold summary={course.finished ? '24 周课程概览 · 三个角色与六个阶段' : `24 周课程 · 第 ${stage.no} 阶段「${stage.title}」`}>
        <p>我给自己 24 周，试着把一个想法做成有人愿意用的产品。</p>
        <ol className="life-roles" aria-label="只学三样东西">
          {THREE_ROLES.map(r => <li key={r.name}><strong>当{r.name}</strong><span>{r.line}</span></li>)}
        </ol>
        <ol className="life-stages" aria-label="六个阶段">
          {COURSE_STAGES.map(s => {
            const current = !course.finished && s.no === stage.no
            return (
              <li key={s.no} className={current ? 'is-current' : undefined}>
                <span>{s.no}</span>{s.title}{current && ' · 本阶段'}
              </li>
            )
          })}
        </ol>
        {!course.finished && <blockquote>{DESK_NOTES[0]}</blockquote>}
      </Fold>
    </section>
  )
}

/** 只给检查日，不给金额。没有本机计划就指去建立。 */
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
  return <Link className="life-link life-plan" to="/invest/my-plan?view=local">{line} <ArrowRight aria-hidden="true" /></Link>
}

/** 百分比也可反推出资产，只在本人点开后读本机账本，不记住展开状态。 */
function GoalProgress(): JSX.Element {
  const [open, setOpen] = useState(false)
  const progress = useMemo(() => (open ? freedomProgress(buildRisk(localDay())) : null), [open])
  return (
    <>
      <div className="life-finance">
        <button type="button" className="life-link" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="life-progress">
          {open ? <><EyeOff aria-hidden="true" />收起</> : <><Eye aria-hidden="true" />查看本机进度</>}
        </button>
        <Link className="life-link" to="/invest/returns"><Wallet aria-hidden="true" />收益账本</Link>
        <Link className="life-link" to="/money-freedom"><Calculator aria-hidden="true" />算算我的自由数字</Link>
        <PlanCheck />
      </div>
      <div id="life-progress" hidden={!progress}>
        <span aria-live="polite">{progress?.text}</span>
        {progress?.status === 'ok' && <>
          <progress className="life-meter" aria-label="本金目标进度" value={Math.min(progress.ratio, 1)} max={1} />
          <p className="life-meta">只算收益账本里的证券和现金，账外存款、应急金和负债不在内。</p>
        </>}
      </div>
    </>
  )
}

function Roadmap(): JSX.Element {
  return (
    <section className="life-panel life-roadmap" aria-labelledby="life-route-title">
      <h2 id="life-route-title"><Route aria-hidden="true" />我的路线图</h2>
      <ol className="life-route" aria-label="整条路">
        {ROUTE.map(r => (
          <li key={r.name} aria-current={r.now ? 'step' : undefined}>
            <strong>{r.name}</strong>
            <span>{r.note}</span>
          </li>
        ))}
      </ol>
      <GoalProgress />
    </section>
  )
}

function LifePaths(): JSX.Element {
  return (
    <div className="life-panel life-columns life-paths">
      <section aria-labelledby="life-dual-track-title">
        <h2 id="life-dual-track-title"><Map aria-hidden="true" />双线职业计划</h2>
        <p>回国后找远程工作，建议主攻 AI Agent 应用开发。先看 20 份招聘，8 份以上对得上，再投 10 份简历。AI 视频暂作兴趣。</p>
        <p>还没开始，换不换主线也还没定。三个作品找工作、找生意都用得上，和一人公司合用每周 <span className="life-hours">8–10 小时</span>。</p>
        <Link className="life-link" to="/life/dual-track">看查到什么、先做什么 <ArrowRight aria-hidden="true" /></Link>
      </section>
      <section aria-labelledby="life-planning-title">
        <h2 id="life-planning-title"><NotebookPen aria-hidden="true" />人生规划</h2>
        <p>四个大决定先小试，再拍板。比如攒到 400 万就辞职：先记满 3 个月日常开销，重算够不够，再看辞职的其他条件。</p>
        <p>是不是真想要，先看最近 30 天有没有为它花过时间。再做一次访谈，找出未来 90 天只改哪一件。</p>
        <Link className="life-link" to="/life/human-3">看怎么小试，再做访谈 <ArrowRight aria-hidden="true" /></Link>
        <Link className="life-link" to="/life/my-analysis">阅读我的人生解析（需密码）<ArrowRight aria-hidden="true" /></Link>
      </section>
      <section aria-labelledby="life-tools-title">
        <h2 id="life-tools-title"><Video aria-hidden="true" />工具蓝图</h2>
        <p>两份视频蓝图，查完都建议先别装。文章变视频，剪映已经在做，先用现成工具做 3 条，看有没有人问。</p>
        <p>AI 短剧建议暂时当兴趣：抖音上半年新上的，播放超过 5000 万的只有 1.3%，实际多少赚钱没查到。两份都还没装机实测，做不做还没定。</p>
        <Link className="life-link" to="/life/ai-video-studio">AI 视频工作室蓝图 <ArrowRight aria-hidden="true" /></Link>
        <Link className="life-link" to="/life/ai-short-drama">AI 短剧工作台（LibTV）<ArrowRight aria-hidden="true" /></Link>
      </section>
    </div>
  )
}

function LifeNotes(): JSX.Element {
  return (
    <div className="life-panel life-columns life-notes">
      <section aria-labelledby="sec-on-the-road">
        <h2 id="sec-on-the-road"><Footprints aria-hidden="true" />日常在做</h2>
        <dl>
          {DAILY.map(d => <div key={d.name}><dt>{d.name}</dt><dd>{d.text}</dd></div>)}
        </dl>
      </section>
      <section aria-labelledby="sec-distant-horizon">
        <div className="life-head">
          <h2 id="sec-distant-horizon"><Sunrise aria-hidden="true" />长期方向</h2>
          <span className="life-meta">计划，尚未发生</span>
        </div>
        <h3>离开全职工作</h3>
        <p>本金到 400 万后，优先考虑时间自主。前三个月只休息，一人公司照自己的节奏走，不靠它交房租。</p>
        <h3>自由生活第一年</h3>
        <p>记录花了多少钱、投资怎么样、每天做什么、有没有后悔。</p>
      </section>
    </div>
  )
}

export default function LifeLab(): JSX.Element {
  const today = useLocalDay()
  return (
    <Page className="life-hub">
      <LakeHeader title="自由之路" subtitle="从攒下第一笔本金，到能自由安排每一天。" landmark="cabin" sections={SECTIONS}>
        <Link className="ss-btn ss-btn--primary" to="/life/opportunities">找生意 <ArrowRight size={16} aria-hidden="true" /></Link>
        <a className="lake-secondary" href="#weekly-review-title"><ClipboardPen size={18} aria-hidden="true" />写本周复盘</a>
      </LakeHeader>
      <div className="life-panel life-columns life-overview">
        <OpportunityCard />
        <CompanyCard today={today} />
      </div>
      <Roadmap />
      <LifePaths />
      <WeeklyReview today={today} />
      <LifeNotes />
    </Page>
  )
}
