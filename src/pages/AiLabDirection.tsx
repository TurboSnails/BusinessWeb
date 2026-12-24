import React from 'react'
import { Link, useParams } from 'react-router-dom'
import { Stars, VerdictBadge } from '../components/lab/LabDirectionCard'
import { findDirection, type LabDirection, type LabStatus } from '../data/aiLab'
import { usePageSeo } from '../components/RouteSeo'
import NotFound from './NotFound'
import SkillCatalog from '../components/skills/SkillCatalog'
import { Page } from '../components/ui'
import DropshippingStrategy from '../components/lab/DropshippingStrategy'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'
import '../styles/ai-lab-direction.css'

function limitRows(d: LabDirection): Array<[string, string]> {
  const rows: Array<[string, string]> = []
  if (d.hoursPerWeek !== undefined) rows.push(['每周时间', `${d.hoursPerWeek} 小时`])
  if (d.startCost) rows.push(['启动成本', d.startCost])
  if (d.limits?.budget) rows.push(['预算上限', d.limits.budget])
  if (d.limits?.deadline) rows.push(['期限', d.limits.deadline])
  if (d.limits?.stopWhen) rows.push(['停止条件', d.limits.stopWhen])
  return rows
}

function statusTone(status: LabStatus): 'running' | 'planned' | 'muted' {
  if (status === '进行中') return 'running'
  if (status === '计划中' || status === '未开始' || status === '已暂停') return 'planned'
  return 'muted'
}

function DownloadCard(): JSX.Element {
  return (
    <section className="lab-dir__download" aria-labelledby="free-tools-download-title">
      <h2 id="free-tools-download-title">可下载</h2>
      <article className="lab-dir__download-card">
        <span className="lab-dir__download-tag">Chrome 扩展</span>
        <h3>Suno 音乐下载器</h3>
        <p>捕获 suno.com 播放器已解密的音频分片，按歌曲名显示捕获完整度，导出原始 M4A 或转成 MP3。解压 ZIP 后，在 <code>chrome://extensions</code> 开启开发者模式，选「加载已解压的扩展程序」指向解压目录。</p>
        <div className="lab-dir__download-actions">
          <a
            className="lab-dir__download-btn"
            href={`${import.meta.env.BASE_URL}downloads/suno-music-downloader.zip`}
            download="suno-music-downloader.zip"
            aria-label="下载 Suno 音乐下载器完整 ZIP"
          >
            下载扩展 ZIP
          </a>
        </div>
      </article>
    </section>
  )
}

