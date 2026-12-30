import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPaletteProvider, useCommandPalette } from './CommandPalette'
import { RECENT_PAGES_KEY } from '../features/recent-pages/store'
import { searchCompanies, type CompanyIndexEntry } from '../data/siteMap'
import { resetSiteTextCache } from '../features/site-search/load'
import type { SiteIndex, SiteTextShard } from '../features/site-search/types'

const INDEX: CompanyIndexEntry[] = [
  { c: 'MSFT', n: '微软', m: 'us', s: '信息技术', p: 'wr', q: 'weiruan' },
  { c: 'AAPL', n: '苹果', m: 'us', s: '信息技术', p: 'pg', q: 'pingguo' },
  { c: 'AAP', n: 'Advance Auto Parts', m: 'us', s: '可选消费' },
  { c: '00700', n: '腾讯控股', m: 'hk', s: '软件服务', p: 'txkg', q: 'tengxunkonggu' },
  { c: '09988', n: '阿里巴巴-W', m: 'hk', p: 'albbw', q: 'alibabaw' },
  { c: '600519', n: '贵州茅台', m: 'cn', s: '主要消费', p: 'gzmt', q: 'guizhoumaotai' },
  { c: '600700', n: '某某股份', m: 'cn', p: 'mmgf', q: 'moumougufen' },
  { c: 'BABA', n: '阿里巴巴', m: 'adr', p: 'albb', q: 'alibaba' },
  { c: 'TME', n: '腾讯音乐', m: 'adr', p: 'txyy', q: 'tengxunyinyue' },
  { c: '600036', n: '招商银行', m: 'cn', p: 'zsyh', q: 'zhaoshangyinhang' },
  { c: '600132', n: '重庆啤酒', m: 'cn', p: 'cqpj', q: 'chongqingpijiu' },
  { c: '601857', n: '中石', m: 'cn', p: 'zs', q: 'zhongshi' },
]

