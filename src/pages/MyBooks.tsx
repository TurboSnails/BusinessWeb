import React from 'react'
import { PageTitle } from '../components/ui/PageTabs'
import { Link } from 'react-router-dom'
import { ArrowRight, Download, FileText } from 'lucide-react'
import { READING_PATHS } from './bookReadingPaths'
import { Page } from '../components/ui'

// PDF 与书稿同源：book-慢即是快/正念投资.pdf（build_pdf.py 生成），发布时复制到 public/first-book/。
// 重新生成 PDF 后，同步更新页数和体积。
// 是否在「我的书」页展示 PDF 阅读/下载入口。暂不开放：改成 true 即恢复入口。
// 注意：隐藏入口不等于不可访问，public/first-book/ 下的 PDF 仍可被直接访问。
export const PDF_ENTRY_ENABLED = false

const BOOK_PDF = { file: '正念投资.pdf', pages: 235, sizeMB: '4.8' }

const BOOKS = [
  {
    id: 'slow-is-fast',
    title: '正念投资：普通人用规则代替盯盘的投资方法',
    description: `这本书先教你安排家里的钱。第一次读，进去选「${READING_PATHS[0].title}」。今天不用买卖。`,
    path: '/first-book/slow-is-fast',
    pdf: BOOK_PDF,
  },
]

const pdfUrl = (file: string): string => `${import.meta.env.BASE_URL}first-book/${encodeURIComponent(file)}`

export default function MyBooks({ showPdf = PDF_ENTRY_ENABLED }: { showPdf?: boolean }): JSX.Element {
  return (
    <Page>
      <PageTitle>我的书</PageTitle>
      <div className="ui-stack ui-stack--lg">
        {BOOKS.map(book => (
          <article key={book.id} className="book-card">
            <Link to={book.path} className="book-card__main">
              <span className="book-card__art" aria-hidden="true" />
              <h2 className="book-card__title">{book.title}</h2>
              <p className="book-card__desc">{book.description}</p>
              <span className="book-card__cta">
                选一条阅读路线 <ArrowRight size={16} />
              </span>
            </Link>

            {showPdf && (
              <aside className="book-card__pdf" aria-label="PDF 版">
                <FileText size={28} color="var(--accent-warm)" />
                <div className="book-card__pdf-title">PDF 版</div>
                <div className="book-card__pdf-meta">{book.pdf.pages} 页 · {book.pdf.sizeMB} MB</div>
                <p className="book-card__pdf-hint">版面固定，适合整本连续阅读，也方便离线保存。</p>
                <a
                  className="btn-primary"
                  href={pdfUrl(book.pdf.file)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <FileText size={16} aria-hidden="true" />阅读 PDF
                </a>
                <a
                  className="btn-ghost"
                  href={pdfUrl(book.pdf.file)}
                  download={book.pdf.file}
                >
                  <Download size={16} aria-hidden="true" />下载
                </a>
              </aside>
            )}
          </article>
        ))}
      </div>
    </Page>
  )
}
