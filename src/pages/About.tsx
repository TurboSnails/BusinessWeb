import React from 'react'
import { Link } from 'react-router-dom'
import ChapterComments from '../components/ChapterComments'
import RecentUpdates from '../components/RecentUpdates'
import { ExternalLink, AlertCircle, Compass, BookOpen, MessageCircle, ArrowRight, ChartPie, Bot, Map, NotebookPen } from 'lucide-react'
import { SECTIONS } from '../data/siteMap'
import { QUOTES } from '../data/quotes'
import { Callout, InkHero, Page } from '../components/ui'
import LocalBackupPanel from '../features/local-backup/LocalBackupPanel'

const SECTION_ICONS = { invest: ChartPie, ai: Bot, life: Map, blog: NotebookPen }

export default function About(): JSX.Element {
  return (
    <Page className="about-page">
      {/* 站点介绍 */}
      <InkHero
        variant="sub"
        artwork="about"
        title="关于「Live」"
        line="这是《正念投资》作者的个人站。"
        hand="一个普通程序员关于钱、技术与自由生活的长期实验。"
        acts={<>
          <Link to="/first-book" className="ss-btn ss-btn--primary">读我的书 <ArrowRight size={16} aria-hidden="true" /></Link>
          <a className="ss-btn ss-btn--ghost" href="#about-comments"><MessageCircle size={16} aria-hidden="true" />留言</a>
        </>}
      />
      <section className="about-intro">
        <h2 className="about-subhead"><Compass aria-hidden="true" />从这里逛逛</h2>
        <ul className="about-list ui-tones">
          {SECTIONS.map(section => {
            const Icon = SECTION_ICONS[section.art]
            return <li key={section.path}><Link to={section.path} className="about-link"><Icon aria-hidden="true" />{section.label}</Link>{section.desc}</li>
          })}
        </ul>
        <h2 className="about-subhead"><BookOpen aria-hidden="true" />方法论</h2>
        <p className="about-lead">
          详见<Link to="/first-book/slow-is-fast" className="about-link">《正念投资》</Link>：以彼得·林奇的分类选股为主，借鉴巴菲特的能力圈与安全边际，重视买入价格的性价比，用规则代替盯盘。
        </p>
        <Callout tone="danger" icon={<AlertCircle size={18} />} className="about-gap">
          内容仅为个人研究记录，不构成投资建议；过往业绩不代表未来表现。
        </Callout>
        <a href="https://businessweb-c0u.pages.dev/" target="_blank" rel="noopener noreferrer" className="tool-btn about-ext">
          <ExternalLink size={16} aria-hidden="true" />
          Train 策略独立站
        </a>
      </section>

      <section id="local-backup" className="about-local-backup" aria-labelledby="local-backup-title">
        <h2 id="local-backup-title" className="about-subhead">本机数据备份</h2>
        <LocalBackupPanel />
      </section>

      <RecentUpdates />

      <section className="about-quotes quotes" aria-labelledby="about-quotes-title">
        <h2 id="about-quotes-title">投资大师名句</h2>
        <div className="about-quotes__grid">
          {QUOTES.map(q => (
            <blockquote key={q.author} className="about-quote">
              <p>{q.text}</p>
              <footer>—— {q.author}</footer>
            </blockquote>
          ))}
        </div>
      </section>

      <section id="about-comments" className="about-comments">
        <ChapterComments slug="关于.md" title="留言" />
      </section>
    </Page>
  )
}
