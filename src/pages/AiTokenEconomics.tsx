import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Page, type TabItem } from '../components/ui'
import GroupedPageTabs from '../components/invest-trail/GroupedPageTabs'
import { AI_TOKEN_GROUP_OF } from '../features/invest-depth/groups'
import RelatedLinks from '../features/invest-depth/RelatedLinks'
import { relatedForIndustry, relatedForTrend, type RelatedLink } from '../features/invest-depth/relations'
import { useLatestSnapshot } from '../features/ai-token-economics/useLatestSnapshot'
import OverviewTab from '../features/ai-token-economics/tabs/OverviewTab'
import UsageTab from '../features/ai-token-economics/tabs/UsageTab'
import OpenRouterTab from '../features/ai-token-economics/tabs/OpenRouterTab'
import RivalsTab from '../features/ai-token-economics/tabs/RivalsTab'
import PriceTab from '../features/ai-token-economics/tabs/PriceTab'
import MiddleTab from '../features/ai-token-economics/tabs/MiddleTab'
import CloudTab from '../features/ai-token-economics/tabs/CloudTab'
import GpuRentTab from '../features/ai-token-economics/tabs/GpuRentTab'
import MemoryTab from '../features/ai-token-economics/tabs/MemoryTab'
import LabsTab from '../features/ai-token-economics/tabs/LabsTab'
import InvestTab from '../features/ai-token-economics/tabs/InvestTab'
import PlainOverview from '../features/ai-token-economics/PlainOverview'
import { openFold } from '../components/PlainFold'
import MethodNotes from '../features/ai-token-economics/MethodNotes'
import { AteNavProvider, type AteNavigate } from '../features/ai-token-economics/nav'
import { ATE_TABS, LEGACY_TABS, type AteTab } from '../features/ai-token-economics/tabIds'
import { ATE_TAB_META } from '../features/ai-token-economics/tabMeta'
import '../styles/ai-token-economics.css'

/** 总览 / 需求与价格 / 产业链 / 研究结论四组，十一个页签 id 与 ?tab= 不变；窄屏先列出四组再展开组内页签 */
const TAB_ITEMS: TabItem<AteTab>[] = ATE_TAB_META.map(({ id, label, shortLabel }) => ({ id, label, shortLabel, group: AI_TOKEN_GROUP_OF[id] }))

/** 总览的长摘要：总览页收在「四个问题的答案」里 */
const LEAD = 'Token 用量在各个公开窗口仍以每年数倍的速度增长，但企业样本最近几期明显减速；单价在跌，GPU 租价在涨。AI 云的增速与积压订单仍在上升，前沿实验室开始分化：Anthropic 增速回落，OpenAI 年化收入 9–11 月停在约 500 亿美元。'

/** 页头的相关栏目：AI 算力 / AI 应用的产业格局与主题研究，加 AI 中线题材（本页自己的链接去掉） */
const HEADER_LINKS: RelatedLink[] = [...relatedForIndustry('ai'), ...relatedForIndustry('aiapp'), ...relatedForTrend('ai'), ...relatedForTrend('aiapp')]
  .filter((l, i, all) => l.kind !== 'AI Token' && all.findIndex(o => o.to === l.to) === i)

/** 吸顶的站点头与页签栏高度，滚动定位时留出 */
const STICKY_OFFSET = 112

/** 地址里的锚点：解码失败或找不到元素时返回 null */
function hashTarget(hash: string): HTMLElement | null {
  if (!hash || hash.length < 2) return null
  try { return document.getElementById(decodeURIComponent(hash.slice(1))) } catch { return null }
}

/** 目标在折叠块里时先展开它的所有祖先 details */
function openAncestors(el: HTMLElement): void {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) if (n instanceof HTMLDetailsElement) n.open = true
}

function scrollToEl(el: Element | null, smooth = true): void {
  if (!el) return
  const top = el.getBoundingClientRect().top + window.scrollY - STICKY_OFFSET
  window.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
}

