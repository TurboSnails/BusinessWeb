import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InvestHub from './InvestHub'
import { INVEST_DESKS } from '../data/siteMap'
import { loadDataJson } from '../utils/dataJson'
import { loadSiteIndex } from '../features/site-search/load'
import type { SiteIndex } from '../features/site-search/types'

vi.mock('../features/site-search/load', () => ({ loadSiteIndex: vi.fn() }))
vi.mock('../utils/dataJson', () => ({
  loadDataJson: vi.fn(async () => ({ items: [{ c: 'TSM', n: '台积电', m: 'adr', p: 'tjd' }] })),
}))

const entry = (id: string, t: string, k: SiteIndex['entries'][number]['k'], c: string, extra: Partial<SiteIndex['entries'][number]> = {}) => ({ id, u: id, t, k, c, ...extra })
const SITE: SiteIndex = {
  version: 1, generatedAt: '2026-12-17', clusters: [], edges: [], text: [],
  entries: [
    entry('/market-mood', '开盘啦', 'page', 'third-party'),
    entry('/market-mood/lhb', '龙虎榜', 'tab', 'other', { up: 0, p: 'lhb', q: 'longhubang' }),
    entry('/invest/us-data', '美股数据中心', 'page', 'research'),
    entry('/invest/us-data?tab=darkpool', '暗池（周度）', 'tab', 'research', { up: 2, p: 'aczd' }),
    entry('/first-book/dark-pool', '第 12 章 暗池里的价格', 'chapter', 'rules'),
    { ...entry('/dup', '暗池（周度）', 'tab', 'research', { up: 2 }), u: '/invest/us-data?tab=darkpool' },
    entry('/ai/dark', '暗池 AI 工具', 'ai', 'ai-lab'),
    entry('/life/dark', '暗池日记', 'tab', 'other'),
    entry('/watch', '观察盘 暗池', 'page', 'today'),
    entry('/invest/blogger-views', '博主观点整理', 'page', 'related'),
    entry('/invest/blogger-views/xinfa-sidao', '心法思道（虔诚版）', 'page', 'other', { up: 9 }),
    entry('/invest/blogger-views/jinrongjie-xiaolongnv', '金融街小龙女', 'page', 'other', { up: 9 }),
    entry('/life/other', '金融街小龙女', 'page', 'other'),
  ],
}
beforeEach(() => { vi.mocked(loadSiteIndex).mockResolvedValue(SITE) })

afterEach(cleanup)
const open = (url = '/invest') => render(<MemoryRouter initialEntries={[url]}><InvestHub /></MemoryRouter>)

