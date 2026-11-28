import { useEffect } from 'react'
import { Page } from './ui'
import { withBase } from '../data/notesLinks'

/**
 * 把旧的前端路由整页跳到站内静态页（如 /etf-review → Train 策略 /train/lab/etf-review/）。
 * 静态页不属于 SPA 路由，不能用 <Navigate>；跳转地址按部署 base 补前缀（GitHub Pages 为 /BusinessWeb/）。
 */
export default function StaticPageRedirect({ to }: { to: string }) {
  const target = withBase(to)
  useEffect(() => { window.location.replace(target) }, [target])
  return <Page><p>页面已迁移，正在前往 <a href={target}>新地址</a>…</p></Page>
}