export default function AiTokenEconomics(): JSX.Element {
  const { snapshot, saved, history, state, refresh } = useLatestSnapshot()
  const location = useLocation()
  const routerNavigate = useNavigate()
  const raw = new URLSearchParams(location.search).get('tab') ?? ''
  const tab: AteTab = (ATE_TABS as readonly string[]).includes(raw) ? raw as AteTab : 'overview'
  const panelRef = useRef<HTMLDivElement | null>(null)
  const pendingScroll = useRef<'panel' | 'hash' | null>(location.hash ? 'hash' : null)

  // 旧页签 id（改版前的链接）换到新位置
  const legacy = LEGACY_TABS[raw]
  useEffect(() => {
    if (!legacy) return
    const next = new URLSearchParams(location.search)
    if (legacy.tab === 'overview') next.delete('tab'); else next.set('tab', legacy.tab)
    if (legacy.seg) next.set('seg', legacy.seg)
    pendingScroll.current = legacy.section || location.hash ? 'hash' : pendingScroll.current
    routerNavigate({ search: next.toString() ? `?${next}` : '', hash: legacy.section ? `#${legacy.section}` : location.hash }, { replace: true })
  }, [legacy, location.search, location.hash, routerNavigate])

  const navigate: AteNavigate = useCallback((next, target = {}) => {
    const currentSeg = new URLSearchParams(location.search).get('seg') ?? undefined
    // 重复点当前页签不写历史；只是回到页签顶部
    if (next === tab && !target.section && (!target.seg || target.seg === currentSeg)) {
      const panel = panelRef.current
      if (panel && panel.getBoundingClientRect().top < STICKY_OFFSET) scrollToEl(panel, false)
      return
    }
    const sp = new URLSearchParams(location.search)
    if (next === 'overview') sp.delete('tab'); else sp.set('tab', next)
    if (target.seg) sp.set('seg', target.seg); else if (next !== 'middle') sp.delete('seg')
    pendingScroll.current = target.section ? 'hash' : 'panel'
    routerNavigate({ search: sp.toString() ? `?${sp}` : '', hash: target.section ? `#${target.section}` : '' })
  }, [location.search, routerNavigate, tab])

  // 切页签或跳到某节之后：有锚点就滚到锚点；否则若面板顶部已滚出视口，回到面板顶部
  useLayoutEffect(() => {
    const mode = pendingScroll.current
    if (!mode) return
    pendingScroll.current = null
    if (mode === 'hash' && location.hash) {
      requestAnimationFrame(() => {
        const el = hashTarget(location.hash)
        if (el) { openAncestors(el); openFold(el.id); scrollToEl(el) } else scrollToEl(panelRef.current, false)
      })
      return
    }
    const panel = panelRef.current
    if (panel && panel.getBoundingClientRect().top < STICKY_OFFSET) scrollToEl(panel, false)
  }, [tab, location.search, location.hash])

  return (
    <Page className="ate-page" variant="reading">
      <header className="ate-header">
        <h1>AI Token：价格、需求与产业链增速</h1>
      </header>

      <GroupedPageTabs label="分析维度" value={tab} onChange={t => navigate(t)} items={TAB_ITEMS} />

      {/* 总览先出大白话卡片；投资建议页签自己有结论卡；其余页签把摘要折叠 */}
      {tab !== 'invest' && (
        <div className="ate-intro">
          {tab === 'overview'
            ? <PlainOverview snapshot={snapshot} history={history} />
            : <details className="ate-intro__more"><summary>总览摘要</summary><p className="ate-lead">{LEAD}</p></details>}
        </div>
      )}

      <AteNavProvider value={navigate}>
        <div ref={panelRef} className="ate-tabpanel" role="tabpanel" id="ate-tabpanel" aria-label={TAB_ITEMS.find(t => t.id === tab)?.label}>
          {tab === 'overview' && <OverviewTab snapshot={snapshot} history={history} lead={LEAD} />}
          {tab === 'usage' && <UsageTab history={history} />}
          {tab === 'openrouter' && <OpenRouterTab />}
          {tab === 'rivals' && <RivalsTab snapshot={snapshot} history={history} />}
          {tab === 'price' && <PriceTab snapshot={snapshot} saved={saved} history={history} state={state} refresh={() => { void refresh() }} />}
          {tab === 'middle' && <MiddleTab />}
          {tab === 'cloud' && <CloudTab />}
          {tab === 'gpu' && <GpuRentTab />}
          {tab === 'memory' && <MemoryTab />}
          {tab === 'labs' && <LabsTab history={history} />}
          {tab === 'invest' && <InvestTab snapshot={snapshot} />}
        </div>
        <div className="ate-intro">
          <p className="ate-note" role="note">公司的数字都写了出处，没上市的公司多半是媒体报道的。企业花钱的数据只来自美国一批公司。这里只供研究，不是买卖建议。</p>
          <RelatedLinks links={HEADER_LINKS} />
        </div>
        <MethodNotes snapshot={snapshot} />
      </AteNavProvider>
    </Page>
  )
}
