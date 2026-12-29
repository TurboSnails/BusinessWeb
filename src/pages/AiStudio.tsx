import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Blocks, Calculator, Download, GraduationCap, Grid3x3, ListChecks, PanelsTopLeft, type LucideIcon } from 'lucide-react'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import AskLab from '../components/lab/AskLab'
import LabDirectionTile, { LabStars, LabStatus } from '../components/lab/LabDirectionTile'
import { LAB_DIRECTIONS, LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, findDirection, recommendedDirections, type LabDirection } from '../data/aiLab'
import '../styles/hub-pages.css'
import '../styles/ai-studio.css'
import '../styles/lab-paths.css'
import '../styles/ai-lab-home.css'
import { Fold, InkHero, Page } from '../components/ui'

const WORK_ICONS: Record<string, LucideIcon> = {
  '/ai/ai-skills': Blocks, '/valuation': Calculator, '/grid-trading': Grid3x3, '/about': PanelsTopLeft,
}

function latestLog(d: LabDirection): LabDirection['logs'][number] | undefined {
  return [...d.logs].sort((a, b) => b.date.localeCompare(a.date))[0]
}

/** 「正在做」：进行中的方向，带最近一条日志 */
function RunningCard({ direction: d }: { direction: LabDirection }): JSX.Element {
  const log = latestLog(d)
  return (
    <li>
      <Link to={`/ai/${d.slug}`} className="alh-now">
        <span className="alh-now__head">
          <LabStatus status={d.status} />
          <LabStars fit={d.fit} />
          {d.hoursPerWeek !== undefined && <span className="alh-now__time">每周 {d.hoursPerWeek} 小时</span>}
        </span>
        <b className="alh-now__title">{d.title}</b>
        <span className="alh-now__reason">{d.reason}</span>
        {log
          ? <span className="alh-now__log"><time dateTime={log.date}>{log.date}</time><span>{log.did}</span></span>
          : <span className="alh-now__log alh-now__log--empty">还没有日志</span>}
        <span className="alh-now__go">看实验记录 <ArrowRight size={14} aria-hidden="true" /></span>
      </Link>
    </li>
  )
}

