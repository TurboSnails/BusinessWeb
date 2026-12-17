import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SOURCES } from '../../pages/IndustryLandscape.data'
import { TREND_TABS } from '../../pages/FutureTrends.data'
import { TRENDS } from '../../data/futureTrends'
import { MID_TERM_THEMES } from '../../data/midTermThemes'
import { ATE_TABS } from '../ai-token-economics/tabIds'
import IndustryLandscape from '../../pages/IndustryLandscape'
import FutureTrends from '../../pages/FutureTrends'
import AiTokenEconomics from '../../pages/AiTokenEconomics'
import {
  AI_TOKEN_GROUP_OF, INDUSTRY_GROUP_OF, INDUSTRY_GROUP_ORDER, TREND_GROUP_OF, TREND_GROUP_ORDER, groupTabItems,
} from './groups'
import { INDUSTRY_LABEL, INDUSTRY_RELATION, MID_THEME_LINKS, TREND_LABEL, TREND_RELATION, relatedForIndustry, relatedForTrend } from './relations'
import ReportToc, { inDocumentOrder, openFoldFor } from './ReportToc'
import FutureTrendCompany from '../../pages/FutureTrendCompany'
import { Route, Routes } from 'react-router-dom'
import { readFileSync } from 'node:fs'

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); vi.unstubAllGlobals() })
function Where(): JSX.Element { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search + l.hash}</output> }
const at = (path: string, ui: JSX.Element) => render(<MemoryRouter initialEntries={[path]}>{ui}<Where /></MemoryRouter>)
const groupButtons = (name: string) => within(screen.getByRole('group', { name })).getAllByRole('button').map(b => b.textContent)

describe('分组覆盖', () => {
  it('产业格局：18 份资料树与主题研究卡都有分组，分组顺序里没有空组', () => {
    const ids = [...Object.keys(SOURCES), 'cards']
    expect(ids).toHaveLength(19)
    expect(Object.keys(INDUSTRY_GROUP_OF).sort()).toEqual([...ids].sort())
    for (const g of INDUSTRY_GROUP_ORDER) expect(Object.values(INDUSTRY_GROUP_OF)).toContain(g)
    for (const g of Object.values(INDUSTRY_GROUP_OF)) expect(INDUSTRY_GROUP_ORDER).toContain(g)
  })
  it('主题研究：12 个入口都有分组，核心排第一', () => {
    const ids = TREND_TABS.map(t => t.id)
    expect(ids).toHaveLength(12)
    for (const id of ids) expect(TREND_GROUP_OF[id], id).toBeTruthy()
    expect(Object.keys(TREND_GROUP_OF).sort()).toEqual([...ids].sort())
    for (const g of Object.values(TREND_GROUP_OF)) expect(TREND_GROUP_ORDER).toContain(g)
    expect(groupTabItems(TREND_TABS, TREND_GROUP_OF, TREND_GROUP_ORDER)[0].id).toBe('core')
  })
  it('AI Token：11 个页签落在四组，原顺序不变', () => {
    expect(Object.keys(AI_TOKEN_GROUP_OF)).toEqual([...ATE_TABS])
    expect([...new Set(Object.values(AI_TOKEN_GROUP_OF))]).toEqual(['总览', '需求与价格', '产业链', '研究结论'])
  })
  it('groupTabItems 稳定排序、不丢项；未登记的页签放最后', () => {
    const out = groupTabItems([{ id: 'x', label: 'X' }, { id: 'b', label: 'B' }, { id: 'a', label: 'A' }, { id: 'c', label: 'C' }], { a: '甲', b: '乙', c: '甲' }, ['甲', '乙'])
    expect(out.map(i => i.id)).toEqual(['a', 'c', 'b', 'x'])
    expect(out.map(i => i.group)).toEqual(['甲', '甲', '乙', undefined])
  })
})

