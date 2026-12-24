import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import FutureTrends from './FutureTrends'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import FutureTrendsPool from './FutureTrendsPool'
import { POOL } from '../data/futureTrendsPool'
import { RESEARCH_BY_KEY } from '../data/futureTrendsResearch'
import { poolBucket } from '../data/futureTrendsPresentation'
import { TRENDS } from '../data/futureTrends'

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
      expect(sections[sections.length - 1].getAttribute('aria-labelledby'), tab).toMatch(/-us-picks$/)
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
    expect(screen.getByRole('heading', { name: /^核心：先看这 6 家/ })).toBeTruthy()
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
  it('竞选复核展示公司结论，并可访问本次查询记录与完整报告', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=solid-state']}><FutureTrends /></MemoryRouter>)
    const review = within(screen.getByRole('region', { name: '核心候选池竞选复核' }))
    expect(review.getByText(/本轮没有新增已认证的现价买入标的/)).toBeTruthy()
    expect(review.getByText('查看全部 40 家公司的竞选去向')).toBeTruthy()
    expect(review.getByRole('link', { name: /本次重新查询的 MCP 调用记录/ }).getAttribute('href')).toContain('/solid-state-core-review-2026-10-09/manifest.json')
    expect(review.getByRole('link', { name: /完整竞选报告/ }).getAttribute('href')).toContain('/review.md')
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
    expect(screen.queryByRole('heading', { name: '固态电池', level: 2 })).toBeNull()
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
