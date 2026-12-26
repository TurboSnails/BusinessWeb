import React, { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Page } from '../components/ui'
import { USDC_DEFAULT, USDC_GROUPS, USDC_ITEMS, USDC_STARTERS, type UsdcGroup } from '../features/us-data-center/nav'
import '../features/us-data-center/us-data-center.css'

const GROUPS = USDC_GROUPS.filter(group => group.items.length > 0)

/** 手机 / 窄屏导航：先选分组（换行排列，不横向滚动），再在组内选功能 */
function CompactNav({ currentId, currentGroup, onSelect }: { currentId: string; currentGroup: UsdcGroup; onSelect: (id: string) => void }): JSX.Element {
  const [openId, setOpenId] = useState(currentGroup.id)
  // 换了功能（含从「新手先看」或桌面清单切换）时，分组跟着回到当前功能所在的组
  useEffect(() => setOpenId(currentGroup.id), [currentGroup.id, currentId])
  const open = GROUPS.find(group => group.id === openId) ?? currentGroup
  return <div className="usdc-mnav">
    <div className="usdc-mnav__groups" role="group" aria-label="功能分组">
      {GROUPS.map(group => <button key={group.id} type="button" aria-pressed={group.id === open.id} onClick={() => setOpenId(group.id)}
        className={group.id === currentGroup.id ? 'has-current' : undefined}>
        {group.label}{group.advanced && <span className="usdc-nav__adv">进阶</span>}
      </button>)}
    </div>
    <p className="usdc-mnav__blurb">{open.blurb}</p>
    <ul className="usdc-mnav__items" aria-label={`${open.label}里的功能`}>
      {open.items.map(item => <li key={item.id}>
        <button type="button" aria-current={item.id === currentId ? 'page' : undefined} onClick={() => onSelect(item.id)} data-testid={`usdc-mnav-${item.id}`}>
          {item.icon}<span>{item.label}</span>
        </button>
      </li>)}
    </ul>
  </div>
}

/** 美股数据中心：左侧功能清单（窄屏为「分组 + 组内功能」两级按钮），右侧显示所选功能；所选项写进地址 ?tab= */
export default function UsDataCenter(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const [showMovers, setShowMovers] = useState(false)
  const requested = params.get('tab')
  const current = USDC_ITEMS.find(item => item.id === requested) ?? USDC_ITEMS.find(item => item.id === USDC_DEFAULT)!
  const currentGroup = GROUPS.find(group => group.items.includes(current))!
  useEffect(() => {
    if (!showMovers || current.id !== 'movers') return
    const results = document.getElementById('usdc-movers-results')
    results?.focus({ preventScroll: true })
    results?.scrollIntoView?.({ block: 'start' })
    setShowMovers(false)
  }, [showMovers, current.id])
  const select = (id: string): void => {
    if (id === current.id) return
    setParams(previous => {
      const updated = new URLSearchParams(previous)
      if (id === USDC_DEFAULT) updated.delete('tab')
      else updated.set('tab', id)
      return updated
    })
  }
  return <Page className="usdc-page">
    <header className="usdc-hero">
      <p className="usdc-eyebrow">美股 · 公开数据中心</p>
      <h1 className="visually-hidden">美股数据中心</h1>
      <p>个股分析、当日异动、板块轮动、期权与资金、公司事件和资讯放在一处，全部用公开数据。点击股票代码可以继续查个股。</p>
      <div className="usdc-start" role="group" aria-label="新手先看">
        <span className="usdc-start__label">新手先看</span>
        {USDC_STARTERS.map(starter => {
          const item = USDC_ITEMS.find(entry => entry.id === starter.id)
          if (!item) return null
          return <button key={starter.id} type="button" className="usdc-start__btn" aria-current={item.id === current.id ? 'page' : undefined} onClick={() => {
            select(item.id)
            if (item.id === 'movers') setShowMovers(true)
          }}>
            <span>{starter.question}</span><strong>{item.label}<ArrowRight size={14} aria-hidden="true" /></strong>
          </button>
        })}
      </div>
    </header>
    <div className="usdc-shell">
      <nav className="usdc-nav" aria-label="美股数据中心功能">
        <CompactNav currentId={current.id} currentGroup={currentGroup} onSelect={select} />
        <div className="usdc-nav__full">
          {GROUPS.map(group => (
            <div key={group.id} className="usdc-nav__group">
              <p className="usdc-nav__label">{group.label}{group.advanced && <span className="usdc-nav__adv">进阶</span>}</p>
              <p className="usdc-nav__blurb">{group.blurb}</p>
              <ul className="usdc-nav__list">
                {group.items.map(item => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="usdc-nav__item"
                      aria-current={item.id === current.id ? 'page' : undefined}
                      onClick={() => select(item.id)}
                      title={item.hint}
                      data-testid={`usdc-nav-${item.id}`}
                    >
                      {item.icon}<span>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      <section className="usdc-main" aria-label={current.label} data-testid={`usdc-panel-${current.id}`}>
        {current.pageHead
          ? <header className="usdc-main__head">
            <h2>{current.label}</h2>
            <p>{current.hint}</p>
          </header>
          : <p className="usdc-main__crumb"><span>{currentGroup.label}</span> › {current.label}</p>}
        <Suspense fallback={<p className="usdc-status" role="status">正在打开「{current.label}」…</p>}>
          {current.render()}
        </Suspense>
      </section>
    </div>
    <footer className="usdc-footer">数据仅供参考，不构成买卖建议。</footer>
  </Page>
}
