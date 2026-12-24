import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Company } from '../data/companies'
import type { HoldingRow, MasterEntry, MasterHoldingsPayload } from '../features/master-holdings/types'
import type { DatasetMeta } from '../utils/datasetEnvelope'

const toggle = vi.fn()

vi.mock('../features/master-holdings/load', () => ({ useMasterHoldings: vi.fn() }))
vi.mock('../features/candidates/useCandidates', () => ({
  useCandidates: () => ({ items: [], toggle, message: '' }),
}))
vi.mock('../data/companies', async () => {
  const actual = await vi.importActual<typeof import('../data/companies')>('../data/companies')
  return { ...actual, loadCompanyListResult: vi.fn(), companyDatasetMeta: vi.fn(() => null) }
})
vi.mock('../utils/dataJson', async () => {
  const actual = await vi.importActual<typeof import('../utils/dataJson')>('../utils/dataJson')
  return { ...actual, loadDataset: vi.fn(), loadDataJson: vi.fn() }
})

import { loadCompanyListResult } from '../data/companies'
import { loadDataJson, loadDataset } from '../utils/dataJson'
import { useMasterHoldings } from '../features/master-holdings/load'
import MasterHoldings, { MASTER_HOLDINGS_NOTE } from './MasterHoldings'

const mockedHoldings = vi.mocked(useMasterHoldings)
const mockedCompanies = vi.mocked(loadCompanyListResult)
const mockedDataset = vi.mocked(loadDataset)
const mockedDataJson = vi.mocked(loadDataJson)

function row(ticker: string | null, weight: number, extra: Partial<HoldingRow> = {}): HoldingRow {
  return {
    key: ticker ?? 'G7997R',
    cusip: `${ticker ?? 'G7997R'}000`,
    issuer: ticker ? `${ticker} Inc` : 'Seagate Technology Hldngs Pl',
    ticker,
    exchCode: ticker ? 'US' : null,
    value: weight * 1e9,
    weight,
    shares: 1_000_000,
    options: [],
    action: 'hold',
    sharesChangePct: 0,
    quartersHeld: 8,
    ...extra,
  }
}

function master(slug: string, name: string, group: MasterEntry['group'], holdings: HoldingRow[], extra: Partial<MasterEntry> = {}): MasterEntry {
  return {
    slug,
    name,
    group,
    filer: `${name}基金`,
    cik: '1536411',
    status: 'ok',
    period: '2026-09-30',
    filedAt: '2026-11-16',
    accession: '0001536411-26-000011',
    edgarUrl: `https://www.sec.gov/Archives/edgar/data/${slug}/index.html`,
    nextPeriod: '2026-12-31',
    nextDeadline: '2027-02-16',
    totalValue: 1e9,
    holdings,
    exits: [],
    ...extra,
  }
}

const meta: DatasetMeta = {
  schemaVersion: 1,
  source: [{ id: 'sec-edgar', url: 'https://www.sec.gov/edgar/search/', fetchedAt: '2026-12-05T10:12:11.140Z' }],
  asOf: '2026-09-30',
  generatedAt: '2026-12-05T10:12:11.140Z',
  frequency: 'quarterly',
  expectedLagDays: 140,
  calendar: 'days',
  status: 'complete',
} as DatasetMeta

function payload(overrides: Partial<MasterHoldingsPayload> = {}): MasterHoldingsPayload {
  return {
    checkedAt: '2026-12-05T10:12:11.140Z',
    masters: [
      master('buffett', '沃伦·巴菲特', 'value', [row('AAPL', 0.25, { action: 'trim', sharesChangePct: -10 }), row('KO', 0.1)]),
      master('duan-yongping', '段永平', 'value', [row('AAPL', 0.41), row(null, 0.05)], {
        exits: [{ key: 'X', issuer: 'Old Co', ticker: 'OLD', prevWeight: 0.02 }],
      }),
      master('druckenmiller', '斯坦利·德鲁肯米勒', 'macro', [
        row('NTRA', 0.31, { shares: 3_160_666 }),
        row('SPY', 0.05, { issuer: 'STATE STR SPDR S&P 500 ETF T', options: [{ putCall: 'Put', value: 2e8 }] }),
      ], { note: '金额单位已按千美元换算' } as Partial<MasterEntry>),
    ],
    deceased: [
      { slug: 'templeton', name: '约翰·邓普顿爵士', reason: '已去世，没有 13F' },
      { slug: 'zweig', name: '马丁·茨威格', reason: '已去世，没有 13F' },
    ],
    ...overrides,
  }
}

