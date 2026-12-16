import React from 'react'
import { Link } from 'react-router-dom'

declare const __BUILD_TIME__: string

const LINKS = [
  { to: '/about', label: '关于我' },
  { to: '/first-book', label: '我的书' },
  { to: '/directory', label: '全站目录' },
  { to: '/explore', label: '互动地图' },
  { to: '/knowledge', label: '知识图谱' },
]

/** 页脚：像信末的落款——一句座右铭、署名、几个常去的地方，再是免责与更新时间 */
export default function Footer(): JSX.Element {
  const built = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : new Date().toLocaleDateString('zh-CN')
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__sign">
          <p className="site-footer__motto">上班，是为了有一天不上班；<br />生活，从来不该被工作定义。</p>
          <p className="site-footer__name">—— Live，一个普通程序员的投资与生活笔记</p>
        </div>
        <nav className="site-footer__links" aria-label="页脚链接">
          {LINKS.map(l => <Link key={l.to} to={l.to}>{l.label}</Link>)}
        </nav>
        <div className="site-footer__meta">
          <p className="site-footer__note">本站内容仅为个人研究与方法讨论，不构成任何投资建议。</p>
          <p className="site-footer__build">网站构建于 {built}</p>
        </div>
      </div>
    </footer>
  )
}
