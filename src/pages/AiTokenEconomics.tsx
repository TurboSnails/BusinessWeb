import React from 'react'
import { Page, PageTabs, type TabItem } from '../components/ui'
import { useUrlTab } from '../hooks/useUrlTab'
import { useLatestSnapshot } from '../features/ai-token-economics/useLatestSnapshot'
import OverviewTab from '../features/ai-token-economics/tabs/OverviewTab'
import UsageTab from '../features/ai-token-economics/tabs/UsageTab'
import OpenRouterTab from '../features/ai-token-economics/tabs/OpenRouterTab'
import RivalsTab from '../features/ai-token-economics/tabs/RivalsTab'
import PriceTab from '../features/ai-token-economics/tabs/PriceTab'
import InferenceTab from '../features/ai-token-economics/tabs/InferenceTab'
import DataPlatformTab from '../features/ai-token-economics/tabs/DataPlatformTab'
import CloudTab from '../features/ai-token-economics/tabs/CloudTab'
import LabsTab from '../features/ai-token-economics/tabs/LabsTab'
import MarginTab from '../features/ai-token-economics/tabs/MarginTab'
import { INDUSTRY_META } from '../features/ai-token-economics/industry'
import { ATE_TABS, type AteTab } from '../features/ai-token-economics/tabIds'
import '../styles/ai-token-economics.css'

const TAB_ITEMS: TabItem<AteTab>[] = [
  { id: 'overview', label: '总览' },
  { id: 'usage', label: 'Token 用量', group: '需求' },
  { id: 'openrouter', label: 'OpenRouter 开发者渠道', shortLabel: 'OpenRouter', group: '需求' },
  { id: 'rivals', label: 'Claude 与 OpenAI 对比', shortLabel: 'Claude vs OpenAI', group: '需求' },
  { id: 'price', label: '价格', group: '需求' },
  { id: 'inference', label: '推理平台 · Fireworks / Baseten', shortLabel: '推理平台', group: '产业链' },
  { id: 'data', label: '数据平台 · Databricks / Snowflake', shortLabel: '数据平台', group: '产业链' },
  { id: 'cloud', label: 'AI 云与资本开支', shortLabel: 'AI 云', group: '产业链' },
  { id: 'labs', label: '前沿实验室', group: '产业链' },
  { id: 'margin', label: '利润与跟踪', group: '结论' },
]

export default function AiTokenEconomics(): JSX.Element {
  const { snapshot, saved, history, state, refresh } = useLatestSnapshot()
  const [tab, setTab] = useUrlTab<AteTab>('tab', ATE_TABS, 'overview', { replace: false })
  return (
    <Page className="ate-page" variant="reading">
      <header className="ate-header">
        <h1>AI Token：价格、需求与产业链增速</h1>
        <p className="ate-lead">Token 用量仍以每年数倍的速度增长，单价在跌、客户总支出仍在涨；AI 云的增速与积压订单还在加速，推理平台和数据平台也被带动。最先放慢的是前沿实验室：Anthropic 增速回落，OpenAI 年化收入 9–11 月停在约 500 亿美元。</p>
        <p className="ate-note" role="note">
          最初整理自 2026-10-25 的一段 AI 对话，2026-11-28 按最新数据刷新，2026-12-01 补充时间序列，{INDUSTRY_META.retrievedAt} 加入推理平台（Fireworks、Baseten）、数据平台（Databricks、Snowflake）、AI 云与前沿实验室的公开数据。Ramp 的数字（用量、支出、综合单价、份额）由脚本直接解析自 Ramp AI Index 页面；公司数字来自财报、新闻稿、招股书与主要媒体报道，每条附出处；未上市公司的年化收入多为媒体援引知情人士，标明来源类型。仍标“对话所述”的条目没有找到原始来源，标为“可复算”的值由页面内公式推出。研究参考，不构成买卖建议。
        </p>
      </header>

      <PageTabs label="分析维度" value={tab} onChange={setTab} items={TAB_ITEMS} />

      <div className="ate-tabpanel" role="tabpanel" aria-label={TAB_ITEMS.find(t => t.id === tab)?.label}>
        {tab === 'overview' && <OverviewTab snapshot={snapshot} onNavigate={setTab} />}
        {tab === 'usage' && <UsageTab onNavigate={setTab} />}
        {tab === 'openrouter' && <OpenRouterTab />}
        {tab === 'rivals' && <RivalsTab snapshot={snapshot} history={history} />}
        {tab === 'price' && <PriceTab snapshot={snapshot} saved={saved} history={history} state={state} refresh={() => { void refresh() }} />}
        {tab === 'inference' && <InferenceTab />}
        {tab === 'data' && <DataPlatformTab />}
        {tab === 'cloud' && <CloudTab />}
        {tab === 'labs' && <LabsTab history={history} />}
        {tab === 'margin' && <MarginTab snapshot={snapshot} />}
      </div>
    </Page>
  )
}