const SITE: SiteIndex = {
  version: 1,
  generatedAt: '2026-12-01',
  clusters: [{ id: 'third', label: '三方平台' }, { id: 'book', label: '规则与书' }, { id: 'tools', label: '估值与工具' }],
  entries: [
    { id: '/market-mood', u: '/market-mood', t: '开盘啦', k: 'page', c: 'third', p: 'kpl' },
    { id: '/market-mood/lhb', u: '/market-mood/lhb', t: '龙虎榜', k: 'tab', c: 'third', p: 'lhb', up: 0 },
    { id: '/first-book/read/26.md', u: '/first-book/read/26.md', t: '第26章 公司', k: 'chapter', c: 'book' },
    { id: '/index-panorama/', u: '/index-panorama/', t: '指数全景', k: 'page', c: 'tools', f: 1 },
  ],
  edges: [],
  text: [{ kind: 'chapter', file: 'site-text-chapter.json', chunks: 1 }],
}
const SHARD: SiteTextShard = {
  kind: 'chapter',
  chunks: [{ e: '/first-book/read/26.md', h: '护城河', u: '/first-book/read/26.md#chapter-section-2', x: '护城河决定了一家公司能否长期赚钱。' }],
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
/** 按地址返回：公司索引总是有；站点索引和全文默认 404（旧行为），withSite 时返回夹具 */
const okFetch = (withSite = false) => vi.fn(async (url: string) => {
  if (String(url).endsWith('company-index.json')) return json({ version: 1, count: INDEX.length, items: INDEX })
  if (withSite && String(url).endsWith('site-index.json')) return json(SITE)
  if (withSite && String(url).endsWith('site-text-chapter.json')) return json(SHARD)
  return new Response('nope', { status: 404 })
})
const callsTo = (name: string) => fetchMock.mock.calls.filter(c => String(c[0]).endsWith(name)).length
let fetchMock: ReturnType<typeof okFetch>
beforeEach(() => { fetchMock = okFetch(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { vi.unstubAllGlobals(); resetSiteTextCache() })

afterEach(() => { cleanup(); localStorage.clear(); document.body.style.overflow = '' })

function Where(): JSX.Element { return <p data-testid="where">{useLocation().pathname}</p> }
function Opener(): JSX.Element { const { open } = useCommandPalette(); return <button onClick={open}>打开</button> }
function Elsewhere(): JSX.Element { const nav = useNavigate(); return <button onClick={() => nav('/about')}>去关于</button> }

const setup = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}>
    <CommandPaletteProvider>
      <Opener /><Elsewhere /><input aria-label="别的输入框" />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </CommandPaletteProvider>
  </MemoryRouter>
)
const dialog = () => screen.queryByRole('dialog', { name: '搜索全站' })

describe('CommandPalette', () => {
  it('⌘K 打开并聚焦输入框，Esc 关闭并把焦点还回去', () => {
    setup()
    const opener = screen.getByRole('button', { name: '打开' })
    opener.focus()
    fireEvent.keyDown(opener, { key: 'k', metaKey: true })
    expect(dialog()).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('combobox'))
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(opener)
    expect(document.body.style.overflow).toBe('')
  })

  it('Ctrl+K 也能打开；在别的输入框里按 / 不打开', () => {
    setup()
    const other = screen.getByLabelText('别的输入框')
    other.focus()
    fireEvent.keyDown(other, { key: '/' })
    expect(dialog()).toBeNull()
    fireEvent.keyDown(other, { key: 'k', ctrlKey: true })
    expect(dialog()).toBeTruthy()
  })

  it('搜到重看过的公司：名字下面直接写还要再跌多少才便宜；没重看过的不写', async () => {
    const refs = { version: 1, items: { 'us:MSFT': { n: '微软', r: '条件关注', w: { d: '2026-12-22', g: 424 }, q: { price: 460.21, priceDate: '2026-12-23', currency: 'USD' } } } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).endsWith('company-refs.json') ? json(refs) : (fetchMock as unknown as (u: string) => Promise<Response>)(url)))
    setup()
    fireEvent.keyDown(document.body, { key: '/' })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'MSFT' } })
    expect((await screen.findByText('再跌 8% 才便宜（424 美元）')).closest('[role=option]')!.textContent).toContain('微软')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'AAPL' } })
    await screen.findByText('苹果')
    expect(screen.queryByText(/才便宜/)).toBeNull()
  })

  it('不在输入框时按 / 打开', () => {
    setup()
    fireEvent.keyDown(document.body, { key: '/' })
    expect(dialog()).toBeTruthy()
  })

  it('输入后回车跳到第一项，面板关闭', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'dcf' } })
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/dcf')
    expect(dialog()).toBeNull()
  })

  it('Enter 跳转后原焦点已卸载：再开再关回落到顶栏跳转按钮', () => {
    const search = document.createElement('button')
    search.className = 'site-search-btn'
    search.textContent = '搜索'
    document.body.appendChild(search)

    function TransientOpener(): JSX.Element {
      const { open } = useCommandPalette()
      const { pathname } = useLocation()
      if (pathname !== '/') return <p data-testid="where">{pathname}</p>
      return (
        <>
          <button onClick={open}>打开</button>
          <p data-testid="where">{pathname}</p>
        </>
      )
    }

    render(
      <MemoryRouter initialEntries={['/']}>
        <CommandPaletteProvider>
          <Routes>
            <Route path="*" element={<TransientOpener />} />
          </Routes>
        </CommandPaletteProvider>
      </MemoryRouter>,
    )

    const opener = screen.getByRole('button', { name: '打开' })
    opener.focus()
    fireEvent.click(opener)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'dcf' } })
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/dcf')
    expect(dialog()).toBeNull()
    expect(document.body.contains(opener)).toBe(false)

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    expect(dialog()).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(search)
    search.remove()
  })

  it('↓ 移动高亮后回车跳到第二项', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '网格' } })
    const options = screen.getAllByRole('option')
    expect(options.length).toBeGreaterThan(1)
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
    const target = options[1].getAttribute('data-path')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe(target)
  })

  it('↑ 在第一项时回到最后一项', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '网格' } })
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    const options = screen.getAllByRole('option')
    expect(options[options.length - 1].getAttribute('aria-selected')).toBe('true')
  })

  it('无匹配时提示，回车不跳转', () => {
    setup('/about')
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzzz不存在' } })
    expect(screen.getByText('没有匹配的页面或公司')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/about')
    expect(dialog()).toBeTruthy()
  })

  it('查询为空时先给全站蒲公英入口，再列最近访问', () => {
    localStorage.setItem(RECENT_PAGES_KEY, JSON.stringify(['/monitor']))
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(screen.getByText('最近访问')).toBeTruthy()
    const options = screen.getAllByRole('option')
    expect(options[0].getAttribute('data-path')).toBe('/explore')
    expect(options[1].getAttribute('data-path')).toBe('/monitor')
    expect(options.filter(o => o.getAttribute('data-path') === '/explore')).toHaveLength(1)
    expect(screen.getAllByRole('option').filter(o => o.getAttribute('data-path') === '/monitor')).toHaveLength(1)
  })

  it('先呈现靠前的入口，浏览器还没空闲就按 ↑ 也能选中末项并打开', () => {
    vi.stubGlobal('requestIdleCallback', () => 1)
    vi.stubGlobal('cancelIdleCallback', vi.fn())
    setup()
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
    const box = screen.getByRole('combobox')
    const firstCount = screen.getAllByRole('option').length
    expect(firstCount).toBeLessThan(30)
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    const options = screen.getAllByRole('option')
    expect(options.length).toBeGreaterThan(firstCount)
    expect(box.getAttribute('aria-activedescendant')).toBe(options.at(-1)?.id)
    const target = options.at(-1)!.getAttribute('data-path')!
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe(new URL(target, 'https://example.org').pathname)
  })

  it('路由变化时自动关闭并解除滚动锁', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    act(() => { fireEvent.click(screen.getByRole('button', { name: '去关于' })) })
    expect(dialog()).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('中文输入法选词时的回车和方向键不触发跳转或移动高亮', () => {
    setup('/about')
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '网格' } })
    fireEvent.keyDown(box, { key: 'ArrowDown', isComposing: true })
    expect(screen.getAllByRole('option')[0].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })
    expect(screen.getByTestId('where').textContent).toBe('/about')
    expect(dialog()).toBeTruthy()
  })

  it('点遮罩关闭', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.mouseDown(document.querySelector('.cmdk-overlay') as Element)
    expect(dialog()).toBeNull()
  })

  it('首次打开才取公司索引，再次打开不重取', async () => {
    setup()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(callsTo('company-index.json')).toBe(1)
    expect(callsTo('site-index.json')).toBe(1)
    await waitFor(() => expect(callsTo('company-index.json')).toBe(1))
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    await screen.findByRole('combobox')
    expect(callsTo('company-index.json')).toBe(1)
  })

  it('「公司」分组排在页面前，回车进入研究页', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '700' } })
    expect(await screen.findByRole('group', { name: '公司' })).toBeTruthy()
    const first = screen.getAllByRole('option')[0]
    expect(first.getAttribute('data-path')).toBe('/research-notes/hk/00700')
    expect(first.textContent).toContain('港股')
    expect(screen.queryByText('正在载入公司索引…')).toBeNull()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/research-notes/hk/00700')
  })

  it('公司和页面一起出现时，↓ 能从公司移到页面', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '茅台' } })
    await screen.findByRole('group', { name: '公司' })
    expect(screen.getAllByRole('option')[0].getAttribute('data-path')).toBe('/research-notes/cn/600519')
    fireEvent.change(box, { target: { value: 'dcf' } })
    expect(screen.queryByRole('group', { name: '公司' })).toBeNull()
    expect(screen.getAllByRole('option')[0].getAttribute('data-path')).toBe('/dcf')
  })

  it('输入拼音首字母找到公司，回车进入研究页', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: 'gzmt' } })
    await screen.findByRole('group', { name: '公司' })
    expect(screen.getAllByRole('option')[0].getAttribute('data-path')).toBe('/research-notes/cn/600519')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/research-notes/cn/600519')
  })

  it('索引载入失败时提示，页面搜索照常', async () => {
    fetchMock = vi.fn(async () => { throw new Error('offline') })
    vi.stubGlobal('fetch', fetchMock)
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: 'dcf' } })
    expect(await screen.findByText('公司索引载入失败，暂时只能搜页面')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '公司' })).toBeNull()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/dcf')
  })

  it('索引返回非 200 也按失败处理，下次打开重试', async () => {
    fetchMock = vi.fn(async () => new Response('nope', { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '腾讯' } })
    expect(await screen.findByRole('status')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('公司索引载入失败，暂时只能搜页面'))
    expect(screen.getByText('没有匹配的页面或公司')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(callsTo('company-index.json')).toBe(2)
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  })
})

