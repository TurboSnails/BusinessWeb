import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MasterAllocation, { ETF_SECTOR, UNCLASSIFIED, assetTypeOf, buildAllocation, buildSectorIndex } from './MasterAllocation'
import type { HoldingRow, MasterEntry } from './types'

vi.mock('../../utils/dataJson', () => ({
  loadDataJson: vi.fn(async () => ({ items: [{ c: 'AAPL', m: 'us' }, { c: 'NTRA', m: 'us' }] })),
}))

afterEach(cleanup)

const renderR = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

function row(ticker: string | null, value: number, extra: Partial<HoldingRow> = {}): HoldingRow {
  return {
    key: ticker ?? `K${value}`,
    cusip: '000000000',
    issuer: ticker ? `${ticker} INC` : 'UNKNOWN CO',
    ticker,
    exchCode: ticker ? 'US' : null,
    value,
    weight: 0,
    shares: 100,
    options: [],
    action: 'hold',
    sharesChangePct: 0,
    quartersHeld: 4,
    ...extra,
  }
}

function master(slug: string, holdings: HoldingRow[], extra: Partial<MasterEntry> = {}): MasterEntry {
  const total = holdings.filter(h => h.shares > 0).reduce((sum, h) => sum + h.value, 0)
  return {
    slug,
    name: slug,
    group: 'macro',
    filer: `${slug} LP`,
    cik: '1',
    status: 'ok',
    period: '2026-09-30',
    filedAt: '2026-11-16',
    accession: null,
    edgarUrl: null,
    nextPeriod: '2026-12-31',
    nextDeadline: '2027-02-16',
    totalValue: total,
    holdings: holdings.map(h => ({ ...h, weight: h.shares > 0 && total ? h.value / total : 0 })),
    exits: [],
    ...extra,
  }
}

const sectors = buildSectorIndex([
  { c: 'AAPL', m: 'us', s: '信息技术' },
  { c: 'GOOGL', m: 'ndx', s: '通信服务' },
  { c: 'XOM', m: 'us', s: '能源' },
  { c: '600519', m: 'cn', s: '主要消费' },
])

describe('buildAllocation', () => {
  it('行业按公司库匹配，类别股用 tickers 任一命中；ETF 单列，匹配不到的归未分类并算覆盖率', () => {
    const m = master('a', [
      row('AAPL', 50),
      row('GOOG', 20, { tickers: ['GOOGL', 'GOOG'] }),
      row('SPY', 10, { issuer: 'SPDR S&P 500 ETF TRUST' }),
      row('ZZZZ', 20),
    ])
    const allocation = buildAllocation(m, sectors)
    const weight = (label: string): number | undefined => allocation.sectors.find(b => b.label === label)?.weight
    expect(weight('信息技术')).toBeCloseTo(0.5)
    expect(weight('通信服务')).toBeCloseTo(0.2)
    expect(weight(ETF_SECTOR)).toBeCloseTo(0.1)
    expect(weight(UNCLASSIFIED)).toBeCloseTo(0.2)
    expect(allocation.sectorCoverage).toBeCloseTo(0.8)
  })

  it('公司库行业优先，SEC SIC 行业补缺并按持仓市值算覆盖率', () => {
    const m = master('fallback', [
      row('AAPL', 50, { sector: '工业' }),
      row('NTRA', 30, { sector: '医疗保健' }),
      row('ZZZZ', 20),
    ])
    const allocation = buildAllocation(m, sectors)
    expect(allocation.sectors.map(({ label, weight }) => [label, weight])).toEqual([
      ['信息技术', 0.5], ['医疗保健', 0.3], [UNCLASSIFIED, 0.2],
    ])
    expect(allocation.sectorCoverage).toBeCloseTo(0.8)
    renderR(<MasterAllocation master={m} sectors={null} />)
    expect(screen.getByText(/已分类 80\.0%（按市值）/)).toBeTruthy()
    expect(screen.getByText(/行业优先取站内公司库，其余按 SEC 登记的 SIC 代码归类/)).toBeTruthy()
  })

  it('期权与可转债等不计入股票 100%，单列名义值与本金', () => {
    const m = master('b', [
      row('XOM', 60, { options: [{ putCall: 'Call', value: 500 }] }),
      row('GLD', 40, { issuer: 'SPDR GOLD TRUST' }),
      row('QQQ', 0, { shares: 0, options: [{ putCall: 'Put', value: 300 }] }),
      row('CVNA', 0, { shares: 0, other: [{ kind: 'PRN', cusip: 'X', value: 70, principal: 80 }] }),
    ])
    const allocation = buildAllocation(m, sectors)
    expect(allocation.stockTotal).toBe(100)
    expect(allocation.assets.reduce((sum, b) => sum + b.weight, 0)).toBeCloseTo(1)
    expect(allocation.assets.map(b => b.label)).toEqual(['个股', '黄金 ETF'])
    expect(allocation.sectors.reduce((sum, b) => sum + b.weight, 0)).toBeCloseTo(1)
    expect(allocation.side).toEqual({ calls: 500, puts: 300, principalValue: 70, principal: 80, prnCount: 1 })
    expect(allocation.count).toBe(2)
  })

  it('两位大师的分布只用各自的数据', () => {
    const a = buildAllocation(master('a', [row('AAPL', 100)]), sectors)
    const b = buildAllocation(master('b', [row('XOM', 30), row('ZZZZ', 70)]), sectors)
    expect(a.sectors.map(s => s.label)).toEqual(['信息技术'])
    expect(b.sectors.map(s => s.label)).toEqual([UNCLASSIFIED, '能源'])
    expect(a.stockTotal).toBe(100)
    expect(b.top5).toBeCloseTo(1)
  })

  it('集中度：前 5 与前 10 大按市值', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(`T${i}`, 12 - i))
    const allocation = buildAllocation(master('c', rows), sectors)
    expect(allocation.count).toBe(12)
    expect(allocation.top5).toBeCloseTo((12 + 11 + 10 + 9 + 8) / 78)
    expect(allocation.top10).toBeCloseTo((78 - 2 - 1) / 78)
  })

  it('ETF 资产类型按代码识别，代码缺失再看名称', () => {
    expect(assetTypeOf({ ticker: 'SGOV', issuer: 'ISHARES TRUST' })).toBe('cashEtf')
    expect(assetTypeOf({ ticker: 'TLT', issuer: 'ISHARES TRUST' })).toBe('longTreasuryEtf')
    expect(assetTypeOf({ ticker: 'EWZ', issuer: 'ISHARES INC' })).toBe('otherEtf')
    expect(assetTypeOf({ ticker: 'GS', issuer: 'GOLDMAN SACHS GROUP INC' })).toBe('stock')
  })
})

