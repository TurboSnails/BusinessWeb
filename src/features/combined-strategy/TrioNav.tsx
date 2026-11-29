import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { findInvestEntry } from '../../data/siteMap'
import '../../styles/trio-nav.css'

// 组药丸已有综合策略 / 宏观攻守 / 市场雷达；这里只留药丸里没有的两项（M10 / L9）
const LINKS = [
  { path: '/invest/verified', role: '已通过', name: '通过检验' },
  { path: '/invest/strategy-lab', role: '研究记录', name: '研究中' },
] as const

function isCurrent(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** 当前页的同组药丸（SectionChrome）已含这两项时，本导航与药丸重复 */
export function trioRedundantWithPills(pathname: string): boolean {
  const group = findInvestEntry(pathname)?.group
  if (!group || group.links.length < 2) return false
  return LINKS.every(item => group.links.some(l => l.path === item.path))
}

/** 通过检验、研究中互链；当前页 aria-current + 选中态。研究中 / 通过检验页窄屏收起（与药丸重复，见 trio-nav.css） */
export default function TrioNav(): JSX.Element {
  const { pathname } = useLocation()
  const redundant = trioRedundantWithPills(pathname)

  return (
    <nav className={redundant ? 'trio-nav trio-nav--redundant' : 'trio-nav'} aria-label="策略相关页面">
      <ul className="trio-nav__list">
        {LINKS.map(item => {
          const current = isCurrent(pathname, item.path)
          return (
            <li key={item.path}>
              <Link
                to={item.path}
                className={current ? 'trio-nav__link is-current' : 'trio-nav__link'}
                aria-current={current ? 'page' : undefined}
                aria-label={`${item.role} · ${item.name}`}
              >
                <span className="trio-nav__role">{item.role}</span>
                <span className="trio-nav__name">{item.name}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
