import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import { AnchorNav, Note, Page, Seal, TableWrap } from '../components/ui'
import {
  BUSINESS_LINES, COURSE_STAGES, EVIDENCE_TAGS, FOUR_WEEK_PLAN, HALF_YEAR_TARGETS, LESSONS, MINDSET_SHIFT,
  OPC_AS_OF, OPC_TOTAL_WEEKS, OPC_WEEKS_DONE, PIPELINE_STEPS, QUALITY_GATES, QUANT_CHECKLIST, RISKS,
  STRATEGY_V1, THREE_ROLES, TIME_SHARES, WEEKLY_HOURS, WEEKLY_REVIEW, currentStage, weekState,
} from '../data/onePersonCompany'

const SECTIONS = [
  { id: 'opc-why', label: '三样东西' },
  { id: 'opc-strategy', label: '战略 V1.0' },
  { id: 'opc-course', label: '24 周' },
  { id: 'opc-lessons', label: '作业点评' },
  { id: 'opc-pipeline', label: '第一条生产线' },
  { id: 'opc-run', label: '怎么经营' },
] as const

const WEEK_STATE_LABEL = { done: '已完成', current: '这周', todo: '' } as const

function Head({ id, title, desc }: { id: string; title: string; desc?: React.ReactNode }): JSX.Element {
  return (
    <div className="opc-head">
      <h2 id={`${id}-title`}>{title}</h2>
      {desc && <p>{desc}</p>}
    </div>
  )
}

