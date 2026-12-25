import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import FutureTrends from './FutureTrends'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import FutureTrendsPool from './FutureTrendsPool'
import { coreVerdict } from './FutureTrendsCore'
import { POOL } from '../data/futureTrendsPool'
import { CORE } from '../data/futureTrendsCore'
import { RESEARCH_BY_KEY } from '../data/futureTrendsResearch'
import { dateLabel, poolBucket, presentation, priceLabel } from '../data/futureTrendsPresentation'
import { TRENDS } from '../data/futureTrends'
import * as gates from '../features/research/reviewedGates'

// 每日行情刷新会改海外入围公司的现价与情景赔率，「满足情景门槛」的海外家数随之在 0～7 之间变化（11-12 前为 0 家）。
// 23 家海外入围公司的行情与赔率字段固定为测试最后修改时（2026-11-20 行情刷新后）的数据，其余字段与其他公司仍用真实数据。
vi.mock('../data/futureTrendsResearch.index.json', async importOriginal => {
  const pinned = (await import('./__fixtures__/future-trends-research-overseas-pinned.json')).default as { records: { key: string }[] }
  const byKey = new Map(pinned.records.map(r => [r.key, r]))
  const actual = (await importOriginal()) as { default: { key: string }[] }
  return { default: actual.default.map(r => ({ ...r, ...byKey.get(r.key) })) }
})

