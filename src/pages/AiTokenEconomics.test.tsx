import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AiTokenEconomics from './AiTokenEconomics'
import { SAVED_SNAPSHOTS, impliedPriceChange, naiveSpendChange, pickLatest } from '../features/ai-token-economics/data'
import InvestTab from '../features/ai-token-economics/tabs/InvestTab'
import { COMPANIES, INVEST_AS_OF } from '../features/ai-token-economics/investView'
import { spendStatus } from '../features/ai-token-economics/tabs/DangerCheck'

// 页面显示最新一期；预期值从同一份快照算，每周新增数据不用改测试
const latest = pickLatest(SAVED_SNAPSHOTS)
const pct = (v: number) => `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1)}%`
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const renderAt = (path: string) => render(<MemoryRouter initialEntries={[path]}><AiTokenEconomics /></MemoryRouter>)
const renderPage = (tab?: string) => render(<MemoryRouter initialEntries={[`/invest/ai-token-economics${tab ? `?tab=${tab}` : ''}`]}><AiTokenEconomics /></MemoryRouter>)
const tabByName = (name: string) => screen.getByRole('tab', { name })

describe('AI 降价与利润页', () => {
  it('总览最上面先说结论和要做什么，下面四块收起', () => {
    renderPage()
    const card = screen.getByTestId('ate-plain').textContent ?? ''
    expect(card).toMatch(/AI 还在越用越多|没有再增加/)
    expect(card).toContain('要做什么')
    expect(card).toContain(`${latest.tokenUsage > 0 ? '多了' : '少了'} ${(Math.abs(latest.tokenUsage) * 100).toFixed(1)}%`)
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds).toHaveLength(4)
    expect(folds.every(d => !d.open)).toBe(true)
    fireEvent.click(folds[0]!.querySelector('summary')!)
    expect(folds[0]!.open).toBe(true)
  })

  it('页首简短说明口径，完整来源在页底「数据与方法」', () => {
    const { container } = renderPage()
    expect(screen.getByRole('note').textContent).toContain('只来自美国一批公司')
    const method = container.querySelector('.ate-method')!
    expect(method.textContent).toContain('由脚本直接解析自 Ramp AI Index')
    expect(method.textContent).toContain('总额')
  })

  it('显示数据截至日期与已保存的最新一期', () => {
    const { container } = renderPage('price')
    expect(container.querySelector('.ate-databar')?.textContent).toContain(`数据截至 ${latest.weekEnding} 当周`)
  })

  it('手动刷新：取到更新一期时覆盖显示并标注未保存', async () => {
    const snap = JSON.parse(JSON.stringify(SAVED_SNAPSHOTS[SAVED_SNAPSHOTS.length - 1]))
    const next = addDays(latest.weekEnding, 7)
    snap.weekEnding = next; snap.comparedWeekEnding = addDays(next, -28); snap.tokenUsage = 0.3
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => snap })))
    const { container } = renderPage('price')
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    await waitFor(() => expect(container.querySelector('.ate-status')?.textContent).toContain('更新的一期'))
    expect(container.querySelector('.ate-databar')?.textContent).toContain(`数据截至 ${next} 当周`)
    expect(container.querySelector('.ate-databar')?.textContent).toContain('未保存')
    expect(container.textContent).toContain('+30.0%')
  })

  it('手动刷新：同一期提示已是最新；失败时保留已保存数据', async () => {
    const saved = SAVED_SNAPSHOTS[SAVED_SNAPSHOTS.length - 1]
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => saved })))
    const { container } = renderPage('price')
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    await waitFor(() => expect(container.querySelector('.ate-status')?.textContent).toContain('已是最新一期'))
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ error: 'x' }) })))
    fireEvent.click(screen.getByRole('button', { name: '刷新最新数据' }))
    await waitFor(() => expect(container.querySelector('.ate-status')?.textContent).toContain('暂时取不到'))
    expect(container.querySelector('.ate-databar')?.textContent).toContain(`数据截至 ${latest.weekEnding} 当周`)
  })

  it('展示 Ramp 三个数字及反推的同口径单价', () => {
    const { container } = renderPage('price')
    const text = container.textContent ?? ''
    expect(text).toContain(pct(latest.tokenUsage))
    expect(text).toContain(pct(latest.tokenSpend))
    expect(text).toContain(pct(impliedPriceChange(latest.tokenSpend, latest.tokenUsage)))
    expect(text).toContain(pct(naiveSpendChange(latest.tokenUsage, latest.price.combined.change)))
  })

  it('图表带文字替代', () => {
    renderPage('price')
    expect(screen.getAllByRole('img').length).toBeGreaterThanOrEqual(4)
    const usage = pct(latest.tokenUsage).replace(/[+.]/g, m => `\\${m}`)
    expect(screen.getByRole('list', { name: new RegExp(`最新一期：四个数字.*Token 用量 ${usage}`) })).toBeTruthy()
  })

  it('时间序列：多张图，键盘可逐点查看读数（日期、数值、来源）', () => {
    const { container } = renderPage('price')
    expect(screen.getByRole('img', { name: /Ramp 各期：用量、花费与单价/ })).toBeTruthy()
    const charts = container.querySelectorAll('.ate-ts')
    expect(charts.length).toBeGreaterThanOrEqual(4)
    const price = screen.getByRole('img', { name: /每百万 Token 平均价格/ })
    fireEvent.keyDown(price, { key: 'Home' })
    const tip = container.querySelector('.ate-ts-tip')
    expect(tip?.textContent).toContain('2025-01-01')
    expect(tip?.textContent).toContain('来源：Ramp 逐日（网页存档）')
    fireEvent.keyDown(price, { key: 'Escape' })
    expect(container.querySelector('.ate-ts-tip')).toBeNull()
  })

  it('时间序列：可关掉某条线，也可切换区间', () => {
    const { container } = renderPage('rivals')
    const fig = [...container.querySelectorAll('.ate-ts')].find(f => f.textContent?.includes('为 AI 付费的企业占比'))!
    const toggle = [...fig.querySelectorAll('button')].find(b => b.textContent === 'OpenAI')!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(fig.querySelector('.ate-ts-readout')?.textContent).not.toContain('OpenAI')
    const half = [...fig.querySelectorAll('button')].find(b => b.textContent === '近半年')!
    fireEvent.click(half)
    expect(half.getAttribute('aria-pressed')).toBe('true')
  })

  it('历次快照：默认最新在前，点表头可排序', () => {
    const { container } = renderPage('price')
    const table = container.querySelector('.ate-snap-table')!
    const firstRow = () => table.querySelector('tbody tr th')?.textContent
    expect(firstRow()).toBe(latest.weekEnding)
    expect(table.querySelectorAll('tbody tr')).toHaveLength(SAVED_SNAPSHOTS.length)
    fireEvent.click([...table.querySelectorAll('thead button')].find(b => b.textContent === 'Token 用量')!)
    const top = [...SAVED_SNAPSHOTS].sort((a, b) => b.tokenUsage - a.tokenUsage)[0]
    expect(firstRow()).toBe(top.weekEnding)
    expect(screen.getByRole('button', { name: '下载 CSV' })).toBeTruthy()
  })

  it('敏感性滑块即时重算毛利', () => {
    const { container } = renderPage('price')
    expect(container.querySelector('.ate-result')?.textContent).toContain('60.8')
    fireEvent.change(screen.getByLabelText(/API 平均售价变化/), { target: { value: '-50' } })
    // 收入 100×1.52×0.5=76，成本 50×1.52×0.7=53.2，毛利 22.8
    expect(container.querySelector('.ate-result')?.textContent).toContain('22.8')
  })

  it('敏感性预设：代入 Ramp 最新四周，并显示收入、毛利的盈亏平衡用量', () => {
    const { container } = renderPage('price')
    const need = () => container.querySelector('.ate-sens__need')?.textContent ?? ''
    // 默认：售价 −25%、成本 −30% → 收入要 +33%、毛利要 +25%；当前用量 +52% 都已越过
    expect(need()).toMatch(/收入不降：用量至少 \+33%当前已越过/)
    expect(need()).toMatch(/毛利不降：用量至少 \+25%当前已越过/)
    const ramp = screen.getByRole('button', { name: 'Ramp 最新四周' })
    fireEvent.click(ramp)
    expect(ramp.getAttribute('aria-pressed')).toBe('true')
    const implied = impliedPriceChange(latest.tokenSpend, latest.tokenUsage)
    expect((screen.getByLabelText(/Token 使用量增长/) as HTMLInputElement).value).toBe(String(Math.round(latest.tokenUsage * 100)))
    expect((screen.getByLabelText(/API 平均售价变化/) as HTMLInputElement).value).toBe(String(Math.round(implied * 100)))
    expect(container.querySelector('.ate-sens__hint')?.textContent).toContain(latest.weekEnding)
    // 拖动任一滑块后变成自定义
    fireEvent.change(screen.getByLabelText(/单位推理成本变化/), { target: { value: '-10' } })
    expect(ramp.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('.ate-sens__hint')?.textContent).toBe('自定义')
  })

  it('价格与成本页签：页内跳转到各节', () => {
    renderPage('price')
    const nav = screen.getByRole('navigation', { name: /价格与成本：本页各节/ })
    const links = [...nav.querySelectorAll('a')].map(a => a.getAttribute('href'))
    expect(links).toEqual(['?tab=price#ate-ramp', '?tab=price#ate-price', '?tab=price#ate-compute', '?tab=price#ate-unit', '?tab=price#ate-ts-epoch'])
    for (const id of ['ate-ramp', 'ate-price', 'ate-compute', 'ate-unit', 'ate-ts-epoch']) expect(document.getElementById(id)).toBeTruthy()
  })

  it('十一个页签：默认总览，点页签切换内容并写入地址', () => {
    renderPage()
    expect(screen.getAllByRole('tab')).toHaveLength(11)
    expect(tabByName('总览').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '四个问题的答案' })).toBeTruthy()
    fireEvent.click(tabByName('AI 云与资本开支'))
    expect(screen.getByRole('heading', { name: 'AI 云：增速不但还在，而且在加速' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '四个问题的答案' })).toBeNull()
  })

  const refs = (items: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('company-refs.json')
    ? new Response(JSON.stringify({ items }), { status: 200, headers: { 'content-type': 'application/json' } })
    : new Response('{}', { status: 404 })))
  const ref = (n: string, price: number, g: number, r = '观察') => ({ n, r, w: { d: '2026-12-24', g }, q: { price, priceDate: '2026-12-24', currency: 'USD' } })

  it('投资建议页签：先说结论；九层、公司、日子、模拟组合都收在下面', () => {
    const { container } = renderPage('invest')
    expect(tabByName('投资建议').getAttribute('aria-selected')).toBe('true')
    const card = screen.getByTestId('ate-invest-plain')
    expect(card.textContent).toContain('手里已经有的，不用因为这页去卖。')
    expect(card.textContent).toContain('生意看好设计芯片、造芯片和造机器')
    expect(card.textContent).toContain('生意不看好出租算力的新公司、做大模型的公司')
    expect(container.querySelectorAll('.ate-lay')).toHaveLength(9)
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
    const names = () => [...container.querySelectorAll('.ate-co .ate-co__name')].map(x => x.textContent)
    expect(names()).toHaveLength(COMPANIES.length)
    fireEvent.click(screen.getByRole('button', { name: '模拟组合里有的' }))
    expect(names().sort()).toEqual(['Cerebras', 'Marvell', '博通', '台积电', '微软', '谷歌母公司'].sort())
    fireEvent.click(screen.getByRole('button', { name: '内存' }))
    expect(names()).toEqual(['美光'])
    expect(document.getElementById('ate-inv-owner')!.textContent).toContain('作者的模拟组合是按更早的看法配的，别照着买。')
    // 日期表和 AI 主题题材页同一张：1 月 1 日的芯片法案排在 1 月 5 日前面，不写法案编号
    const cal = document.getElementById('ate-inv-cal')!.textContent!
    expect(cal).toContain('美国总统决定签不签芯片出口管制法案的期限')
    expect(cal).not.toContain('S.6088的期限')
    expect(document.getElementById('ate-inv-owner')!.textContent).toContain('加起来 35%')
    for (const id of ['ate-lay-fab', 'ate-lay-memory']) expect(document.getElementById(id)).toBeTruthy()
  })

  it('投资建议：Ramp 出了比观点日更新的一期时，提示看法还没按它重看', () => {
    const at = { ...latest, weekEnding: INVEST_AS_OF.rampWeek }
    const { container, unmount } = render(<MemoryRouter><InvestTab snapshot={at} /></MemoryRouter>)
    expect(container.querySelector('.ate-inv__stale')).toBeNull()
    unmount()
    const newer = { ...latest, weekEnding: addDays(INVEST_AS_OF.rampWeek, 7) }
    const { container: c2 } = render(<MemoryRouter><InvestTab snapshot={newer} /></MemoryRouter>)
    expect(c2.querySelector('.ate-inv__stale')?.textContent).toContain(`又出了新的一期（${newer.weekEnding} 那一周）`)
  })

  it('投资建议：按最新报价算还差多少，近的排前面；一家都没到就说先不买', async () => {
    refs({ 'us:MSFT': ref('微软', 470, 388.53), 'us:NVDA': ref('英伟达', 130, 122.6), 'us:INTC': ref('英特尔', 40, 38, '回避') })
    const { container } = render(<MemoryRouter><InvestTab snapshot={latest} /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'AI 公司里，还没有一家够便宜' })).toBeTruthy()
    // 英特尔离得更近，但结论是「不碰」，不当成「离便宜最近」
    expect(screen.getByTestId('ate-invest-plain').textContent).toContain('离便宜最近英伟达，还要跌 6%')
    const rows = [...container.querySelectorAll('.ate-co')]
    expect(rows.slice(0, 3).map(r => r.getAttribute('data-state'))).toEqual(['avoid', 'near', 'wait'])
    expect(rows[1].textContent).toContain('现价 130 美元，便宜价 122.6，还要跌 6%')
    expect(screen.getByRole('link', { name: '英伟达，看公司页' }).getAttribute('href')).toBe('/research-notes/us/NVDA')
    expect(screen.getByRole('link', { name: '台积电，看公司页' }).getAttribute('href')).toBe('/research-notes/adr/TSM')
  })

  it('投资建议：跌到便宜价的写在标题里，但先核对再说；结论是「不碰」的不算', async () => {
    refs({ 'us:MSFT': ref('微软', 380, 388.53), 'us:INTC': ref('英特尔', 19, 19.5, '回避') })
    render(<MemoryRouter><InvestTab snapshot={latest} /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: '微软跌到便宜价了，先核对再说' })).toBeTruthy()
    expect(screen.getByTestId('ate-invest-plain').textContent).toContain('先别急着买')
  })

  it('总览：四问答案卡与各维度读数，维度名是可跳转的真链接', () => {
    const { container } = renderPage()
    expect(container.querySelectorAll('.ate-answer-card')).toHaveLength(4)
    expect(container.querySelectorAll('.ate-signal-table tbody tr')).toHaveLength(10)
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
    const link = screen.getByRole('link', { name: '数据平台' })
    expect(link.getAttribute('href')).toBe('?tab=middle&seg=data')
    fireEvent.click(link)
    expect(tabByName('推理与数据平台').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '数据平台：AI 工作负载开始拉动企业数据消费' })).toBeTruthy()
  })

  it('总览的结论跟着 Ramp 最新一期的正负走', () => {
    const { container } = renderPage()
    const card = [...container.querySelectorAll('.ate-answer-card')].find(c => c.textContent?.includes('Token 价格'))!
    expect(card.textContent).toContain(latest.tokenSpend < 0 ? '企业花费最新一期下降' : '花费仍在增长')
  })

  it.each([
    ['usage', 'Token 用量：每个能看到的窗口都在以每年数倍的速度涨'],
    ['middle', '推理平台：所观察的开源推理渠道增长很快'],
    ['middle&seg=data', '数据平台：AI 工作负载开始拉动企业数据消费'],
    ['cloud', 'AI 云：增速不但还在，而且在加速'],
    ['labs', '前沿实验室：增速在分化，最先放慢的是 OpenAI'],
    ['price', '另一头的价格：Token 在降价，GPU 比一年前贵'],
    ['openrouter', 'OpenRouter：开发者渠道里，中国开发商拿走了大部分用量'],
    ['rivals', 'Claude 与 OpenAI：企业样本偏向 Claude，消费端是 ChatGPT'],
  ])('%s 页签有标题、图表和出处，没有未定义的数字', (tab, heading) => {
    const { container } = renderPage(tab)
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
    expect(container.querySelectorAll('.ate-ts, .ate-chart, .ate-ladder').length).toBeGreaterThan(0)
    expect(container.querySelector('.ate-tabpanel a[href^="http"]')).toBeTruthy()
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('旧页签链接换到新位置：margin → 总览的危险组合核对，inference → 中间层', () => {
    renderPage('margin')
    expect(tabByName('总览').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: '危险组合核对：三个条件现在怎样' })).toBeTruthy()
    cleanup()
    renderPage('inference')
    expect(tabByName('推理与数据平台').getAttribute('aria-selected')).toBe('true')
  })

  it('危险组合由数据判定状态，并写明代理指标', () => {
    const { container } = renderPage()
    const rows = container.querySelectorAll('.ate-risk-table tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[1].textContent).toContain(spendStatus(latest.tokenUsage, latest.tokenSpend))
    expect(rows[0].textContent).toContain('代理指标')
  })

  it('深链接落在折叠块里时自动展开', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0 })
    vi.stubGlobal('scrollTo', () => {})
    renderAt('/invest/ai-token-economics?tab=price#ate-history')
    const details = document.getElementById('ate-history') as HTMLDetailsElement
    await waitFor(() => expect(details.open).toBe(true))
  })

  it('非法锚点不报错，仍显示页签', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0 })
    vi.stubGlobal('scrollTo', () => {})
    renderAt('/invest/ai-token-economics?tab=cloud#%E0%A4%A')
    expect(screen.getByRole('heading', { name: 'AI 云：增速不但还在，而且在加速' })).toBeTruthy()
  })
})
