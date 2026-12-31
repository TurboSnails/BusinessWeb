import React from 'react'
import { useSearchParams } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { Page, PageTabs } from '../components/ui'
import { EvidenceTab } from '../features/fundamental-quant/evidence/EvidenceTab'
import { ForwardTab } from '../features/fundamental-quant/forward/ForwardTab'
import { HandbookTab } from '../features/fundamental-quant/screen/HandbookTab'
import { ScreenPanel } from '../features/fundamental-quant/screen/ScreenTab'
import { StrategiesTab } from '../features/fundamental-quant/strategies/StrategiesTab'
import { FQ_TAB_META } from '../features/fundamental-quant/tabMeta'
import '../styles/fundamental-quant.css'

const TABS = FQ_TAB_META

type TabId = typeof TABS[number]['id']
const TAB_IDS: TabId[] = TABS.map(t => t.id)

function resolveTab(params: URLSearchParams): TabId {
  const raw = params.get('tab')
  if (raw && (TAB_IDS as string[]).includes(raw)) return raw as TabId
  // 旧深链 ?q= / ?category= 落到方法手册
  if (params.has('q') || params.has('category')) return 'handbook'
  return 'screen'
}

export default function FundamentalQuant(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const tab = resolveTab(params)

  const setTab = (next: TabId): void => {
    const nextParams = new URLSearchParams(params)
    if (next === 'screen') nextParams.delete('tab')
    else nextParams.set('tab', next)
    setParams(nextParams, { replace: true })
  }

  return (
    <Page className="fq-page">
      <h1 className="visually-hidden">基本面量化</h1>
      <p>美股财务筛选见 <Link to="/invest/screener">全市场选股</Link>。</p>
      <PageTabs label="基本面量化栏目" value={tab} onChange={setTab} items={[...TABS]} />

      <div className="fq-tabpanel" role="tabpanel" aria-label={TABS.find(t => t.id === tab)?.label}>
        {tab === 'screen' && <ScreenPanel />}
        {tab === 'evidence' && <EvidenceTab />}
        {tab === 'strategies' && <StrategiesTab />}
        {tab === 'forward' && <ForwardTab />}
        {tab === 'handbook' && <HandbookTab />}
      </div>
    </Page>
  )
}
