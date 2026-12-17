import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpen, ListTree } from 'lucide-react'
import { CHAPTER_GROUPS, parseBloggerDocument, type Chapter } from './document'
import { useActiveSection } from '../../components/ui/useActiveSection'

// 分章阅读：不带锚点是目录；#blogger-view-section-N 打开第 N 章；?view=full 展开全文。
// 全部章节始终在 DOM 里，旧深链可直接打开。使用浏览器查找全部正文时需先展开全文。

const FULL = '?view=full'

const Body = memo(function Body({ html }: { html: string }): JSX.Element {
  return <div className="blogger-view-document__body" dangerouslySetInnerHTML={{ __html: html }} />
})

function safeDecode(raw: string): string {
  try { return decodeURIComponent(raw) } catch { return raw }
}

function CatalogList({ chapters, search, current, onPick }: {
  chapters: Chapter[]
  search: string
  current?: string
  onPick?: () => void
}): JSX.Element {
  return (
    <div className="bv-catalog">
      {CHAPTER_GROUPS.map(g => {
        const list = chapters.filter(c => c.group === g.key)
        if (!list.length) return null
        return (
          <section key={g.key} className="bv-catalog__group" aria-label={g.label}>
            <h2 className="bv-catalog__title">{g.label}<span>{g.hint}</span></h2>
            <ol className="bv-catalog__list">
              {list.map(c => (
                <li key={c.id}>
                  <Link
                    to={{ search, hash: `#${c.id}` }}
                    aria-current={current === c.id ? 'location' : undefined}
                    onClick={onPick}
                  >
                    <span className="bv-catalog__name">{c.title}</span>
                    {c.items.length > 1 && <span className="bv-catalog__count">{c.items.length} 节</span>}
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )
      })}
    </div>
  )
}

function Pager({ prev, next, label }: { prev?: Chapter; next?: Chapter; label: string }): JSX.Element {
  return (
    <nav className="bv-pager" aria-label={label}>
      {prev
        ? <Link to={{ hash: `#${prev.id}` }} rel="prev" className="bv-pager__link"><ArrowLeft size={15} aria-hidden="true" /><span>上一章：{prev.title}</span></Link>
        : <span className="bv-pager__link is-off">已是第一章</span>}
      <Link to={{ search: '', hash: '' }} className="bv-pager__link bv-pager__home"><ListTree size={15} aria-hidden="true" />返回目录</Link>
      {next
        ? <Link to={{ hash: `#${next.id}` }} rel="next" className="bv-pager__link bv-pager__next"><span>下一章：{next.title}</span><ArrowRight size={15} aria-hidden="true" /></Link>
        : <span className="bv-pager__link bv-pager__next is-off">已是最后一章</span>}
    </nav>
  )
}

export default function BloggerReader({ name, markdown, preambleTitle = '稿件说明与来源' }: {
  name: string
  markdown: string
  preambleTitle?: string
}): JSX.Element {
  const doc = useMemo(() => parseBloggerDocument(markdown), [markdown])
  const { hash, search } = useLocation()
  const full = new URLSearchParams(search).get('view') === 'full'
  const target = safeDecode(hash.slice(1))
  const chapterIndex = doc.chapters.findIndex(c => c.id === target || c.items.some(i => i.id === target))
  const chapter = chapterIndex >= 0 ? doc.chapters[chapterIndex] : undefined
  const reading = !full && !!chapter
  const catalogRef = useRef<HTMLDivElement | null>(null)
  const lastChapter = useRef<string | undefined>(chapter?.id)
  const lastFull = useRef(full)
  const visibleChapter = useActiveSection(full ? doc.chapters.map(c => c.id) : [])
  const currentId = full ? visibleChapter || chapter?.id : chapter?.id
  const [itemsOpen, setItemsOpen] = useState(false)
  const [jumpOpen, setJumpOpen] = useState(false)

  // 只切换 view 时 hash 不变，通用锚点跳转不会重新定位展开后的正文。
  useLayoutEffect(() => {
    if (lastFull.current === full) return
    lastFull.current = full
    if (chapter) document.getElementById(target)?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }, [full, chapter, target])

  // 返回目录时落在刚读过的章节上。
  useEffect(() => {
    setItemsOpen(false)
    setJumpOpen(false)
  }, [chapter, full])

  useEffect(() => {
    const previous = lastChapter.current
    lastChapter.current = currentId
    if (full) return
    if (chapter && chapter.id !== previous) {
      const heading = document.getElementById(chapter.id)
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }) }
    } else if (!chapter && previous) {
      const link = catalogRef.current?.querySelector<HTMLAnchorElement>(`.bv-catalog a[href$="#${previous}"]`)
      link?.focus({ preventScroll: true })
      link?.scrollIntoView?.({ block: 'center' })
    }
  }, [chapter, currentId, full])

  const keepSearch = full ? FULL : ''
  const total = doc.chapters.length
  if (!total) return <article className="blogger-view-document"><Body html={doc.html} /></article>

  return (
    <div className="bv-reader" ref={catalogRef}>
      {!reading && !full && (
        <>
          <div className="bv-actions">
            <Link to={{ hash: `#${doc.chapters[0].id}` }} className="bv-btn bv-btn--primary"><BookOpen size={15} aria-hidden="true" />从第一章开始读</Link>
            <Link to={{ search: FULL }} className="bv-btn">展开全文（共 {total} 章）</Link>
          </div>
          <nav className="blogger-view-toc" aria-label="本页目录">
            <CatalogList chapters={doc.chapters} search="" />
          </nav>
        </>
      )}

      {(reading || full) && (
        <div className="bv-bar">
          <Link to={{ search: '', hash: '' }} className="bv-bar__back"><ListTree size={15} aria-hidden="true" />目录</Link>
          {reading && chapter && <nav aria-label="章节翻页（上方）" className="bv-bar__turn">
            {chapterIndex > 0 && <Link to={{ hash: '#' + doc.chapters[chapterIndex - 1].id }} rel="prev" aria-label={'上一章：' + doc.chapters[chapterIndex - 1].title}><ArrowLeft size={16} /></Link>}
            <span className="bv-bar__pos">第 {chapterIndex + 1} / {total} 章</span>
            {chapterIndex + 1 < total && <Link to={{ hash: '#' + doc.chapters[chapterIndex + 1].id }} rel="next" aria-label={'下一章：' + doc.chapters[chapterIndex + 1].title}><ArrowRight size={16} /></Link>}
          </nav>}
          {full && <Link to={{ search: '', hash: currentId ? '#' + currentId : '' }} className="bv-bar__back">收起为分章阅读</Link>}
          {!full && <Link to={{ search: FULL, hash: chapter ? `#${chapter.id}` : '' }} className="bv-bar__full">展开全文</Link>}
        </div>
      )}

      {(reading || full) && (
        <details className="blogger-view-jump" open={jumpOpen} onToggle={e => setJumpOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>切换章节</summary>
          <nav className="blogger-view-toc" aria-label="本页目录">
            {jumpOpen && <CatalogList chapters={doc.chapters} search={keepSearch} current={currentId} onPick={() => setJumpOpen(false)} />}
          </nav>
        </details>
      )}

      {(full || !chapter || chapter.group === 'overview') && doc.preamble.trim() && (
        <details className="bv-preamble" open={!reading}>
          <summary>{preambleTitle}</summary>
          <div className="blogger-view-document"><Body html={doc.preamble} /></div>
        </details>
      )}

      <article className="blogger-view-document" aria-label={`${name}观点整理`}>
        {doc.chapters.map(c => (
          <section key={c.id} className="bv-chapter" hidden={!(full || c.id === chapter?.id)} data-group={c.group}>
            {reading && c.id === chapter?.id && c.items.length > 3 && (
              <details className="bv-items" open={itemsOpen} onToggle={e => setItemsOpen((e.currentTarget as HTMLDetailsElement).open)}>
                <summary>本章小节<span>{c.items.length} 节</span></summary>
                <ol>{itemsOpen && c.items.map(i => <li key={i.id}><Link to={{ hash: `#${i.id}` }} onClick={() => setItemsOpen(false)}>{i.title}</Link></li>)}</ol>
              </details>
            )}
            <Body html={c.html} />
          </section>
        ))}
      </article>

      {reading && chapter && <Pager prev={doc.chapters[chapterIndex - 1]} next={doc.chapters[chapterIndex + 1]} label="章节翻页（下方）" />}
    </div>
  )
}