describe('栏目互链只登记真实对应', () => {
  it('标签与站内数据一致，链接的目标都存在', () => {
    for (const [id, label] of Object.entries(INDUSTRY_LABEL)) expect(SOURCES[id as keyof typeof SOURCES].label).toBe(label)
    for (const [id, label] of Object.entries(TREND_LABEL)) expect(TREND_TABS.find(t => t.id === id)?.label).toBe(label)
    for (const [id, rel] of Object.entries(INDUSTRY_RELATION)) {
      expect(id in SOURCES).toBe(true)
      for (const t of rel!.trends ?? []) expect(TREND_GROUP_OF[t]).toBeTruthy()
    }
    for (const [id, rel] of Object.entries(TREND_RELATION)) {
      expect(TREND_GROUP_OF[id]).toBeTruthy()
      for (const i of rel.industries ?? []) expect(i in SOURCES).toBe(true)
    }
    for (const [id, m] of Object.entries(MID_THEME_LINKS)) {
      const theme = MID_TERM_THEMES.find(t => t.id === id)!
      expect(theme.path).toBe(m.to)
      expect(theme.title).toBe(m.label)
    }
  })
  it('中线题材在对应处互链：产业格局 / 主题研究两侧都有，且不强行对应', () => {
    const mids = new Set<string>()
    for (const id of Object.keys(SOURCES)) relatedForIndustry(id as keyof typeof SOURCES).filter(l => l.kind === '中线题材').forEach(l => mids.add(l.to))
    for (const t of TRENDS) relatedForTrend(t.id).filter(l => l.kind === '中线题材').forEach(l => mids.add(l.to))
    expect([...mids].sort()).toEqual(MID_TERM_THEMES.map(t => t.path).sort())
    for (const id of ['baijiu', 'bank', 'consumer', 'military'] as const) expect(relatedForIndustry(id)).toEqual([])
    expect(relatedForIndustry('ev').map(l => l.to)).toEqual(['/future-trends?tab=adas', '/invest/mid-term/adas'])
    expect(relatedForTrend('adas').map(l => l.to)).toEqual(['/industry-landscape?tab=ev', '/invest/mid-term/adas'])
  })
})

describe('产业格局：分组页签', () => {
  it('窄屏先列出六个方向 + 总览，页签仍是 19 个 role=tab，直链选中不变', () => {
    at('/industry-landscape?tab=onco', <IndustryLandscape />)
    expect(groupButtons('产业格局栏目分组')).toEqual(['总览', '算力与芯片', '智能终端', '能源与材料', '医疗', '空天与前沿', '消费与金融'])
    expect(screen.getAllByRole('tab')).toHaveLength(19)
    expect(screen.getByRole('tab', { name: '精准肿瘤' }).getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByRole('group', { name: '产业格局栏目分组' })).getByRole('button', { name: '医疗' }).dataset.current).toBeDefined()
  })
  it('默认仍是固态电池；点主题研究卡写入 ?tab=cards；相关栏目链接准确', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ t: '根', c: [] }) }))
    at('/industry-landscape?tab=ev', <IndustryLandscape />)
    const related = await screen.findByRole('navigation', { name: '相关栏目' })
    expect(within(related).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/future-trends?tab=adas', '/invest/mid-term/adas'])
    fireEvent.click(screen.getByRole('tab', { name: '主题研究卡' }))
    expect(screen.getByTestId('where').textContent).toBe('/industry-landscape?tab=cards')
    vi.unstubAllGlobals()
  })
  it('组内方向键移动焦点并循环', () => {
    at('/industry-landscape?tab=semi', <IndustryLandscape />)
    const semi = screen.getByRole('tab', { name: '半导体产业链' })
    semi.focus()
    fireEvent.keyDown(semi, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'AI算力' }))
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'AI应用' }))
  })
})