describe('主题研究（原未来趋势）', () => {
  it('每个赛道每个环节都有公司，且无重复赛道', () => {
    expect(new Set(TRENDS.map(t => t.id)).size).toBe(TRENDS.length)
    for (const t of TRENDS) for (const l of t.chain) {
      expect(l.cn.length + l.us.length, `${t.name}/${l.link}`).toBeGreaterThan(0)
    }
  })

  it('页面可切换赛道，并带有非投资建议声明', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=ai']}><FutureTrends /></MemoryRouter>)
    expect(screen.getByText(/业务说明与来源更新于/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '候选池' }).getAttribute('href')).toBe('/candidates?tab=research')
    expect(screen.getByRole('navigation', { name: '产业链环节索引' })).toBeTruthy()
    expect(screen.queryByText(/公司检索/)).toBeNull()
    expect(screen.getAllByText(/一手报告 ·/).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /寒武纪.*半年.*第 [0-9]+ 页/ }).getAttribute('href')).toContain('.cninfo.com.cn/finalpage/')
    expect(screen.getAllByText(/核对资料 ·/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/本轮未逐家公司复核/)).toBeNull()
    expect(screen.getByRole('link', { name: '服务器、PCB、连接器与高速覆铜板' }).getAttribute('href')).toMatch(/^#ai-chain-/)
    expect(screen.getAllByRole('link', { name: 'HBM 官方产品资料' })[0].getAttribute('href')).toBe('https://www.micron.com/products/memory/hbm')
    fireEvent.click(screen.getByRole('tab', { name: '智能驾驶' }))
    expect(screen.getByRole('heading', { name: '智能驾驶' })).toBeTruthy()
  })

  it('七个赛道都有中国公司研究，展示护城河和情景证据', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=ai']}><FutureTrends /></MemoryRouter>)
    for (const name of ['机器人与具身智能', '创新药', '航空航天', '新能源', '半导体与先进制造', '新材料', '脑机接口、量子计算与合成生物']) {
      fireEvent.click(screen.getByRole('tab', { name }))
      expect(screen.getByRole('heading', { name: new RegExp(`^${name}中国公司研究`) })).toBeTruthy()
      expect(screen.getAllByRole('columnheader', { name: '好在哪' }).length).toBeGreaterThan(0)
    }
  })

  it('AI 公司可进入二级研究页，并写明旧估价没核实', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=ai']}><FutureTrends /></MemoryRouter>)
    expect(screen.getAllByText('中际旭创').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: '中际旭创' }).every(a => a.getAttribute('href') === '/future-trends/company/listed-300308')).toBe(true)
    expect(screen.getAllByText(/倍（旧估价，没核实）/).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T\d|\[MISSING\]/)
  })

  it('九个赛道最底部都有海外公司研究', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=ai']}><FutureTrends /></MemoryRouter>)
    for (const [tab, title] of [['人工智能', '人工智能'], ['智能驾驶', '智能驾驶'], ['机器人与具身智能', '机器人与具身智能'], ['创新药', '创新药'], ['航空航天', '航空航天'], ['新能源', '新能源'], ['半导体与先进制造', '半导体与先进制造'], ['新材料', '新材料'], ['脑机接口、量子计算与合成生物', '脑机接口、量子计算与合成生物']]) {
      fireEvent.click(screen.getByRole('tab', { name: tab }))
      // 表格外壳（TableWrap）也是 region，这里只看页面板块 section
      const sections = screen.getAllByRole('region').filter(r => r.tagName === 'SECTION')
      expect(sections[sections.length - 1].getAttribute('aria-labelledby'), tab).toMatch(/-us-picks-title$/)
      expect(screen.getByRole('heading', { name: new RegExp(`^${title}海外公司研究`) })).toBeTruthy()
    }
  })

  it('研究筛出按市场联动统计，默认展示满足情景门槛的公司', () => {
    render(<MemoryRouter initialEntries={['/candidates?tab=research']}><FutureTrendsPool /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: /^研究筛出/ })).toBeTruthy()
    expect(screen.getByText(/实际胜率未经校准/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '海外' }))
    expect(screen.getByRole('button', { name: '海外' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /^满足情景门槛/ }))
    expect(screen.getByRole('table').querySelectorAll('tbody tr').length).toBeGreaterThan(0)
    const count = screen.getByRole('table').querySelectorAll('tbody tr').length
    expect(count).toBeLessThan(20)
    expect(screen.getByRole('button', { name: /^满足情景门槛/ }).textContent).toBe(`满足情景门槛${count}`)
    fireEvent.click(screen.getByRole('button', { name: /^其余入围公司/ }))
    expect(screen.getByRole('table').querySelectorAll('tbody tr').length).toBeGreaterThan(0)
  })

  it('研究筛出顶部先说几家过关；每家理由点开再看，超过 6 家可「再看」；读取中不给结论', () => {
    const view = render(<MemoryRouter initialEntries={['/candidates?tab=research&view=4']}><FutureTrendsPool loading /></MemoryRouter>)
    expect(screen.queryByTestId('ft-plain')).toBeNull()
    view.unmount()
    render(<MemoryRouter initialEntries={['/candidates?tab=research&view=4']}><FutureTrendsPool /></MemoryRouter>)
    expect(screen.getByTestId('ft-plain').textContent).toMatch(/没有一家够便宜|有 \d+ 家公司，涨的够跌的 2 倍/)
    const unfold = screen.getAllByRole('button', { name: /^看理由和隐忧/ })[0]
    fireEvent.click(unfold)
    expect(unfold.getAttribute('aria-expanded')).toBe('true')
    expect(unfold.closest('tr')!.classList.contains('is-open')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '再看 14 家' }))
    expect(document.querySelector('.ft-list')!.classList.contains('is-all')).toBe(true)
  })

  it('研究筛出：旧研究过关、后来按新财报重看还不够便宜的，不算过关，并写出新结论', () => {
    const page = () => render(<MemoryRouter initialEntries={['/candidates?tab=research']}><FutureTrendsPool /></MemoryRouter>)
    const passed = () => Number(/入围池满足情景门槛 (\d+) 家/.exec(document.body.textContent!)![1])
    const view = page()
    const before = passed()
    view.unmount()
    // 行情每天在变，过关名单也会变：挑当天排在过关名单里的一家
    const picked = POOL.map(e => RESEARCH_BY_KEY.get(e.key)!).find(r => r && poolBucket(r) === 'buy' && gates.refKeysOf(r.code).length)!
    const [market, code] = gates.refKeysOf(picked.code)[0].split(':')
    const fresh = { key: `${market}:${code}`, market, code, name: picked.name, rating: '条件关注', date: '2026-12-24', gate: 90, price: 100, priceDate: '2026-12-23', currency: 'CNY', gap: 0.1 }
    const spy = vi.spyOn(gates, 'useReviewedGates').mockReturnValue([fresh])
    const next = page()
    expect(passed()).toBe(before - 1)
    expect(screen.getByTestId('ft-plain').textContent).toContain('以前过关、按新财报重看后不够便宜的1 家')
    expect(screen.queryByRole('link', { name: '12 月 24 日新结论' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: picked.name } })
    fireEvent.click(screen.getByRole('button', { name: /^其余入围公司/ }))
    expect(screen.getByRole('link', { name: '12 月 24 日新结论' }).closest('small')!.textContent).toContain('先不买，约 90 元才算便宜')
    next.unmount()
    // 新结论也说到价了：照旧算过关
    spy.mockReturnValue([{ ...fresh, price: 80, gap: -0.125 }])
    page()
    expect(passed()).toBe(before)
    spy.mockRestore()
  })

  it('候选池已独立成页：页签里不再有候选池，旧链接 ?tab=pool 带着筛选跳到 /candidates', () => {
    function Where(): JSX.Element { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p> }
    render(<MemoryRouter initialEntries={['/future-trends?tab=pool&view=2&market=海外']}><Routes>
      <Route path="/future-trends" element={<FutureTrends />} />
      <Route path="/candidates" element={<Where />} />
    </Routes></MemoryRouter>)
    const where = new URL(`http://x${screen.getByTestId('where').textContent}`)
    expect(where.pathname).toBe('/candidates')
    expect(where.searchParams.get('tab')).toBe('research')
    expect(where.searchParams.get('view')).toBe('2')
    expect(where.searchParams.get('market')).toBe('海外')
  })

  it('第一个页签是核心 8，展示优先与备选及价格条件', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=ai']}><FutureTrends /></MemoryRouter>)
    const tabs = screen.getAllByRole('tab')
    expect(tabs[0].textContent).toBe('核心')
    fireEvent.click(screen.getByRole('tab', { name: '核心' }))
    expect(screen.getByRole('heading', { name: '优先跟踪' })).toBeTruthy()
    expect(screen.getAllByRole('table').reduce((n,t) => n+t.querySelectorAll('tbody tr').length,0)).toBe(8)
    expect(screen.getByText(/当前情景估值均为待复核草稿/)).toBeTruthy()
    expect(screen.getByText(/最近核验行情的日期为/)).toBeTruthy()
    expect(screen.queryByText(/行情核验于2026-10-13/)).toBeNull()
  })

  it('研究筛出与核心都能下载当前选择的公司 JSON', async () => {
    vi.useFakeTimers()
    const blobs: Blob[] = []
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = ((b: Blob) => { blobs.push(b); return 'blob:x' }) as typeof URL.createObjectURL
    URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL
    // 只记录下载文件名，不真的点：jsdom 会把 blob 链接当成跨文档跳转并在 stderr 报 Not implemented
    const clicks: string[] = []
    const origClick = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      if (this.download) clicks.push(this.download)
    }
    try {
      const pooled = render(<MemoryRouter initialEntries={['/candidates?tab=research']}><FutureTrendsPool /></MemoryRouter>)
      fireEvent.click(screen.getByRole('button', { name: '海外' }))
      fireEvent.click(screen.getByRole('button', { name: '导出筛选结果 JSON' }))
      const pool = JSON.parse(await blobs[0].text())
      expect(pool.map((r: { key: string }) => r.key).sort()).toEqual(POOL.filter(x => x.market === '海外' && poolBucket(RESEARCH_BY_KEY.get(x.key)!) === 'buy').map(x => x.key).sort())
      expect(pool.every((x: { key: string }) => x.key.startsWith('海外:'))).toBe(true)
      expect(pool[0]).toHaveProperty('valuationStatus')
      pooled.unmount()
      render(<MemoryRouter initialEntries={['/future-trends?tab=ai']}><FutureTrends /></MemoryRouter>)
      fireEvent.click(screen.getByRole('tab', { name: '核心' }))
      fireEvent.click(screen.getByRole('button', { name: '导出核心 JSON' }))
      const core = JSON.parse(await blobs[1].text())
      expect(core).toHaveLength(8)
      expect(core.every((x: { core: boolean }) => x.core)).toBe(true)
      expect(core[0]).toHaveProperty('moat')
      expect(clicks).toHaveLength(2)
      expect(clicks[1]).toBe('未来趋势核心名单-研究模型-2026-10-09.json')
      expect(clicks[1]).not.toMatch(/核心研究-2026-10-09/)
    } finally {
      HTMLAnchorElement.prototype.click = origClick
      vi.runOnlyPendingTimers()
      vi.useRealTimers()
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })
})