function Overview({ d, rows }: { d: LabDirection; rows: Array<[string, string]> }): JSX.Element {
  const showFacts = rows.length > 0 || !!d.firstStep
  return (
    <div className={`lab-dir__overview${showFacts ? '' : ' lab-dir__overview--solo'}`}>
      <div className="lab-dir__why">
        <h2>为什么做</h2>
        <p>{d.why}</p>
      </div>
      {showFacts && (
        <div className="lab-dir__facts">
          {rows.length > 0 && (
            <>
              <h2>{d.plan ? '建议实验边界' : '实验边界'}</h2>
              <dl className="lab-dir__facts-list">
                {rows.map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </>
          )}
          {d.firstStep && (
            <div className="lab-dir__first">
              <h2>第一步</h2>
              <p>{d.firstStep}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Plan({ d }: { d: LabDirection }): JSX.Element | null {
  if (!d.plan) return null
  const items = [
    ['服务谁', d.plan.audience],
    ['做什么', d.plan.product],
    ['怎样获客', d.plan.acquisition],
    ['怎样收费', d.plan.monetization],
    ['看什么结果', d.plan.validation],
  ] as const
  return (
    <section className="lab-dir__plan">
      <h2>怎样验证这门小生意</h2>
      <p className="lab-dir__hint">以下是待验证的假设，预算和目标是建议边界，开始前再确认。</p>
      <ul className="lab-dir__plan-grid">
        {items.map(([label, value]) => (
          <li key={label} className="lab-dir__plan-card">
            <h3>{label}</h3>
            <p>{value}</p>
          </li>
        ))}
      </ul>
      <h3 className="lab-dir__cautions-title">主要难点</h3>
      <ul className="lab-dir__cautions">
        {d.plan.cautions.map(text => <li key={text}>{text}</li>)}
      </ul>
    </section>
  )
}

/** bare：外面已经有带标题的收起块，这里不再写标题 */
function Logs({ logs, bare = false }: { logs: LabDirection['logs']; bare?: boolean }): JSX.Element {
  return (
    <section className="lab-dir__logs">
      {!bare && <h2>实验日志</h2>}
      {logs.length === 0 ? (
        <p className="lab-dir__empty">还没开始。开始后会在这里公开记录。</p>
      ) : (
        <ol className="lab-dir__timeline">
          {logs.map(l => (
            <li key={l.date + l.did}>
              <time className="lab-dir__timeline-date" dateTime={l.date}>{l.date}</time>
              <span className="lab-dir__timeline-rail" aria-hidden="true" />
              <div className="lab-dir__timeline-body">
                <p className="lab-dir__timeline-did">{l.did}</p>
                <p className="lab-dir__timeline-result">{l.result}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function DropshippingCard({ d }: { d: LabDirection }): JSX.Element {
  return (
    <PlainCard
      testId="dropshipping-card"
      title={d.logs.length === 0 ? '还没开始：先花小钱试 30 天，再决定做不做' : '正在试：按事先写好的条件决定停还是继续'}
      action="先看清一个平台让不让代发，再列 20 件商品；没看清前不花钱、不上架。"
      rows={[
        { id: 'money', label: '准备多少钱', word: '约 2000 元，最多 3000 元', tone: 'mid' },
        { id: 'loss', label: '亏到多少就停', word: '1000 元', tone: 'mid' },
        { id: 'time', label: '花多少时间', word: '30 天内不超过 30 小时', tone: 'mid' },
      ]}
      note="建议只用一个平台、上 2～3 款商品，先手工做成几单。上面的数字都是打算，还没有实际赚亏记录。"
    />
  )
}

function SkillsCard(): JSX.Element {
  return (
    <PlainCard
      testId="ai-skills-card"
      title="现成的 AI 做事说明书，免费下载就能用"
      action="点开你要做的那一类，下载压缩包；装法看「下载后怎么用」。"
      rows={[
        { id: 'what', label: '里面是什么', word: '教 AI 按步骤干活的文件', tone: 'mid' },
        { id: 'first', label: '可以先试', word: '开发团队、投资分析', tone: 'mid' },
        { id: 'warn', label: '要留意', word: 'AI 说的要自己核对', tone: 'mid' },
      ]}
    />
  )
}

/** 无货源电商、Skills 工具库两页很长：说明和日志收起来 */
function Folded({ d, rows, logs }: { d: LabDirection; rows: Array<[string, string]>; logs: LabDirection['logs'] }): JSX.Element {
  const skills = d.slug === 'ai-skills'
  return (
    <>
      {skills ? <SkillCatalog /> : <DropshippingStrategy />}
      <PlainFold id="lab-overview" title={skills ? '这个工具库是怎么来的' : '为什么做、花多少、何时停'}
        plain={skills ? '把自己反复做的事写成说明书，自己先用再分享' : '货由供应商发，自己管卖和售后；能不能赚要靠真实订单'}>
        <Overview d={d} rows={rows} />
      </PlainFold>
      <PlainFold id={skills ? 'skill-experiment' : 'lab-logs'} title="实验日志"
        plain={logs.length === 0 ? '还没开始，开始后记在这里' : `记了 ${logs.length} 条，最近一条是 ${logs[0].date}`}>
        <Logs logs={logs} bare />
      </PlainFold>
      {skills && <p className="skill-disclaimer">这些工具用于辅助研究，AI 输出需核对数据来源与日期，不构成投资建议。</p>}
    </>
  )
}

export default function AiLabDirection(): JSX.Element {
  const { slug = '' } = useParams()
  const d = findDirection(slug)
  usePageSeo(d && d.slug !== 'ai-skills' ? `${d.title}｜AI实验室` : undefined, d?.reason)
  if (!d) return <NotFound />

  const avoid = d.verdict === 'avoid'
  const rows = avoid ? [] : limitRows(d)
  const logs = [...d.logs].sort((a, b) => b.date.localeCompare(a.date))
  const tone = statusTone(d.status)
  const folded = d.slug === 'ai-skills' || d.slug === 'dropshipping'

  return (
    <Page variant={d.slug === 'dropshipping' ? 'reading' : 'default'} className={`animate-fade-in lab-page lab-dir${avoid ? ' lab-dir--avoid' : ''}${folded ? ' gp-page' : ''}`}>
      <Link to="/ai" className="lab-back lab-dir__back">← AI实验室</Link>
      <header className="page-head lab-dir__head">
        <h1 data-scene="studio">{d.title}</h1>
        <p className="lab-dir__reason">{d.reason}</p>
        {d.slug === 'ai-skills' && <p className="lab-dir__note">思考与提问、开发协作、投资分析、视频创作与小说写作 Skills，按任务挑选。下载包包含 SKILL.md，部分附配套参考资料。</p>}
        {d.slug === 'dropshipping' && <p className="lab-dir__note">供应商一件代发 · 30 天低成本试验</p>}
        <div className="lab-dir__meta">
          <VerdictBadge verdict={d.verdict} />
          <Stars fit={d.fit} />
          <span className={`lab-dir__status lab-dir__status--${tone}`}>{d.status}</span>
          {d.hoursPerWeek !== undefined && <span className="lab-dir__hours">每周 {d.hoursPerWeek} 小时</span>}
        </div>
      </header>
      {d.slug === 'dropshipping' && <DropshippingCard d={d} />}
      {d.slug === 'ai-skills' && <SkillsCard />}

      {avoid ? (
        <section className="lab-dir__avoid">
          <h2>为什么不做</h2>
          <p>{d.why}</p>
        </section>
      ) : folded ? (
        <Folded d={d} rows={rows} logs={logs} />
      ) : (
        <>
          <Overview d={d} rows={rows} />
          {d.slug === 'free-tools' && <DownloadCard />}
          <Plan d={d} />
          <Logs logs={logs} />
        </>
      )}
    </Page>
  )
}
