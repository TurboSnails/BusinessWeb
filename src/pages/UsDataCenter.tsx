import React, { Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Page } from '../components/ui'
import { USDC_DEFAULT, USDC_GROUPS, USDC_ITEMS } from '../features/us-data-center/nav'
import '../features/us-data-center/us-data-center.css'

/** 美股数据中心：左侧功能清单（手机上为可横向滑动的分组条），右侧显示所选功能；所选项写进地址 ?tab= */
export default function UsDataCenter(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const current = USDC_ITEMS.find(item => item.id === requested) ?? USDC_ITEMS.find(item => item.id === USDC_DEFAULT)!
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
      <h1>美股数据中心</h1>
      <p>个股分析、当日异动、板块轮动、期权与资金、公司事件和资讯放在一处，全部用公开数据。点击股票代码可以继续查个股。</p>
    </header>
    <div className="usdc-shell">
      <nav className="usdc-nav" aria-label="美股数据中心功能">
        {USDC_GROUPS.filter(g => g.items.length > 0).map(group => (
          <div key={group.id} className="usdc-nav__group">
            <p className="usdc-nav__label">{group.label}</p>
            <ul className="usdc-nav__list">
              {group.items.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="usdc-nav__item"
                    aria-current={item.id === current.id ? 'page' : undefined}
                    onClick={() => select(item.id)}
                    data-testid={`usdc-nav-${item.id}`}
                  >
                    {item.icon}<span>{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <section className="usdc-main" aria-labelledby="usdc-main-title" data-testid={`usdc-panel-${current.id}`}>
        <header className="usdc-main__head">
          <h2 id="usdc-main-title">{current.label}</h2>
          <p>{current.hint}</p>
        </header>
        <Suspense fallback={<p className="usdc-status" role="status">加载中…</p>}>
          {current.render()}
        </Suspense>
      </section>
    </div>
    <footer className="usdc-footer">数据仅供参考，不构成买卖建议。</footer>
  </Page>
}
