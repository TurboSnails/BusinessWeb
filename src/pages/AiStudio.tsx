import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Blocks, Calculator, Compass, Download, GraduationCap, Grid3x3, Lightbulb, ListChecks, MessagesSquare, PanelsTopLeft, Sparkles, type LucideIcon } from 'lucide-react'
import AskLab from '../components/lab/AskLab'
import LabDirectionTile from '../components/lab/LabDirectionTile'
import { LAB_DIRECTIONS, LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, findDirection, recommendedDirections } from '../data/aiLab'
import '../styles/hub-pages.css'
import '../styles/ai-studio.css'
import '../styles/lab-paths.css'
import { Fold, InkHero, Page, SectionHead } from '../components/ui'

const WORK_ICONS: Record<string, LucideIcon> = {
  '/ai/ai-skills': Blocks, '/valuation': Calculator, '/grid-trading': Grid3x3, '/about': PanelsTopLeft,
}

export default function AiStudio(): JSX.Element {
  const avoided = avoidedDirections()
  const hasAsk = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY)
  return (
    <Page className="hub-page lab-page">
      <InkHero
        variant="sub" artwork="ai"
        title="AI实验室"
        line="从一个日常问题出发，把想法做成能用的小工具。"
        hand={<>{LAB_SHOWCASE.length} 个作品 · {LAB_DIRECTIONS.length} 个实验方向</>}
        acts={<>
          <a className="ss-btn ss-btn--primary" href="#lab-skills">Skills 与工具 <ArrowRight size={16} aria-hidden="true" /></a>
          <a className="ss-btn ss-btn--ghost" href="#lab-learning">学习计划</a>
        </>}
      />

      <nav className="ss-steps lab-toc" aria-label="AI实验室页内目录">
        <a href="#lab-works">作品</a>
        <a href="#lab-skills">下载</a>
        <a href="#lab-learning">学习</a>
        <a href="#lab-directions">方向</a>
        <a href="#lab-principle">原理</a>
        {hasAsk && <a href="#lab-ask">试问</a>}
        <a href="#lab-rules">规则</a>
      </nav>

      {/* 1. 作品 */}
      <section id="lab-works" className="ss-section" aria-labelledby="lab-works-title">
        <SectionHead title={<><Sparkles aria-hidden="true" />作品</>} titleId="lab-works-title" />
        <ul className="hub-works ui-tones">
          {LAB_SHOWCASE.map(s => {
            const Icon = WORK_ICONS[s.path] ?? Blocks
            return (
              <li key={s.path}>
                <Link to={s.path}>
                  <Icon aria-hidden="true" />
                  <b>{s.title}</b>
                  <ArrowRight aria-hidden="true" />
                  <small>{s.desc}</small>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>

      {/* 2. 可下载的 Skills 与工具 */}
      <section id="lab-skills" className="ss-section" aria-labelledby="lab-skills-title">
        <SectionHead title={<><Download aria-hidden="true" />可下载的 Skills 与工具</>} titleId="lab-skills-title" />
        <div className="ss-grid ss-grid--2">
          <article className="ss-card ss-tool">
            <span className="ss-tool__tag">开发协作 Skill</span>
            <h3>Orca 开发团队 dev-team</h3>
            <p className="ss-tool__scope">Android · Web 前端 · 后端 · 全栈协作</p>
            <p>在 Orca 中用一个管理入口，协调 Codex、Claude、Kimi 等执行器，按平台拆解任务、派工、审查与验收。</p>
            <Fold summary="安装与细节">
              <p>完整 ZIP 含技能与 README，涵盖安装、自检、项目配置和日常使用。建议先从只读代码评审开始。</p>
              <p>可安装到其他项目，保留进度用于交接与替补。</p>
            </Fold>
            <div className="ss-tool__acts">
              <a className="ss-btn ss-btn--primary ss-btn--sm" href={`${import.meta.env.BASE_URL}ai-skills/dev-team.zip`} download="dev-team.zip" aria-label="下载 Orca 开发团队 dev-team 完整 ZIP">
                <Download size={16} aria-hidden="true" /> 下载 dev-team ZIP
              </a>
              <Link to="/ai/dev-team">使用说明 README</Link>
              <Link to="/ai/ai-skills">全部 Skills</Link>
            </div>
          </article>

          <article className="ss-card ss-tool">
            <span className="ss-tool__tag">Chrome 扩展</span>
            <h3>Suno 音乐下载器</h3>
            <p className="ss-tool__scope">suno.com · 当前歌曲导出台 · M4A / MP3</p>
            <p>Suno 现在播的是加密流，普通抓包只能拿到密文。这个扩展挂在播放器已解密的分片上，攒满后导出。</p>
            <Fold summary="安装与细节">
              <p>解压后在 <code>chrome://extensions</code> 用「加载已解压的扩展程序」安装。</p>
            </Fold>
            <div className="ss-tool__acts">
              <a className="ss-btn ss-btn--primary ss-btn--sm" href={`${import.meta.env.BASE_URL}downloads/suno-music-downloader.zip`} download="suno-music-downloader.zip" aria-label="下载 Suno 音乐下载器完整 ZIP">
                <Download size={16} aria-hidden="true" /> 下载扩展 ZIP
              </a>
              <Link to="/ai/free-tools">免费工具方向</Link>
            </div>
          </article>
        </div>
      </section>

      {/* 3. 学习计划 */}
      <section id="lab-learning" className="ss-section" aria-labelledby="lab-learning-title">
        <SectionHead title={<><GraduationCap aria-hidden="true" />学习计划</>} titleId="lab-learning-title" />
        <Link to="/ai/fullstack-roadmap" className="ss-card ss-banner">
          <span className="ss-entry__icon" aria-hidden="true"><GraduationCap size={19} /></span>
          <span>
            <b>AI 全栈 8 周学习路线</b>
            <small>56 天，围绕一个 AI SaaS 边学边做。查看完整计划、标记学习进度、下载原文。</small>
          </span>
          <span className="ss-btn ss-btn--ghost ss-btn--sm">进入学习计划 →</span>
        </Link>
      </section>

      {/* 4. 实验方向：作者个人选择 */}
      <section id="lab-directions" className="ss-section" aria-labelledby="lab-directions-title">
        <SectionHead
          title={<><Compass aria-hidden="true" />实验方向</>}
          titleId="lab-directions-title"
          aside="按我的技能和时间排序，点开可看每个方向的假设与日志。"
        />
        <ul className="ss-grid ss-grid--3 ui-tones">
          {recommendedDirections().map(d => <LabDirectionTile key={d.slug} direction={d} />)}
        </ul>
        <Fold summary={`不推荐（${avoided.length}）`}>
          <p className="ss-note ss-note--fold">这些方向我自己不做，原因写在每一项里。</p>
          <ul className="ss-grid ss-grid--3 ui-tones">
            {avoided.map(d => <LabDirectionTile key={d.slug} direction={d} />)}
          </ul>
        </Fold>
      </section>

      {/* 5. 商业原理 */}
      <section id="lab-principle" className="ss-section" aria-labelledby="lab-principle-title">
        <SectionHead title={<><Lightbulb aria-hidden="true" />商业原理</>} titleId="lab-principle-title" aside="我为什么这样做" />
        <blockquote className="ss-quote">{LAB_PRINCIPLE.statement}</blockquote>
        <p className="ai-principle__north"><strong>只盯一个数：</strong>{LAB_PRINCIPLE.northStar}</p>
        <p className="ai-principle__caveat">{LAB_PRINCIPLE.caveat}</p>

        <Fold summary="展开商业原理全文（本钱、收入路径、三层结构、六条规矩、逐关验证）">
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

            <div className="ai-principle__part">
              <h3>逐关验证</h3>
              <dl className="ai-limits">
                {LAB_PRINCIPLE.gates.map(g => <React.Fragment key={g.stage}><dt>{g.stage}</dt><dd>{g.pass}</dd></React.Fragment>)}
              </dl>
            </div>
          </div>
        </Fold>
      </section>

      {/* 6. 试问 AI：仅在配置可用时显示 */}
      {hasAsk && (
        <section id="lab-ask" className="ss-section ai-ask" aria-labelledby="lab-ask-title">
          <SectionHead title={<><MessagesSquare aria-hidden="true" />试问 AI</>} titleId="lab-ask-title" />
          <AskLab />
        </section>
      )}

      {/* 7. 实验规则 */}
      <section id="lab-rules" className="ss-section" aria-labelledby="lab-rules-title">
        <SectionHead title={<><ListChecks aria-hidden="true" />实验规则</>} titleId="lab-rules-title" />
        <p className="ss-note">一次只启动一个新实验。每个实验开始前先定好每周时间、预算上限和截止日期；到期看数据，决定继续还是停止。过程和结果都公开记录，没开始的就写"还没开始"。</p>
      </section>
    </Page>
  )
}