describe('CommandPalette · 全站索引', () => {
  beforeEach(() => { fetchMock = okFetch(true); vi.stubGlobal('fetch', fetchMock) })

  it('页签进「页面与页签」，标出所属页面；回车跳到子页签', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '龙虎榜' } })
    const group = await screen.findByRole('group', { name: '页面与页签' })
    expect(group.textContent).toContain('页签 · 开盘啦')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/market-mood/lhb')
  })

  it('正文命中显示片段并标记命中词，跳到小节锚点', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '长期赚钱' } })
    const group = await screen.findByRole('group', { name: '正文命中' }, { timeout: 2000 })
    expect(group.querySelector('mark')?.textContent).toBe('长期赚钱')
    expect(group.querySelector('[role="option"]')?.getAttribute('data-path')).toBe('/first-book/read/26.md#chapter-section-2')
    expect(callsTo('site-text-chapter.json')).toBe(1)
  })

  it('末尾有「在全站蒲公英中查看」，带上查询词', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '龙虎榜' } })
    const more = await screen.findByRole('group', { name: '更多' })
    expect(more.querySelector('[role="option"]')?.getAttribute('data-path')).toBe('/explore?q=%E9%BE%99%E8%99%8E%E6%A6%9C')
  })

  it('需整页跳转的条目用 location.assign', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '指数全景' } })
    await screen.findByRole('group', { name: '页面与页签' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(assign).toHaveBeenCalledWith('/index-panorama/')
  })
})

