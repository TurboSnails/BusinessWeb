// @ts-ignore 测试在 Node 中运行
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { CycleSummary, CyclesView, InventoryCard, bandIndexAt, hsiDrawdown, usMarginStats, yearSpan } from './CycleViews'
import { CN_MID, HK_MID } from './cycles'
import { LONG_PAD, LONG_W, indexAtSvgXByTime } from './LongHistoryChart'
import { parseCnMarket, parseHkPe, parseSouth, parseVotes } from './cycleData'
import type { MacroSnapshot } from './indicators'
import type { CnKey } from './china'
import type { HkKey } from './hk'

const read = (f: string) => JSON.parse(readFileSync(resolve(`public/data/${f}`), 'utf8'))
const us = read('macro-us.json') as MacroSnapshot
const cn = read('macro-cn.json') as MacroSnapshot<CnKey>
const hk = read('macro-hk.json') as MacroSnapshot<HkKey>
const FILES = ['cn-market-data.json', 'market-cycle-hk-pe-history.json', 'three-market-votes.json', 'cycle-hk-south.json', 'index-history.json', 'market-cycle.json', 'us-cape-history.json']

beforeEach(() => {
  resetDataJsonCache()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const f = FILES.find(n => String(url).includes(n))
    if (!f) return { ok: false, status: 404, json: async () => null, text: async () => '' } as unknown as Response
    const body = readFileSync(resolve(`public/data/${f}`), 'utf8')
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body } as unknown as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const snapCn = (pmi: [string, number][], ppi: [string, number][]): MacroSnapshot<CnKey> => ({
  ...cn,
  series: { ...cn.series, pmi: { ...cn.series.pmi, latest: { date: pmi.at(-1)![0], value: pmi.at(-1)![1] }, history: pmi }, ppi: { ...cn.series.ppi, latest: { date: ppi.at(-1)![0], value: ppi.at(-1)![1] }, history: ppi } },
})

describe('库存周期卡', () => {
  it('最新 PMI 先公布时用两项都有的月份归阶段，并列出只公布了一项的月份', () => {
    const c = snapCn([['2026-09-01', 49.0], ['2026-10-01', 49.5], ['2026-11-01', 50.6]], [['2026-09-01', -1.2], ['2026-10-01', -0.4]])
    render(<MemoryRouter><InventoryCard cn={c} /></MemoryRouter>)
    // 若错配 11 月 PMI 50.6 与 10 月 PPI，会得到「被动去库」
    expect(screen.getByText(/2026-10：主动去库/)).toBeTruthy()
    expect(screen.getByText(/已持续 2 个月（自 2026-09）/)).toBeTruthy()
    expect(screen.getByText('2026-11 已公布一项')).toBeTruthy()
    expect(screen.getByText(/PPI 还没公布，这个月暂不归入阶段/)).toBeTruthy()
    expect(screen.getByText('制造业 PMI（需求代理）')).toBeTruthy()
    expect(screen.getByText('PPI 同比（价格代理）')).toBeTruthy()
    expect(screen.getByText(/工业企业产成品库存同比/)).toBeTruthy()
  })

  it('总览摘要同样按同月配对', () => {
    const c = snapCn([['2026-10-01', 49.5], ['2026-11-01', 50.6]], [['2026-10-01', -0.4]])
    render(<MemoryRouter><CycleSummary cn={c} /></MemoryRouter>)
    expect(screen.getByText('库存周期（2026-10）')).toBeTruthy()
    expect(screen.getByText('主动去库')).toBeTruthy()
  })
})

describe('周期位置页', () => {
  it('长历史到位后画出 2008 年以来的逐月库存时间轴，可逐月读数', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    const svg = await screen.findByRole('img', { name: /库存周期逐月阶段 2008-01 至/ })
    fireEvent.keyDown(svg, { key: 'Home' })
    expect(screen.getByText(/^2008-01 · PMI 53\.0/)).toBeTruthy()
    expect(within(screen.getByRole('article', { name: '库存周期' })).getByRole('table')).toBeTruthy()
  })

  it('每张周期卡标「不是买卖信号」，读数带数据日期与来源；康波说明没有站内读数', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    await screen.findByText(/南向成交（/)
    expect(screen.getAllByText('不是买卖信号').length).toBe(6)
    expect(screen.getByText(/本站没有康波的读数/)).toBeTruthy()
    for (const label of ['保证金债务 ÷ GDP', '融资余额 ÷ GDP', '恒指 PE（官方月末）', '美国高收益债利差（HY OAS）']) {
      const li = screen.getByText(label, { selector: '.macro-cycle__rlabel' }).closest('li')!
      expect(li.textContent).toMatch(/数据日期 \d{4}-\d{2}/)
      expect(li.textContent).toMatch(/来源：/)
    }
    expect(screen.getByText(/中国社融增量/)).toBeTruthy()
    // 「近 10 年分位口径」一行只在三市场投票的恒指 PE 有值时出现（数据抓取失败时为 null，页面不画这一行）
    const inputs = parseVotes(read('three-market-votes.json'))?.H?.inputs
    const hkPe = inputs?.pe.value
    if (hkPe != null) expect(screen.getByText(/亿牛网长史（1973 年起）已停更/)).toBeTruthy()
    else expect(screen.queryByText(/亿牛网长史（1973 年起）已停更/)).toBeNull()
    const hibor = screen.getByText('HIBOR 1 个月', { selector: '.macro-cycle__rlabel' }).closest('li')!
    expect(hibor.textContent).toContain('来源：香港金管局')
    expect(hibor.textContent).toMatch(inputs?.rate.value == null ? /暂缺.*数据日期未知/ : /数据日期 \d{4}-\d{2}/)
  })

  it.each([
    { month: '2026-12', rate: { date: '2026-12-31', value: 3.82405 }, expected: /3\.82%.*数据日期 2026-12-31/ },
    { month: '2027-01', rate: { date: null, value: null }, expected: /暂缺.*数据日期未知/ },
  ])('HIBOR 使用 $month 当月读数，缺失时不沿用上月日期', async ({ month, rate, expected }) => {
    const snapshot = (month: string, rate: { date: string | null; value: number | null }) =>
      ({ month, markets: { H: { votes: {}, inputs: { rate } } } })
    const votes = {
      current: snapshot(month, rate),
      rows: [snapshot('2026-12', { date: '2026-12-31', value: 3.82405 })],
    }
    const fetchFile = globalThis.fetch
    vi.stubGlobal('fetch', (url: string) => String(url).includes('three-market-votes.json')
      ? Promise.resolve(Response.json(votes))
      : fetchFile(url))
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    await screen.findByText(/南向成交（/)
    const li = screen.getByText('HIBOR 1 个月', { selector: '.macro-cycle__rlabel' }).closest('li')!
    expect(li.textContent).toMatch(expected)
    expect(li.textContent).toContain('来源：香港金管局')
  })

  it('点选阶段按钮显示该阶段说明', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    const card = screen.getByRole('article', { name: HK_MID.title })
    const btn = within(card).getByRole('button', { name: /2007\/10–2008\/11 熊/ })
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-pressed')).toBe('true')
    expect(within(card).getByText(/金融危机，恒指月末收盘回撤超过 55%/, { selector: 'p' })).toBeTruthy()
  })

  it('阶段色块可用方向键与上一段 / 下一段切换；今天以后的阶段标「推演」，可回到今天所在阶段', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    const card = screen.getByRole('article', { name: CN_MID.title })
    const strip = within(card).getByRole('group', { name: /各阶段/ })
    const pressed = () => within(strip).getAllByRole('button', { pressed: true })
    expect(pressed()).toHaveLength(1)
    const now = pressed()[0]
    expect(now.getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(now, { key: 'Home' })
    expect(pressed()[0].getAttribute('aria-label')).toMatch(/^2005\/5–2007\/10 牛/)
    fireEvent.click(within(card).getByRole('button', { name: '下一段' }))
    expect(pressed()[0].getAttribute('aria-label')).toMatch(/2007\/10–2008\/11 熊/)
    fireEvent.click(within(card).getByRole('button', { name: '回到今天所在的阶段' }))
    expect(pressed()[0]).toBe(now)
    // 还没结束的阶段只写起点，不把推断的结束月份写成事实；康波 2030 年以后不画阶段
    expect(now.getAttribute('aria-label')).toBe('2024/9 起 新一轮上行（尚未结束）')
    const k = screen.getByRole('article', { name: /康波周期/ })
    const kStrip = within(k).getByRole('group', { name: /各阶段/ })
    expect(within(kStrip).getAllByRole('button').map(b => b.getAttribute('aria-label'))).not.toContainEqual(expect.stringMatching(/^20[34]\d/))
  })

  it('页首「现在在哪」按 20% 规则给出价格阶段，卡内读数写明转段价位与事后确认', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    const where = screen.getByRole('region', { name: '现在在哪' })
    await within(where).findByText(/^沪深 300：(上行|下行)段/)
    expect(within(where).getByRole('link', { name: '牛熊周期' }).getAttribute('href')).toBe('/monitor?tab=market-cycle')
    const li = screen.getByText('沪深 300 价格阶段', { selector: '.macro-cycle__rlabel' }).closest('li')!
    expect(li.textContent).toMatch(/规则记为转入(下行|上行)段/)
    expect(li.textContent).toMatch(/才被规则认出/)
    expect(li.textContent).toMatch(/数据日期 \d{4}-\d{2}-\d{2}/)
  })

  it('美股卡给出 CAPE 分位与同档估值此后 10 年回报，并写明这些月份只来自几段时期；默认显示散点图', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    const card = screen.getByRole('article', { name: /美股长周期/ })
    const label = await within(card).findByText('周期调整市盈率（CAPE）', { selector: '.macro-cycle__rlabel' })
    const li = label.closest('li')!
    expect(li.textContent).toMatch(/\d+% 分位/)
    expect(li.textContent).toMatch(/只分属 .+ 这 \d 段时期/)
    expect(li.textContent).toMatch(/不能说明何时下跌/)
    expect(li.textContent).toMatch(/数据日期 \d{4}-\d{2}/)
    expect(within(card).getByRole('img', { name: /CAPE 与此后 10 年实际年化总回报散点图/ })).toBeTruthy()
  })

  it('美国杠杆图标出 Z.1 代理与 FINRA 的拼接点，分位只按 1997 年以来计算', async () => {
    render(<MemoryRouter><CyclesView us={us} cn={cn} hk={hk} /></MemoryRouter>)
    const card = screen.getByRole('article', { name: /美股长周期/ })
    fireEvent.click(await within(card).findByRole('button', { name: '保证金债务 ÷ GDP' }))
    fireEvent.click(within(card).getByRole('button', { name: /全部/ }))
    expect(within(card).getByText('← Z.1 代理 | FINRA →')).toBeTruthy()
    expect(within(card).getAllByText(/1997 年以来分位/).length).toBeGreaterThan(0)
    const m = usMarginStats(us)!
    expect(m.finra[0][0] >= '1997-01').toBe(true)
  })
})

