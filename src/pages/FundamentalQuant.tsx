import React from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen } from 'lucide-react'
import { Page, PageTabs } from '../components/ui'
import { EvidenceTab } from '../features/fundamental-quant/evidence/EvidenceTab'
import { ForwardTab } from '../features/fundamental-quant/forward/ForwardTab'
import { HandbookTab } from '../features/fundamental-quant/screen/HandbookTab'
import { ScreenPanel } from '../features/fundamental-quant/screen/ScreenTab'
import { StrategiesTab } from '../features/fundamental-quant/strategies/StrategiesTab'
import '../styles/fundamental-quant.css'

const TABS = [
  { id: 'screen', label: '选股器' },
  { id: 'evidence', label: '因子证据' },
  { id: 'strategies', label: '策略回测' },
  { id: 'forward', label: '前推跟踪' },
  { id: 'handbook', label: '方法手册' },
] as const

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
      <header className="fq-header">
        <div>
          <h1 className="visually-hidden">基本面量化</h1>
          <p className="fq-lead">用事先写定的规则给全 A 股打分，并公开每条规则的历史证据。</p>
        </div>
        <aside className="fq-status" aria-label="数据与使用说明">
          <BookOpen size={22} aria-hidden="true" />
          <strong>基本面量化工作台</strong>
          <p>规则排序用于缩小研究范围，不是买入建议。</p>
          <small>选股快照的数据日期见选股器页签。</small>
        </aside>
      </header>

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