describe('固态电池专题', () => {
  it('值得接着看的公司写明结论，并可访问本次查询记录与完整报告', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=solid-state']}><FutureTrends /></MemoryRouter>)
    const review = within(screen.getByRole('region', { name: '哪几家值得接着看' }))
    expect(review.getByText(/没有一家现在可以买/)).toBeTruthy()
    expect(review.getByText('查看全部 40 家公司的结论')).toBeTruthy()
    expect(review.getByRole('link', { name: /本次重新查询的 MCP 调用记录/ }).getAttribute('href')).toContain('/solid-state-core-review-2026-10-09/manifest.json')
    expect(review.getByRole('link', { name: /^完整报告/ }).getAttribute('href')).toContain('/review.md')
  })
  it('显示 MCP 覆盖、财务口径与缺项，并支持现名和港股代码检索', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=solid-state']}><FutureTrends /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: '本轮 MCP 更新：覆盖范围与研究调整' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '2026H1 集团财务比较' })).toBeTruthy()
    expect(screen.getByText(/贝特瑞已取得 920185 最新公开报价/)).toBeTruthy()
    const search = screen.getByRole('textbox', { name: '搜索公司 / 代码' })
    fireEvent.change(search, { target: { value: '五矿新能' } })
    expect(screen.getByRole('status').textContent).toMatch(/^显示 1 \/ /)
    fireEvent.change(search, { target: { value: '1772.HK' } })
    expect(screen.getByRole('status').textContent).toMatch(/^显示 1 \/ /)
    expect(within(screen.getByRole('region', { name: '公司研究池：从产业格局逐条提取' })).getByRole('link', { name: '赣锋锂业' }).getAttribute('href')).toBe('/future-trends/solid-state/002460-sz')
    const manifest = screen.getByRole('link', { name: /下载本轮调用及原始文件索引/ })
    expect(manifest.getAttribute('href')).toContain('/research/solid-state-mcp-2026-10-09/manifest.json')
  })
  it('支持独立 tab 深链接，展示产业研究并可返回其他赛道', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=solid-state']}><FutureTrends /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: '固态电池' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '固态电池' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /价值链：谁付钱/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /三情景与赔率/ })).toBeTruthy()
    expect(screen.getByText('本报告仅供研究参考，不构成个人投资建议。')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '新能源' }))
    expect(screen.queryByText('本报告仅供研究参考，不构成个人投资建议。')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: '固态电池' }))
    expect(screen.getByRole('heading', { name: '固态电池' })).toBeTruthy()
  })

  it('公司池可按关键词和环节交叉筛选，研究锚点对应本页卡片', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=solid-state']}><FutureTrends /></MemoryRouter>)
    const search = screen.getByRole('textbox', { name: '搜索公司 / 代码' })
    fireEvent.change(search, { target: { value: '先导' } })
    expect(screen.getByRole('status').textContent).toMatch(/^显示 1 \/ /)
    const company = within(screen.getByRole('region', { name: '公司研究池：从产业格局逐条提取' })).getByRole('link', { name: '先导智能' })
    expect(company.getAttribute('href')).toBe('/future-trends/solid-state/300450-sz')
    expect(document.getElementById('solid-company-lead')).toBeTruthy()
    fireEvent.change(screen.getByRole('combobox', { name: '产业环节' }), { target: { value: '电芯制造' } })
    expect(screen.getByRole('status').textContent).toMatch(/^显示 0 \/ /)
    expect(screen.getByText(/未找到匹配公司/)).toBeTruthy()
  })
})