describe('InvestHub', () => {
  it('选词期间保留当前分类与快捷入口，确认中文后才查索引', async () => {
    open('/invest?section=market')
    const box = screen.getByRole('searchbox') as HTMLInputElement
    fireEvent.compositionStart(box)
    fireEvent.change(box, { target: { value: 'longhu' } })
    fireEvent.keyDown(box, { key: 'Escape', isComposing: true })
    expect(box.value).toBe('longhu')
    expect(screen.getByRole('navigation', { name: '投资快捷入口' })).toBeTruthy()
    expect(loadSiteIndex).not.toHaveBeenCalled()
    fireEvent.compositionEnd(box, { target: { value: '龙虎榜' } })
    await waitFor(() => expect(loadSiteIndex).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('heading', { name: '搜索结果' })).toBeTruthy()
  })

  it('投资页头共用天色，搜索期间让出快捷入口，清空后保留焦点和原分类', () => {
    const { container } = open('/invest?section=market')
    expect(container.querySelector('.lake-view[data-sky] svg.lake')).toBeTruthy()
    const shortcuts = () => screen.queryByRole('navigation', { name: '投资快捷入口' })
    expect(within(shortcuts()!).getAllByRole('link')).toHaveLength(6)
    const input = screen.getByRole('searchbox', { name: '搜索全部投资页面' })
    fireEvent.change(input, { target: { value: '市场' } })
    expect(shortcuts()).toBeNull()
    expect(screen.getByRole('heading', { name: '搜索结果' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(document.activeElement).toBe(input)
    expect(shortcuts()).toBeTruthy()
    fireEvent.change(input, { target: { value: '财报' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '市场动态' })).toBeTruthy()
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('首屏是今天的事与持仓概况，接着市场、个人工具、仓位规则，作者示例放在我的持仓，搜索不加载市场区', () => {
    const { container } = open()
    const market = container.querySelector('#invest-mandate')!
    const personal = container.querySelector<HTMLElement>('#invest-overview')!
    expect(container.querySelector('#invest-portfolio')).toBeNull()
    const order = [screen.getByRole('navigation', { name: '投资分类' }), container.querySelector('.rf-hero')!,
      container.querySelector('.hm-panel')!, personal, container.querySelector('#invest-position-rules')!]
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING, String(i)).toBeTruthy())
    expect(container.querySelectorAll('.rf-hero')).toHaveLength(1)
    expect(screen.getByRole('link', { name: '打开每日决策' }).getAttribute('href')).toBe('/invest/daily')
    expect(market.querySelector('a[href="/invest/dashboard"]')).toBeTruthy()
    expect(market.querySelector('a[href="/invest/strategy"]')).toBeTruthy()
    for (const title of ['我的持仓账本', '收益归因', '个人决策质量', '财报验证']) {
      expect(within(personal).getByText(title).closest('details')).toBeNull()
    }
    const tools = within(personal).getByText('组合风险、计划、测算与策略').closest('details')!
    if (!tools.open) fireEvent.click(tools.querySelector('summary')!)
    expect(tools.open).toBe(true)
    expect(within(tools).getByRole('link', { name: '我的策略' }).getAttribute('href')).toBe('/invest/my-rules')
    expect(screen.getByText('我的持仓账本').closest('a')?.getAttribute('href')).toBe('/invest/returns')
    expect(screen.getByText('策略失效监测').closest('a')?.getAttribute('href')).toBe('/invest/strategy-health')
    expect(within(tools).getByRole('link', { name: '组合底层风险' }).getAttribute('href')).toBe('/invest/portfolio-risk')
    expect(screen.getByText('财报验证').closest('a')?.getAttribute('href')).toBe('/invest/decision-quality')
    expect(screen.queryByText('因子实验室')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), {target:{value:'财报验证'}})
    expect(container.querySelector('#invest-mandate')).toBeNull()
    expect(container.querySelector('.rf-hero')).toBeNull()
    expect(container.querySelector('.inv-list--results a[href="/invest/decision-quality"]')).toBeTruthy()
  }, 15_000) // 整页首次渲染，机器忙时超过默认 5 秒

  it('持仓分组可直接到仓位规则和个人工具，保留选定的市场', () => {
    const { container } = open('/invest?section=plan&market=cn')
    const nav = within(screen.getByRole('navigation', { name: '今日决策分组导航' }))
    expect(nav.getAllByRole('link').map(a => a.textContent)).toEqual(['市场信号', '我的投资', '仓位规则'])
    const link = nav.getByRole('link', { name: '仓位规则' })
    expect(link.getAttribute('href')).toBe('/invest?section=plan&market=cn#invest-position-rules')
    fireEvent.click(link)
    expect(link.getAttribute('aria-current')).toBe('location')
    expect(container.querySelector('#invest-position-rules a[href="/invest/strategy/spec"]')).toBeTruthy()
    expect(screen.getByText('组合风险').closest('a')?.getAttribute('href')).toBe('/invest/portfolio-risk')
  })

  it('切换十个工作区可到达每个入口，包含静态工具和带查询参数的页签', () => {
    const { container } = open()
    const nav = within(screen.getByRole('navigation', { name: '投资分类' }))
    for (const desk of INVEST_DESKS) {
      fireEvent.click(nav.getByRole('link', { name: desk.title }))
      for (const group of desk.groups) {
        const section = container.querySelector('#invest-' + group.id)!
        const links = [...section.querySelectorAll('a')].map(a => a.getAttribute('href'))
        const paths = group.links.map(l => l.path)
        if (desk.id === 'plan') expect(links.map(l=>l?.replace('?market=us',''))).toEqual(expect.arrayContaining(paths))
        else expect(links).toEqual(paths)
      }
    }
  })

  it('旧的面包屑能定位，搜索跨分类，清空后回到原分类', async () => {
    const { container } = open('/invest#invest-verify')
    expect(container.querySelector('#invest-verify')).toBeTruthy()
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: 'gzgzt' } })
    expect(screen.getByText('估值工作台').closest('a')?.getAttribute('href')).toBe('/valuation')
    fireEvent.change(input, { target: { value: 'zz-not-found' } })
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('没有找到'))
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(container.querySelector('#invest-verify')).toBeTruthy()
  })
})

