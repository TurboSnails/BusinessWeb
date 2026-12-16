import React from 'react'
import { Link } from 'react-router-dom'
import '../styles/hub-pages.css'
import { InkHero, Note, Page } from '../components/ui'
import { COURSE_STAGES, DESK_NOTES, OPC_TOTAL_WEEKS, OPC_WEEKS_DONE, THIS_WEEK, THREE_ROLES, currentStage } from '../data/onePersonCompany'

interface LifeItem {
  title: string
  desc: string
  state: '进行中' | '准备中'
}

interface LifeSection {
  id: string
  title: string
  desc: string
  items: LifeItem[]
}

/** 整条路：现在在哪一站，后面还有哪几站 */
const ROUTE: readonly { name: string; note: string; now?: boolean }[] = [
  { name: '攒本金', note: '全职工作，按规则投资', now: true },
  { name: '一人公司试错', note: `每周 8–10 小时 · 第 ${OPC_WEEKS_DONE + 1} / ${OPC_TOTAL_WEEKS} 周`, now: true },
  { name: '到 400 万', note: '本金够了，换来选择权' },
  { name: '离开全职工作', note: '前三个月只休息' },
  { name: '自由生活第一年', note: '让有生命力的事自然长大' },
]

const SECTIONS: LifeSection[] = [
  {
    id: 'on-the-road',
    title: '路上',
    desc: '脚踏实地的日常修行与实践，走好当下的每一步。',
    items: [
      {
        title: '*** → 目标 400 万',
        desc: '目标是 400 万。工作积累本金，投资只按写下来的规则做；每周另拿出 8–10 小时经营一人公司，让时间也开始攒成资产。',
        state: '进行中',
      },
      {
        title: '锻炼身体',
        desc: '保持规律运动与体能锻炼，重视作息与睡眠。健康的体魄是一切精力、专注与自由生活的基石。',
        state: '进行中',
      },
      {
        title: '冥想',
        desc: '每日正念冥想与呼吸觉察。在市场的波动与日常的琐碎喧嚣中，保持内心的安顿、觉知与清醒。',
        state: '进行中',
      },
      {
        title: '前端全栈',
        desc: '打磨现代 Web 前端与全栈工程能力，掌握端到端独立交付。这是一人公司里「AI 企业自动化服务」和垂直软件的底子：亲手把别人的需求做成能用、好用的东西。',
        state: '进行中',
      },
      {
        title: '读书与写作',
        desc: '持续阅读经典，沉淀认知；通过公开写作和投资复盘，理清思考。写下的研究也是一人公司的母稿。',
        state: '进行中',
      },
    ],
  },
  {
    id: 'distant-horizon',
    title: '远方',
    desc: '尚未实现的愿景与目标，心怀向往，静待花开。',
    items: [
      {
        title: '离开全职工作',
        desc: '到达 400 万后，从“最大化工资”换成“时间自主”。前三个月只休息，不要求赚钱；一人公司照自己的节奏走，不靠它交房租。',
        state: '准备中',
      },
      {
        title: '自由生活第一年',
        desc: '记录花了多少钱、投资怎么样、每天做什么、有没有后悔。让真正有生命力的事自然长大。',
        state: '准备中',
      },
    ],
  },
]

function CompanyCard(): JSX.Element {
  const stage = currentStage()
  return (
    <section className="life-section life-company" aria-labelledby="life-company-title">
      <div className="life-section__head">
        <h2 id="life-company-title">一人公司</h2>
        <p className="life-section__desc">钱给我选择权，可离开全职以后，时间要去哪儿？我不想等到那天才想。从现在开始，不辞职，每周挤 8–10 小时，花 24 周学三样东西。</p>
      </div>
      <ol className="life-company__roles" aria-label="只学三样东西">
        {THREE_ROLES.map(r => (
          <li key={r.name}><strong>当{r.name}</strong><span>{r.line}</span></li>
        ))}
      </ol>
      <div className="life-company__progress">
        <p><strong>第 {OPC_WEEKS_DONE + 1} / {OPC_TOTAL_WEEKS} 周</strong> · 第 {stage.no} 阶段「{stage.title}」</p>
        <ol className="life-company__stages" aria-label="六个阶段">
          {COURSE_STAGES.map(s => (
            <li
              key={s.no}
              className={s.no < stage.no ? 'is-done' : s.no === stage.no ? 'is-current' : undefined}
              aria-current={s.no === stage.no ? 'step' : undefined}
            >
              <span>{s.no}</span>{s.title}
            </li>
          ))}
        </ol>
      </div>
      <p className="life-company__week">这周在学「{THIS_WEEK.title}」。{THIS_WEEK.doing}</p>
      <Note className="life-company__note" label="贴在桌前的话"><p>{DESK_NOTES[0]}</p></Note>
      <p><Link className="tool-btn tool-btn--primary" to="/life/one-person-company">翻开我的一人公司笔记 →</Link></p>
    </section>
  )
}

