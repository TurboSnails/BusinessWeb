import React from 'react'
import { Link } from 'react-router-dom'
import { Download } from 'lucide-react'
import AskLab from '../components/lab/AskLab'
import LabDirectionRow from '../components/lab/LabDirectionRow'
import { LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, findDirection, labStats, recommendedDirections } from '../data/aiLab'
import '../styles/hub-pages.css'
import '../styles/ai-studio.css'
import { Masthead, Page } from '../components/ui'

export default function AiStudio(): JSX.Element {
  const stats = labStats()
  const avoided = avoidedDirections()
  return (
    <Page className="hub-page lab-page lab-hub">
      <Masthead
        title="AI实验室"
        stamp="试作"
        lead="一个程序员的第二曲线：每个方向都当成一次公开实验。"
        note={<p>这里的东西都是边学边做的。停掉的我也留着，写明为什么停，失败也算一条记录。</p>}
      >
        <p className="lab-stats wen-hand">作品 {stats.works} · 进行中 {stats.running} · 已停止 {stats.stopped}</p>
        <nav className="ai-toc-nav" aria-label="AI实验室页内目录">
          <a href="#lab-works">作品</a>
          <a href="#lab-directions">推荐方向</a>
          <a href="#lab-skills">Skills 与工具</a>
          <a href="#lab-learning">学习计划</a>
          <a href="#lab-principle">商业原理</a>
          {import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY && <a href="#lab-ask">试问 AI</a>}
          <a href="#lab-rules">实验规则</a>
        </nav>
      </Masthead>

      {/* 1. 版框：作品 */}
      <section id="lab-works" className="wen-section" aria-labelledby="lab-works-title">
        <h2 className="wen-h" id="lab-works-title"><span className="wen-h__no">一、</span>作品</h2>
        <div className="wen-lead ai-works">
          <ul className="wen-toc">
            {LAB_SHOWCASE.map(s => (
              <li key={s.path}>
                <Link to={s.path} className="wen-toc__row">
                  <span className="wen-toc__title">{s.title}</span>
                  <span className="wen-toc__desc">{s.desc}</span>
                  <span className="wen-toc__arrow" aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 2. 推荐方向 */}
      <section id="lab-directions" className="wen-section" aria-labelledby="lab-directions-title">
        <h2 className="wen-h" id="lab-directions-title">
          <span className="wen-h__no">二、</span>推荐方向
          <span className="wen-h__aside">按匹配度排列，点开看假设与日志</span>
        </h2>
        <ul className="wen-toc">
          {recommendedDirections().map(d => <LabDirectionRow key={d.slug} direction={d} />)}
        </ul>
        <details className="wen-fold">
          <summary>不推荐（{avoided.length}）</summary>
          <p className="wen-hand">这些方向我不做，原因写在每一项里，给想做的人提个醒。</p>
          <ul className="wen-toc">
            {avoided.map(d => <LabDirectionRow key={d.slug} direction={d} />)}
          </ul>
        </details>
      </section>

      {/* 3. Skills 与工具 */}
      <section id="lab-skills" className="wen-section" aria-labelledby="lab-skills-title">
        <h2 className="wen-h" id="lab-skills-title"><span className="wen-h__no">三、</span>可下载的 Skills 与工具</h2>

        <article className="ai-skill">
          <h3>Orca 开发团队 dev-team</h3>
          <p className="ai-skill__focus">Android · Web 前端 · 后端 · 全栈协作</p>
          <p className="ai-skill__desc">在 Orca 中用一个管理入口，协调 Codex、Claude、Kimi、Antigravity 与 OpenCode MiniMax M3，按平台拆解任务、派工、审查与验收。可安装到其他项目，保留进度用于交接与替补。</p>
          <details className="wen-fold">
            <summary>安装与细节</summary>
            <p>完整 ZIP 含技能与 README，涵盖安装、自检、项目配置和日常使用。建议先从只读代码评审开始。</p>
          </details>
          <div className="ai-skill__actions">
            <a className="ai-skill__download" href={`${import.meta.env.BASE_URL}ai-skills/dev-team.zip`} download="dev-team.zip" aria-label="下载 Orca 开发团队 dev-team 完整 ZIP">
              <Download size={16} aria-hidden="true" /> 下载 dev-team ZIP
            </a>
            <Link className="ai-skill__link" to="/ai/dev-team">使用说明 README</Link>
            <Link className="ai-skill__link" to="/ai/ai-skills">全部 Skills</Link>
          </div>
        </article>

        <article className="ai-skill">
          <h3>Suno 音乐下载器</h3>
          <p className="ai-skill__focus">suno.com · 当前歌曲导出台 · M4A / MP3</p>
          <p className="ai-skill__desc">Suno 现在播的是加密流，普通抓包只能拿到密文。这个扩展挂在播放器已解密的分片上，弹窗以当前歌名为舞台、大号完整度，攒满后导出 M4A / MP3。</p>
          <details className="wen-fold">
            <summary>安装与细节</summary>
            <p>解压后在 <code>chrome://extensions</code> 用「加载已解压的扩展程序」安装。</p>
          </details>
          <div className="ai-skill__actions">
            <a className="ai-skill__download" href={`${import.meta.env.BASE_URL}downloads/suno-music-downloader.zip`} download="suno-music-downloader.zip" aria-label="下载 Suno 音乐下载器完整 ZIP">
              <Download size={16} aria-hidden="true" /> 下载扩展 ZIP
            </a>
            <Link className="ai-skill__link" to="/ai/free-tools">免费工具方向</Link>
          </div>
        </article>
      </section>

      {/* 4. 学习计划 */}
      <section id="lab-learning" className="wen-section" aria-labelledby="lab-learning-title">
        <h2 className="wen-h" id="lab-learning-title"><span className="wen-h__no">四、</span>学习计划</h2>
        <ul className="wen-toc">
          <li>
            <Link to="/ai/fullstack-roadmap" className="wen-toc__row">
              <span className="wen-toc__title">AI 全栈 8 周学习路线</span>
              <span className="wen-toc__desc">56 天，围绕一个 AI SaaS 边学边做。查看完整计划、标记学习进度、下载原文。</span>
              <span className="wen-toc__arrow" aria-hidden="true">→</span>
            </Link>
          </li>
        </ul>
      </section>

      {/* 5. 商业原理 */}
      <section id="lab-principle" className="wen-section" aria-labelledby="lab-principle-title">
        <h2 className="wen-h" id="lab-principle-title"><span className="wen-h__no">五、</span>商业原理</h2>
        <p className="ai-principle__statement">{LAB_PRINCIPLE.statement}</p>
        <p className="ai-principle__north"><strong>只盯一个数：</strong>{LAB_PRINCIPLE.northStar}</p>
        <p className="ai-principle__caveat">{LAB_PRINCIPLE.caveat}</p>

        <details className="wen-fold">
          <summary>展开商业原理全文</summary>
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
        </details>
      </section>

      {/* 6. 试问 AI */}
      <section id="lab-ask" className="wen-section ai-ask" aria-labelledby="lab-ask-title">
        <h2 className="wen-h" id="lab-ask-title"><span className="wen-h__no">六、</span>试问 AI</h2>
        <AskLab />
      </section>

      {/* 7. 实验规则 */}
      <section id="lab-rules" className="wen-section" aria-labelledby="lab-rules-title">
        <h2 className="wen-h" id="lab-rules-title">实验规则</h2>
        <p className="ai-rules">一次只启动一个新实验。每个实验开始前先定好每周时间、预算上限和截止日期；到期看数据，决定继续还是停止。过程和结果都公开记录，没开始的就写"还没开始"。</p>
      </section>
    </Page>
  )
}
