import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, BookOpen, ChartLine, ChevronLeft, ChevronRight, DatabaseBackup, ExternalLink,
  Flower2, Info, MessageCircle, Network, NotebookPen, Quote,
} from 'lucide-react'
import ChapterComments from '../components/ChapterComments'
import RecentUpdates from '../components/RecentUpdates'
import { Page } from '../components/ui'
import { SECTIONS } from '../data/siteMap'
import { QUOTES } from '../data/quotes'
import LocalBackupPanel from '../features/local-backup/LocalBackupPanel'
import { LakeHeader } from '../features/sky/LakeHeader'
import { isWide } from '../hooks/useWide'
import { SITE_ORIGIN } from '../utils/seo'
import '../styles/about.css'

const SECTION_ICONS = { invest: ChartLine, ai: Network, life: Flower2, blog: NotebookPen }
const commentsUrl = `${SITE_ORIGIN}/about#about-comments`

function SectionLinks() {
  return <nav className="about-links" aria-label="浏览栏目">
    {SECTIONS.map(section => {
      const Icon = SECTION_ICONS[section.art]
      return (
        <Link key={section.path} to={section.path} aria-description={section.desc}>
          <span className="about-links__icon"><Icon size={20} aria-hidden="true" /></span>
          <span>{section.label}<small>{section.short}</small></span>
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      )
    })}
  </nav>
}

function Quotes() {
  const [index, setIndex] = useState(0)
  const [showAll, setShowAll] = useState(isWide)
  const step = (by: number) => setIndex(current => (current + by + QUOTES.length) % QUOTES.length)

  return (
    <section className="about-panel about-quotes quotes" aria-labelledby="about-quotes-title">
      <div className="about-quotes__head">
        <h2 id="about-quotes-title"><Quote size={19} aria-hidden="true" />投资大师名句</h2>
        <button type="button" aria-expanded={showAll} aria-controls="about-quotes-list" onClick={() => setShowAll(!showAll)}>
          {showAll ? '收起' : '查看全部'}
        </button>
      </div>
      <div className="about-quotes__body">
        <div id="about-quotes-list" className="about-quotes__list" aria-live="polite">
          {QUOTES.map((q, i) => (
            <blockquote key={q.author} hidden={!showAll && i !== index}>
              <p>{q.text}</p>
              <footer>{q.author}</footer>
            </blockquote>
          ))}
        </div>
        {!showAll && (
          <div className="about-quotes__controls">
            <button type="button" aria-label="上一条名句" onClick={() => step(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
            <span>{index + 1} / {QUOTES.length}</span>
            <button type="button" aria-label="下一条名句" onClick={() => step(1)}><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </section>
  )
}

export default function About(): JSX.Element {
  // 与书评页一致，静态镜像没有 /api/comments，留言和审核在主站完成。
  const mirror = import.meta.env.BASE_URL !== '/'
  return (
    <Page className="about-page">
      <LakeHeader
        title="关于「Live」"
        subtitle="我是一名程序员，也是《正念投资》的作者。"
        landmark="bench"
        footer={<SectionLinks />}
      >
        <Link to="/first-book" className="ss-btn ss-btn--primary">读我的书 <ArrowRight size={16} aria-hidden="true" /></Link>
        <a className="lake-secondary" href={mirror ? commentsUrl : '#about-comments'}>
          <MessageCircle size={17} aria-hidden="true" />{mirror ? '去主站留言' : '留言'}
        </a>
      </LakeHeader>

      <div className="about-grid">
        <section className="about-panel about-method" aria-labelledby="about-method-title">
          <h2 id="about-method-title"><BookOpen size={20} aria-hidden="true" />我的投资方法</h2>
          <p className="about-method__lead">用规则代替盯盘</p>
          <p>我用彼得·林奇的方法给公司分类，也借鉴巴菲特的能力圈和安全边际。买入前，先看自己能不能理解这门生意，再看价格是否合适。</p>
          <div className="about-method__links">
            <Link to="/first-book/slow-is-fast">《正念投资》目录 <ArrowRight size={15} aria-hidden="true" /></Link>
            <a href="https://businessweb-c0u.pages.dev/" target="_blank" rel="noopener noreferrer">
              Train 策略独立站 <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
          <p className="about-disclaimer"><Info size={16} aria-hidden="true" />内容仅为个人研究记录，不构成投资建议。过往业绩不代表未来表现。</p>
        </section>

        <RecentUpdates />

        <section id="local-backup" className="about-panel about-local-backup" aria-labelledby="local-backup-title">
          <h2 id="local-backup-title"><DatabaseBackup size={19} aria-hidden="true" />本机数据备份</h2>
          <LocalBackupPanel />
        </section>
      </div>

      <Quotes />

      <div id="about-comments">
        {mirror ? (
          <section className="about-panel about-mirror" aria-labelledby="about-mirror-title">
            <h2 id="about-mirror-title"><MessageCircle size={19} aria-hidden="true" />留言</h2>
            <a className="ss-btn ss-btn--primary" href={commentsUrl}>去主站查看和发布留言 <ArrowRight size={16} aria-hidden="true" /></a>
          </section>
        ) : (
          <ChapterComments slug="关于.md" title="留言" heading="h2" />
        )}
      </div>
    </Page>
  )
}
