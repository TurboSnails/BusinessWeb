import React from 'react'
import SmartLink from '../SmartLink'

const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')

/**
 * EntryCard -- 入口卡片（`ss-entry`）。
 *
 * 整卡可点：标题链接的 `::after` 铺满卡片。页签链接在其上，不嵌套 `<a>`。
 * 站内链接用 SmartLink（自动区分 SPA / 静态页）。
 *
 * @param icon      左侧图标（ReactNode，通常 lucide-react 组件）
 * @param title     标题文字
 * @param titleHref 标题链接地址
 * @param desc      一句说明
 * @param tabs      可选页签链接 [{label, to}]
 * @param main      主入口变体（占两格、底色略深）
 * @param count     可选计数（如 '6 家'）
 * @param wide      是否占两列（ss-grid__wide）
 */
export function EntryCard({ icon, title, titleHref, desc, tabs, main, count, wide }: {
  icon: React.ReactNode
  title: React.ReactNode
  titleHref: string
  desc?: React.ReactNode
  tabs?: Array<{ label: string; to: string }>
  main?: boolean
  count?: React.ReactNode
  wide?: boolean
}): JSX.Element {
  return (
    <li className={cx((wide ?? main) && 'ss-grid__wide')}>
      <div className={cx('ss-entry', main && 'ss-entry--main')}>
        <span className="ss-entry__icon" aria-hidden="true">{icon}</span>
        <span>
          <SmartLink to={titleHref} className="ss-entry__title">
            {title}
            {count && <span className="ss-entry__count">{count}</span>}
          </SmartLink>
          {desc && <span className="ss-entry__desc">{desc}</span>}
          {tabs && tabs.length > 0 && (
            <span className="ss-entry__tabs">
              {tabs.map(t => <SmartLink key={t.to} to={t.to}>{t.label}</SmartLink>)}
            </span>
          )}
        </span>
      </div>
    </li>
  )
}
