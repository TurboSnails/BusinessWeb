import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Page, PageTabs, type TabItem } from '../components/ui'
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
import MethodNotes from '../features/ai-token-economics/MethodNotes'
import { AteNavProvider, type AteNavigate } from '../features/ai-token-economics/nav'
import { ATE_TABS, LEGACY_TABS, type AteTab } from '../features/ai-token-economics/tabIds'
import '../styles/ai-token-economics.css'

const TAB_ITEMS: TabItem<AteTab>[] = [
  { id: 'overview', label: '总览' },
  { id: 'usage', label: 'Token 用量', shortLabel: '用量', group: '需求' },
  { id: 'openrouter', label: 'OpenRouter 开发者渠道', shortLabel: 'OpenRouter', group: '需求' },
  { id: 'rivals', label: 'Claude 与 OpenAI 对比', shortLabel: 'Claude vs OpenAI', group: '需求' },
  { id: 'price', label: '价格与成本', group: '需求' },
  { id: 'middle', label: '推理与数据平台', shortLabel: '推理与数据平台', group: '产业链' },
  { id: 'cloud', label: 'AI 云与资本开支', shortLabel: 'AI 云', group: '产业链' },
  { id: 'gpu', label: 'GPU 租价', group: '产业链' },
  { id: 'memory', label: '内存价格', group: '产业链' },
  { id: 'labs', label: '前沿实验室', group: '产业链' },
  { id: 'invest', label: '投资建议', group: '结论' },
]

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
        if (el) { openAncestors(el); scrollToEl(el) } else scrollToEl(panelRef.current, false)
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
        <p className="ate-lead">Token 用量在各个公开窗口仍以每年数倍的速度增长，但企业样本最近几期明显减速；单价在跌，GPU 租价在涨。AI 云的增速与积压订单仍在上升，前沿实验室开始分化：Anthropic 增速回落，OpenAI 年化收入 9–11 月停在约 500 亿美元。</p>
        <p className="ate-note" role="note">公司数字附出处，未上市公司多为媒体援引；Ramp 是美国企业样本，花费按标价估算。研究参考，不构成买卖建议；口径与来源见页底「数据与方法」。</p>
      </header>

      <PageTabs label="分析维度" value={tab} onChange={t => navigate(t)} items={TAB_ITEMS} />

      <AteNavProvider value={navigate}>
        <div ref={panelRef} className="ate-tabpanel" role="tabpanel" id="ate-tabpanel" aria-label={TAB_ITEMS.find(t => t.id === tab)?.label}>
          {tab === 'overview' && <OverviewTab snapshot={snapshot} history={history} />}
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
        <MethodNotes snapshot={snapshot} />
      </AteNavProvider>
    </Page>
  )
}
