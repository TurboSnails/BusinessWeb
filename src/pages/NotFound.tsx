import React from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { InkHero, Page } from '../components/ui'
import { useCommandPalette } from '../components/CommandPalette'

export default function NotFound(): JSX.Element {
  const palette = useCommandPalette()
  return (
    <Page className="animate-fade-in not-found">
      <InkHero
        variant="sub"
        artwork="lost"
        title="这一页走丢了"
        line="链接可能写错了，也可能是我把这一页搬了家、忘了留新地址。"
        hand="可以试试搜索标题、正文或公司名。"
      />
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
