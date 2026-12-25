import React from 'react'
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import IndustryEtf from './IndustryEtf'
import { clearEtfTechnicalCache, type EtfTechRecord, type TechPeriod } from '../data/etfTechnical'

beforeEach(() => clearEtfTechnicalCache())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const renderPage = () => render(<MemoryRouter><IndustryEtf /></MemoryRouter>)
/** 主清单行（排除宽基行内同指数候选对照表） */
const mainRows = (root?: HTMLElement) =>
  (root ? within(root) : screen).getAllByRole('row')
    .filter(r => r.closest('table')?.classList.contains('etf-table') && r.parentElement?.tagName === 'TBODY' && !r.classList.contains('etf-comparison-row'))

describe('IndustryEtf', () => {
  it('手机上各组默认收起，标题下写走势汇总；一筛选就全部打开', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener: () => {}, removeEventListener: () => {} }))
    renderPage()
    const folds = () => [...document.querySelectorAll<HTMLDetailsElement>('details.industry-group-card:not(.etf-method)')]
    expect(folds()).toHaveLength(10)
    expect(folds().some(d => d.open)).toBe(false)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '芯片' } })
    expect(folds().length).toBeGreaterThan(0)
    expect(folds().every(d => d.open)).toBe(true)
  })

  it('电脑上只开宽基那一组，其余先看汇总；一筛选就全部打开', () => {
    renderPage()
    const folds = () => [...document.querySelectorAll<HTMLDetailsElement>('details.industry-group-card:not(.etf-method)')]
    expect(folds().filter(d => d.open).map(d => d.parentElement?.id)).toEqual(['broad-etf'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ETF' } })
    expect(folds().length).toBeGreaterThan(1)
    expect(folds().every(d => d.open)).toBe(true)
  })

  it('显示 7 个行业组与 59 只 ETF，总数与各组数量一致，且行业组为二级分类', () => {
    renderPage()
    expect(screen.getByRole('note').textContent).toMatch(/行业 59（7 组）/)
    // 主清单 10 张表；宽基行内另有同指数候选对照表，不计入
    expect(screen.getAllByRole('table').filter(t => t.classList.contains('etf-table'))).toHaveLength(10)
    const rows = screen.getAllByRole('row').filter(r => {
      if (r.closest('#broad-etf') || r.closest('#other-etf') || r.closest('#bond-fund')) return false
      if (within(r).queryAllByRole('columnheader').length > 0) return false
      return r.closest('table')?.classList.contains('etf-table')
    })
    expect(rows).toHaveLength(59)
    // 一级分类：行业 ETF
    expect(screen.getByRole('heading', { level: 2, name: '行业 ETF' })).toBeTruthy()
    // 二级分类：TMT科技等
    expect(screen.getByRole('heading', { level: 3, name: /TMT科技/ })).toBeTruthy()
  })

  it('明确区分指数分组、基金净值和资产配置，月报保留月份精度', () => {
    renderPage()
    const rows = mainRows()
    const cell = (code: string) => rows.find(row => row.querySelector('.etf-code')?.textContent === code)!
      .querySelector('.etf-c-profile')!
    expect(cell('588200').textContent).toContain('指数前十分组 · 2026-09-30')
    expect(cell('159792').textContent).toContain('基金前十分组 · 2026-06-30')
    expect(cell('159206').querySelector('time')?.dateTime).toBe('2026-09')
    expect(cell('513130').textContent).toContain('基金资产配置 · 2026-09-30')
    expect(cell('513130').textContent).toContain('基金投资97.98%')
    expect(cell('513130').textContent).not.toContain('40.1%')
    expect(cell('159611').textContent).toContain('水电19.44%')
  })

  it('宽基显示规模/成交可展开对照，不显示原选择理由列，笔记综合判断仍在', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      text: async () => url.includes('510300-')
        ? '## 一、结论速览\n\n数据基准：2026-10-14\n\n**综合判断：短期震荡偏强；这是最新文档判断。**\n\n## 二、政策\n\n**综合判断：不应显示后续章节判断。**'
        : '',
    })))
    renderPage()
    const section = screen.getByRole('heading', { name: '宽基 ETF 清单' }).closest('section')!
    const rows = mainRows(section)
    expect(rows).toHaveLength(10)
    expect(within(section).queryByText('已精简的13类指数及原因')).toBeNull()
    const row = rows.find(r => r.querySelector('.etf-code')?.textContent === '510300')!
    expect(within(row).getByText('沪深300')).toBeTruthy()
    expect(within(section).queryByRole('columnheader', { name: /费用/ })).toBeNull()
    expect(within(section).queryByRole('columnheader', { name: '选择理由' })).toBeNull()
    expect(within(section).getByRole('columnheader', { name: '研究笔记' })).toBeTruthy()
    // 笔记判断前面写清笔记日期和距今天数，避免当成今天的看法；过了 45 天原话先收起，点开才看
    fireEvent.click(await within(row).findByRole('button', { name: '已过期，看当时怎么说' }))
    await waitFor(() => expect(row.textContent).toMatch(/10-14 笔记( · \d+ 天前)?短期震荡偏强；这是最新文档判断。/))
    expect(within(row).getByTitle(/数据基准是 2026-10-14 收盘/)).toBeTruthy()
    expect(row.textContent).not.toContain('与510310、510330')
    expect(row.textContent).not.toContain('不应显示后续章节判断')
    expect(within(row).getByRole('link', { name: '分析报告' }).getAttribute('href')).toBe('/notes/510300-csi300-etf-analysis')
    expect(within(row).getByRole('link', { name: '510300' }).getAttribute('href')).toBe('/notes/510300-csi300-etf-analysis')
    // 规模/成交来自 broadEtf.json 真实快照；入选日与规模日、成交日分列
    const toggle = within(row).getByRole('button', { name: '展开沪深300指数同指数对照' })
    expect(toggle.textContent).toMatch(/规模 1068\.8 亿/)
    expect(toggle.textContent).toMatch(/成交 66\.91 亿/)
    fireEvent.click(toggle)
    const fold = row.nextElementSibling as HTMLElement
    expect(fold.querySelector('td')?.colSpan).toBe(8)
    const clocks = fold.querySelector('.etf-broad-metrics__clocks')!
    expect(clocks.textContent).toMatch(/入选日 2026-10-13/)
    expect(clocks.textContent).toMatch(/规模日 2026-09-30/)
    expect(clocks.textContent).toMatch(/成交日 2026-12-17/)
    const peerTable = within(fold).getByRole('table')
    expect(within(peerTable).getAllByRole('row').slice(1)).toHaveLength(4)
    expect(within(peerTable).getByText('510310')).toBeTruthy()
    expect(fold.textContent).toContain('不构成买卖建议')
    expect(within(fold).getByRole('link', { name: '东财概况 ↗' }).getAttribute('href')).toMatch(/jbgk_510300/)
    fireEvent.click(toggle)
    expect(fold.isConnected).toBe(false)
    for (const r of rows) {
      expect(within(r).getByRole('link', { name: '基金档案 ↗' }).getAttribute('href')).toMatch(/^https:\/\/fundf10.eastmoney.com/)
      expect(within(r).getByRole('link', { name: '行情·网格' }).getAttribute('href')).toContain(`code=${r.querySelector('.etf-code')!.textContent}`)
      expect(within(r).getByText(/规模 .+ 亿/).closest('button')).toBeTruthy()
    }
  })

  it('F004：562500 / 159865 链接列同时保留产品分析与行业研报，产品优先', () => {
    renderPage()
    const robot = screen.getByText('562500').closest('tr')!
    const robotNotes = within(robot).getAllByRole('link').filter(a => (a.getAttribute('href') ?? '').startsWith('/notes/'))
    expect(robotNotes.map(a => a.getAttribute('href'))).toEqual([
      '/notes/562500-robot-etf-analysis',
      '/notes/562500-robot-etf-analysis',
      '/notes/562500-robot-etf-analysis',
      '/notes/robotics-industry-research',
    ])
    expect(within(robot).getByRole('link', { name: '机器人ETF对比研报：562500 vs 159530' }).getAttribute('href'))
      .toBe('/notes/robotics-industry-research')

    const livestock = screen.getByText('159865').closest('tr')!
    const livestockNotes = within(livestock).getAllByRole('link').filter(a => (a.getAttribute('href') ?? '').startsWith('/notes/'))
    expect(livestockNotes.map(a => a.getAttribute('href'))).toEqual([
      '/notes/159865-livestock-etf-analysis',
      '/notes/159865-livestock-etf-analysis',
      '/notes/159865-livestock-etf-analysis',
      '/notes/swine-poultry-research',
    ])
    expect(within(livestock).getByRole('link', { name: '猪肉价格周期与生猪养殖股价联动全景研报' }).getAttribute('href'))
      .toBe('/notes/swine-poultry-research')
  })

  it('站内参考链接用 Link 指向 /notes/<slug>', () => {
    renderPage()
    const link = screen.getByRole('link', { name: '机器人ETF对比研报：562500 vs 159530' })
    expect(link.getAttribute('href')).toBe('/notes/robotics-industry-research')
    expect(link.getAttribute('target')).toBeNull()
  })

  it('有研究笔记的 ETF，代码和名称都能点进对应笔记', () => {
    renderPage()
    const row = screen.getByText('159928').closest('tr')!
    const links = within(row).getAllByRole('link').filter(a => a.getAttribute('href')!.startsWith('/notes/'))
    expect(links.map(a => a.getAttribute('href'))).toEqual(Array(links.length).fill('/notes/159928-consumer-etf-analysis'))
    expect(links.length).toBe(3)
    expect(within(row).queryByRole('link', { name: '加入复盘' })).toBeNull()
    expect(screen.getByRole('link', { name: '562500' }).getAttribute('href')).toBe('/notes/562500-robot-etf-analysis')
    expect(screen.getByRole('link', { name: '159865' }).getAttribute('href')).toBe('/notes/159865-livestock-etf-analysis')
    const chipRow = screen.getByText('588200').closest('tr')!
    const chipLinks = within(chipRow).getAllByRole('link').filter(a => a.getAttribute('href')!.startsWith('/notes/'))
    expect(chipLinks.map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/588200-star-chip-etf-analysis'))
    expect(chipLinks[2].textContent).toBe('科创芯片ETF')
    const semiconductorRow = screen.getByText('588170').closest('tr')!
    const semiconductorLinks = within(semiconductorRow).getAllByRole('link').filter(a => a.getAttribute('href')!.startsWith('/notes/'))
    expect(semiconductorLinks.map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/588170-star-semiconductor-etf-analysis'))
    expect(semiconductorLinks[2].textContent).toBe('科创半导体ETF')
    const communicationsRow = screen.getByText('515880').closest('tr')!
    const communicationsLinks = within(communicationsRow).getAllByRole('link')
    expect(communicationsLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/515880-communications-etf-analysis'))
    expect(communicationsLinks[2].textContent).toBe('通信ETF')
    const aiRow = screen.getByText('159819').closest('tr')!
    const aiLinks = within(aiRow).getAllByRole('link')
    expect(aiLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/159819-ai-etf-analysis'))
    expect(aiLinks[2].textContent).toBe('人工智能ETF')
    const softwareRow = screen.getByText('159852').closest('tr')!
    const softwareLinks = within(softwareRow).getAllByRole('link')
    expect(softwareLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/159852-software-etf-analysis'))
    expect(softwareLinks[2].textContent).toBe('软件ETF嘉实')
    const cloudRow = screen.getByText('516510').closest('tr')!
    const cloudLinks = within(cloudRow).getAllByRole('link')
    expect(cloudLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/516510-cloud-computing-etf-analysis'))
    expect(cloudLinks[2].textContent).toBe('云计算ETF易方达')
    const consumerElectronicsRow = screen.getByText('159732').closest('tr')!
    const consumerElectronicsLinks = within(consumerElectronicsRow).getAllByRole('link')
    expect(consumerElectronicsLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/159732-consumer-electronics-etf-analysis'))
    expect(consumerElectronicsLinks[2].textContent).toBe('消费电子ETF华夏')
    const mediaRow = screen.getByText('512980').closest('tr')!
    const mediaLinks = within(mediaRow).getAllByRole('link')
    expect(mediaLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/512980-media-etf-analysis'))
    expect(mediaLinks[2].textContent).toBe('传媒ETF广发')
    const gameRow = screen.getByText('159869').closest('tr')!
    const gameLinks = within(gameRow).getAllByRole('link')
    expect(gameLinks.slice(0, 3).map(a => a.getAttribute('href'))).toEqual(Array(3).fill('/notes/159869-game-etf-analysis'))
    expect(gameLinks[2].textContent).toBe('游戏ETF华夏')
  })

  it('每只 ETF 都有网格详情入口，按代码打开（本站 /grid-trading）', () => {
    renderPage()
    const links = screen.getAllByRole('link', { name: '行情·网格' }).filter(link => !link.closest('#broad-etf') && !link.closest('#other-etf'))
    expect(links).toHaveLength(59)
    const row = screen.getByText('159928').closest('tr')!
    const href = within(row).getByRole('link', { name: '行情·网格' }).getAttribute('href')!
    expect(href.startsWith('/grid-trading?code=159928&name=')).toBe(true)
    expect(new URL(href, 'http://x').searchParams.get('name')).toBeTruthy()
  })

  it('列出策略/商品/货币 ETF 与 7 只场外债基，技术面取不到时显示占位而不报错', () => {
    renderPage()
    const other = screen.getByRole('heading', { name: '策略、商品与货币 ETF' }).closest('section')!
    expect(within(other).getAllByRole('row').slice(1)).toHaveLength(3)
    const bond = screen.getByRole('heading', { name: '债券基金（场外）' }).closest('section')!
    expect(within(bond).getAllByRole('row').slice(1)).toHaveLength(7)
    expect(within(bond).getAllByRole('link', { name: '债基研究报告' })).toHaveLength(7)
  })

  it('外部参考链接在新标签页打开并带 rel=noopener noreferrer', () => {
    renderPage()
    for (const a of screen.getAllByRole('link').filter(a => /^https?:\/\//.test(a.getAttribute('href') ?? ''))) {
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    }
  })
})

// ---------- 概览、走势标签、排序与筛选（用一份假行情） ----------

type Ma = TechPeriod['ma']
const period = (ma: Ma): TechPeriod => ({
  asOf: '2026-11-30', complete: true, count: 200, ma, macd: '偏多', dif: 0.1, dea: 0, histogram: 0.2, rsi: 55, rsiState: '中性',
})
const techRec = (code: string, kind: EtfTechRecord['kind'], day: Ma, week: Ma, changePct: number, ret20: number): EtfTechRecord => ({
  code, name: `行情名${code}`, kind, asOf: '2026-11-30', retrievedAt: '2026-11-30T08:00:00Z', priceSeries: 'qfqday',
  close: 1.234, previousClose: 1.2, changePct, return20SessionsPct: ret20,
  day: period(day), week: period(week), month: period('震荡'),
})
const TECH: EtfTechRecord[] = [
  techRec('510300', '宽基', '多头', '多头', 1.5, 6),
  techRec('159593', '宽基', '震荡', '空头', -2.25, -4),
  techRec('510500', '宽基', '多头', '震荡', 0.3, 2),
  techRec('588200', '行业', '震荡', '震荡', 5.08, 22.4),
  techRec('511880', '货币', '多头', '多头', 0.01, 0.1),
  techRec('000015', '债基', '空头', '震荡', 0.07, -0.04),
]
const rowOf = (code: string) => screen.getAllByText(code).map(el => el.closest('tr')).find(Boolean)!
const stubData = () => vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
  ok: true,
  text: async () => (url.includes('etf-technical-latest.json') ? JSON.stringify({ asOf: '2026-11-30', records: TECH }) : ''),
})))

describe('IndustryEtf 概览与交互', () => {
  it('页顶概览：按走势计数（不计货币 ETF 和债基），写明数据日和板块强弱', async () => {
    stubData()
    renderPage()
    const overview = await screen.findByRole('region', { name: '今天一眼看' })
    expect(overview.textContent).toContain('数据截至 2026-11-30 收盘')
    expect(overview.textContent).toMatch(/4 只场内 ETF 里，1 只处在上升趋势，2 只在震荡，1 只处在下降趋势/)
    expect(overview.textContent).toContain('3 只上涨、1 只下跌')
    expect(within(overview).getByRole('img', { name: '上升趋势 1 只，震荡 2 只，下降趋势 1 只' })).toBeTruthy()
    // 板块平均：TMT +22.4% 在前，宽基 (6 − 4 + 2) / 3 ≈ +1.3%
    const groups = within(overview).getAllByRole('button').map(b => b.textContent)
    expect(groups).toEqual(['TMT科技', '宽基'])
    expect(overview.textContent).toContain('+1.3%')
    expect(overview.textContent).toContain('不是买卖建议')
  })

  it('最上面的结论卡片：有行情时数几只往上往下，没读到时不下结论', async () => {
    stubData()
    renderPage()
    expect(screen.getByTestId('etf-plain').textContent).toContain('正在读取')
    const card = screen.getByTestId('etf-plain')
    await waitFor(() => expect(card.textContent).toContain(`清单共 ${mainRows().length} 只，其中 4 只纳入下方走势统计`))
    expect(card.textContent).toContain('1 只往上，2 只没方向，1 只往下')
    expect(screen.getByText('以下筛选统计整个清单，包含场外债基。')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '芯片' } })
    expect(screen.getByText('清单包含场外债基。当前数量只算符合搜索和分类的基金。')).toBeTruthy()
    cleanup()
    clearEtfTechnicalCache()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, text: async () => '', json: async () => ({}) })))
    renderPage()
    await waitFor(() => expect(screen.getByTestId('etf-plain').textContent).toContain('最新行情没读到'))
    expect(screen.getByTestId('etf-plain').textContent).not.toContain('只往上')
  })

  it('每只 ETF 一个走势标签，带依据；价格与涨跌右对齐着色', async () => {
    stubData()
    renderPage()
    await screen.findAllByText('510300')
    const row = rowOf('510300')
    await waitFor(() => expect(within(row).getByText('上升趋势')).toBeTruthy())
    expect(within(row).getByText('上升趋势').closest('.etf-status')!.getAttribute('title')).toContain('周线：均线向上排开')
    expect(within(row).getByText('为什么')).toBeTruthy()
    const change = within(row).getByText('+1.50%')
    expect(change.className).toContain('etf-chg--up')
    expect(change.className).toContain('num')
    const down = rowOf('159593')
    expect(within(down).getByText('下降趋势')).toBeTruthy()
    expect(within(down).getByText('−2.25%').className).toContain('etf-chg--down')
    const mid = rowOf('510500')
    expect(mid.querySelector('.etf-status')!.textContent).toBe('→震荡')
    expect(within(mid).getByText('短期转强')).toBeTruthy()
    expect(within(rowOf('511880')).getByText('现金类')).toBeTruthy()
  })

  it('点表头按近 20 日排序：aria-sort 依次为降序、升序、默认；各分组内排序', async () => {
    stubData()
    renderPage()
    const section = screen.getByRole('heading', { name: '宽基 ETF 清单' }).closest('section')!
    await within(section).findByText('上升趋势')
    const header = within(section).getByRole('button', { name: /近 20 日/ }).closest('th')!
    expect(header.getAttribute('aria-sort')).toBe('none')
    const codes = () => mainRows(section).map(r => r.querySelector('.etf-code')!.textContent)
    fireEvent.click(within(header).getByRole('button'))
    expect(header.getAttribute('aria-sort')).toBe('descending')
    expect(codes().slice(0, 3)).toEqual(['510300', '510500', '159593'])
    // 没行情的排在最后
    expect(codes()).toHaveLength(10)
    fireEvent.click(within(header).getByRole('button'))
    expect(header.getAttribute('aria-sort')).toBe('ascending')
    expect(codes().slice(0, 3)).toEqual(['159593', '510500', '510300'])
    fireEvent.click(within(header).getByRole('button'))
    expect(header.getAttribute('aria-sort')).toBe('none')
    expect(codes()[0]).toBe('510300')
    expect(codes()[1]).toBe('159593')
    // 表头是可聚焦的按钮（键盘可用）
    expect(within(header).getByRole('button').tagName).toBe('BUTTON')
  })

  it('搜索、分类和走势筛选可叠加，可一键重置；没有结果时给出提示', async () => {
    stubData()
    renderPage()
    await screen.findAllByText('上升趋势')
    const search = screen.getByRole('searchbox', { name: '搜索 ETF 代码、名称或行业' })
    fireEvent.change(search, { target: { value: '510300' } })
    expect(mainRows()).toHaveLength(1)
    expect(screen.getByText(/显示 1 \/ 79 只/)).toBeTruthy()
    fireEvent.change(search, { target: { value: '' } })

    fireEvent.click(screen.getByRole('button', { name: /^下降趋势/ }))
    expect(mainRows().map(r => r.querySelector('.etf-code')!.textContent)).toEqual(['159593'])

    fireEvent.click(screen.getByRole('button', { name: /^全部/ }))
    fireEvent.change(screen.getByRole('combobox', { name: '分类' }), { target: { value: 'ETF-01_TMT科技' } })
    expect(mainRows()).toHaveLength(16)
    expect(screen.queryByRole('heading', { name: '宽基 ETF 清单' })).toBeNull()

    fireEvent.change(search, { target: { value: '查无此基' } })
    expect(screen.getByText('没有符合条件的基金')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(mainRows()).toHaveLength(79)
  })

  it('概览里点板块名，按该板块筛选', async () => {
    stubData()
    renderPage()
    const overview = await screen.findByRole('region', { name: '今天一眼看' })
    fireEvent.click(within(overview).getByRole('button', { name: '宽基' }))
    expect((screen.getByRole('combobox', { name: '分类' }) as HTMLSelectElement).value).toBe('broad-etf')
    expect(mainRows()).toHaveLength(10)
  })
})