describe('主题研究：分组页签', () => {
  it('四组外加总览与医疗、空天，旧直链与历史别名保持', () => {
    at('/future-trends?tab=adas', <FutureTrends />)
    expect(groupButtons('主题研究赛道分组')).toEqual(['总览', '算力与芯片', '智能终端', '能源与材料', '医疗', '空天与前沿'])
    expect(screen.getAllByRole('tab')).toHaveLength(12)
    expect(screen.getByRole('tab', { name: '智能驾驶' }).getAttribute('aria-selected')).toBe('true')
    const related = screen.getByRole('navigation', { name: '相关栏目' })
    expect(within(related).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/industry-landscape?tab=ev', '/invest/mid-term/adas'])
    fireEvent.click(screen.getByRole('tab', { name: '固态电池' }))
    expect(screen.getByTestId('where').textContent).toBe('/future-trends?tab=solid-state')
    expect(within(screen.getByRole('navigation', { name: '相关栏目' })).getByRole('link', { name: /固态电池/ }).getAttribute('href')).toBe('/industry-landscape?tab=solid')
  })
})

describe('AI Token：分组页签', () => {
  it('四组可见，11 个页签齐全；旧别名仍跳转；选中新页签写地址', () => {
    at('/invest/ai-token-economics?tab=inference', <AiTokenEconomics />)
    expect(groupButtons('分析维度分组')).toEqual(['总览', '需求与价格', '产业链', '研究结论'])
    expect(screen.getAllByRole('tab')).toHaveLength(11)
    expect(screen.getByTestId('where').textContent).toBe('/invest/ai-token-economics?tab=middle&seg=inference')
    expect(screen.getByRole('tab', { name: '推理与数据平台' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: '投资建议' }))
    expect(screen.getByTestId('where').textContent).toContain('tab=invest')
  })
})

describe('AI Token：首屏顺序', () => {
  it('维度导航在长说明之前；非总览时摘要折叠，提示仍可见，总览则直接展开', () => {
    const { container, unmount } = at('/invest/ai-token-economics?tab=middle&seg=data', <AiTokenEconomics />)
    const tabs = container.querySelector('.gtabs')!
    const intro = container.querySelector('.ate-intro')!
    expect(tabs.compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const more = container.querySelector<HTMLDetailsElement>('.ate-intro__more')!
    expect(more.open).toBe(false)
    expect(more.querySelector('summary')!.textContent).toBe('总览摘要')
    expect(screen.getByRole('note').textContent).toContain('不构成买卖建议')
    unmount()
    const again = at('/invest/ai-token-economics', <AiTokenEconomics />)
    expect(again.container.querySelector('.ate-intro__more')).toBeNull()
    expect(again.container.querySelector('.ate-intro > .ate-lead')).toBeTruthy()
  })
})

describe('分组页签：紧凑与短名', () => {
  it('分组多于 4 组（产业格局、主题研究）标 data-compact；4 组及以下（AI Token）不标', () => {
    const a = at('/industry-landscape?tab=semi', <IndustryLandscape />)
    expect(a.container.querySelector('.gtabs')!.hasAttribute('data-compact')).toBe(true)
    a.unmount()
    const b = at('/invest/ai-token-economics', <AiTokenEconomics />)
    expect(b.container.querySelector('.gtabs')!.hasAttribute('data-compact')).toBe(false)
  })
  it('短名显示在页签上，全名仍是可访问名称与悬停提示', () => {
    const { container } = at('/invest/ai-token-economics', <AiTokenEconomics />)
    const tab = screen.getByRole('tab', { name: 'Claude 与 OpenAI 对比' })
    expect(tab.textContent).toBe('Claude vs OpenAI')
    expect(tab.getAttribute('title')).toBe('Claude 与 OpenAI 对比')
    expect(container.querySelector('[role="tab"][title]')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '总览' }).hasAttribute('title')).toBe(false)
  })
})