export default function LifeLab(): JSX.Element {
  return (
    <Page className="hub-page life-hub">
      <InkHero
        variant="sub" artwork="life"
        title="自由之路"
        stamp="行路"
        line="一个普通程序员关于钱、技术与自由生活的长期实验。钱不是终点，是选择权；一人公司是选择以后，时间要去的地方。"
        hand="这一栏走得最慢，也最真实：每一步走到哪、卡在哪，我都照实写。"
      />
      <ol className="life-route" aria-label="整条路">
        {ROUTE.map(r => (
          <li key={r.name} className={r.now ? 'is-now' : undefined} aria-current={r.now ? 'step' : undefined}>
            <strong>{r.name}</strong>
            <span>{r.note}</span>
          </li>
        ))}
      </ol>
      <section className="life-section" aria-labelledby="life-dual-track-title">
        <div className="life-section__head">
          <h2 id="life-dual-track-title">回国后的双线发展</h2>
          <p className="life-section__desc">主线先拿一份合法、可持续的远程 AI 内容工程岗位，换现金流和真实产业经验；副线经营自己的财经内容、原创音乐 MV、AI 漫剧和内容自动化系统。不先辞职再找方向，也不丢掉软件工程的底子。</p>
        </div>
        <p className="life-actions">
          <Link className="tool-btn tool-btn--primary" to="/life/dual-track">看 12 个月路线 →</Link>
        </p>
      </section>
      <CompanyCard />
      {SECTIONS.map(sec => (
        <section key={sec.id} className="life-section" aria-labelledby={`sec-${sec.id}`}>
          <div className="life-section__head">
            <h2 id={`sec-${sec.id}`}>{sec.title}</h2>
            <p className="life-section__desc">{sec.desc}</p>
          </div>
          <ol className="road">
            {sec.items.map(s => (
              <li
                key={s.title}
                className={`road__item life-stage${s.state === '进行中' ? ' is-current' : ''}`}
                aria-current={s.state === '进行中' ? 'step' : undefined}
              >
                <div className="road__head">
                  <h3>{s.title}</h3>
                  <span className="tag">{s.state}</span>
                </div>
                <p>{s.desc}</p>
              </li>
            ))}
          </ol>
        </section>
      ))}
      <section className="life-section" aria-labelledby="life-tools-title">
        <div className="life-section__head">
          <h2 id="life-tools-title">一人公司的生产工具</h2>
          <p className="life-section__desc">AI 视频工作室：从一篇文档自动做出完整视频，本地优先、商业模型补充。现在是工程蓝图，还没装机实测。</p>
        </div>
        <p className="life-actions">
          <Link className="tool-btn" to="/life/ai-video-studio">打开 AI 视频工作室蓝图</Link>
        </p>
      </section>
      <section className="life-section" aria-labelledby="life-planning-title">
        <div className="life-section__head">
          <h2 id="life-planning-title">人生规划</h2>
          <p className="life-section__desc">从想要的一天出发，用真实经历梳理四象限，再确定90天的行动。</p>
        </div>
        <p className="life-actions">
          <Link className="tool-btn" to="/life/human-3">开始 Human 3.0 访谈</Link>
          <Link className="tool-btn" to="/life/my-analysis">阅读我的人生解析（需密码）</Link>
        </p>
      </section>
    </Page>
  )
}