describe('searchCompanies', () => {
  const codes = (q: string) => searchCompanies(q, INDEX).map(e => `${e.m}:${e.c}`)

  it('港股代码带不带前导零都命中', () => {
    expect(codes('700')[0]).toBe('hk:00700')
    expect(codes('00700')[0]).toBe('hk:00700')
    expect(codes('0700')[0]).toBe('hk:00700')
    expect(codes('9988')).toEqual(['hk:09988'])
  })

  it('A 股 6 位代码精确与前缀', () => {
    expect(codes('600519')).toEqual(['cn:600519'])
    expect(codes('6005')).toEqual(['cn:600519'])
    // 700 不会误中 600700（只比前缀，不比包含）
    expect(codes('700')).not.toContain('cn:600700')
  })

  it('美股代码不分大小写，精确代码排在前缀前', () => {
    expect(codes('aapl')).toEqual(['us:AAPL'])
    expect(codes('aap')).toEqual(['us:AAP', 'us:AAPL'])
    expect(codes('msft')).toEqual(['us:MSFT'])
  })

  it('名称前缀先于包含，英文名不分大小写', () => {
    expect(codes('阿里巴巴')).toEqual(['hk:09988', 'adr:BABA'])
    expect(codes('控股')).toEqual(['hk:00700'])
    expect(codes('auto parts')).toEqual(['us:AAP'])
  })

  it('拼音首字母和全拼前缀都能命中', () => {
    expect(codes('txkg')).toEqual(['hk:00700'])
    expect(codes('TXKG')).toEqual(['hk:00700'])
    expect(codes('gzmt')).toEqual(['cn:600519'])
    expect(codes('gz')).toEqual(['cn:600519'])
    expect(codes('maotai')).toEqual(['cn:600519'])
    expect(codes('yinhang')).toEqual(['cn:600036'])
    expect(codes('guizhoumao')).toEqual(['cn:600519'])
    expect(codes('tengxun')).toEqual(['hk:00700', 'adr:TME'])
    // 全拼包含排在前缀后；两个字母不做包含匹配
    expect(codes('guzhou')).toEqual([])
    expect(codes('gufen')).toEqual(['cn:600700'])
    expect(codes('ao')).toEqual([])
    expect(codes('teng xun yin')).toEqual(['adr:TME'])
    expect(codes('tx')).toEqual(['hk:00700', 'adr:TME'])
    expect(codes('cqpj')).toEqual(['cn:600132'])
    expect(codes('chongqing')).toEqual(['cn:600132'])
  })

  it('拼音排在代码和名称命中之后，首字母精确先于前缀', () => {
    // pg 是苹果首字母，但 aapl 是代码精确命中，仍只出 AAPL 且排第一
    expect(codes('aapl')).toEqual(['us:AAPL'])
    // alibaba：英文名称不含它，靠全拼；首字母 albb 精确排在 albbw 前缀前
    expect(codes('albb')).toEqual(['adr:BABA', 'hk:09988'])
    // zs：首字母精确的「中石」排在前缀命中的「招商银行」前
    expect(codes('zs')).toEqual(['cn:601857', 'cn:600036'])
    // 代码前缀命中排在拼音前：ms 先出 MSFT，再出首字母 mm… 不会命中
    expect(codes('ms')).toEqual(['us:MSFT'])
    const mixed: CompanyIndexEntry[] = [
      { c: 'ZSX', n: '某美股', m: 'us', p: 'mmg', q: 'moumeigu' },
      { c: '600036', n: '招商银行', m: 'cn', p: 'zsyh', q: 'zhaoshangyinhang' },
    ]
    expect(searchCompanies('zs', mixed).map(e => e.c)).toEqual(['ZSX', '600036'])
    const maotai: CompanyIndexEntry[] = [
      { c: '600519', n: '贵州茅台', m: 'cn', p: 'gzmt', q: 'guizhoumaotai' },
      { c: '000001', n: '茅台酒', m: 'cn', p: 'mtj', q: 'maotaijiu' },
    ]
    // 全拼前缀先于全拼包含（与索引顺序无关）
    expect(searchCompanies('maotai', maotai).map(e => e.c)).toEqual(['000001', '600519'])
  })

  it('单个字母、带数字或符号的查询不走拼音', () => {
    expect(codes('t')).not.toContain('hk:00700')
    expect(codes('txkg1')).toEqual([])
    expect(codes('tx-kg')).toEqual([])
    // 没有拼音字段的条目（英文名）不受影响
    expect(codes('advance')).toEqual(['us:AAP'])
  })

  it('空查询返回空，结果数有上限', () => {
    expect(codes('  ')).toEqual([])
    const many = Array.from({ length: 20 }, (_, i): CompanyIndexEntry => ({ c: `X${i}`, n: `测试${i}`, m: 'us' }))
    expect(searchCompanies('测试', many)).toHaveLength(8)
    expect(searchCompanies('测试', many, 3)).toHaveLength(3)
  })
})

