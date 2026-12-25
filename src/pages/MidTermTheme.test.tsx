import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MidTermTheme from './MidTermTheme'
import InvestHub from './InvestHub'
import { briefs, companyAnchor, eventDay, eventWindow, plainWhen } from '../features/mid-term/briefs'
import { OUTCOME_DAY, outcomeKeys, outcomeOf, settled } from '../features/mid-term/outcomes'
import { MID_TERM_THEMES, midTermTheme, type MidTermTheme as Theme } from '../data/midTermThemes'
import { LAYERS, CALENDAR } from '../features/ai-token-economics/investView'
import { ARCHIVED_COMPANIES as COMPANIES } from '../features/ai-token-economics/investArchive'

afterEach(() => cleanup())
const renderTheme = (id: Theme['id']) =>
  render(
    <MemoryRouter>
      <MidTermTheme id={id} />
    </MemoryRouter>,
  )

describe('中线题材', () => {
  it('AI 主题的分层观点、日历和公司评级直接取自 AI Token 页的投资建议数据', () => {
    renderTheme('ai')
    expect(screen.getByRole('heading', { level: 1, name: 'AI 主题' })).toBeTruthy()
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
    expect(headings).toEqual(['相关公司', '接下来的大事', '盯哪些数字，什么算看错', '产业链每一层怎么看', '本周相关新闻', '想看得更细'])
    const plain = within(screen.getByTestId('mt-plain'))
    for (const text of [briefs.ai.focus, briefs.ai.watch, briefs.ai.risk]) expect(plain.getByText((_, el) => el?.tagName === 'DD' && el.textContent === text)).toBeTruthy()
    expect(screen.getByText('看好：设计芯片、造芯片和造机器。不看好：出租算力的新公司、做大模型的公司。')).toBeTruthy()
    expect(screen.getByTestId('mt-plain').textContent).toContain('看微软和谷歌母公司 2027 年的计划。')
    expect(screen.getByTestId('mt-plain').textContent).toContain('看英伟达 H100 芯片的每小时租价。低于 2 美元')
    const layers = screen.getByRole('region', { name: 'AI 主题分层观点' })
    expect(within(layers).getAllByRole('row')).toHaveLength(LAYERS.length + 1)
    const calendar = screen.getByRole('region', { name: 'AI 主题催化剂时间表' })
    expect(within(calendar).getAllByRole('row')).toHaveLength(midTermTheme('ai').catalysts.length + 1)
    expect(midTermTheme('ai').catalysts).toHaveLength(CALENDAR.length + 1)
    for (const c of COMPANIES.filter((x) => x.rating === '持有')) {
      expect(within(screen.getByRole('region', { name: 'AI 主题相关公司' })).getByText(c.name)).toBeTruthy()
    }
    expect(screen.getByRole('link', { name: /九层怎么看，每家公司怎么看/ }).getAttribute('href')).toBe('/invest/ai-token-economics?tab=invest')
  })

  it('机器人页说明要等谁交货，以及何时需要重新判断', () => {
    renderTheme('robotics')
    expect(screen.getByTestId('mt-plain').textContent).toContain('看特斯拉何时把人形机器人交给外部客户。若推迟到 2028 年以后，就要再看有多少客户会买。')
  })

  it('便宜不便宜以公司库的新结论为准；没读到新结论之前不下判断', async () => {
    const q = (price: number) => ({ price, priceDate: '2026-12-23', currency: 'USD' })
    const items: Record<string, unknown> = {
      'us:MSFT': { n: '微软', r: '条件关注', w: { d: '2026-12-22', g: 424 }, q: q(460.21) },
      'us:LRCX': { n: '泛林', r: '观察', w: { d: '2026-12-24', g: 131.67 }, q: q(181.28) },
      'adr:TSM': { n: '台积电', r: '观察', w: { d: '2026-12-22', g: 309.53 }, q: q(349.85) },
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('company-refs') ? new Response(JSON.stringify({ items })) : new Response('', { status: 404 })))
    try {
      renderTheme('ai')
      const card = screen.getByTestId('mt-plain')
      expect(card.textContent).toContain('先看清楚再动')
      expect(await within(card).findByRole('heading', { name: `这次跟踪了 ${midTermTheme('ai').companies.length} 项。还没法确认哪一项够便宜。` })).toBeTruthy()
      expect(screen.getByText('展开看每一项还要等什么。')).toBeTruthy()
      expect(screen.getAllByText(/约 424 美元才算便宜/)).toHaveLength(1)
      expect(screen.getAllByText('以前的算法（不算数了）')).toHaveLength(3)
      const msft = within(screen.getByRole('region', { name: 'AI 主题相关公司' })).getByText('微软').closest('li')!
      expect(msft.getAttribute('data-group')).toBe('conditional')
      const outside = msft.cloneNode(true) as HTMLElement
      outside.querySelector('details')!.remove()
      expect(outside.textContent).toContain('现价 460.21 美元')
      expect(outside.textContent).not.toMatch(/价格线|∶1|旧模型|→ 持有/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('相关公司按评级分组上色：持有在「持有逻辑跟踪」、回避单列，开头的计数与卡片数一致', () => {
    renderTheme('ai')
    const board = screen.getByRole('region', { name: 'AI 主题相关公司' })
    const holds = COMPANIES.filter((x) => x.rating === '持有')
    const holdGroup = within(board).getByRole('region', { name: `持有逻辑跟踪（${holds.length} 条）` })
    for (const c of holds) expect(within(holdGroup).getByText(c.name)).toBeTruthy()
    const avoids = COMPANIES.filter((x) => x.rating === '回避')
    const avoidGroup = within(board).getByRole('region', { name: `回避（${avoids.length} 条）` })
    for (const c of avoids) expect(within(avoidGroup).getByText(c.name).closest('li')?.getAttribute('data-group')).toBe('avoid')
    // ASML 已回到普通观察，台积电和泛林仍待重估
    const recheck = COMPANIES.filter(x => x.code === 'TSM' || x.code === 'LRCX')
    expect(within(board).getByRole('region', { name: `等待条件兑现（${recheck.length} 条）` })).toBeTruthy()
    const counted = within(board).getAllByRole('button', { name: /\d+$/ }).reduce((sum, a) => sum + Number(a.textContent?.match(/(\d+)$/)?.[1] ?? 0), 0)
    expect(counted).toBe(within(board).getAllByRole('listitem').length)
  })

  it('定制抗癌的细分方向直达精准肿瘤对应章节，公司链接到研究页', () => {
    renderTheme('oncology')
    expect(screen.getByRole('heading', { level: 1, name: '定制抗癌' })).toBeTruthy()
    const mrd = screen.getByRole('link', { name: /^MRD 复发监测/ })
    expect(decodeURIComponent(mrd.getAttribute('href')!)).toBe('/industry-landscape?tab=onco&ch=MRD 复发监测')
    const ai = screen.getByRole('link', { name: /^肿瘤数据与 AI/ })
    expect(decodeURIComponent(ai.getAttribute('href')!)).toBe('/industry-landscape?tab=onco&ch=数据与 AI')
    expect(screen.getByRole('link', { name: 'Natera的公司分析' }).getAttribute('href')).toBe('/research-notes/us/NTRA')
  })

  it('每页都有核心逻辑、催化剂、指标、失效条件，且不含荐股措辞', () => {
    for (const t of MID_TERM_THEMES) {
      expect(t.catalysts.length, t.id).toBeGreaterThan(2)
      expect(t.indicators.length, t.id).toBeGreaterThan(2)
      expect(t.invalidation.length, t.id).toBeGreaterThan(1)
      expect(JSON.stringify(t)).not.toMatch(/先买|优先配置|公司推荐|首选|强烈推荐/)
    }
  })

  const NEW_THEMES: Array<{ id: Theme['id']; title: string; path: string; tab: string; file: string }> = [
    { id: 'adas', title: '智能驾驶', path: '/invest/mid-term/adas', tab: 'ev', file: 'ev-adas.json' },
    { id: 'robotics', title: '智能机器人', path: '/invest/mid-term/robotics', tab: 'robot', file: 'robots.json' },
    { id: 'cn-semis', title: '中国半导体突破', path: '/invest/mid-term/cn-semis', tab: 'semi', file: 'semiconductor.json' },
    { id: 'biotech-global', title: '创新药出海', path: '/invest/mid-term/biotech-global', tab: 'drug', file: 'innovative-drug.json' },
  ]

  it.each(NEW_THEMES)('$title：标题、核心逻辑、催化剂与相关公司表都渲染出来', ({ id, title, path }) => {
    const theme = midTermTheme(id)
    expect(theme.path).toBe(path)
    expect(theme.asOf).toContain('2026-12-04 收盘')
    renderTheme(id)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy()
    expect(screen.getByText(theme.thesis)).toBeTruthy()
    const catalysts = screen.getByRole('region', { name: `${title}催化剂时间表` })
    expect(theme.catalysts.length).toBeGreaterThanOrEqual(3)
    expect(within(catalysts).getAllByRole('row')).toHaveLength(theme.catalysts.length + 1)
    const companies = screen.getByRole('region', { name: `${title}相关公司` })
    expect(within(companies).getAllByRole('listitem')).toHaveLength(theme.companies.length)
    for (const c of theme.companies) expect(within(companies).getByText(c.name)).toBeTruthy()
    // 估值现状写明现价没有达到 2:1，并给出站内卫星仓位规则
    expect(theme.valuation).toMatch(/2:1/)
    expect(theme.valuation).toMatch(/卫星合计 ≤5%、单只 ≤1\.5%|站内卫星上限 5%/)
    expect(theme.valuation).toMatch(/2008/)
  })

  it('四个新题材的细分方向直达产业格局里真实存在的章节（含研究方法与估值、验证日历与证伪）', () => {
    for (const { id, tab, file } of NEW_THEMES) {
      const tree = JSON.parse(readFileSync(resolve('public/industry', file), 'utf8'))
      const chapters: string[] = tree.c.map((c: { t: string }) => c.t.split('\n')[0])
      const theme = midTermTheme(id)
      const wanted = [...theme.directions, ...theme.entries]
        .map((l) => l.to)
        .filter((to) => to.includes('&ch='))
        .map((to) => {
          expect(to.startsWith(`/industry-landscape?tab=${tab}&ch=`), to).toBe(true)
          return decodeURIComponent(to.split('ch=')[1])
        })
      expect(wanted.length, id).toBeGreaterThanOrEqual(4)
      for (const ch of wanted) expect(chapters, `${id}: ${ch}`).toContain(ch)
      expect(wanted, id).toEqual(expect.arrayContaining(['研究方法与估值', '验证日历与证伪']))
      const links = [...theme.directions, ...theme.entries].map((l) => l.to)
      expect(new Set(links).size, id).toBe(links.length)
    }
    expect(midTermTheme('biotech-global').entries.map((l) => l.to)).toContain('/invest/mid-term/oncology')
    expect(midTermTheme('adas').directions.map((l) => l.to)).toContain('/future-trends?tab=adas')
    expect(midTermTheme('robotics').directions.map((l) => l.to)).toContain('/future-trends?tab=robot')
    for (const id of ['adas', 'robotics', 'cn-semis', 'biotech-global'] as const) {
      const ft = midTermTheme(id).directions.find((l) => l.to.startsWith('/future-trends?tab='))!
      expect(ft.desc, id).not.toContain('价格停在 10 月初')
      expect(ft.desc, id).toMatch(/研究模型 10-09/)
      expect(ft.desc, id).toMatch(/12-04～12-06/)
      expect(ft.desc, id).toMatch(/研究索引/)
    }
  })

  it('公司研究页链接都指向 /research-notes/市场/代码', () => {
    for (const t of MID_TERM_THEMES.filter((x) => x.id !== 'ai')) {
      for (const c of t.companies) if (c.to) expect(c.to, `${t.id} ${c.name}`).toMatch(/^\/research-notes\/(us|cn|hk|adr)\/[A-Z0-9]+$/)
    }
  })

  it('研究评级与代码能组合筛选，清空后恢复完整名单', () => {
    renderTheme('ai')
    const board = within(screen.getByRole('region', { name: 'AI 主题相关公司' }))
    const first = COMPANIES.find(c => c.rating === '持有')!
    fireEvent.click(board.getByRole('button', { name: /持有逻辑跟踪/ }))
    expect(board.queryByRole('region', { name: /^回避/ })).toBeNull()
    fireEvent.change(board.getByRole('searchbox'), { target: { value: first.code.toLowerCase() } })
    expect(board.getByText(first.name)).toBeTruthy()
    fireEvent.change(board.getByRole('searchbox'), { target: { value: 'zz-none' } })
    expect(board.getByRole('status').textContent).toBe('没有匹配的公司')
    fireEvent.click(board.getByRole('button', { name: '清空筛选' }))
    expect(board.getAllByRole('listitem')).toHaveLength(midTermTheme('ai').companies.length)
  })

  it('「下一件大事」也认得「下旬」「6 日至 9 日」，但不把它写成准确日子', () => {
    const asOf = '2026-12-05'
    expect(eventWindow('2027-01-06 至 09', asOf)).toEqual({ from: '2027-01-06', to: '2027-01-09' })
    expect(eventWindow('2027-01 下旬（日期未确认）', asOf)).toEqual({ from: '2027-01-21', to: '2027-01-31' })
    expect(eventWindow('2027 年 2 月下旬（日期待公告）', asOf)).toEqual({ from: '2027-02-21', to: '2027-02-28' })
    expect(eventWindow('2027-02 上中旬（日期待公告）', asOf)).toEqual({ from: '2027-02-01', to: '2027-02-20' })
    expect(eventWindow('2026 年底', asOf)).toEqual({ from: '2026-12-21', to: '2026-12-31' })
    expect(eventWindow('2027 年 1–3 月', asOf)).toBeNull()
    expect(eventWindow('2027-04 至 10', asOf)).toBeNull()
    expect(eventWindow('2027Q1', asOf)).toBeNull()
    expect(eventWindow('待公告', asOf)).toBeNull()
    expect(plainWhen('2027-01-06 至 09', asOf)).toBe('1 月 6 日至 9 日')
    expect(plainWhen('2027-01 下旬（日期未确认）', asOf)).toBe('1 月下旬')
    expect(plainWhen('2027 年 1 月下旬', asOf)).toBe('1 月下旬')
    expect(plainWhen('2027-01-01', asOf)).toBe('1 月 1 日')
  })

  it('只对明确日期排序，保留未确认日期的原始范围', () => {
    expect(eventDay('12-10', '2026-12-05')).toBe('2026-12-10')
    expect(eventDay('2027-01-07 前后', '2026-12-06')).toBeNull()
    expect(eventDay('待定', '2026-12-06')).toBeNull()
    for (const t of MID_TERM_THEMES) {
      const ids = t.companies.map(c => companyAnchor(c.code))
      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it('事件结果：每条都对得上计划事件，写清影响和出处；有结果的不再催着核对', () => {
    for (const { theme, what } of outcomeKeys) {
      const result = outcomeOf(theme, what)!
      expect(midTermTheme(theme).catalysts.some(c => c.what === what), what).toBe(true)
      expect(result.day <= OUTCOME_DAY).toBe(true)
      expect(result.so.length).toBeGreaterThan(5)
      expect(result.sources.every(s => s.href.startsWith('https://'))).toBe(true)
    }
    // 后来补充的只能加在末尾：前面的序号被提醒和链接引用
    for (const t of MID_TERM_THEMES) {
      const first = t.catalysts.findIndex(c => c.added)
      if (first >= 0) expect(t.catalysts.slice(first).every(c => c.added)).toBe(true)
    }
    renderTheme('cn-semis')
    const rows = within(screen.getByRole('region', { name: '中国半导体突破催化剂时间表' })).getAllByRole('row').slice(1)
    expect(rows[0].textContent).toContain('已有结果')
    expect(rows.map(r => r.id)).toContain('mt-event-0')
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
    expect(rows.find(r => r.textContent?.includes('中美休战新的到期日'))?.textContent).toContain('12-24 补充')
    cleanup()
    renderTheme('biotech-global')
    expect(screen.getByText('过期了，还没公布')).toBeTruthy()
  })

  it('还没到日子的事只写「有新进展」，不算已有结果；日子过了改成待核对', () => {
    const chip = midTermTheme('cn-semis').catalysts.find(c => c.what.includes('S.6088'))!
    expect(outcomeOf('cn-semis', chip.what)?.early).toBe(true)
    expect(settled('cn-semis', chip.what)).toBe(false)
    const row = () => screen.getAllByRole('row').find(r => r.textContent?.includes(chip.what))!
    vi.useFakeTimers({ now: new Date('2026-12-28T04:00:00Z'), toFake: ['Date'] })
    try {
      renderTheme('cn-semis')
      const card = screen.getByTestId('mt-plain')
      expect(card.textContent).toContain('1 月 1 日是美国总统决定签不签芯片出口管制法案的期限')
      expect(card.textContent).not.toContain('S.6088')
      expect(card.textContent).toContain('内存芯片的大宗订单价涨了吗？芯片工厂开得满吗？')
      expect(row().textContent).toContain('S.6088')
      expect(row().textContent).toContain('有新进展')
      cleanup()
      vi.setSystemTime(new Date('2027-01-03T04:00:00Z'))
      renderTheme('cn-semis')
      expect(row().textContent).toContain('日期已过，待核对')
    } finally {
      vi.useRealTimers()
    }
  })

  it('热门题材总览支持按产业、公司代码和事件过滤，并定位到对应的详情', async () => {
    render(<MemoryRouter initialEntries={['/invest?section=midterm']}><InvestHub /></MemoryRouter>)
    const desk = within(screen.getByRole('region', { name: '热门题材研究' }))
    fireEvent.click(await desk.findByRole('button', { name: /医药健康/ }))
    expect(desk.getAllByRole('link')).toHaveLength(2)
    expect(desk.getByText(briefs.oncology.watch)).toBeTruthy()
    fireEvent.click(desk.getByRole('button', { name: '公司速查' }))
    fireEvent.change(desk.getByRole('searchbox'), { target: { value: 'tsla' } })
    expect(desk.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([
      '/invest/mid-term/adas#mt-company-TSLA', '/invest/mid-term/robotics#mt-company-TSLA',
    ])
    fireEvent.change(desk.getByRole('combobox'), { target: { value: 'oncology' } })
    fireEvent.click(desk.getByRole('button', { name: '清空筛选' }))
    fireEvent.click(desk.getByRole('button', { name: '事件日历' }))
    expect(desk.getAllByRole('link')).toHaveLength(MID_TERM_THEMES.flatMap(t => t.catalysts).length)
    fireEvent.click(desk.getByRole('button', { name: /区间或待定/ }))
    expect(desk.queryByText('BillionToOne Northstar Clear MRD 上市')).toBeNull()
    expect(desk.getAllByText('待公告').length).toBeGreaterThan(0)
    fireEvent.click(desk.getByRole('button', { name: /^全部/ }))
    fireEvent.change(desk.getByRole('searchbox'), { target: { value: 'BillionToOne' } })
    expect(desk.getByRole('link').getAttribute('href')).toBe('/invest/mid-term/oncology#mt-event-0')
  })

  it('投资首页「热门题材」按顺序显示六个链接', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/invest#invest-midterm']}>
        <InvestHub />
      </MemoryRouter>,
    )
    const group = container.querySelector('#invest-midterm')!
    await screen.findByRole('button', { name: '题材对照' })
    const hrefs = within(group as HTMLElement).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual([
      '/invest/mid-term/ai',
      '/invest/mid-term/oncology',
      '/invest/mid-term/adas',
      '/invest/mid-term/robotics',
      '/invest/mid-term/cn-semis',
      '/invest/mid-term/biotech-global',
    ])
  })
})
