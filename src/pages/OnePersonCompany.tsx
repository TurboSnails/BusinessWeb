import React from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import { AnchorNav, Note, Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'
import { localDay } from '../utils/date'
import {
  ADVANTAGES, BUSINESS_LINES, CAPABILITY_GAP, COURSE_STAGES, DAILY_HOURS, DEMAND_TRIAL, DEMAND_TRIAL_BUDGET,
  DEMAND_TRIAL_GUESSES, DEMAND_TRIAL_SOURCES, DEMAND_TRIAL_STEPS, DESK_NOTES, EVIDENCE_TAGS, FOUR_WEEK_PLAN,
  HALF_YEAR_TARGETS, MINDSET_SHIFT, OPPORTUNITY_FLOW, OPPORTUNITY_NOTE,
  OPPORTUNITY_SCORE, PIPELINE_STEPS, PRINCIPLES, PROJECT_LAYERS, QUALITY_GATES, QUANT_CHECKLIST, RISKS,
  STRATEGY_CREED, STRATEGY_V1, STRATEGY_VERSION, THREE_ROLES, TIME_SHARES, WEEKLY_REVIEW, YEAR_GOALS,
  YEAR_GOALS_NOTE, courseStatus, currentStage, weekState,
} from '../data/onePersonCompany'

const SECTIONS = [
  { id: 'opc-why', label: '为什么' },
  { id: 'opc-what', label: '六个方向' },
  { id: 'opc-radar', label: '商机雷达' },
  { id: 'opc-course', label: '24 周' },
  { id: 'opc-pipeline', label: '第一条生产线' },
  { id: 'opc-trial', label: '需求实验' },
  { id: 'opc-days', label: '经营节奏' },
] as const

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七']

function Chapter({ id, no, title, plain, lead, children }: { id: string; no: number; title: string; plain: string; lead?: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <PlainFold id={id} title={`${CN_NUM[no - 1]}、${title}`} plain={plain}>
      {lead && <div className="opc-head"><p>{lead}</p></div>}
      {children}
    </PlainFold>
  )
}

function hours(pct: number): string {
  const h = DAILY_HOURS * pct / 100
  const whole = Math.floor(h)
  const mins = Math.round((h - whole) * 60)
  if (whole === 0) return `${mins} 分钟`
  if (mins === 0) return `${whole} 小时`
  return `${whole} 小时 ${mins} 分`
}

export default function OnePersonCompany(): JSX.Element {
  const stage = currentStage()
  const course = courseStatus(localDay())
  return (
    <Page className="hub-page opc-page gp-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero">
        <h1 data-scene="journey">我的一人公司</h1>
      </header>

      <PlainCard
        testId="opc-card"
        title="不辞职，用 24 周学着开一人公司"
        action={course.next
          ? <>下一步上第 {course.next.week} 课「{course.next.title}」：{course.nextDoing ?? course.next.task}</>
          : <>24 课已全部上完。</>}
        rows={[
          { id: 'done', label: '课上到哪', word: `${course.done} / ${course.total} 课`, tone: 'mid' },
          { id: 'customer', label: '客户', word: '一个都还没有', tone: 'mid' },
          { id: 'time', label: '每周投入', word: '8–10 小时', tone: 'mid' },
        ]}
        note={<>进度记录于 {course.asOf}{course.stale && '，之后还没更新'}。</>}
      />

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <PlainFold id="opc-about" title="这页是什么" plain="写给自己的经营笔记：为什么做、打算怎么做">
        <p>建立一家低固定成本、多项目探索、由 AI 驱动的个人商业公司。上班是为了有一天不上班；真到了那一天，时间要去哪儿？我不想等攒够钱才想——不辞职，每周挤出 8–10 小时，花 24 周学三样东西，把自己会的事慢慢变成品牌、产品和一点点收入。</p>
        <Note>
          <p>截至 {course.asOf} 已上完 {course.done} 课，一个客户都还没有。战略 {STRATEGY_VERSION}（2026-12-13）写的是打算，不是成绩；走到哪、卡在哪，我会回来照实改。</p>
        </Note>
      </PlainFold>

      <Chapter id="opc-why" no={1} title="如果只能学三样东西" plain="学当导演、商人、老板这三样" lead={<>工具每个月都在换，这三样不会。</>}>
        <ol className="opc-roles">
          {THREE_ROLES.map(r => (
            <li key={r.name}>
              <span className="opc-roles__char" aria-hidden="true">{r.name.slice(0, 1)}</span>
              <h3>学会当{r.name}</h3>
              <p>{r.line}</p>
            </li>
          ))}
        </ol>
        <blockquote className="opc-motto">{STRATEGY_CREED}</blockquote>
        <div className="opc-shift">
          <p className="opc-shift__intro">做程序员久了，脑子里先冒出来的总是左边的问题。这半年要练的，是先问右边。</p>
          <ul>
            {MINDSET_SHIFT.map(m => (
              <li key={m.owner}><s>{m.engineer}</s><span aria-hidden="true">→</span><strong>{m.owner}</strong></li>
            ))}
          </ul>
        </div>

        <h3 className="opc-sub">手上有什么牌</h3>
        <dl className="opc-adv">
          {ADVANTAGES.map(a => (
            <div key={a.dim}><dt>{a.dim}</dt><dd><span>{a.base}</span><span className="opc-adv__out">→ {a.value}</span></dd></div>
          ))}
        </dl>
        <p className="opc-fine">{CAPABILITY_GAP}</p>
</Chapter>

      <Chapter id="opc-what" no={2} title="六个值得探索的方向" plain={`${BUSINESS_LINES.length} 个方向先小试，哪个有人付钱做哪个`} lead={<>匹配分是主观战略评估：能力、启动成本、变现路径和积累价值，不是盈利概率。不同时重投入，先小规模试，哪件有人付钱，时间和钱就往哪边挪。</>}>
        <div className="opc-lines">
          {BUSINESS_LINES.map((b, i) => (
            <article key={b.name} className="opc-line">
              <span className="opc-line__no" aria-hidden="true">0{i + 1}</span>
              <h3>{b.name}</h3>
              <p className="opc-line__role">{b.role} · 匹配 {b.match}</p>
              <p className="opc-line__detail">{b.detail}</p>
            </article>
          ))}
        </div>
        <p className="opc-flywheel" aria-label="设想中的循环">
          <span>好内容</span><span>对的人</span><span>真需求</span><span>交付</span><span>沉淀成产品</span><span>回到内容</span>
        </p>
        <p className="opc-fine">这个循环只是设想，还没跑通过。优先验证付费客户，避免把开发完成误认为商业成功。网站和生产能力可以共用，账号不必共用。</p>
        <Details foldId="opc-a" className="opc-fold">
          <summary>写给自己的经营原则（战略 {STRATEGY_VERSION}）</summary>
          <dl className="opc-strategy">
            {STRATEGY_V1.map(s => <div key={s.key}><dt>{s.key}</dt><dd>{s.value}</dd></div>)}
          </dl>
        </Details>
</Chapter>

      <Chapter id="opc-radar" no={3} title="建立个人商机雷达" plain="像研究股票一样，持续找赚钱机会" lead={<>把商业机会当作可持续研究的对象，而不是等待灵感。围绕需求缺口、体验提升、技术进步、成本优势、信息差与结构性变化开展研究。</>}>
        <p className="opc-flywheel" aria-label="商机流程">
          {OPPORTUNITY_FLOW.map(s => <span key={s}>{s}</span>)}
        </p>
        <p className="opc-fine">{OPPORTUNITY_NOTE}</p>

        <h3 className="opc-sub">商机评分模型</h3>
        <dl className="opc-score">
          {OPPORTUNITY_SCORE.map(c => (
            <div key={c.name}>
              <dt>{c.name}<span className="opc-score__w">{c.weight}%</span></dt>
              <dd>{c.question}</dd>
            </div>
          ))}
        </dl>
        <p className="opc-fine">权重是初始建议，应随真实经营经验调整。商业复利：把一次经营沉淀成技术基础设施、用户、品牌、数据、渠道和自动化，让下一次验证更快、成本更低。</p>

        <h3 className="opc-sub">像管理投资组合一样分层</h3>
        <ul className="opc-layers">
          {PROJECT_LAYERS.map(p => (
            <li key={p.stage}><strong>{p.stage}</strong><span>{p.count}</span><span>{p.rule}</span></li>
          ))}
        </ul>
        <p className="opc-fine">发现需求 ≈ 寻找低估资产；MVP ≈ 试探仓位；付费模式验证后再扩大投入；逻辑失效及时退出。</p>
</Chapter>

      <Chapter id="opc-course" no={4} title="24 周怎么走" plain={`已上完 ${course.done} 课，还剩 ${course.total - course.done} 课`} lead={<>每周至少交一样能拿给别人看的东西。先发出去，再看要不要改，不囤工具，也不囤资料。</>}>
        <section className="opc-journey" aria-label="24 周走到哪了">
          <p className="opc-journey__now">
            <strong>{course.next ? `下一课 · 第 ${course.next.week} 周` : '已结课'}</strong>
            <span>{course.next ? <>「{course.next.title}」：{course.nextDoing ?? course.next.task}</> : '24 课已全部上完。'}{course.stale && <>（进度记录于 {course.asOf}，之后还没更新）</>}</span>
          </p>
          <ol className="opc-dots">
            {COURSE_STAGES.map(s => (
              <li key={s.no} className={s.no === stage.no ? 'is-current' : undefined}>
                <span className="opc-dots__row" aria-hidden="true">
                  {s.weeks.map(w => <i key={w.week} className={`is-${weekState(w.week)}`} />)}
                </span>
                <span className="opc-dots__label">{s.title}</span>
              </li>
            ))}
          </ol>
          <p className="opc-journey__count">已上完 {course.done} 课，还剩 {course.total - course.done} 课</p>
        </section>
        <ol className="opc-stages">
          {COURSE_STAGES.map(s => {
            const isNow = s.no === stage.no
            const range = `第 ${s.weeks[0].week}–${s.weeks[s.weeks.length - 1].week} 周`
            return (
              <li key={s.no} className={`opc-stage${isNow ? ' is-current' : ''}`} aria-current={isNow ? 'step' : undefined}>
                <Details foldId={`stage-${s.no}`} open={isNow}>
                  <summary>
                    <span className="opc-stage__range">{range}</span>
                    <span className="opc-stage__title">{s.title}</span>
                    <span className="opc-stage__goal">{s.goal}</span>
                    {isNow && <span className="opc-stage__here">在这儿</span>}
                  </summary>
                  <ol className="opc-weeks">
                    {s.weeks.map(w => {
                      const st = weekState(w.week)
                      return (
                        <li key={w.week} className={`opc-week is-${st}`}>
                          <span className="opc-week__no">{st === 'done' ? '✓' : w.week}</span>
                          <div>
                            <strong>{w.title}</strong>
                            {st === 'current' && <span className="opc-week__state">这周</span>}
                            <p>{w.task}</p>
                          </div>
                        </li>
                      )
                    })}
                  </ol>
                </Details>
              </li>
            )
          })}
        </ol>
        <aside className="opc-desk" aria-label="贴在桌前的话">
          <h3>贴在桌前的话</h3>
          <ul>
            {DESK_NOTES.map(n => <li key={n}>{n}</li>)}
          </ul>
        </aside>
</Chapter>

      <Chapter id="opc-pipeline" no={5} title="第一条生产线：投资研究" plain={`先把投资研究做好，过 ${QUALITY_GATES.length} 道关才发`} lead={<>我最想做好的不是「AI 自动出视频」，而是一份份经得起回头看的研究。研究稿是母本，文章、图表、视频都从它长出来，说的话不能比它更满。这也是「投资数据与研究工具」这条线的母稿生产线。</>}>
        <blockquote className="opc-motto">用数据解释市场，用证据检验观点，用概率面对未来。</blockquote>
        <ol className="opc-flow">
          {PIPELINE_STEPS.map((s, i) => (
            <li key={s.name}><span className="opc-flow__no">{i + 1}</span><div><strong>{s.name}</strong><p>{s.detail}</p></div></li>
          ))}
        </ol>

        <h3 className="opc-sub">六道关，过不去就不发</h3>
        <ol className="opc-gates">
          {QUALITY_GATES.map(g => (
            <li key={g.id}><span className="opc-gates__id">{g.id}</span><strong>{g.name}</strong><p>{g.check}</p></li>
          ))}
        </ol>
        <p className="opc-fine">不合格就退回那一步重做，返工次数和预算都有上限；关键问题解决不了，这期就不发。</p>

        <h3 className="opc-sub">证据到哪一步，话就说到哪一步</h3>
        <dl className="opc-evidence">
          {EVIDENCE_TAGS.map(e => (
            <div key={e.tag}><dt>{e.tag}</dt><dd><span>{e.nature}</span><span className="opc-evidence__out">最多说到：{e.output}</span></dd></div>
          ))}
        </dl>
        <p className="opc-fine">标签说的是证据的类型，不是可靠程度的排名；过了样本外检验（E4）也不保证以后还灵。</p>

        <Details foldId="opc-b" className="opc-fold">
          <summary>量化策略发出去之前，逐条打勾</summary>
          <ul className="opc-checklist">
            {QUANT_CHECKLIST.map(c => <li key={c}>{c}</li>)}
          </ul>
        </Details>
        <p className="opc-fine">
          量化这部分，站里已经在照这套规矩做：预注册、样本外和前推记录在 <Link to="/invest/strategy-lab">研究中</Link>，过了门槛的在 <Link to="/invest/verified">通过检验</Link>。
          还缺的是研究稿编号、一本「我说过的话后来对不对」的账，以及内容和发布两道关（G5、G6）。
        </p>

        <h3 className="opc-sub">接下来四周（还没开始）</h3>
        <ol className="opc-plan">
          {FOUR_WEEK_PLAN.map(p => <li key={p.week}><span>第 {p.week} 周</span><p>{p.action}</p></li>)}
        </ol>
</Chapter>

      <Chapter id="opc-trial" no={6} title={DEMAND_TRIAL.title} plain={`${DEMAND_TRIAL.status}：看别人抱怨什么，找需求`} lead={<>听人说有人靠 AI 翻亚马逊评论找到了没人做的细分需求。我不卖货，就把这个办法用在离我最近的地方：投资工具的差评、投诉和求助帖。这是商机雷达的第一次实操。</>}>
        <p className="opc-trial__status"><span>{DEMAND_TRIAL.status}</span>{DEMAND_TRIAL.question}</p>
        <ul className="opc-targets opc-trial__budget" aria-label="实验上限">
          {DEMAND_TRIAL_BUDGET.map(b => <li key={b.item}><strong>{b.limit}</strong><span>{b.item}</span></li>)}
        </ul>
        <p className="opc-fine">三个上限先到哪个算哪个，到了就停下复盘：继续、调整还是退出。时间从「商机挖掘与市场验证」那份里出，一周约 3 小时。</p>

        <h3 className="opc-sub">去哪儿听抱怨</h3>
        <ul className="opc-risks">
          {DEMAND_TRIAL_SOURCES.map(s => <li key={s.source}><strong>{s.source}</strong><span>{s.what}</span></li>)}
        </ul>
        <p className="opc-fine">只看公开内容，守各平台的条款；能手工抽样就不批量抓；不存用户名，引用的原话改写成匿名。</p>

        <h3 className="opc-sub">五步，每步一道关</h3>
        <ol className="opc-flow opc-trial__steps">
          {DEMAND_TRIAL_STEPS.map((s, i) => (
            <li key={s.name}>
              <span className="opc-flow__no">{i + 1}</span>
              <div><strong>{s.name}</strong><p>{s.detail}</p><p className="opc-trial__gate">关：{s.gate}</p></div>
            </li>
          ))}
        </ol>

        <h3 className="opc-sub">开始前先写下的猜想</h3>
        <ul className="opc-checklist opc-trial__guesses">
          {DEMAND_TRIAL_GUESSES.map(g => <li key={g}>{g}</li>)}
        </ul>
        <p className="opc-fine">先写下来，免得事后改口。猜中了不算通过，以第 3、5 关为准。</p>

        <p className="opc-fine">
          为什么先挑投资工具、不做亚马逊：我每天在用，<Link to="/invest">投资</Link>栏目里本来就有一堆工具；不压货，也不垫钱；挖出来的需求能直接接到「投资数据与研究工具」和「AI 垂直行业软件」两条线上。不管结果怎样，都算 2027 年「至少 10 次真实市场验证」的第 1 个，不通过就照实写不通过。这也是第 11–12 周「需求挖掘」「商业机会验证」的提前练习。
        </p>
</Chapter>

      <Chapter id="opc-days" no={7} title="经营节奏与三年目标" plain="工资还是主业，目标分三年走" lead={<>工资还是主业，这些都在下班和周末里。下面时间分配是「将来每天有 {DAILY_HOURS} 小时经营时间」的示例；现在每周约 8–10 小时，比例先照这个练。</>}>
        <div className="opc-two">
          <div>
            <h3 className="opc-sub">每天 {DAILY_HOURS} 小时时，大概这么分</h3>
            <ul className="opc-shares">
              {TIME_SHARES.map(t => (
                <li key={t.area}>
                  <span className="opc-shares__label">{t.area}</span>
                  <span className="opc-shares__value">{hours(t.pct)}</span>
                  <progress aria-label={`${t.area}占比 ${t.pct}%`} value={t.pct} max={100} />
                </li>
              ))}
            </ul>
            <p className="opc-fine">允许多个项目并行探索，但避免多个同时重投入。哪边有人付钱、哪边做不动，再挪。</p>
          </div>
          <div>
            <h3 className="opc-sub">半年内想练出来的量</h3>
            <ul className="opc-targets">
              {HALF_YEAR_TARGETS.map(t => <li key={t.item}><strong>{t.target}</strong><span>{t.item}</span></li>)}
            </ul>
            <p className="opc-fine">是给自己的练习量，不是收益承诺。方向不对就改，不硬凑数。</p>
          </div>
        </div>

        <h3 className="opc-sub">2027—2029</h3>
        <ol className="opc-years">
          {YEAR_GOALS.map(y => (
            <li key={y.year}>
              <span className="opc-years__y">{y.year}</span>
              <div><strong>{y.title}</strong><p>{y.detail}</p></div>
            </li>
          ))}
        </ol>
        <p className="opc-fine">{YEAR_GOALS_NOTE}</p>

        <h3 className="opc-sub">长期经营原则</h3>
        <ul className="opc-principles">
          {PRINCIPLES.map(p => (
            <li key={p.pursue}><strong>{p.pursue}</strong><span aria-hidden="true">·</span><s>{p.avoid}</s></li>
          ))}
        </ul>
        <p className="opc-fine">最重要的转变：从技术人员成为能够独立发现、创造并兑现商业价值的经营者。</p>

        <h3 className="opc-sub">我担心的四件事</h3>
        <ul className="opc-risks">
          {RISKS.map(r => <li key={r.risk}><strong>{r.risk}</strong><span>{r.answer}</span></li>)}
        </ul>

        <div className="opc-sunday">
          <h3>每个周日晚上，问自己六个问题</h3>
          <ol>
            {WEEKLY_REVIEW.map(q => <li key={q}>{q}</li>)}
          </ol>
        </div>
        <p className="opc-fine">真要收钱之前，还得先查清楚：证券投资咨询和金融广告的监管、数据能不能再分发、AI 生成的素材能不能商用。</p>
</Chapter>
    </Page>
  )
}