describe('CommandPalette · 正文异步补入', () => {
  beforeEach(() => { fetchMock = okFetch(true); vi.stubGlobal('fetch', fetchMock) })

  it('没动过高亮：正文补进来后停在第一项', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '长期赚钱' } })
    const text = await screen.findByRole('group', { name: '正文命中' }, { timeout: 2000 })
    expect(text.querySelector('[aria-selected="true"]')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('显示 1 条结果')
    expect(screen.getAllByRole('option').at(-1)?.getAttribute('data-path')).toMatch(/^\/explore\?q=/)
  })

  it('用户移到「更多」后正文结果补进来，回车仍打开「更多」', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '公司' } })
    await screen.findByRole('group', { name: '更多' })
    expect(screen.queryByRole('group', { name: '正文命中' })).toBeNull()
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    expect(screen.getByRole('group', { name: '更多' }).querySelector('[aria-selected="true"]')).toBeTruthy()
    await screen.findByRole('group', { name: '正文命中' }, { timeout: 2000 })
    expect(screen.getByRole('group', { name: '更多' }).querySelector('[aria-selected="true"]')).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/explore')
  })

  it('换词后旧的正文结果立即不显示', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '长期赚钱' } })
    await screen.findByRole('group', { name: '正文命中' }, { timeout: 2000 })
    fireEvent.change(box, { target: { value: '长期赚钱x' } })
    expect(screen.queryByRole('group', { name: '正文命中' })).toBeNull()
  })
})