function aapl(): Company {
  return {
    code: 'AAPL', name: '苹果', market: 'us', sector: '信息技术', batch: 't', rating: '高质量观察',
    headline: '', metrics: [], thesis: [], risk: [], next: [], asOf: '2026-12-01',
    marketRefresh: { checkedAt: '2026-12-04', priceDate: '2026-12-04', price: 150, source: 't', originalAsOf: '2026-12-01' },
    scenarios: [
      { name: '悲观', assumption: '', price: { status: 'ok', value: 120, currency: 'USD' }, change: '', trigger: '' },
      { name: '基准', assumption: '', price: { status: 'ok', value: 240, currency: 'USD' }, change: '', trigger: '' },
    ],
  } as unknown as Company
}

function renderPage(path = '/invest/macro-masters?view=holdings'): ReturnType<typeof render> {
  return render(<MemoryRouter initialEntries={[path]}><MasterHoldings tabs={null} /></MemoryRouter>)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-05T12:00:00'))
  mockedHoldings.mockReturnValue({ state: 'ok', data: payload(), meta })
  mockedCompanies.mockImplementation(market => Promise.resolve({ list: market === 'us' ? [aapl()] : [], partial: false }))
  mockedDataset.mockResolvedValue({ data: { symbols: ['AAPL', 'KO'] }, meta: null } as never)
  mockedDataJson.mockResolvedValue({ items: [{ c: 'AAPL', m: 'us', s: '信息技术' }, { c: 'NTRA', m: 'us', s: '医疗保健' }] } as never)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('MasterHoldings', () => {
  it('显示页首说明和持仓真实日', async () => {
    renderPage()
    expect(await screen.findByText(/持仓只代表报告期末那一天/)).toBeTruthy()
    expect(screen.getByText(MASTER_HOLDINGS_NOTE)).toBeTruthy()
    expect(screen.getAllByText(/2026-09-30/).length).toBeGreaterThan(0)
    expect(screen.getByText(/下一期.*2027-02-16/)).toBeTruthy()
    expect(screen.getAllByText('66 天').length).toBeGreaterThan(0)
  })

  it('选股表按分档筛选并可加入候选', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText('高质量观察')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '可研究买入' }))
    const table = screen.getByRole('region', { name: '优中选优：价值组持仓排序' })
    const rows = within(table).getAllByRole('row')
    expect(rows.length).toBeGreaterThan(1)
    expect(within(rows[1]).getByRole('link', { name: 'AAPL' }).getAttribute('href')).toBe('/research-notes/us/AAPL')
    expect(within(rows[1]).getByText(/段永平 41\.0%/)).toBeTruthy()
    await user.click(within(table).getAllByRole('button', { name: /加入候选/ })[0])
    expect(toggle).toHaveBeenCalledWith('us', 'AAPL')
  })

  it('代码映射不到的显示代码待核且没有加入按钮；宏观组不进选股', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('高质量观察')
    await user.click(screen.getByRole('button', { name: '未研究' }))
    const table = screen.getByRole('region', { name: '优中选优：价值组持仓排序' })
    expect(within(table).queryByText('NTRA')).toBeNull()
    const unmapped = within(table).getByText('Seagate Technology Hldngs Pl').closest('tr')!
    expect(within(unmapped).queryByRole('button', { name: /加入候选/ })).toBeNull()
    expect(within(unmapped).getAllByText('代码待核').length).toBeGreaterThan(0)
  })

  it('已去世的三位注明原因', async () => {
    renderPage()
    expect(await screen.findByText(/邓普顿.*已去世，没有 13F/)).toBeTruthy()
  })

  it('卡片显示补充说明，宏观组风向列出指数期权', async () => {
    const user = userEvent.setup()
    const view = renderPage('/invest/macro-masters?view=holdings&master=druckenmiller')
    const detail = await screen.findByRole('article', { name: /斯坦利·德鲁肯米勒/ })
    expect(within(detail).getByText('金额单位已按千美元换算')).toBeTruthy()
    expect(within(detail).getAllByText('2026-11-16').length).toBeGreaterThan(0)
    view.unmount()
    renderPage()
    await user.click(await screen.findByRole('button', { name: '宏观组' }))
    const signals = screen.getByRole('region', { name: '宏观组风向读数' })
    expect(within(signals).getByText('指数类')).toBeTruthy()
    expect(within(signals).getByText('2.0 亿美元（无上季数据）')).toBeTruthy()
  })

  it('过期卡片标红并给出 EDGAR 链接', async () => {
    vi.setSystemTime(new Date('2027-02-20T12:00:00'))
    renderPage('/invest/macro-masters?view=holdings&master=buffett')
    const detail = await screen.findByRole('article', { name: /沃伦·巴菲特/ })
    expect(detail.className).toContain('mh-detail--stale')
    expect(within(detail).getByText('已过期')).toBeTruthy()
    expect(within(detail).getByRole('link', { name: '去 EDGAR 查新申报' }).getAttribute('href')).toContain('sec.gov/cgi-bin/browse-edgar')
    cleanup()
    renderPage()
    expect((await screen.findAllByRole('link', { name: '已过期：去 EDGAR 查新申报' })).length).toBe(3)
  })

  it('截止日已过但已检查的大师显示等待新一期，不报错', async () => {
    const late = master('ackman', '比尔·阿克曼', 'value', [row('QSR', 0.2)], {
      period: '2026-03-31', filedAt: '2026-05-15', nextPeriod: '2026-06-30', nextDeadline: '2026-08-14',
    })
    mockedHoldings.mockReturnValue({ state: 'ok', data: payload({ masters: [...payload().masters, late] }), meta })
    renderPage('/invest/macro-masters?view=holdings&master=ackman')
    const detail = await screen.findByRole('article', { name: /比尔·阿克曼/ })
    expect(within(detail).getAllByText('等待新一期').length).toBeGreaterThan(0)
    cleanup()
    renderPage()
    expect(await screen.findByText(/较早一期：比尔·阿克曼 2026-03-31（等待新一期）/)).toBeTruthy()
  })

  it('读取失败时给出白话原因', () => {
    mockedHoldings.mockReturnValue({ state: 'error', message: 'HTTP 404' })
    renderPage()
    expect(screen.getByText('数据暂时取不到')).toBeTruthy()
  })

  it('同一报告期时页首一句话写清日期、距今与核验日，不再堆名单', async () => {
    renderPage()
    expect(await screen.findByText('持仓真实日 2026-09-30（距今 66 天） · 3 位均为最新一期')).toBeTruthy()
    expect(screen.getByText('申报日 2026-11-16 · 核验 2026-12-05')).toBeTruthy()
    expect(screen.queryByText(/部分数据未更新/)).toBeNull()
    expect(screen.queryByText(/核验失败/)).toBeNull()
  })

  it('外壳为部分完成时只给一句简明核验异常', async () => {
    mockedHoldings.mockReturnValue({ state: 'ok', data: payload(), meta: { ...meta, status: 'partial' } as DatasetMeta })
    renderPage()
    expect(await screen.findAllByText('部分机构本次核验失败，显示上次数据')).toHaveLength(1)
    expect(screen.queryByText(/部分数据未更新/)).toBeNull()
  })

  it('核验失败与保密省略在页首和卡片上标出，清仓列表加提示', async () => {
    const data = payload()
    data.masters[1] = { ...data.masters[1], checkStatus: 'failed', confidentialOmitted: true }
    mockedHoldings.mockReturnValue({ state: 'ok', data, meta })
    renderPage()
    expect(await screen.findByText('核验失败，显示上次数据：段永平')).toBeTruthy()
    const card = screen.getByRole('link', { name: /段永平/ }).closest('li')!
    // 保密省略：不显示清仓数
    expect(within(card).queryByText(/清仓 \d/)).toBeNull()
    expect(within(card).getByText('新进 0')).toBeTruthy()
    expect(within(card).getByText('核验失败，显示上次数据')).toBeTruthy()
    expect(within(card).getByText('公开表有保密省略，未列出的不代表清仓')).toBeTruthy()
    cleanup()
    renderPage('/invest/macro-masters?view=holdings&master=duan-yongping')
    const detail = await screen.findByRole('article', { name: /段永平/ })
    const exits = within(detail).getByText(/本季清仓/).closest('div')!
    expect(within(exits).getByText('公开表有保密省略，未列出的不代表清仓')).toBeTruthy()
  })

  it('读取失败时只显示白话与重试，不出现文件路径和字段名', () => {
    mockedHoldings.mockReturnValue({ state: 'error', message: 'data/master-holdings.json 结构异常：masters.0.holdings.3.weight Expected number' })
    renderPage()
    const alert = screen.getByRole('alert')
    expect(within(alert).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(alert.textContent).not.toMatch(/master-holdings\.json|masters\.0|weight/)
    expect(document.body.textContent).not.toMatch(/master-holdings\.json|masters\.0/)
  })

  it('未研究公司按标普名单归属候选市场；不在名单里的按 adr', async () => {
    const data = payload()
    data.masters[0] = { ...data.masters[0], holdings: [...data.masters[0].holdings, row('ZZZ', 0.01)] }
    mockedHoldings.mockReturnValue({ state: 'ok', data, meta })
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('高质量观察')
    await user.click(screen.getByRole('button', { name: '未研究' }))
    const table = screen.getByRole('region', { name: '优中选优：价值组持仓排序' })
    const addIn = (code: string): HTMLElement => within(within(table).getByText(code).closest('tr')!).getByRole('button', { name: /加入候选/ })
    await user.click(addIn('KO'))
    expect(toggle).toHaveBeenCalledWith('us', 'KO')
    await user.click(addIn('ZZZ'))
    expect(toggle).toHaveBeenCalledWith('adr', 'ZZZ')
  })

  it('公司库只读到一部分时，未研究公司的加入按钮禁用并提示', async () => {
    mockedCompanies.mockImplementation(market => Promise.resolve({ list: market === 'us' ? [aapl()] : [], partial: market === 'adr', error: 'HTTP 500' }))
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('高质量观察')
    await user.click(screen.getByRole('button', { name: '未研究' }))
    const table = screen.getByRole('region', { name: '优中选优：价值组持仓排序' })
    const koRow = within(table).getByText('KO').closest('tr')!
    const button = within(koRow).getByRole('button', { name: /加入候选/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(within(koRow).getByText('公司库未完整加载')).toBeTruthy()
    expect(screen.queryByText(/HTTP 500/)).toBeNull()
  })

  it('价格列标出每行行情日，无上季对比的持有人不写持平', async () => {
    const data = payload()
    data.masters[0] = { ...data.masters[0], holdings: [row('AAPL', 0.25, { compared: false, sharesChangePct: null }), row('KO', 0.1)] }
    data.masters[1] = { ...data.masters[1], holdings: [row('AAPL', 0.41, { compared: true })] }
    mockedHoldings.mockReturnValue({ state: 'ok', data, meta })
    renderPage()
    await screen.findByText('高质量观察')
    const aaplRow = within(screen.getByRole('region', { name: '优中选优：价值组持仓排序' })).getByRole('link', { name: 'AAPL' }).closest('tr')!
    expect(within(aaplRow).getByText('行情日 2026-12-04')).toBeTruthy()
    expect(within(aaplRow).getByText('沃伦·巴菲特：无上季对比；其余 1 位持平')).toBeTruthy()
  })

  it('宏观风向按代码归类、期权写季度增减，可转债等本金类单列', async () => {
    const data = payload()
    data.masters[2] = {
      ...data.masters[2],
      holdings: [
        row('SPY', 0, { issuer: 'STATE STREET CORP', shares: 0, options: [{ putCall: 'Put', value: 2e8 }], prevOptions: [{ putCall: 'Put', value: 1.5e8 }] }),
        row('CVNA', 0, { shares: 0, other: [{ kind: 'PRN', cusip: '146869AB8', value: 3e7, principal: 2.5e7 }] }),
      ],
    }
    mockedHoldings.mockReturnValue({ state: 'ok', data, meta })
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: '宏观组' }))
    const signals = screen.getByRole('region', { name: '宏观组风向读数' })
    expect(within(signals).getByText('指数类')).toBeTruthy()
    expect(within(signals).getByText('2.0 亿美元（上季 1.5 亿美元，+5,000 万美元）')).toBeTruthy()
    expect(screen.getByText(/斯坦利·德鲁肯米勒：1 笔，市值 3,000 万美元（本金 2,500 万美元）/)).toBeTruthy()
    cleanup()
    renderPage('/invest/macro-masters?view=holdings&master=druckenmiller')
    const detail = await screen.findByRole('article', { name: /斯坦利·德鲁肯米勒/ })
    const table = within(detail).getByRole('region', { name: '斯坦利·德鲁肯米勒完整持仓' })
    expect(within(table).getByText('仅可转债等')).toBeTruthy()
    expect(within(table).getByText('仅期权')).toBeTruthy()
    // 期权与可转债改为公司名后的小标签，不再单独占一列
    expect(within(table).getByText('含看跌 2.0 亿美元')).toBeTruthy()
    expect(within(table).getByText('含可转债等 3,000 万美元（本金 2,500 万美元）')).toBeTruthy()
    expect(within(table).queryByRole('columnheader', { name: /期权/ })).toBeNull()
  })

  it('跨大师汇总按发行人合并类别股，持有人显示自己的类别', async () => {
    const alphabet = (ticker: string, weight: number): HoldingRow =>
      row(ticker, weight, { key: '02079K', issuer: 'ALPHABET INC', tickers: ['GOOGL', 'GOOG'] })
    const data = payload()
    data.masters = [
      master('buffett', '沃伦·巴菲特', 'value', [alphabet('GOOGL', 0.12)]),
      master('duan-yongping', '段永平', 'value', [alphabet('GOOG', 0.023)]),
      master('li-lu', '李录', 'value', [alphabet('GOOGL', 0.45)]),
      master('terry-smith', '特里·史密斯', 'value', [alphabet('GOOGL', 0.026)]),
    ]
    mockedHoldings.mockReturnValue({ state: 'ok', data, meta })
    renderPage()
    const cross = await screen.findByRole('region', { name: '价值组被多位持有的公司' })
    const alphabetRow = within(cross).getByText('ALPHABET INC').closest('tr')!
    expect(within(alphabetRow).getByText('4 位')).toBeTruthy()
    expect(within(alphabetRow).getByText(/段永平 GOOG 2\.3%/)).toBeTruthy()
  })

  it('网址带 master 时直接打开这位大师的独立视图，可切换与返回总览', async () => {
    const user = userEvent.setup()
    renderPage('/invest/macro-masters?view=holdings&master=druckenmiller')
    const view = await screen.findByRole('article', { name: /斯坦利·德鲁肯米勒/ })
    expect(within(view).getByRole('heading', { level: 1, name: '斯坦利·德鲁肯米勒 · 13F 持仓与仓位分布' })).toBeTruthy()
    expect(await within(view).findByText(/已分类 \d/)).toBeTruthy()
    const sectorsList = within(view).getByRole('list', { name: '斯坦利·德鲁肯米勒行业分布' })
    expect(within(sectorsList).getByText('医疗保健')).toBeTruthy()
    expect(within(sectorsList).queryByText('信息技术')).toBeNull()
    expect(screen.queryByRole('region', { name: '优中选优：价值组持仓排序' })).toBeNull()

    // 人物卡：头像字、机构、组别、一句话风格、本季股票市值与自动生成的「这一季他在做什么」
    const hero = within(view).getByRole('region', { name: '斯坦利·德鲁肯米勒人物卡' })
    expect(within(hero).getByText('德')).toBeTruthy()
    expect(within(hero).getByText(/盯住央行和流动性/)).toBeTruthy()
    expect(within(hero).getByText('宏观组，只看风向，不进选股排序')).toBeTruthy()
    expect(within(hero).getByText('本季股票市值')).toBeTruthy()
    expect(within(hero).getByRole('heading', { name: '这一季他在做什么' })).toBeTruthy()
    expect(within(hero).getByText(/^最重的一笔是 NTRA/)).toBeTruthy()
    // 13F 说明原文保留，改为中性提示
    const note = within(view).getByText(MASTER_HOLDINGS_NOTE).closest('[role="note"]')!
    expect(note.className).toContain('ui-callout--info')

    // 切换：两行头像标签，当前高亮；上一位 / 下一位
    const switcher = screen.getByRole('navigation', { name: '大师切换' })
    expect(within(switcher).getByRole('button', { name: '斯坦利·德鲁肯米勒（宏观组）' }).getAttribute('aria-current')).toBe('true')
    expect(within(switcher).getByRole('list', { name: '价值组大师' })).toBeTruthy()
    await user.click(within(switcher).getByRole('button', { name: '上一位：段永平' }))
    expect(await screen.findByRole('article', { name: /段永平/ })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '下一位：斯坦利·德鲁肯米勒' }))
    expect(await screen.findByRole('article', { name: /斯坦利·德鲁肯米勒/ })).toBeTruthy()

    await user.click(within(screen.getByRole('navigation', { name: '大师切换' })).getByRole('button', { name: '沃伦·巴菲特（价值组）' }))
    const buffett = await screen.findByRole('article', { name: /沃伦·巴菲特/ })
    const buffettSectors = within(buffett).getByRole('list', { name: '沃伦·巴菲特行业分布' })
    expect(within(buffettSectors).getByText('信息技术')).toBeTruthy()
    expect(within(buffettSectors).queryByText('医疗保健')).toBeNull()

    await user.click(screen.getByRole('button', { name: '← 返回大师持仓总览' }))
    expect(await screen.findByRole('region', { name: '优中选优：价值组持仓排序' })).toBeTruthy()
    await user.click(screen.getByRole('link', { name: /段永平/ }))
    expect(await screen.findByRole('article', { name: /段永平/ })).toBeTruthy()
  })

  it('总览卡片：分组、整卡链接、一句话解说、迷你仓位条、关键数与动作计数', async () => {
    const data = payload()
    data.masters[2] = {
      ...data.masters[2],
      holdings: [
        row('NTRA', 0.6, { value: 6e8, compared: true }),
        row('STX', 0.3, { value: 3e8, action: 'add', sharesChangePct: 180, compared: true }),
        row('NEM', 0.1, { value: 1e8, action: 'new', sharesChangePct: null, compared: true }),
      ],
      exits: [{ key: 'G', issuer: 'Alphabet', ticker: 'GOOGL', prevWeight: 0.03 }],
    }
    mockedHoldings.mockReturnValue({ state: 'ok', data, meta })
    renderPage()
    const value = await screen.findByRole('region', { name: /^价值组 \d+ 位$/ })
    const macro = screen.getByRole('region', { name: /^宏观组 \d+ 位$/ })
    expect(within(value).getAllByRole('link').filter(a => a.classList.contains('mh-mini'))).toHaveLength(2)
    const card = within(macro).getByRole('link', { name: /斯坦利·德鲁肯米勒/ })
    expect(card.getAttribute('href')).toBe('/invest/macro-masters?view=holdings&master=druckenmiller')
    expect(card.getAttribute('aria-label')).toContain('60.0% 押在 NTRA；新进 1 家、清仓 1 家，加仓 1 家')
    expect(within(card).getByText('德')).toBeTruthy()
    expect(within(card).getByText(/^盯住央行和流动性/)).toBeTruthy()
    expect(within(card).getByText('60.0% 押在 NTRA；新进 1 家、清仓 1 家，加仓 1 家')).toBeTruthy()
    expect(within(card).getByText('NTRA', { exact: false, selector: '.mh-mini__code' }).textContent).toBe('=NTRA 60.0%')
    expect(within(card).getByText('本季股票市值')).toBeTruthy()
    expect(within(card).getByText('10.0 亿美元')).toBeTruthy()
    for (const text of ['新进 1', '加仓 1', '减仓 0', '清仓 1']) expect(within(card).getByText(text)).toBeTruthy()
    expect(within(card).getByText('金额单位已按千美元换算')).toBeTruthy()
    expect(within(card).getByText(/持仓真实日 2026-09-30 · 距今 66 天/)).toBeTruthy()
    // 已去世三位的说明在宏观组分区下方
    expect(within(macro).getByText(/邓普顿.*已去世，没有 13F/)).toBeTruthy()
    // 整卡可键盘聚焦
    card.focus()
    expect(document.activeElement).toBe(card)
  })

  it('大白话结论：先说持仓是哪天的、不用照着买，三块默认收起', async () => {
    renderPage()
    const card = screen.getByTestId('mh-plain')
    expect(card.textContent).toContain('这是 2026-09-30 那天的持仓，不是现在的')
    expect(card.textContent).toContain('不用照着买')
    expect(card.textContent).toContain('3 位都是最新的')
    expect(card.textContent).toContain('AAPL（2 位）')
    expect(await within(card).findByText('1 家')).toBeTruthy()
    expect(screen.getByText('价值组里拿的人最多的是 AAPL，2 位都有。')).toBeTruthy()
    expect(document.querySelectorAll('details.pf-fold[open]')).toHaveLength(0)
    await userEvent.setup().click(within(screen.getByRole('navigation', { name: '页内目录' })).getByRole('link', { name: '③ 每人持仓' }))
    expect(document.querySelector<HTMLDetailsElement>('#mh-masters > details')!.open).toBe(true)
  })

  it('大白话结论：公司库读取中和读不到时不报价格结果', async () => {
    mockedCompanies.mockImplementation(() => Promise.reject(new Error('HTTP 500')))
    renderPage()
    expect(within(screen.getByTestId('mh-plain')).getByText('还在读')).toBeTruthy()
    expect(await within(screen.getByTestId('mh-plain')).findByText('这次读不到')).toBeTruthy()
  })

  it('大白话结论：持仓没读到时不出结论', () => {
    mockedHoldings.mockReturnValue({ state: 'error', message: 'HTTP 404' })
    renderPage()
    expect(screen.queryByTestId('mh-plain')).toBeNull()
  })

})