export default function OnePersonCompany(): JSX.Element {
  const stage = currentStage()
  const nextLesson = LESSONS[LESSONS.length - 1].next
  return (
    <Page className="hub-page opc-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head">
        <h1>我的一人公司</h1>
        <p>不辞职，每周 8–10 小时，用 24 周学会当导演、当商人、当老板：把个人能力变成品牌、产品、数据和收入这些自己的资产。20% 学理论，80% 做东西、发出去、看反馈。</p>
        <Note>
          <p>这是给离开全职工作以后准备的「去处」。现在只是第 {OPC_WEEKS_DONE + 1} 周，还没有一个付费客户——下面写的是计划和作业，不是成绩。</p>
        </Note>
        <div className="opc-progress" aria-label="课程进度">
          <strong>已上完 {OPC_WEEKS_DONE} / {OPC_TOTAL_WEEKS} 周</strong>
          <span>现在：第 {stage.no} 阶段 · {stage.title}</span>
          <progress aria-label="24 周课程进度" value={OPC_WEEKS_DONE} max={OPC_TOTAL_WEEKS} />
          <span className="opc-progress__asof">记录到 {OPC_AS_OF}</span>
        </div>
      </header>

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <section id="opc-why" className="opc-section" aria-labelledby="opc-why-title">
        <Head id="opc-why" title="如果只能学三样东西" desc="工具会换，这三样不会。" />
        <ol className="opc-roles">
          {THREE_ROLES.map((r, i) => (
            <li key={r.name}>
              <span className="opc-roles__no">{['一', '二', '三'][i]}</span>
              <h3>学会当{r.name}</h3>
              <p>{r.line}</p>
            </li>
          ))}
        </ol>
        <TableWrap label="工程师思维与经营者思维">
          <table className="ui-table opc-table">
            <thead><tr><th scope="col">以前问自己</th><th scope="col">现在要问</th></tr></thead>
            <tbody>
              {MINDSET_SHIFT.map(m => <tr key={m.owner}><td>{m.engineer}</td><td>{m.owner}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <section id="opc-strategy" className="opc-section" aria-labelledby="opc-strategy-title">
        <Head id="opc-strategy" title="战略 V1.0" desc="第一课交完作业后定下的第一版。四条线不必同时铺开：先小规模试，按真实数据分时间和钱。" />
        <dl className="opc-strategy">
          {STRATEGY_V1.map(s => <div key={s.key}><dt>{s.key}</dt><dd>{s.value}</dd></div>)}
        </dl>
        <h3 className="opc-sub">四条业务线</h3>
        <TableWrap label="四条业务线" stickyFirst>
          <table className="ui-table opc-table">
            <thead>
              <tr><th scope="col">业务</th><th scope="col">作用</th><th scope="col">客户是谁</th><th scope="col">客户得到什么</th><th scope="col">可能的收入</th></tr>
            </thead>
            <tbody>
              {BUSINESS_LINES.map(b => (
                <tr key={b.name}>
                  <th scope="row">{b.name}</th><td>{b.role}</td><td>{b.customer}</td><td>{b.value}</td><td>{b.income}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="opc-flywheel">
          <span>好内容</span><span>目标用户</span><span>商业需求</span><span>交付方案</span><span>沉淀成产品</span><span>案例与知识</span><span>反哺内容</span>
        </p>
        <p className="opc-fine">这个飞轮是待验证的经营假设，不是已经跑通的转化路径。投资观众、娱乐观众和企业客户可能不太重合：可以共用网站和生产能力，不必共用一个账号。</p>
      </section>

      <section id="opc-course" className="opc-section" aria-labelledby="opc-course-title">
        <Head id="opc-course" title="24 周课程" desc="理论 → 案例 → AI 实践 → 作业 → 评审 → 复盘。每周至少交一个能验收的成果，先发布、先验证，不囤工具、不囤资料。" />
        <ol className="opc-stages">
          {COURSE_STAGES.map(s => {
            const isNow = s.no === stage.no
            return (
              <li key={s.no} className={`opc-stage${isNow ? ' is-current' : ''}`} aria-current={isNow ? 'step' : undefined}>
                <div className="opc-stage__head">
                  <span className="opc-stage__weeks">第 {s.weeks[0].week}–{s.weeks[s.weeks.length - 1].week} 周</span>
                  <h3>{s.title}</h3>
                  <p>{s.goal}</p>
                </div>
                <ol className="opc-weeks">
                  {s.weeks.map(w => {
                    const st = weekState(w.week)
                    return (
                      <li key={w.week} className={`opc-week is-${st}`}>
                        <span className="opc-week__no">W{w.week}</span>
                        <div>
                          <strong>{w.title}</strong>
                          {WEEK_STATE_LABEL[st] && <span className="opc-week__state">{WEEK_STATE_LABEL[st]}</span>}
                          <p>{w.task}</p>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </li>
            )
          })}
        </ol>
      </section>

      <section id="opc-lessons" className="opc-section" aria-labelledby="opc-lessons-title">
        <Head id="opc-lessons" title="作业点评" desc={<>每课交作业、拿点评、照着改。分数是老师对设计完整性的主观评价，不代表商业成功的概率。下一课：{nextLesson}。</>} />
        <div className="opc-lessons">
          {LESSONS.map(l => (
            <article key={l.no} className="opc-lesson" aria-labelledby={`opc-lesson-${l.no}`}>
              <header className="opc-lesson__head">
                <div>
                  <span className="opc-lesson__meta">第 {l.no} 课 · {l.date}</span>
                  <h3 id={`opc-lesson-${l.no}`}>{l.title}</h3>
                </div>
                <div className="opc-lesson__score">
                  <strong>{l.score}</strong><span>/ 100</span>
                  <Seal tone="pass">{l.verdict}</Seal>
                </div>
              </header>
              <p className="opc-lesson__summary">{l.summary}</p>
              <ul className="opc-lesson__keep">
                {l.keep.map(k => <li key={k}>{k}</li>)}
              </ul>
              <details className="opc-lesson__scores">
                <summary>看各项得分与要改的地方</summary>
                <TableWrap label={`第 ${l.no} 课各项得分`}>
                  <table className="ui-table opc-table">
                    <thead><tr><th scope="col">维度</th><th scope="col">得分</th><th scope="col">要改的地方</th></tr></thead>
                    <tbody>
                      {l.scores.map(s => (
                        <tr key={s.dim}><td>{s.dim}</td><td className="opc-num">{s.score}/{s.max}</td><td>{s.fix}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </details>
            </article>
          ))}
        </div>
      </section>

      <section id="opc-pipeline" className="opc-section" aria-labelledby="opc-pipeline-title">
        <Head id="opc-pipeline" title="第一条生产线：投资研究" desc="第二课作业。产出的不是「自动生成的视频」，而是可复核的研究母稿；文章、图表、视频都是母稿的衍生品，不能越过母稿的证据边界。" />
        <blockquote className="opc-motto">用数据解释市场，用证据检验观点，用概率面对未来。</blockquote>
        <ol className="opc-flow">
          {PIPELINE_STEPS.map((s, i) => (
            <li key={s.name}><span className="opc-flow__no">{i + 1}</span><div><strong>{s.name}</strong><p>{s.detail}</p></div></li>
          ))}
        </ol>

        <div className="opc-two">
          <div>
            <h3 className="opc-sub">六道质量关卡</h3>
            <TableWrap label="六道质量关卡">
              <table className="ui-table opc-table">
                <thead><tr><th scope="col">关卡</th><th scope="col">验收要求</th></tr></thead>
                <tbody>
                  {QUALITY_GATES.map(g => <tr key={g.id}><td className="opc-nowrap"><strong>{g.id}</strong> {g.name}</td><td>{g.check}</td></tr>)}
                </tbody>
              </table>
            </TableWrap>
            <p className="opc-fine">不合格就退回对应那一步，限定返工次数和预算；关键问题解决不了就不发。</p>
          </div>
          <div>
            <h3 className="opc-sub">证据标签</h3>
            <TableWrap label="证据标签">
              <table className="ui-table opc-table">
                <thead><tr><th scope="col">标签</th><th scope="col">是什么</th><th scope="col">最多能说到</th></tr></thead>
                <tbody>
                  {EVIDENCE_TAGS.map(e => <tr key={e.tag}><td><strong>{e.tag}</strong></td><td>{e.nature}</td><td>{e.output}</td></tr>)}
                </tbody>
              </table>
            </TableWrap>
            <p className="opc-fine">标签说的是证据的类型，不是可靠性排名；E4 也不保证未来的表现。</p>
          </div>
        </div>

        <h3 className="opc-sub">量化策略发布前的清单</h3>
        <ul className="opc-checklist">
          {QUANT_CHECKLIST.map(c => <li key={c}>{c}</li>)}
        </ul>
        <p className="opc-fine">
          量化这一块本站已经在按这套纪律走：预注册、样本外和前推记录见 <Link to="/invest/strategy-lab">研究中</Link>，过了门槛的见 <Link to="/invest/verified">通过检验</Link>。
          还没有的是研究母稿编号、历史观点库（追踪说过的话后来对不对），以及内容和发布两道关（G5、G6）。
        </p>

        <h3 className="opc-sub">接下来四周（计划）</h3>
        <ol className="opc-plan">
          {FOUR_WEEK_PLAN.map(p => <li key={p.week}><span>第 {p.week} 周</span>{p.action}</li>)}
        </ol>
        <p className="opc-fine">每周看：研究对不对、纠了几次错、人工耗时、单篇成本、完播率、收藏率、有效评论、观点后来兑现没有、有没有潜在客户来问。</p>
      </section>

      <section id="opc-run" className="opc-section" aria-labelledby="opc-run-title">
        <Head id="opc-run" title="怎么经营" desc="时间、风险、半年要交的东西、每周复盘。" />
        <div className="opc-two">
          <div>
            <h3 className="opc-sub">前两个月的时间怎么分</h3>
            <p className="opc-fine">按每周 {WEEKLY_HOURS} 小时举例，比例会随客户需求、成本和反馈调整。</p>
            <ul className="opc-shares">
              {TIME_SHARES.map(t => (
                <li key={t.area}>
                  <span className="opc-shares__label">{t.area}</span>
                  <span className="opc-shares__value">{t.pct}% · {(WEEKLY_HOURS * t.pct / 100).toFixed(2).replace(/\.?0+$/, '')} 小时</span>
                  <progress aria-label={`${t.area}占比`} value={t.pct} max={100} />
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="opc-sub">半年要交的东西</h3>
            <TableWrap label="半年验收目标">
              <table className="ui-table opc-table">
                <thead><tr><th scope="col">验收项</th><th scope="col">目标</th></tr></thead>
                <tbody>
                  {HALF_YEAR_TARGETS.map(t => <tr key={t.item}><td>{t.item}</td><td className="opc-num">{t.target}</td></tr>)}
                </tbody>
              </table>
            </TableWrap>
            <p className="opc-fine">这是练习目标，不是收益承诺。市场不支持原来的方向，就改数量、换项目，不机械凑指标。</p>
          </div>
        </div>

        <h3 className="opc-sub">主要风险</h3>
        <dl className="opc-risks">
          {RISKS.map(r => <div key={r.risk}><dt>{r.risk}</dt><dd>{r.answer}</dd></div>)}
        </dl>

        <h3 className="opc-sub">每周复盘</h3>
        <ol className="opc-review">
          {WEEKLY_REVIEW.map(q => <li key={q}>{q}</li>)}
        </ol>
        <p className="opc-fine">商业化之前要另外查：证券投资咨询与金融广告的监管、数据再分发授权、AI 生成素材的商业授权。以上是经营规划，不是盈利承诺。</p>
      </section>
    </Page>
  )
}