describe('CommandPalette · 连续搜索', () => {
  beforeEach(() => { fetchMock = okFetch(true); vi.stubGlobal('fetch', fetchMock) })

  it('中文选词期间不查拼音和正文，提交后才查；清空后仍能继续输入', async () => {
    setup()
    fireEvent.keyDown(document.body, { key: '/' })
    const box = screen.getByRole('combobox', { name: '搜索全站' }) as HTMLInputElement
    fireEvent.compositionStart(box)
    fireEvent.change(box, { target: { value: 'txkg' } })
    await act(() => new Promise<void>(resolve => setTimeout(resolve, 260)))
    expect(callsTo('site-text-chapter.json')).toBe(0)
    expect(callsTo('company-refs.json')).toBe(0)
    fireEvent.compositionEnd(box, { target: { value: '长期赚钱' } })
    await screen.findByRole('group', { name: '正文命中' })
    expect(callsTo('company-refs.json')).toBe(0)
    fireEvent.keyDown(box, { key: 'Tab' })
    const clear = screen.getByRole('button', { name: '清空搜索' })
    expect(document.activeElement).toBe(clear)
    fireEvent.click(clear)
    expect(box.value).toBe('')
    expect(document.activeElement).toBe(box)
    expect(screen.getByText('浏览全站')).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '关闭' }))
  })

  it('省流量时可以先查标题，再主动搜索正文', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'connection')
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
    try {
      setup()
      fireEvent.keyDown(document.body, { key: '/' })
      const box = screen.getByRole('combobox')
      fireEvent.change(box, { target: { value: '长期赚钱' } })
      const enable = await screen.findByRole('button', { name: '搜索正文' })
      await act(() => new Promise<void>(resolve => setTimeout(resolve, 260)))
      expect(callsTo('site-text-chapter.json')).toBe(0)
      fireEvent.click(enable)
      expect(document.activeElement).toBe(box)
      expect(await screen.findByRole('group', { name: '正文命中' })).toBeTruthy()
    } finally {
      if (original) Object.defineProperty(navigator, 'connection', original)
      else Reflect.deleteProperty(navigator, 'connection')
    }
  })

  it('正文读取失败，无需改词或重开即可重试', async () => {
    let failed = true
    vi.stubGlobal('fetch', async (url: string) => failed && url.endsWith('site-text-chapter.json')
      ? new Response('', { status: 503 }) : fetchMock(url))
    setup()
    fireEvent.keyDown(document.body, { key: '/' })
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: '长期赚钱' } })
    const retry = await screen.findByRole('button', { name: '重试正文搜索' })
    failed = false
    fireEvent.click(retry)
    expect(document.activeElement).toBe(box)
    expect(await screen.findByRole('group', { name: '正文命中' })).toBeTruthy()
  })
})
