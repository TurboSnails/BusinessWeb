import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SectionChrome from './SectionChrome'
import { INVEST_DESKS, INVEST_GROUPS, entryLabel, topLevelLinks } from '../data/siteMap'
import { loadSiteIndex } from '../features/site-search/load'

vi.mock('../features/site-search/load', () => ({ loadSiteIndex: vi.fn(() => Promise.reject(new Error('offline'))) }))

afterEach(() => {
  cleanup()
  vi.mocked(loadSiteIndex).mockReset()
  vi.mocked(loadSiteIndex).mockImplementation(() => Promise.reject(new Error('offline')))
})

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SectionChrome />
    </MemoryRouter>
  )
const crumb = () => screen.getByRole('navigation', { name: '面包屑' })
const texts = () => within(crumb()).getAllByRole('listitem').map(li => li.textContent)
const deskOf = (groupId: string) => INVEST_DESKS.find(d => d.groups.some(g => g.id === groupId))!

describe('SectionChrome 面包屑', () => {
  it('路径是 投资 / 工作区 / 研究组 / 页面，标题与链接都来自 INVEST_DESKS', () => {
    renderAt('/valuation')
    const desk = deskOf('tools')
    const group = INVEST_GROUPS.find(g => g.id === 'tools')!
    expect(texts()).toEqual(['投资', desk.title, group.title, '估值工作台'])
    const links = within(crumb()).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/invest', `/invest?section=${desk.id}`, `/invest?section=${desk.id}#invest-tools`])
    expect(within(crumb()).getByText('估值工作台').getAttribute('aria-current')).toBe('page')
  })

  it.each(['/lab/etf-macd-good', '/lab/etf-hs300-timing', '/lab/etf-watch-pool'])('%s 的上一级返回已舍弃名单', path => {
    renderAt(path)
    expect(texts().slice(1, 3)).toEqual(['方法与档案', '已舍弃'])
    expect(within(crumb()).getByRole('link', { name: '已舍弃' }).getAttribute('href')).toBe('/invest?section=library#invest-archived')
    expect(screen.getByRole('note').textContent).toContain('已停止更新')
  })

  it('没有标题横幅：不输出 h1 和插画属性', () => {
    const { container } = renderAt('/watch')
    expect(container.querySelectorAll('h1')).toHaveLength(0)
    expect(crumb().dataset.scene).toBeUndefined()
  })

  it('说明书挂在综合策略之下，上级可点', () => {
    renderAt('/invest/strategy/spec')
    expect(texts().slice(3)).toEqual(['综合策略', '策略说明书'])
    const tabs = within(screen.getByRole('navigation', { name: '页签' }))
    expect(tabs.getByRole('link', { current: 'page' }).textContent).toBe('策略说明书')
    expect(within(crumb()).getByRole('link', { name: '综合策略' }).getAttribute('href')).toBe('/invest/strategy')
  })

  it('公司笔记：公司库 › 公司 › 研究笔记，逐级可点', () => {
    renderAt('/research-notes/company/us/AAPL/notes')
    expect(texts().slice(1)).toEqual([deskOf('research').title, '公司库', 'AAPL标普500', '研究笔记'])
    const hrefs = within(crumb()).getAllByRole('link').map(a => a.getAttribute('href')).slice(2)
    expect(hrefs).toEqual(['/research-notes?tab=companies&m=us', '/research-notes/us/AAPL'])
    expect(screen.queryByRole('navigation', { name: '同组页面' })).toBeNull()
  })

  it('阅读页的上级是《正念投资》目录', () => {
    renderAt('/first-book/read/第1章-全球投资地图.md')
    expect(texts().slice(3)).toEqual(['我的书', '正念投资', '全球投资地图第1章'])
    expect(within(crumb()).getByRole('link', { name: '正念投资' }).getAttribute('href')).toBe('/first-book/slow-is-fast')
  })

  it('网格记录、开盘啦子页、同花顺子页：具体当前项，不叠同组切换条', () => {
    renderAt('/grid-trading/records/abc')
    expect(texts().slice(3)).toEqual(['网格交易', '记录列表', '记录详情'])
    expect(screen.queryByRole('navigation', { name: '同组页面' })).toBeNull()
    cleanup()
    renderAt('/market-mood/lhb')
    expect(texts().slice(3)).toEqual(['开盘啦', '龙虎榜'])
    expect(screen.queryByRole('navigation', { name: '同组页面' })).toBeNull()
    cleanup()
    renderAt('/ths-mood/etf')
    expect(texts().slice(3)).toEqual(['同花顺', 'ETF资金'])
  })

  it('窄屏路径：前面的层级可展开，展开按钮有状态', () => {
    renderAt('/research-notes/company/us/AAPL/notes')
    const more = screen.getByRole('button', { name: '完整路径' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    // 直接上级与当前项带 data-near，窄屏 CSS 只显示它们
    const near = within(crumb()).getAllByRole('listitem').filter(li => li.dataset.near !== undefined).map(li => li.textContent)
    expect(near).toEqual(['AAPL标普500', '研究笔记'])
    fireEvent.click(more)
    expect(crumb().dataset.expanded).toBe('true')
    expect(screen.getByRole('button', { name: '收起路径' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('已舍弃页面顶部显示舍弃说明，正常页面不显示', () => {
    renderAt('/trading-philosophy')
    expect(screen.getByRole('note').textContent).toMatch(/已舍弃.*短线/)
    cleanup()
    renderAt('/valuation')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('/invest 本身、首页、/invest/start、/ai、未知路径都不渲染', () => {
    for (const p of ['/invest', '/', '/invest/start', '/ai', '/life', '/about', '/nope']) {
      const { container, unmount } = renderAt(p)
      expect(container.innerHTML, p).toBe('')
      unmount()
    }
  })

  it('/etf-review/legacy 保留，并能回到 Train', () => {
    renderAt('/etf-review/legacy')
    expect(texts().slice(3)).toEqual(['Train 策略', 'ETF 复盘（旧版）'])
    // /train/ 是静态子站：用普通 <a>（带部署 base），不让前端路由接管
    expect(within(crumb()).getByRole('link', { name: 'Train 策略' }).getAttribute('href')).toMatch(/\/train\/$/)
  })

  it('取到站点索引后，主题公司换成真名；取不到保持通用名', async () => {
    renderAt('/future-trends/company/listed-000099')
    expect(texts().at(-1)).toBe('主题公司')
    cleanup()
    vi.mocked(loadSiteIndex).mockResolvedValue({ version: 1, generatedAt: '', clusters: [], edges: [], text: [], entries: [{ id: 'x', u: '/future-trends/company/listed-000099', t: '中信海直', k: 'trend-company', c: 'x' }] })
    renderAt('/future-trends/company/listed-000099')
    await waitFor(() => expect(texts().at(-1)).toBe('中信海直'))
  })

  it('普通页面不请求站点索引', () => {
    renderAt('/valuation')
    cleanup()
    renderAt('/research-notes/us/AAPL')
    expect(loadSiteIndex).not.toHaveBeenCalled()
  })
})

describe('SectionChrome 同组切换条', () => {
  it('入口页上列这一组页签，当前项高亮：估值工作台', () => {
    renderAt('/valuation')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.textContent)).toEqual(['DCF', '综合估值', '估值工作台'])
    expect(links[2].getAttribute('aria-current')).toBe('page')
    expect(links[0].getAttribute('aria-current')).toBeNull()
  })

  it('不在页签组里的入口页列本组入口，组长用组名', () => {
    renderAt('/grid-trading')
    const links = within(screen.getByRole('navigation', { name: '同组页面' })).getAllByRole('link')
    const tools = topLevelLinks(INVEST_GROUPS.find(g => g.id === 'execution')!)
    expect(links.map(a => a.textContent)).toEqual(tools.map(entryLabel))
    expect(links.find(a => a.getAttribute('aria-current') === 'page')?.textContent).toBe('网格交易')
  })

  it('详情、记录、章节等深页不再叠一条同组横栏（面包屑回上级）', () => {
    for (const p of ['/notes/some-etf', '/grid-trading/records/abc', '/research-notes/us/AAPL', '/daily-analysis/legacy', '/jixing/table', '/first-book/slow-is-fast']) {
      const { unmount } = renderAt(p)
      expect(screen.queryByRole('navigation', { name: '同组页面' }), p).toBeNull()
      expect(screen.queryByRole('navigation', { name: '页签' }), p).toBeNull()
      unmount()
    }
  })

  it('候选池内部的研究筛出：外层页签保持，当前项高亮候选池，面包屑写研究筛出', () => {
    renderAt('/candidates')
    expect(texts().slice(3)).toEqual(['候选池'])
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/candidates', '/radar'])
    cleanup()
    renderAt('/candidates?tab=research')
    expect(texts().at(-1)).toBe('研究筛出')
    const again = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(again.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.textContent)).toEqual(['候选池'])
  })

  it('伯格预期在指数估值页内切换，外层高亮指数估值', () => {
    renderAt('/invest/index-valuation')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/invest/index-valuation', '/index-panorama/', '/jixing'])
    cleanup()
    renderAt('/invest/index-valuation?tab=bogle')
    expect(texts().at(-1)).toBe('伯格预期收益')
    const again = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(again.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.textContent)).toEqual(['指数估值'])
  })

  it('仓位规则：说明书与宏观攻守等都是综合策略的页签，第一个是综合策略', () => {
    renderAt('/invest/macro-posture')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/invest/strategy', '/invest/strategy/spec', '/invest/macro-posture', '/invest/market-radar'])
  })

  it('A 股复盘同组：盘面细节与市场情绪在入口页上并列', () => {
    renderAt('/limit-up-analysis')
    const links = within(screen.getByRole('navigation', { name: '同组页面' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/daily-analysis', '/sector-rotation', '/limit-up-analysis', '/market-mood', '/ths-mood'])
  })

  it('本机计划是我的持仓的独立入口', () => {
    renderAt('/invest/my-plan?view=local')
    expect(texts().at(-1)).toBe('本机计划')
  })
})
