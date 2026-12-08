import React from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { Note, Page } from '../components/ui'
import { useCommandPalette } from '../components/CommandPalette'

export default function NotFound(): JSX.Element {
  const palette = useCommandPalette()
  return (
    <Page className="animate-fade-in not-found">
      <header className="page-head">
        <h1>这一页走丢了</h1>
        <p>链接可能写错了，也可能是我把这一页搬了家、忘了留新地址。</p>
      </header>
      <Note>
        <p>这个站页面多，我自己也常找不到东西。最快的办法是搜一下，标题、正文和公司名都能搜到。</p>
      </Note>
      <div className="hero__actions ui-cluster">
        <button type="button" className="btn-primary not-found__search" onClick={palette.open}>
          <Search size={16} aria-hidden="true" />搜一下
        </button>
        <Link to="/" className="btn-ghost">回到首页</Link>
        <Link to="/first-book" className="btn-ghost">去看《正念投资》</Link>
      </div>
    </Page>
  )
}