describe('主题研究：先说结论，其余收起', () => {
  const open = (url: string) => render(<MemoryRouter initialEntries={[url]}><FutureTrends /></MemoryRouter>)
  const folds = () => [...document.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]

  it('核心页签写明不是买入信号，名单来历默认收着', () => {
    open('/future-trends')
    const card = screen.getByTestId('ft-core-plain').textContent
    const lead = screen.getByText(/这份名单用来跟踪公司/)
    const count = (priority: number) => CORE.filter(x => presentation(x.research).priority === priority).length
    expect(lead.textContent).toBe(`这份名单用来跟踪公司。先看 ${count(1)} 家，另有 ${count(2)} 家备选。上了名单不等于可以买，看下面这句。`)
    expect(card).toContain('最近一次核对报价')
    for (const { research: r } of CORE.filter(x => x.research.price !== null)) {
      const row = screen.getByRole('button', { name: '看理由和隐忧 ' + r.name }).closest('tr')!
      expect(row.querySelector('.ft-brief')?.textContent).toContain(`${dateLabel(r.priceDate.slice(0, 10))} 报价：${priceLabel(r.price, r.currency)}`)
    }
    const dates = screen.getByText('名单和报价是哪天的')
    expect(dates.closest('details')?.open).toBe(false)
    fireEvent.click(dates)
    expect(dates.closest('details')?.open).toBe(true)
    expect(within(dates.parentElement!).getByRole('note').textContent).toMatch(/核验日期.*行情日期.*原研究日期/)
    expect(folds().map(d => d.open)).toEqual([false])
    fireEvent.click(folds()[0].querySelector('summary')!)
    expect(folds()[0].open).toBe(true)
  })

  it('核心页签：后来按新财报重看过的写出新结论，旧的「2 倍」不再算数', () => {
    const view = open('/future-trends')
    const twice = () => /能涨的够能跌的 2 倍(\d+ 家|没有)/.exec(screen.getByTestId('ft-core-plain').textContent!)![1]
    const before = parseInt(twice()) || 0
    view.unmount()
    const r = CORE.map(x => x.research).find(x => (x.ratio ?? 0) >= 2 && gates.refKeysOf(x.code).length)
    if (!r) return // 当天的旧估价里没有一家到 2 倍，就没有要改口的
    const [market, code] = gates.refKeysOf(r.code)[0].split(':')
    const spy = vi.spyOn(gates, 'useReviewedGateState').mockReturnValue([{ key: `${market}:${code}`, market, code, name: r.name, rating: '条件关注', date: '2026-12-24', gate: 90, price: 100, priceDate: '2026-12-23', currency: 'CNY', gap: 0.1 }])
    open('/future-trends')
    expect(parseInt(twice()) || 0).toBe(before - 1)
    expect(screen.getByTestId('ft-core-plain').textContent).toContain('后来按最新财报重看过的1 家，以新结论为准')
    expect(screen.getByRole('link', { name: '12 月 24 日新结论' }).closest('small')!.textContent).toContain('先不买')
    // 同一行不再摆旧的比值和旧条件价
    const row = screen.getByRole('link', { name: '12 月 24 日新结论' }).closest('tr')!
    expect(row.textContent).not.toContain('2:1 条件价')
    expect(row.textContent).not.toContain(`${r.ratio!.toFixed(2)} : 1`)
    expect(row.textContent).toContain('旧的算法不算数了')
    expect(screen.getByTestId('ft-core-plain').querySelector('h3')!.textContent!.replace(/\s/g, '')).toBe(`${CORE.length}家里1家现在不急着买，${CORE.length - 1}家还没重看。`)
    spy.mockRestore()
  })

  it('核心页大标题按新结论算：每一家都还不便宜，才说都不急着买', () => {
    const codes = ['600519', '000858']
    const review = (code: string, gap: number, date = '2026-12-24'): gates.ReviewedGate => ({ key: `cn:${code}`, market: 'cn', code, name: code, rating: '观察', date, gate: 1, gap })
    expect(coreVerdict(codes, codes.map(c => review(c, 0.2)))).toBe('2 家现在都不急着买。')
    expect(coreVerdict(codes, [review(codes[0], 0.2), review(codes[1], 0)])).toBe('2 家里 1 家现在不急着买，1 家到了便宜价。')
    expect(coreVerdict(codes, [review(codes[0], 0.2), review(codes[1], 0.2, '2026-01-01')])).toBe('2 家里 1 家现在不急着买，1 家还没重看。')
    expect(coreVerdict(codes, [])).toBe('2 家公司都还没按最新财报重看过。')
    expect(coreVerdict(codes, null)).toContain('没读到')
    expect(coreVerdict(codes, undefined)).toContain('正在读')
  })

  it('赛道页签：结论写环节和公司数，每个环节收着且原锚点还在', () => {
    open('/future-trends?tab=ai')
    const ai = TRENDS.find(t => t.id === 'ai')!
    expect(screen.getByTestId('ft-trend-plain').textContent).toContain(`这个赛道分 ${ai.chain.length} 个环节`)
    expect(folds().every(d => !d.open)).toBe(true)
    for (const id of ['ai-chain-0', 'ai-picks', 'ai-us-picks']) expect(document.querySelector(`#${id} > details.pf-fold`), id).toBeTruthy()
  })

  it('固态电池：先写还不到买的时候，各节收着且目录锚点对得上', () => {
    open('/future-trends?tab=solid-state')
    expect(screen.getByTestId('solid-plain').textContent).toContain('还不到买的时候')
    expect(folds().every(d => !d.open)).toBe(true)
    for (const a of within(screen.getByRole('navigation', { name: '固态电池专题索引' })).getAllByRole('link')) {
      expect(document.querySelector(`${a.getAttribute('href')} > details.pf-fold`), a.textContent!).toBeTruthy()
    }
  })
})