describe('ReportToc', () => {
  const groups = [
    { name: '结论', items: [{ id: 'a', label: '研究结论' }] },
    { name: '风险反证', items: [{ id: 'b', label: '风险' }] },
  ]
  it('按组分行并列出全部锚点', () => {
    render(<ReportToc groups={groups} />)
    const nav = screen.getByRole('navigation', { name: '报告目录' })
    expect(within(nav).getAllByRole('group').map(g => g.getAttribute('aria-label'))).toEqual(['结论', '风险反证'])
    expect(within(nav).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['#a', '#b'])
  })
  it('点到折叠小节先展开（目标自身或其直接子 details）', () => {
    render(<><ReportToc groups={groups} /><details id="a"><summary>x</summary></details><section id="b"><details><summary>y</summary></details></section></>)
    fireEvent.click(screen.getByRole('link', { name: '研究结论' }))
    fireEvent.click(screen.getByRole('link', { name: '风险' }))
    expect(document.querySelector<HTMLDetailsElement>('#a')!.open).toBe(true)
    expect(document.querySelector<HTMLDetailsElement>('#b > details')!.open).toBe(true)
    expect(() => openFoldFor(null)).not.toThrow()
  })

  it('跟踪顺序按正文，不按目录分组顺序', () => {
    render(<><section id="z" /><section id="m" /><section id="a" /></>)
    expect(inDocumentOrder(['a', 'z', 'missing', 'm'])).toEqual(['z', 'm', 'a'])
  })
  it('只展开章节容器：小节里与正文并列的 details 不动', () => {
    const { container } = render(<>
      <section id="whole"><details><summary>整节</summary></details></section>
      <section id="mixed"><h2>x</h2><details><summary>历史价格</summary></details></section>
    </>)
    openFoldFor(container.querySelector<HTMLElement>('#whole'))
    openFoldFor(container.querySelector<HTMLElement>('#mixed'))
    expect(container.querySelector<HTMLDetailsElement>('#whole > details')!.open).toBe(true)
    expect(container.querySelector<HTMLDetailsElement>('#mixed > details')!.open).toBe(false)
  })
  it('直达 #锚点：目标晚到也能展开，前进后退（hashchange / popstate）同样处理', () => {
    window.history.replaceState(null, '', '/#late')
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const body = (ready: boolean) => <>
      <ReportToc groups={[{ name: '结论', items: [{ id: 'late', label: '晚到' }, { id: 'other', label: '另一节' }] }]} watch={ready} />
      {ready && <section id="late"><details><summary>晚到</summary></details></section>}
      <section id="other"><details><summary>另一节</summary></details></section>
    </>
    const { rerender, container } = render(body(false))
    expect(container.querySelector<HTMLDetailsElement>('#other > details')!.open).toBe(false)
    rerender(body(true))
    expect(container.querySelector<HTMLDetailsElement>('#late > details')!.open).toBe(true)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(container.querySelector<HTMLDetailsElement>('#other > details')!.open).toBe(false)
    window.history.replaceState(null, '', '/#other')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(container.querySelector<HTMLDetailsElement>('#other > details')!.open).toBe(true)
  })
})

describe('公司研究页目录直链', () => {
  it('?#section-3 异步加载后展开「优势与缺点」，其余原文折叠仍关闭', async () => {
    const report = JSON.parse(readFileSync('public/research/future-trends-2026-10-09/companies/listed-688256.json', 'utf8'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => report }))
    window.history.replaceState(null, '', '/#section-3')
    Element.prototype.scrollIntoView = vi.fn()
    const { container } = render(<MemoryRouter initialEntries={['/future-trends/company/listed-688256']}><Routes><Route path="/future-trends/company/:id" element={<FutureTrendCompany />} /></Routes></MemoryRouter>)
    await screen.findByRole('heading', { name: '研究说明与来源' })
    expect(container.querySelector<HTMLDetailsElement>('#section-3 > details')!.open).toBe(true)
    expect(container.querySelector<HTMLDetailsElement>('#section-4 > details')!.open).toBe(false)
    expect(container.querySelector<HTMLDetailsElement>('#section-11 > details')!.open).toBe(false)
    const nav = screen.getByRole('navigation', { name: '报告目录' })
    expect(within(nav).getAllByRole('group').map(g => g.getAttribute('aria-label'))).toEqual(['结论', '业务证据', '风险反证', '来源'])
    expect(container.querySelectorAll('section details[open]')).toHaveLength(1)
  })
})
