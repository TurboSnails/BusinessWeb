import { Component, useCallback, useEffect, useState, type ReactNode } from 'react'
import disclosures from '../../data/details/adrUnitSources.json'
import type { CompanyValuation } from '../company-valuation/model'
import {
  collectCompanySources,
  withCompanyFilings,
  loadFutureTrendsCatalog,
  type CatalogFile,
  type CompanySourcesView,
} from './companySources.ts'
import { FileText } from 'lucide-react'
import { FoldSummary } from '../../components/research/CompanyFold'
import './companySources.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; catalog: CatalogFile }
  | { status: 'error'; message: string }

function useCatalog(): { state: LoadState; retry: () => void } {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    loadFutureTrendsCatalog().then(
      catalog => { if (alive) setState({ status: 'ready', catalog }) },
      (e: unknown) => {
        if (!alive) return
        const message = e instanceof Error && e.message ? e.message : '一手资料目录加载失败'
        setState({ status: 'error', message })
      },
    )
    return () => { alive = false }
  }, [nonce])
  const retry = useCallback(() => { setState({ status: 'loading' }); setNonce(n => n + 1) }, [])
  return { state, retry }
}

function SourceList({ view }: { view: ReturnType<typeof withCompanyFilings> }) {
  if (view.items.length === 0) {
    return (
      <p className="cd-cs__status" role="status">
        暂无与该证券身份严格匹配的一手资料。
      </p>
    )
  }
  return (
    <>
      <p className="cd-cs__lead" role="note">
        研究引用的公告和产品资料，不保证最新。点击标题可查看原文。
        {view.asOf ? ` 目录数据日 ${view.asOf}` : ''}
        {view.updatedAt ? ` · 更新 ${view.updatedAt}` : ''}。
      </p>
      <ul className="cd-cs__list">
        {view.items.map(item => (
          <li key={item.url} className={`cd-cs__item is-${item.sourceClass}`}>
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="cd-cs__link">
              {item.title}
            </a>
            <div className="cd-cs__meta">
              <span className="cd-cs__tag">{item.originLabel}</span>
              <span className="cd-cs__where">{item.trendName} · {item.link}</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

type SourceProps = { market: string; code: string; valuation?: Pick<CompanyValuation, 'market' | 'code' | 'sources'> }

function Body({ market, code, valuation }: SourceProps) {
  const { state, retry } = useCatalog()
  if (state.status === 'loading') {
    return <p className="cd-cs__status" role="status">一手资料加载中…</p>
  }
  if (state.status === 'error') {
    return (
      <p className="cd-cs__status is-error" role="alert">
        {state.message}，不影响本页其他内容。
        <button type="button" onClick={retry}>重试</button>
      </p>
    )
  }
  const view: CompanySourcesView = collectCompanySources(state.catalog, market, code)
  const unit = market === 'adr' ? Object.entries(disclosures.units).find(([ticker]) => ticker === code)?.[1] : undefined
  const sources = valuation?.market === market && valuation.code === code ? valuation.sources : []
  return <SourceList view={withCompanyFilings(view, sources, unit)} />
}

/** 隔离渲染异常：本卡片出错只显示自己的提示，不拖垮公司研究页 */
class Isolate extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <p className="cd-cs__status is-error" role="alert">一手资料暂时无法显示，不影响本页其他内容。</p>
      : this.props.children
  }
}

function CompanySourcesInner({ market, code, valuation }: SourceProps) {
  const [openedOnce, setOpenedOnce] = useState(false)
  return (
    <details
      id="cd-company-sources"
      data-cd-title="一手资料"
      className="rf-panel rf-fold cd-fold rn-card cd-cs"
      onToggle={e => { if (e.currentTarget.open) setOpenedOnce(true) }}
    >
      <FoldSummary title="一手资料" icon={FileText} summary={valuation?.sources.length ? `估值引用 ${valuation.sources.length} 份资料，另有研究引用的公告和产品资料` : '研究引用的公告、财报原件和产品资料'} />
      <div className="rf-fold__body">
        {openedOnce && (
          <Isolate>
            <Body market={market} code={code} valuation={valuation} />
          </Isolate>
        )}
      </div>
    </details>
  )
}

/** 个股研究中心 · 一手资料折叠区；首次展开才挂载 Body 拉 catalog，收起后保留 */
export function CompanySources({ market, code, valuation }: SourceProps) {
  if (!market?.trim() || !code?.trim()) return null
  return <CompanySourcesInner key={`${market}:${code}`} market={market} code={code} valuation={valuation} />
}