export default function AiStudio(): JSX.Element {
  const avoided = avoidedDirections()
  const recommended = recommendedDirections()
  const running = recommended.filter(d => d.status === '进行中')
  const candidates = recommended.filter(d => d.status !== '进行中')
  const hasAsk = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY)
  const toc: Array<[string, string]> = [
    ['lab-now', '正在做'], ['lab-works', '作品与下载'], ['lab-directions', '候选方向'], ['lab-principle', '原理与规则'],
    ...(hasAsk ? [['lab-ask', '试问'] as [string, string]] : []),
  ]
  return (
    <Page className="hub-page lab-page alh-page">
      <InkHero
        variant="sub" artwork="ai"
        title="AI实验室"
        line="从一个日常问题出发，把想法做成能用的小工具。"
        hand={<>{running.length} 个方向进行中 · {LAB_SHOWCASE.length} 个作品 · {LAB_DIRECTIONS.length} 个实验方向</>}
        acts={<>
          <a className="ss-btn ss-btn--primary" href="#lab-skills">下载 Skills 与工具 <ArrowRight size={16} aria-hidden="true" /></a>
          <a className="ss-btn ss-btn--ghost" href="#lab-now">看正在做的实验</a>
        </>}
      />

      <PlainCard testId="lab-plain" title={`现在有 ${running.length} 个方向在做，${LAB_SHOWCASE.length} 个作品能直接用`}
        action={<>想用现成的东西，点开<a href="#lab-works">「作品与下载」</a>。其他的看看就行。</>}
        rows={running.map(d => ({ id: d.slug, label: d.title, word: d.hoursPerWeek === undefined ? '进行中' : `每周 ${d.hoursPerWeek} 小时`, tone: 'mid' }))} />

      <nav className="alh-toc" aria-label="AI实验室页内目录">
        {toc.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </nav>

      {/* 1. 正在做 */}
      <PlainFold id="lab-now" title="正在做" className="alh-fold" plain={running.length ? `在做的是${running.map(d => d.title).join('、')}。` : '现在没有进行中的方向。'}>
        <p className="ss-note">一次只推进少数几个方向，每个都写明每周投入和最近一次进展。</p>
        <ul className="alh-now-grid">
          {running.map(d => <RunningCard key={d.slug} direction={d} />)}
        </ul>
      </PlainFold>

      {/* 2. 作品与下载 */}
      <PlainFold id="lab-works" title="作品与下载" className="alh-fold" plain={`${LAB_SHOWCASE.length} 个做好的作品，还有可下载的工具和一份学习路线。`}>
        <p className="ss-note">已经做出来、能直接用的东西。</p>
        <ul className="alh-works ui-tones">
          {LAB_SHOWCASE.map(s => {
            const Icon = WORK_ICONS[s.path] ?? Blocks
            return (
              <li key={s.path}>
                <Link to={s.path}>
                  <span className="alh-works__icon"><Icon size={18} aria-hidden="true" /></span>
                  <span className="alh-works__text"><b>{s.title}</b><small>{s.desc}</small></span>
                  <ArrowRight className="alh-works__go" size={16} aria-hidden="true" />
                </Link>
              </li>
            )
          })}
        </ul>

        <section id="lab-skills" className="alh-downloads" aria-labelledby="lab-skills-title">
          <h3 id="lab-skills-title" className="alh-subhead"><Download size={16} aria-hidden="true" />可以下载</h3>
          <div className="alh-tools">
            <article className="alh-tool">
              <span className="alh-tool__tag">开发协作 Skill</span>
              <h4>Orca 开发团队 dev-team</h4>
              <p className="alh-tool__scope">Android · Web 前端 · 后端 · 全栈协作</p>
              <p>在 Orca 中用一个管理入口，协调 Codex、Claude、Kimi 等执行器，按平台拆解任务、派工、审查与验收。</p>
              <Fold summary="安装与细节">
                <p>完整 ZIP 含技能与 README，涵盖安装、自检、项目配置和日常使用。建议先从只读代码评审开始。</p>
                <p>可安装到其他项目，保留进度用于交接与替补。</p>
              </Fold>
              <div className="alh-tool__acts">
                <a className="ss-btn ss-btn--primary ss-btn--sm" href={`${import.meta.env.BASE_URL}ai-skills/dev-team.zip`} download="dev-team.zip" aria-label="下载 Orca 开发团队 dev-team 完整 ZIP">
                  <Download size={16} aria-hidden="true" /> 下载 dev-team ZIP
                </a>
                <Link to="/ai/dev-team">使用说明 README</Link>
                <Link to="/ai/ai-skills">全部 Skills</Link>
              </div>
            </article>

            <article className="alh-tool">
              <span className="alh-tool__tag">Chrome 扩展</span>
              <h4>Suno 音乐下载器</h4>
              <p className="alh-tool__scope">suno.com · 当前歌曲导出台 · M4A / MP3</p>
              <p>Suno 现在播的是加密流，普通抓包只能拿到密文。这个扩展挂在播放器已解密的分片上，攒满后导出。</p>
              <Fold summary="安装与细节">
                <p>解压后在 <code>chrome://extensions</code> 用「加载已解压的扩展程序」安装。</p>
              </Fold>
              <div className="alh-tool__acts">
                <a className="ss-btn ss-btn--primary ss-btn--sm" href={`${import.meta.env.BASE_URL}downloads/suno-music-downloader.zip`} download="suno-music-downloader.zip" aria-label="下载 Suno 音乐下载器完整 ZIP">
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
              <small>56 天，围绕一个 AI SaaS 边学边做。查看完整计划、标记学习进度、下载原文。</small>
            </span>
            <span className="alh-learning__go">进入学习计划 <ArrowRight size={14} aria-hidden="true" /></span>
          </Link>
        </section>
      </PlainFold>

      {/* 3. 候选方向：作者个人选择 */}
      <PlainFold id="lab-directions" half title="候选方向" className="alh-fold" plain={`${candidates.length} 个方向还没开始做，${avoided.length} 个我不做。`}>
        <p className="ss-note">还没开始的方向，按我的技能和时间排序，点开可看每个方向的假设与日志。</p>
        <ul className="alh-rows">
          {candidates.map(d => <LabDirectionTile key={d.slug} direction={d} />)}
        </ul>
        <Fold summary={`不推荐（${avoided.length}）`}>
          <p className="ss-note ss-note--fold">这些方向我自己不做，原因写在每一项里。</p>
          <ul className="alh-rows alh-rows--muted">
            {avoided.map(d => <LabDirectionTile key={d.slug} direction={d} />)}
          </ul>
        </Fold>
      </PlainFold>

      {/* 4. 商业原理 + 实验规则 */}
      <PlainFold id="lab-principle" half title="商业原理" className="alh-fold" plain="一次只开一个新实验，到期看数据，决定继续还是停。">
        <p className="ss-note">我为什么这样做，以及每个实验怎样开始和停止。</p>
        <div className="alh-method">
          <div className="alh-method__main">
            <blockquote className="alh-quote">{LAB_PRINCIPLE.statement}</blockquote>
            <p className="alh-north"><strong>只盯一个数</strong><span>{LAB_PRINCIPLE.northStar}</span></p>
            <p className="alh-caveat">{LAB_PRINCIPLE.caveat}</p>
            <Fold summary="展开商业原理全文（本钱、收入路径、三层结构、六条规矩）">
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
          </div>

          <section id="lab-rules" className="alh-rules" aria-labelledby="lab-rules-title">
            <h3 id="lab-rules-title"><ListChecks size={18} aria-hidden="true" />实验规则</h3>
            <p>一次只启动一个新实验。每个实验开始前先定好每周时间、预算上限和截止日期；到期看数据，决定继续还是停止。过程和结果都公开记录，没开始的就写"还没开始"。</p>
            <ol className="alh-gates" aria-label="逐关验证">
              {LAB_PRINCIPLE.gates.map(g => <li key={g.stage}><b>{g.stage}</b><span>{g.pass}</span></li>)}
            </ol>
          </section>
        </div>
      </PlainFold>

      {/* 5. 试问 AI：仅在配置可用时显示 */}
      {hasAsk && (
        <PlainFold id="lab-ask" title="试问 AI" className="alh-fold ai-ask" plain="有问题可以在这里问 AI。">
          <AskLab />
        </PlainFold>
      )}
    </Page>
  )
}