describe('MasterAllocation', () => {
  it('两位大师各自渲染，互不串数据；超过 20 行默认只显示前 20，可按市值排序', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 55 }, (_, i) => row(`M${i}`, 1000 - i))
    renderR(<>
      <MasterAllocation master={master('alpha', [row('AAPL', 100)])} sectors={sectors} />
      <MasterAllocation master={master('beta', many)} sectors={sectors} />
    </>)
    const alphaSectors = screen.getByRole('list', { name: 'alpha行业分布' })
    expect(within(alphaSectors).getByText('信息技术')).toBeTruthy()
    expect(within(alphaSectors).queryByText(UNCLASSIFIED)).toBeNull()
    const betaSectors = screen.getByRole('list', { name: 'beta行业分布' })
    expect(within(betaSectors).queryByText('信息技术')).toBeNull()
    expect(screen.getAllByText(/已分类 100\.0%（按市值）/)).toHaveLength(1)
    expect(screen.getAllByText(/已分类 0\.0%（按市值）/)).toHaveLength(1)

    const table = screen.getByRole('region', { name: 'beta完整持仓' })
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    await user.click(screen.getByRole('button', { name: '显示全部 55 行' }))
    expect(within(table).getAllByRole('row')).toHaveLength(56)
    await user.click(within(table).getByRole('button', { name: '市值' }))
    expect(within(table).getAllByRole('row')[1].textContent).toContain('M0')
  })

  it('保密省略时本季变化加提示', () => {
    renderR(<MasterAllocation master={master('c', [row('AAPL', 1)], { confidentialOmitted: true })} sectors={sectors} />)
    expect(screen.getByText('公开表有保密省略，未列出的不代表清仓')).toBeTruthy()
  })

  it('持仓代码可点击：公司库里有的进研究页，没有的进个股分析，代码待核不给链接', async () => {
    renderR(<MasterAllocation master={master('d', [row('NTRA', 300), row('STX', 200), row(null, 100)])} sectors={sectors} />)
    const table = screen.getByRole('region', { name: 'd完整持仓' })
    expect((await within(table).findByRole('link', { name: 'NTRA' })).getAttribute('href')).toBe('/research-notes/us/NTRA')
    expect(within(table).getByRole('link', { name: 'STX' }).getAttribute('href')).toBe('/invest/us-data?tab=stock&s=STX')
    expect(within(table).queryByRole('link', { name: 'UNKNOWN CO' })).toBeNull()
  })
})