describe('纯函数', () => {
  it('今天所在阶段；不在任何阶段时取最近开始的一段', () => {
    expect(CN_MID.bands[bandIndexAt(CN_MID.bands, 2015)].label).toBe('牛')
    expect(bandIndexAt(CN_MID.bands, 2040)).toBe(CN_MID.bands.length - 1)
    expect(bandIndexAt(CN_MID.bands, 1990)).toBe(0)
  })

  it('阶段起止：整数年写年份，带小数写年/月（不会读成小数年份）', () => {
    expect(yearSpan({ from: 1991, to: 2000 })).toBe('1991–2000')
    expect(yearSpan({ from: 2007.8, to: 2008.9 })).toBe('2007/10–2008/11')
    expect(yearSpan({ from: 2024.0, to: 2026.0 })).toBe('2024–2026')
    expect(yearSpan({ from: 2024.7, to: 2028 })).toBe('2024/9–2028/1')
  })

  it('恒指距近 24 个月月末高点的回撤', () => {
    const r = hsiDrawdown([['2025-01-01', 100], ['2025-06-01', 200], ['2026-01-01', 150]])!
    expect(r.high).toEqual(['2025-06-01', 200])
    expect(r.dd).toBeCloseTo(-25)
  })

  it('时间刻度下按日期找最近点', () => {
    const t = [0, 10, 100].map(d => Date.UTC(2000, 0, 1) + d * 86_400_000)
    expect(indexAtSvgXByTime(LONG_PAD.l + ((LONG_W - LONG_PAD.l - LONG_PAD.r) * 12) / 100, t)).toBe(1)
    expect(indexAtSvgXByTime(9999, t)).toBe(2)
  })

  it('读取器对结构不对的文件返回空而不是抛错', () => {
    expect(parseCnMarket({}).cnPmi).toBeNull()
    expect(parseHkPe({ rows: [{ date: '2026-01-31', hsi: 'x' }] })).toBeNull()
    expect(parseSouth({ months: [{ month: 'bad' }] })).toBeNull()
    expect(() => parseVotes({})).toThrow()
  })
})
