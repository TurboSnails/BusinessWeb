import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, PenLine, Unlock } from 'lucide-react'

/**
 * 站长工具条：只在已解锁时渲染（博客列表页）。访客页面不出现任何编辑入口；
 * 站长从 /blog/write 输入口令解锁。真正的权限由服务端校验口令，这里只是界面。
 */
export default function OwnerBar({ onLock, notice }: { onLock: () => void; notice?: string }): JSX.Element {
  return <div className="blog-owner" aria-label="站长操作">
    <span className="blog-owner__state"><Unlock size={15} aria-hidden="true" /> 已解锁<span className="blog-owner__more">编辑 · 能看到私密文章</span></span>
    <Link to="/blog/write" className="blog-owner__primary"><PenLine size={16} aria-hidden="true" /> 写文章</Link>
    <button type="button" onClick={onLock}><Lock size={15} aria-hidden="true" /> 锁定</button>
    {notice && <span role="alert" className="blog-owner__error">{notice}</span>}
  </div>
}

/** 输入编辑口令（编辑页未解锁时显示） */
export function UnlockForm({ busy, error, onUnlock }: { busy: boolean; error: string; onUnlock: (password: string) => Promise<boolean> }): JSX.Element {
  const [password, setPassword] = useState('')
  return <form className="blog-owner__form" onSubmit={async event => {
    event.preventDefault()
    if (await onUnlock(password)) setPassword('')
  }}>
    <label><span className="visually-hidden">编辑口令</span><input type="password" autoComplete="current-password" placeholder="输入编辑口令" value={password} onChange={e => setPassword(e.target.value)} required autoFocus /></label>
    <button type="submit" disabled={busy}>{busy ? '验证中…' : '解锁'}</button>
    {error && <span role="alert" className="blog-owner__error">{error}</span>}
  </form>
}