describe('单人视图改版', () => {
  const mixed = (): MasterEntry => master('mix', [
    row('AAPL', 400, { action: 'add', sharesChangePct: 42.7, options: [{ putCall: 'Call', value: 90_390_000 }] }),
    row('XOM', 200, { action: 'trim', sharesChangePct: -23.3 }),
    row('NEM', 50, { action: 'new', sharesChangePct: null, issuer: 'Newmont Corp', sector: '材料' }),
    row('B', 40, { action: 'new', sharesChangePct: null, issuer: 'Barrick Mng Corp', sector: '材料' }),
    row('AEM', 30, { action: 'new', sharesChangePct: null, issuer: 'Agnico Eagle Mines Ltd', sector: '材料' }),
    row('GOOGL', 100),
    row('NEW1', 20, { compared: false, sharesChangePct: null }),
  ], {
    exits: Array.from({ length: 14 }, (_, i) => ({ key: `E${i}`, issuer: `Exit ${i}`, ticker: `EX${String.fromCharCode(65 + i)}`, prevWeight: (14 - i) / 1000 })),
  })

  it('动作标签带季度与幅度；期权改为公司名后的小标签', () => {
    renderR(<MasterAllocation master={mixed()} sectors={sectors} />)
    const table = screen.getByRole('region', { name: 'mix完整持仓' })
    expect(within(table).getByRole('columnheader', { name: /本季动作（2026Q2→Q3）/ })).toBeTruthy()
    expect(within(table).getByText('加仓 +42.7%')).toBeTruthy()
    expect(within(table).getByText('减仓 −23.3%')).toBeTruthy()
    expect(within(table).getAllByText('新进')).toHaveLength(3)
    expect(within(table).getByText('持平')).toBeTruthy()
    expect(within(table).getByText('无上季对比')).toBeTruthy()
    expect(within(table).getByText('含看涨 9,039 万美元')).toBeTruthy()
  })

  it('动作筛选标签带数量，搜索代码或公司名，筛选有提示并可一键清除', async () => {
    const user = userEvent.setup()
    renderR(<MasterAllocation master={mixed()} sectors={sectors} />)
    const chips = screen.getByRole('group', { name: '按本季动作筛选' })
    expect(within(chips).getByRole('button', { name: '新进，3 家' })).toBeTruthy()
    await user.click(within(chips).getByRole('button', { name: '新进，3 家' }))
    const table = screen.getByRole('region', { name: 'mix完整持仓' })
    expect(within(table).getAllByRole('row').slice(1).map(r => r.querySelector('strong')?.textContent)).toEqual(['NEM', 'B', 'AEM'])
    expect(within(chips).getByRole('button', { name: '新进，3 家' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('筛选：动作「新进」')).toBeTruthy()

    await user.type(screen.getByRole('searchbox', { name: '搜索代码或公司名' }), 'barrick')
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    expect(screen.getByText('筛选：动作「新进」、搜索“barrick”')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(within(table).getAllByRole('row')).toHaveLength(8)
  })

  it('点行业条筛选持仓，再点取消；资产类型条同理', async () => {
    const user = userEvent.setup()
    renderR(<MasterAllocation master={mixed()} sectors={sectors} />)
    const list = screen.getByRole('list', { name: 'mix行业分布' })
    const energy = within(list).getByRole('button', { name: /^能源 .*只看这一类持仓/ })
    await user.click(energy)
    expect(energy.getAttribute('aria-pressed')).toBe('true')
    const table = screen.getByRole('region', { name: 'mix完整持仓' })
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    expect(within(table).getByText('XOM')).toBeTruthy()
    expect(screen.getByText('筛选：行业「能源」')).toBeTruthy()
    expect(screen.getByText(/已筛选下方持仓：能源/)).toBeTruthy()
    await user.click(within(list).getByRole('button', { name: /^能源 .*取消筛选/ }))
    expect(within(table).getAllByRole('row')).toHaveLength(8)

    const assets = screen.getByRole('list', { name: 'mix资产类型分布' })
    await user.click(within(assets).getByRole('button', { name: /^个股/ }))
    expect(screen.getByText('筛选：资产类型「个股」')).toBeTruthy()
  })

  it('仓位地图：块带公司名、市值、动作；可点击的进个股页；超过 25 家合并为其他', () => {
    const many = master('big', Array.from({ length: 30 }, (_, i) => row(`T${String.fromCharCode(65 + i)}`, 100 - i)))
    renderR(<MasterAllocation master={many} sectors={sectors} />)
    const map = screen.getByRole('group', { name: /big仓位地图/ })
    const tiles = within(map).getAllByRole('link')
    expect(tiles).toHaveLength(25)
    expect(tiles[0].getAttribute('aria-label')).toBe('TA · TA INC，占 3.9%，100 美元，本季持平，打开个股分析')
    expect(tiles[0].getAttribute('href')).toBe('/invest/us-data?tab=stock&s=TA')
    expect(within(map).getByRole('button', { name: /^其他 5 家，合计占/ })).toBeTruthy()
    expect(screen.getByRole('list', { name: '颜色与符号代表的本季动作' }).textContent).toContain('持平')
  })

  it('地图块键盘聚焦时在旁边显示公司名与动作', async () => {
    const user = userEvent.setup()
    renderR(<MasterAllocation master={mixed()} sectors={sectors} />)
    const map = screen.getByRole('group', { name: /mix仓位地图/ })
    within(map).getAllByRole('link')[0].focus()
    await user.tab({ shift: true })
    await user.tab()
    expect(screen.getByText('AAPL · AAPL INC')).toBeTruthy()
    expect(screen.getByText(/占 47\.6%，400 美元，本季加仓 \+42\.7%/, { selector: '.mh-map__info span' })).toBeTruthy()
  })

  it('本季新进按行业或主题归组，清仓注明上期占比，超过 12 个折叠', async () => {
    const user = userEvent.setup()
    renderR(<MasterAllocation master={mixed()} sectors={sectors} />)
    const changes = screen.getByRole('region', { name: 'mix本季变化' })
    expect(within(changes).getByText('金矿 · 3 家')).toBeTruthy()
    expect(within(changes).getByText('EXA').closest('.mh-tchip')!.textContent).toBe('EXA上期 1.4%')
    expect(within(changes).queryByText('EXN')).toBeNull()
    await user.click(within(changes).getByRole('button', { name: '再看 2 家' }))
    expect(within(changes).getByText('EXN')).toBeTruthy()
  })

  it('手机宽度改为卡片列表，不再出现表格', () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 640px'), media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      renderR(<MasterAllocation master={mixed()} sectors={sectors} />)
      const cards = screen.getByRole('list', { name: 'mix完整持仓' })
      expect(within(cards).getAllByRole('listitem')).toHaveLength(7)
      expect(within(cards).getByText('加仓 +42.7%')).toBeTruthy()
      expect(screen.queryByRole('table')).toBeNull()
    } finally {
      window.matchMedia = original
    }
  })

  it('标题家数与表可展示行一致；上季期权本季未再列出点名且不进表、不称平仓', () => {
    const m = master('opt', [
      row('AAPL', 100),
      row('IWM', 0, { shares: 0, prevOptions: [{ putCall: 'Call', value: 99_149_000 }] }),
      row('SPY', 0, { shares: 0, prevOptions: [{ putCall: 'Call', value: 67_209_000 }] }),
      row('META', 0, { shares: 0, prevOptions: [{ putCall: 'Call', value: 28_165_000 }] }),
      row('GHOST', 0, { shares: 0 }),
    ])
    renderR(<MasterAllocation master={m} sectors={sectors} />)
    const tableBlock = screen.getByRole('region', { name: 'opt完整持仓表' })
    expect(within(tableBlock).getByText(/1 家发行人/)).toBeTruthy()
    expect(within(tableBlock).queryByText(/5 家发行人/)).toBeNull()
    const table = within(tableBlock).getByRole('region', { name: 'opt完整持仓' })
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    expect(within(table).queryByText('IWM')).toBeNull()
    expect(screen.getByText(/本季共持有 1 家，另有 3 家上季有期权、本季未再列出、1 条本季无持仓的记录未列入表内/)).toBeTruthy()

    const changes = screen.getByRole('region', { name: 'opt本季变化' })
    expect(within(changes).getByText(/上季有期权、本季未再列出/)).toBeTruthy()
    expect(within(changes).getByText('IWM').closest('.mh-tchip')!.textContent).toContain('上季期权')
    expect(within(changes).getByText(/仅凭两期快照，无法判断是到期、平仓还是其他原因/)).toBeTruthy()
    expect(within(changes).queryByText(/全部平仓|已全部平/)).toBeNull()
  })
})