it('个人规划的旧锚点直达常显工具，搜索仍能直达本机计划', () => {
  const { container } = open('/invest#invest-personal')
  expect(container.querySelector('#invest-personal a[href="/invest/my-plan?view=local"]')).toBeTruthy()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '本机计划' } })
  expect(screen.getByText('本机计划').closest('a')?.getAttribute('href')).toBe('/invest/my-plan?view=local')
})

describe('十个工作区', () => {
  it('导航列出十个工作区，当前项标 aria-current，主入口下方是它的页签', () => {
    const { container } = open('/invest?section=company')
    const nav = within(screen.getByRole('navigation', { name: '投资分类' }))
    expect(nav.getAllByRole('link').map(a => a.getAttribute('aria-label'))).toEqual(['今日决策', '我的持仓', '选择策略', '市场动态', '短线复盘', '选股估值', '题材跟踪', '指数基金', '回测验证', '方法与档案'])
    expect(nav.getByRole('link', { name: '选股估值' }).getAttribute('aria-current')).toBe('page')
    const candidates = container.querySelector('#invest-candidates')!
    const subs = within(candidates.querySelector('.inv-subs')!).getAllByRole('link').map(a => a.getAttribute('href'))
    expect(subs).toEqual(['/candidates?tab=research', '/radar'])
    expect(candidates.querySelectorAll('.inv-list > .inv-item')).toHaveLength(1)
  })

  it.each([
    ['midterm', '题材跟踪', '/invest/mid-term/ai'],
    ['shortterm', '短线复盘', '/invest/short-term-theme'],
  ])('%s 是独立一级入口，旧公司研究锚点也选中新分类', (id, title, path) => {
    const { container } = open('/invest?section=company')
    const nav = within(screen.getByRole('navigation', { name: '投资分类' }))
    const link = nav.getByRole('link', { name: title })
    expect(link.getAttribute('href')).toBe('/invest?section=' + id)
    expect(container.querySelector('#invest-' + id)).toBeNull()
    expect(container.querySelector('a[href="' + path + '"]')).toBeNull()
    fireEvent.click(link)
    expect(link.getAttribute('aria-current')).toBe('page')
    expect(container.querySelector('#invest-' + id + ' a[href="' + path + '"]')).toBeTruthy()
    expect(container.querySelector('#invest-research')).toBeNull()
    cleanup()
    const legacy = open('/invest?section=company#invest-' + id)
    expect(legacy.container.querySelector('.inv-rail a[aria-current]')?.textContent).toBe(title)
    expect(legacy.container.querySelector('#invest-' + id + '.is-target')).toBeTruthy()
  })

  it('选股估值按筛选、查公司、估价的顺序导航，点击定位到本组', () => {
    const { container } = open('/invest?section=company')
    const jump = within(screen.getByRole('navigation', { name: '选股估值分组导航' }))
    expect(jump.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([
      '/invest?section=company#invest-candidates', '/invest?section=company#invest-research', '/invest?section=company#invest-tools',
    ])
    fireEvent.click(jump.getByRole('link', { name: '估算合理价格' }))
    expect(container.querySelector('#invest-tools.is-target')).toBeTruthy()
    expect(container.querySelector('#invest-candidates')).toBeTruthy()
  })

  it('我的持仓先列本机记录，窄屏作者示例单独折叠，旧锚点可展开', () => {
    const { container } = open('/invest?section=account')
    expect(container.querySelector('#invest-personal a[href="/invest/returns"]')).toBeTruthy()
    const quick = within(screen.getByRole('navigation', { name: '持仓快捷入口' }))
    expect(quick.getByRole('link', { name: '我的持仓账本' }).getAttribute('href')).toBe('/invest/returns')
    expect(quick.getByRole('link', { name: '作者的模拟持仓' }).getAttribute('href')).toBe('/invest/my-plan')
    const portfolio = container.querySelector<HTMLDetailsElement>('#invest-portfolio details')!
    expect(portfolio.open).toBe(false)
    expect(portfolio.querySelector('a[href="/invest/my-plan"]')).toBeTruthy()
    cleanup()
    expect(open('/invest?section=plan#invest-portfolio').container.querySelector<HTMLDetailsElement>('#invest-portfolio details')?.open).toBe(true)
  })

  it.each([
    ['ETF 择时实验', 'lab-observe', '回测验证'],
    ['ETF 信号观察', 'signals', '指数基金'],
    ['产业链与竞争', 'industry', '题材跟踪'],
    ['财经要闻', 'news', '市场动态'],
  ])('旧链接中的 %s 可定位到新分类，目录与当前页面一致', (name, id, title) => {
    const { container } = open('/invest?section=lab#invest-' + id)
    const nav = within(screen.getByRole('navigation', { name: title + '分组导航' }))
    expect(nav.getByRole('link', { name }).getAttribute('aria-current')).toBe('location')
    expect(container.querySelector('.inv-category.is-target h3')?.textContent).toBe(name)
  })

  it('旧 ?section=tools / follow 定位到公司研究对应的组', () => {
    const tools = open('/invest?section=tools')
    expect(tools.container.querySelector('#invest-tools.is-target')).toBeTruthy()
    expect(tools.container.querySelector('#invest-candidates')).toBeTruthy()
    cleanup()
    const follow = open('/invest?section=follow')
    expect(follow.container.querySelector('#invest-candidates.is-target')).toBeTruthy()
  })

  it('搜索认拼音、用途词、旧页名和旧任务名，清空后回到原来的组', () => {
    const { container } = open('/invest#invest-candidates')
    const input = screen.getByRole('searchbox')
    for (const [q, href] of [['hxc', '/candidates'], ['顶级投资人', '/invest/macro-masters'], ['估值分析', '/dcf'], ['螺丝钉', '/jixing']]) {
      fireEvent.change(input, { target: { value: q } })
      expect([...container.querySelectorAll('.inv-list--results a')].map(a => a.getAttribute('href')), q).toContain(href)
    }
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(container.querySelector('#invest-candidates')).toBeTruthy()
    expect(container.querySelector('.inv-list--results')).toBeNull()
  })

  it('归档组折叠并保留舍弃标记，入门自测仍可达', () => {
    const { container } = open('/invest?section=library')
    const archived = container.querySelector('#invest-archived details') as HTMLDetailsElement
    expect(archived.open).toBe(false)
    expect(archived.querySelectorAll('em')).toHaveLength(6)
    expect(screen.getByRole('link', { name: '入门自测' }).getAttribute('href')).toBe('/invest/start')
  })
})

describe('投资内深层搜索', () => {
  it('在页面入口之外单列页签、章节与研究，显示所在上级，去重并排除站外归属', async () => {
    const { container } = open('/invest')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '暗池' } })
    const deep = await waitFor(() => {
      const el = container.querySelector('.inv-deep')
      expect(el).toBeTruthy()
      return el as HTMLElement
    })
    const links = [...deep.querySelectorAll('a')].map(a => a.getAttribute('href'))
    expect(links).toEqual(['/invest/us-data?tab=darkpool', '/first-book/dark-pool'])
    expect(deep.textContent).toContain('在「美股数据中心」')
    expect(deep.textContent).toContain('选股估值 · 查公司与财报')
    expect(deep.textContent).toContain('方法与档案 · 入门与投资流程')
    expect(container.querySelector('.inv-list--results a[href="/invest/us-data"]')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('另有 2 条页签、章节与研究')
    // 标题直接命中的深层结果排在仅靠说明命中的页面入口之前
    expect(container.querySelector('.inv-deep')!.compareDocumentPosition(container.querySelector('.inv-list--results a[href="/invest/us-data"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('.inv-weak')?.textContent).toBe('说明里提到')
  })

  it('能直达龙虎榜，所在上级沿父条目找到 A 股复盘', async () => {
    const { container } = open('/invest')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lhb' } })
    expect(screen.getByRole('status').textContent).not.toContain('没有找到')
    await waitFor(() => expect(container.querySelector('.inv-deep a[href="/market-mood/lhb"]')).toBeTruthy())
    expect(screen.getByRole('status').textContent).toBe('找到 1 条页签、章节与研究')
    const hit = container.querySelector('.inv-deep a[href="/market-mood/lhb"]')!
    expect(hit.textContent).toContain('在「开盘啦」')
    expect(hit.textContent).toContain('短线复盘 · A 股复盘')
  })

  it('索引载入失败时保留基础搜索并提示', async () => {
    vi.mocked(loadSiteIndex).mockRejectedValue(new Error('offline'))
    const { container } = open('/invest')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '估值工作台' } })
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('暂时没载入'))
    expect(container.querySelector('.inv-list--results a[href="/valuation"]')).toBeTruthy()
    expect(container.querySelector('.inv-deep')).toBeNull()
  })

  it.each([['心法思道', 'xinfa-sidao'], ['金融街小龙女', 'jinrongjie-xiaolongnv']])('按博主名直达 %s，不重复入口或混入站外页面', async (name, slug) => {
    const { container } = open('/invest?q=' + name)
    await waitFor(() => expect(container.querySelector('.inv-deep a')?.getAttribute('href')).toBe('/invest/blogger-views/' + slug))
    expect(container.querySelectorAll('.inv-deep a')).toHaveLength(1)
  })

  it.each(['输入新词', '点击重试', '恢复联网'])('索引失败后无需清空搜索框，%s即可重试', async mode => {
    vi.mocked(loadSiteIndex).mockRejectedValueOnce(new Error('offline'))
    const { container } = open('/invest?q=龙虎')
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('暂时没载入'))
    if (mode === '输入新词') fireEvent.change(screen.getByRole('searchbox'), { target: { value: '龙虎榜' } })
    if (mode === '点击重试') fireEvent.click(screen.getByRole('button', { name: '重试' }))
    if (mode === '恢复联网') fireEvent(window, new Event('online'))
    await waitFor(() => expect(container.querySelector('.inv-deep a')?.getAttribute('href')).toBe('/market-mood/lhb'))
    expect(loadSiteIndex).toHaveBeenCalledTimes(2)
  })

  it('单字母证券代码排在标题命中的普通入口之前，且相同研究地址只保留一次', async () => {
    vi.mocked(loadDataJson).mockResolvedValueOnce({ items: [{ c: 'T', n: 'AT&T', m: 'us' }] })
    vi.mocked(loadSiteIndex).mockResolvedValueOnce({ ...SITE, entries: [entry('/research-notes/us/T', 'AT&T', 'page', 'research')] })
    const { container } = open('/invest?q=T')
    await waitFor(() => expect(container.querySelector('.inv-list--results a')?.getAttribute('href')).toBe('/research-notes/us/T'))
    expect(container.querySelectorAll('.inv-list--results a[href="/research-notes/us/T"]')).toHaveLength(1)
    expect(container.querySelectorAll('.inv-list--results a').length).toBeGreaterThan(1)
  })

  it.each(['点击重试', '恢复联网'])('公司索引失败保留行情，%s后同词恢复公司入口', async mode => {
    vi.mocked(loadDataJson).mockRejectedValueOnce(new Error('offline'))
    const { container } = open('/invest?q=TSM')
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('公司索引暂时没载入'))
    expect(container.querySelector('.inv-deep a')?.getAttribute('href')).toContain('s=TSM')
    if (mode === '点击重试') fireEvent.click(screen.getByRole('button', { name: '重试' }))
    else fireEvent(window, new Event('online'))
    await waitFor(() => expect(container.querySelector('.inv-deep a')?.getAttribute('href')).toBe('/research-notes/adr/TSM'))
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(loadSiteIndex).toHaveBeenCalledTimes(1)
    expect(loadDataJson).toHaveBeenCalledTimes(2)
  })

  it('精确证券代码 TSM 直达公司研究页并排在拼音命中之前', async () => {
    vi.mocked(loadSiteIndex).mockResolvedValue({ ...SITE, entries: [...SITE.entries, entry('/notes/tsm', '美股反弹回避', 'note', 'etf-notes', { p: 'tsmthb' })] })
    const { container } = open('/invest?q=TSM')
    await waitFor(() => expect(container.querySelectorAll('.inv-deep a').length).toBeGreaterThan(1))
    const links = [...container.querySelectorAll('.inv-deep a')].map(a => a.getAttribute('href'))
    expect(links[0]).toBe('/research-notes/adr/TSM')
    expect(links).toContain('/notes/tsm')
  })

  it.each(['CBRS', 'SLV'])('持仓 %s 尚无公司档案也能直达行情', async code => {
    vi.mocked(loadSiteIndex).mockResolvedValue(SITE)
    const { container } = open('/invest?q=' + code)
    await waitFor(() => expect(container.querySelector('.inv-deep a')?.getAttribute('href')).toBe('/invest/us-data?tab=stock&s=' + code))
  })

  it('深层结果超过 12 条时显示真实总数，可展开、收起，换词后重置', async () => {
    const notes = Array.from({ length: 95 }, (_, i) => entry('/notes/n' + i, '暗池笔记 ' + i, 'note', 'etf-notes'))
    vi.mocked(loadSiteIndex).mockResolvedValue({ ...SITE, entries: [...SITE.entries, ...notes] })
    const { container } = open('/invest?q=暗池')
    await waitFor(() => expect(container.querySelectorAll('.inv-deep a')).toHaveLength(12))
    const total = 97
    expect(container.querySelector('.inv-deep h3 span')?.textContent).toBe(String(total))
    expect(screen.getByRole('status').textContent).toContain(`另有 ${total} 条`)
    const more = screen.getByRole('button', { name: new RegExp(`共 ${total} 条`) })
    fireEvent.click(more)
    expect(container.querySelectorAll('.inv-deep a')).toHaveLength(total)
    await waitFor(() => expect(document.activeElement).toBe(container.querySelectorAll('.inv-deep a')[12]))
    fireEvent.click(screen.getByRole('button', { name: /收起/ }))
    expect(container.querySelectorAll('.inv-deep a')).toHaveLength(12)
    await waitFor(() => expect(document.activeElement).toBe(more))
    fireEvent.click(screen.getByRole('button', { name: /查看更多/ }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '暗池笔' } })
    await waitFor(() => expect(container.querySelectorAll('.inv-deep a')).toHaveLength(12))
  })

  it('从第 24 条笔记返回时还原展开列表与焦点，新访问同词仍收起', async () => {
    const notes = Array.from({ length: 26 }, (_, i) => entry('/notes/n' + i, 'ETF ' + i, 'note', 'etf-notes'))
    vi.mocked(loadSiteIndex).mockResolvedValue({ ...SITE, entries: notes })
    function Note() {
      const navigate = useNavigate()
      return <button onClick={() => navigate(-1)}>返回</button>
    }
    const { container } = render(<MemoryRouter initialEntries={['/invest?q=ETF']}>
      <Routes><Route path="/invest" element={<InvestHub />} /><Route path="/notes/:id" element={<Note />} /></Routes>
    </MemoryRouter>)
    const links = () => container.querySelectorAll('.inv-deep a')
    fireEvent.click(await screen.findByRole('button', { name: /查看更多/ }))
    const href = links()[23].getAttribute('href')
    fireEvent.click(links()[23])
    fireEvent.click(screen.getByText('返回'))
    await waitFor(() => expect(links()).toHaveLength(26))
    expect(document.activeElement?.getAttribute('href')).toBe(href)
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: 'ETF 1' } })
    fireEvent.change(input, { target: { value: 'ETF' } })
    expect(links()).toHaveLength(12)
    window.history.replaceState(null, '')
  })

  it('没有搜索词时不取全站索引', () => {
    open('/invest?section=lab')
    expect(loadSiteIndex).not.toHaveBeenCalled()
  })
})
