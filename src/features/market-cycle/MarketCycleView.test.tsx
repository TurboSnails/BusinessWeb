import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MarketCycleView from './MarketCycleView'
const renderView = () => render(<MemoryRouter><MarketCycleView /></MemoryRouter>)
/** 维度卡：标题按钮的可读名以维度名开头（后接投票与读数）。 */
const card = (name: string) => within(screen.getByRole('heading', { name: new RegExp(`^${name}`) }).closest('article')!)
const expand = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }))
const tab = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }))

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })
describe('牛熊周期复盘', () => {
  it('港股原值已采集但不足计票时，区别于尚无数据的卡片', async () => {
    const time = '2026-10-17T10:00:00Z'
    const common = { availableAt: null, firstSeenAt: time, fetchedAt: time, source: 'https://www.hsi.com.hk/', kind: 'observed', description: '公开来源原值' }
    const automatic = { schemaVersion: 1, generatedAt: time, issues: [], facts: [
      { ...common, metricId: 'pe', market: 'hsi', value: 13.79, observationDate: '2026-09-30', unit: '倍', frequency: 'monthly' },
      { ...common, metricId: 'hk_south_20d', market: 'all', value: 400.08, observationDate: '2026-10-16', unit: '亿元人民币', frequency: 'daily' },
    ] }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-19T04:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-auto.json')) return { ok: true, json: async () => automatic }
      throw new Error('offline')
    }))
    try {
      renderView()
      // 指数只在一览里切换，一览在首次读取完成后出现
      fireEvent.click(await screen.findByRole('button', { name: '港股 · 恒生指数' }))
      await screen.findByText(/市盈率13.79倍/)
      expect(card('估值与赔率').getByText('历史估值待补齐')).toBeTruthy()
      expect(card('资金与杠杆').getByText('缺少成交额基准')).toBeTruthy()
      expect(card('资金与杠杆').getByText(/400.08/)).toBeTruthy()
      // 默认收起：只露投票与一行读数
      expect(card('资金与杠杆').queryByText(/52周成交额基准/)).toBeNull()
      expect(screen.getByRole('button', { name: /^资金与杠杆/ }).getAttribute('aria-expanded')).toBe('false')
      expand('资金与杠杆')
      expect(card('资金与杠杆').getAllByText(/52周成交额基准/).length).toBeGreaterThan(0)
      expect(card('资金与杠杆').getByText('数据口径与来源').closest('details')?.open).toBe(false)
      expect(card('资金与杠杆').getByText(/本期不计票/)).toBeTruthy()
      expect(card('资金与杠杆').getByText(/南向近20日净买入/)).toBeTruthy()
      expect(card('指数成分宽度').getByText('待补齐')).toBeTruthy()
      expand('指数成分宽度')
      expect(card('指数成分宽度').getByText('尚无有效观测日期')).toBeTruthy()
    } finally { vi.useRealTimers() }
  })
  it('五个指数一览可切换市场，周报给出维度变化，采集提示显示为中文', async () => {
    const row = (id: string, name: string, signal: string) => ({ id, name, signal, available: signal !== 'missing', detail: 'x' })
    const rows = (tech: string) => [row('valuation', '估值与赔率', 'neutral'), row('funding', '资金与杠杆', 'neutral'), row('breadth', '指数成分宽度', 'neutral'), row('macro', '国内流动性', 'neutral'), row('technical', '周 / 月技术', tech), row('overseas', '海外环境', 'neutral')]
    const shadow = { version: 'cycle-shadow-v2', valuationZone: '中间区域', trendState: '防守', riskGate: '防守复核', dataQuality: '可作观察', confirmations: 0, weakWeeks: 0 }
    const market = (tech: string) => ({ legacyState: 'x', shadow, rows: rows(tech) })
    const record = (weekEnding: string, tech: string) => ({ weekEnding, decisionAt: `${weekEnding}T12:00:00.000Z`, ruleVersion: 'cycle-shadow-v2', inputHash: 'a'.repeat(64), markets: { csi300: market(tech), hsi: market(tech), hstech: market(tech) } })
    const report = { schemaVersion: 1, generatedAt: '2026-10-18T12:00:00.000Z', issues: [], records: [record('2026-10-16', 'risk'), record('2026-10-09', 'neutral')] }
    const automatic = { schemaVersion: 1, generatedAt: '2026-10-19T14:42:10.997Z', issues: ['cn-funding: fetch failed'], facts: [] }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-report.json')) return { ok: true, json: async () => report }
      if (url.endsWith('market-cycle-auto.json')) return { ok: true, json: async () => automatic }
      throw new Error('offline')
    }))
    renderView()
    expect(await screen.findByText(/周报2026-10-09→2026-10-16：技术 中性→偏空 \/ 风险/)).toBeTruthy()
    expect(screen.getByText(/自动数据更新于 10\/19 22:42/)).toBeTruthy()
    tab('数据档案与补录')
    expect(screen.getByText('A股融资占比：网络请求失败')).toBeTruthy()
    expect(within(screen.getByRole('table', { name: '五个指数六维读数' })).getAllByRole('row')).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: '港股 · 恒生科技' }))
    expect(screen.getByLabelText(/该指数PE历史分位/)).toBeTruthy()
  })
  it('人工补录默认收起，草稿汇总缺失但不代替本人确认，也不覆盖已有理由', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    renderView()
    await screen.findByText(/6个数据文件未能加载/)
    tab('数据档案与补录')
    const manual = screen.getByText('手动补录或覆盖（可选）').closest('details')!
    expect(manual.open).toBe(false)
    tab('复盘')
    fireEvent.click(screen.getByRole('button', { name: '生成复盘草稿' }))
    const note = screen.getByLabelText('本次决定与理由') as HTMLTextAreaElement
    expect(note.value).toContain('复盘草稿（待本人确认）')
    expect(note.value).toContain('缺失证据：')
    expect(note.value).toContain('本人实际操作与理由：待填写')
    expect((screen.getByRole('button', { name: '保存本次复盘' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByRole('checkbox').every(box => !(box as HTMLInputElement).checked)).toBe(true)
    fireEvent.change(note, { target: { value: '我的实际决定' } })
    expect((screen.getByRole('button', { name: '生成复盘草稿' }) as HTMLButtonElement).disabled).toBe(true)
    expect(note.value).toBe('我的实际决定')
  })
  it('自动证据优先，可明确人工覆盖，保存时冻结自动输入与选择', async () => {
    const automatic = { schemaVersion: 1, generatedAt: '2026-10-17T10:00:00Z', issues: [], facts: [{ metricId: 'erp_z', market: 'csi300', value: 2.1,
      observationDate: '2026-10-16', availableAt: null, firstSeenAt: '2026-10-17T09:00:00Z', fetchedAt: '2026-10-17T10:00:00Z',
      source: 'https://www.csindex.com.cn/', unit: 'z-score', kind: 'observed', frequency: 'daily', description: '5年同日交集' }] }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-17T12:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-auto.json')) return { ok: true, json: async () => automatic }
      throw new Error('offline')
    }))
    try {
      renderView()
      expect(await screen.findByText(/自动 · 简化ERP z-score 2.10/)).toBeTruthy()
      tab('数据档案与补录')
      fireEvent.click(screen.getByText('手动补录或覆盖（可选）'))
      fireEvent.change(screen.getByLabelText(/ERP z-score/), { target: { value: '-2' } })
      fireEvent.change(screen.getByLabelText('估值与赔率观测日期'), { target: { value: '2026-10-16' } })
      fireEvent.change(screen.getByLabelText('估值与赔率来源链接'), { target: { value: 'https://example.com/manual' } })
      expect(screen.getByText(/自动 · 简化ERP z-score 2.10/)).toBeTruthy()
      fireEvent.change(screen.getByLabelText('估值与赔率证据模式'), { target: { value: 'manual' } })
      expand('估值与赔率')
      expect(screen.getByText(/人工覆盖 · 简化ERP z-score −?-?2.00/)).toBeTruthy()
      tab('复盘')
      for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
      fireEvent.click(screen.getByRole('button', { name: '保存本次复盘' }))
      const saved = JSON.parse(localStorage.getItem('businessweb.market-cycle.v1')!)
      expect(saved.logs[0].inputs.automatic.facts[0].value).toBe(2.1)
      expect(saved.logs[0].inputs.manualOnly).toEqual(['valuation'])
    } finally { vi.useRealTimers() }
  })
  it('取数失败明确显示缺失，仍可切换市场、补录证据与重试', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    renderView()
    expect(await screen.findByText(/6个数据文件未能加载/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: '等待证据' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '港股 · 恒生科技' }))
    tab('数据档案与补录')
    expect(screen.getByLabelText(/该指数PE历史分位/)).toBeTruthy()
    expect(screen.queryByLabelText(/融资买入占成交额/)).toBeNull()
    expect(screen.getByRole('button', { name: '重新读取数据' })).toBeTruthy()
  })
  it('全部读取失败：不显示默认风险约束与票数，写明全部失败', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    renderView()
    expect(await screen.findByText(/全部数据读取失败，6个数据文件未能加载/)).toBeTruthy()
    const chips = screen.getByRole('list', { name: '分层读数' })
    expect(within(chips).getByText('暂无有效证据')).toBeTruthy()
    expect(within(chips).queryByText(/暂停提高风险|防守复核|按本人预算复核/)).toBeNull()
    expect(screen.getAllByText('—')).toHaveLength(3)
    expect(screen.getByText('自动周报未读取，暂无周度对比。')).toBeTruthy()
  })
  it('首次读取只显示读取中；重新读取失败时保留上次数据并写明沿用', async () => {
    const row = (id: string, name: string) => ({ id, name, signal: 'neutral', available: true, detail: 'x' })
    const rows = [row('valuation', '估值与赔率'), row('funding', '资金与杠杆'), row('breadth', '指数成分宽度'), row('macro', '国内流动性'), row('technical', '周 / 月技术'), row('overseas', '海外环境')]
    const shadow = { version: 'cycle-shadow-v2', valuationZone: '中间区域', trendState: '震荡观察', riskGate: '按本人预算复核', dataQuality: '可作观察', confirmations: 0, weakWeeks: 0 }
    const record = (weekEnding: string) => ({ weekEnding, decisionAt: `${weekEnding}T12:00:00.000Z`, ruleVersion: 'cycle-shadow-v2', inputHash: 'a'.repeat(64), markets: { csi300: { legacyState: 'x', shadow, rows }, hsi: { legacyState: 'x', shadow, rows }, hstech: { legacyState: 'x', shadow, rows } } })
    const report = { schemaVersion: 1, generatedAt: '2026-10-18T12:00:00.000Z', issues: [], records: [record('2026-10-16'), record('2026-10-09')] }
    let online = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (online && url.endsWith('market-cycle-report.json')) return { ok: true, json: async () => report }
      throw new Error('offline')
    }))
    renderView()
    expect(screen.getByText('正在读取五个指数的周期数据…').getAttribute('role')).toBe('status')
    expect(screen.queryByRole('table', { name: '五个指数六维读数' })).toBeNull()
    // 两期都有六个可比较维度且没有变化：写「无变化」并给出可比较维度数
    expect(await screen.findByText(/周报2026-10-09→2026-10-16，6个可比较维度无变化/)).toBeTruthy()
    online = false
    fireEvent.click(screen.getByRole('button', { name: '重新读取数据' }))
    expect(screen.getByText('正在重新读取周期数据，完成后更新读数。').getAttribute('role')).toBe('status')
    expect(screen.getByRole('table', { name: '五个指数六维读数' })).toBeTruthy()
    expect(await screen.findByText(/全部数据读取失败.*沿用上次读取的数据及日期：market-cycle-report\.json/)).toBeTruthy()
    expect(screen.getByText(/6个可比较维度无变化/)).toBeTruthy()
  })
  it('两期周报没有共同可用维度：写缺少可比较维度，不写无变化', async () => {
    const row = (id: string, name: string, available: boolean) => ({ id, name, signal: available ? 'neutral' : 'missing', available, detail: 'x' })
    const ids: [string, string][] = [['valuation', '估值与赔率'], ['funding', '资金与杠杆'], ['breadth', '指数成分宽度'], ['macro', '国内流动性'], ['technical', '周 / 月技术'], ['overseas', '海外环境']]
    const shadow = { version: 'cycle-shadow-v2', valuationZone: '等待估值数据', trendState: '等待趋势数据', riskGate: '暂停提高风险', dataQuality: '证据不足', confirmations: 0, weakWeeks: 0 }
    const record = (weekEnding: string, firstHalf: boolean) => ({ weekEnding, decisionAt: `${weekEnding}T12:00:00.000Z`, ruleVersion: 'cycle-shadow-v2', inputHash: 'a'.repeat(64),
      markets: Object.fromEntries(['csi300', 'hsi', 'hstech'].map(m => [m, { legacyState: 'x', shadow, rows: ids.map(([id, name], i) => row(id, name, firstHalf ? i < 3 : i >= 3)) }])) })
    const report = { schemaVersion: 1, generatedAt: '2026-10-18T12:00:00.000Z', issues: [], records: [record('2026-10-16', true), record('2026-10-09', false)] }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-report.json')) return { ok: true, json: async () => report }
      throw new Error('offline')
    }))
    renderView()
    expect(await screen.findByText(/两期周报缺少可比较的维度/)).toBeTruthy()
    expect(screen.queryByText(/无变化|无维度变化/)).toBeNull()
  })
  it('补录持久化、跨市场隔离，复盘需全部检查完成才能保存', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const view = renderView()
    await screen.findByText(/6个数据文件未能加载/)
    tab('数据档案与补录')
    fireEvent.click(screen.getByText('手动补录或覆盖（可选）'))
    fireEvent.change(screen.getByLabelText(/ERP z-score/), { target: { value: '2.1' } })
    fireEvent.click(screen.getByRole('button', { name: '保存补录' }))
    expect(screen.getByRole('status').textContent).toMatch(/补录已保存在本机/)
    fireEvent.click(screen.getByRole('button', { name: '港股 · 恒生指数' }))
    expect((screen.getByLabelText(/该指数PE历史分位/) as HTMLInputElement).value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'A股 · 沪深300' }))
    expect((screen.getByLabelText(/ERP z-score/) as HTMLInputElement).value).toBe('2.1')
    tab('复盘')
    const save = screen.getByRole('button', { name: '保存本次复盘' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    expect(screen.getByText(/复盘已保存/)).toBeTruthy()
    view.unmount()
    renderView()
    await screen.findByText(/6个数据文件未能加载/)
    tab('复盘')
    expect(screen.getByText(/等待证据 · A股/)).toBeTruthy()
  })
  it('维度卡展开才读长历史：显示来源、序列起点、宽度留档「自…起积累」与融资占比 6% / 10% 线', async () => {
    const time = '2026-12-02T04:00:00Z'
    const breadth = { schemaVersion: 1, generatedAt: time, issues: [], markets: { csi300: { universeId: 'csi300-constituents', universeDate: '2026-11-25', source: 'https://oss-ch.csindex.com.cn/x.xls', kind: 'observed', observationDate: '2026-11-26', coverage: 0.96, eligible: 288, total: 300, newListings: 0, breadth: 25.8, priorBreadth: 20.2, exclusions: {}, detail: '统一观测日 2026-11-26，对照日 2026-10-29' } } }
    const entry = (observationDate: string, value: number, seed?: string) => ({ observationDate, priorDate: null, breadth: value, priorBreadth: null, universeId: 'csi300-constituents', universeDate: '2026-11-25', kind: 'observed', coverage: 0.96, eligible: 288, total: 300, qualified: true, recordedAt: `${observationDate}T12:00:00Z`, ...(seed ? { seed } : {}) })
    const history = { schemaVersion: 1, startedAt: '2026-10-23', markets: { csi300: [entry('2026-10-16', 25.7, 'market-cycle-report'), entry('2026-11-20', 28.4, 'market-cycle-report'), entry('2026-11-26', 25.8)] } }
    const cnMarket = { series: {
      cnMarginBuyShare: { name: '融资买入额 ÷ 两市成交额', unit: '%', source: 'https://data.eastmoney.com/rzrq/total.html', scope: '东财口径', frequency: '日频', history: [['2010-04-02', 0], ['2015-06-05', 18.2], ['2020-01-03', 8.1], ['2026-12-01', 10.41]] },
      cnAmount: { source: 'https://quote.eastmoney.com/zs000001.html', frequency: '日频', history: [['2005-01-07', 82.99], ['2026-12-02', 18182.76]] },
    } }
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-breadth.json')) return { ok: true, json: async () => breadth }
      if (url.endsWith('market-cycle-breadth-history.json')) return { ok: true, json: async () => history }
      if (url.endsWith('cn-market-data.json')) return { ok: true, json: async () => cnMarket }
      throw new Error('offline')
    })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(time))
    vi.stubGlobal('fetch', fetch)
    try {
      renderView()
      await screen.findByText(/站上MA200 25.8%|站上200日均线的成分股占25.8%/)
      expect(fetch.mock.calls.some(([url]) => String(url).endsWith('cn-market-data.json'))).toBe(false)
      expand('指数成分宽度')
      expect(await screen.findByRole('img', { name: /站上200日均线的成分股占比 · 自 2026-10-16 起积累（3条）/ })).toBeTruthy()
      expect(card('指数成分宽度').getByText(/前2条取自当时的周报留档/)).toBeTruthy()
      expect(card('指数成分宽度').getByText('转强线 40%（40%）')).toBeTruthy()
      expand('资金与杠杆')
      expect(await screen.findByRole('img', { name: /融资买入占两市成交额（2015-06 起，3个点）/ })).toBeTruthy()
      expect(card('资金与杠杆').getByText('风险线 10%（10%）')).toBeTruthy()
      expect(card('资金与杠杆').getByText(/序列自 2005-01-07 起/)).toBeTruthy()
      expect(card('资金与杠杆').getByText(/分母与投票口径不同/)).toBeTruthy()
      // 全部展开 / 收起
      fireEvent.click(screen.getByRole('button', { name: '全部展开' }))
      expect(screen.getAllByRole('button', { expanded: true }).length).toBeGreaterThanOrEqual(6)
      fireEvent.click(screen.getByRole('button', { name: '全部收起' }))
      expect(screen.queryByRole('img', { name: /融资买入占两市成交额/ })).toBeNull()
    } finally { vi.useRealTimers() }
  })
  it('结论标「观察、未经检验」；周报历史按当时记录列出；回测单独页签并写明只覆盖一条规则、样本内', async () => {
    const row = (id: string, name: string, signal: string, pendingReason?: string) => ({ id, name, signal, available: signal !== 'missing', detail: 'x', ...(pendingReason ? { pendingReason } : {}) })
    const rows = (tech: string) => [row('valuation', '估值与赔率', 'neutral'), row('funding', '资金与杠杆', 'missing', '缺少成交额基准'), row('breadth', '指数成分宽度', 'neutral'), row('macro', '国内流动性', 'neutral'), row('technical', '周 / 月技术', tech), row('overseas', '海外环境', 'neutral')]
    const shadow = (trendState: string) => ({ version: 'cycle-shadow-v2', valuationZone: '中间区域', trendState, riskGate: '防守复核', dataQuality: '可作观察', confirmations: 0, weakWeeks: 0 })
    const record = (weekEnding: string, tech: string, state: string, trend: string) => ({ weekEnding, decisionAt: `${weekEnding}T12:00:00.000Z`, ruleVersion: 'cycle-shadow-v2', inputHash: 'a'.repeat(64), markets: { csi300: { legacyState: state, shadow: shadow(trend), rows: rows(tech) }, hsi: { legacyState: state, shadow: shadow(trend), rows: rows(tech) }, hstech: { legacyState: state, shadow: shadow(trend), rows: rows(tech) } } })
    const report = { schemaVersion: 1, generatedAt: '2026-10-18T12:00:00.000Z', issues: [], records: [record('2026-10-16', 'risk', '趋势防守', '防守'), record('2026-10-09', 'neutral', '震荡观察', '震荡观察')] }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-report.json')) return { ok: true, json: async () => report }
      throw new Error('offline')
    }))
    renderView()
    const region = await screen.findByRole('region', { name: 'A股 · 沪深300周报历史' })
    expect(screen.getAllByText('观察、未经检验').length).toBeGreaterThan(0)
    expect(screen.getByText(/观察状态，未经检验/)).toBeTruthy()
    const lines = within(region).getAllByRole('row')
    expect(lines).toHaveLength(3)
    expect(within(lines[1]).getByText('趋势防守')).toBeTruthy()
    expect(within(lines[1]).getByText('缺少成交额基准')).toBeTruthy()
    expect(within(lines[2]).getByText(/趋势 震荡观察/)).toBeTruthy()
    expect(screen.getByText(/共 2 期周报，自 2026-10-09 那周起/)).toBeTruthy()
    expect(screen.queryByText(/只回测「连续两周收于20周线下/)).toBeNull()
    tab('回测（样本内）')
    expect(screen.getByText(/与上方观察结论分开看/).closest('p')?.textContent).toMatch(/只回测「连续两周收于20周线下 → 趋势防守」这一条规则，而且是样本内/)
  })
  it('趋势防守时结论卡写明只由20周线闸门决定、距离与连续期数，票数降为背景，检验状态给出含成本的样本内数字', async () => {
    const day = (iso: string, plusDays: number) => new Date(Date.parse(iso) + plusDays * 864e5).toISOString().slice(0, 10)
    // 60 根完整周K：先缓涨，最后三周跌到 20 周线下方；72 根月K满足预热
    const week = Array.from({ length: 60 }, (_, i) => ({ date: day('2026-12-04', (i - 59) * 7), close: i < 57 ? 100 + i : [120, 115, 110][i - 57], volume: 100 }))
    const month = Array.from({ length: 72 }, (_, i) => ({ date: `${2020 + Math.floor((i + 11) / 12)}-${String((i + 11) % 12 + 1).padStart(2, '0')}-28`, close: 100 + i, volume: 100 }))
    const snapshot = { schemaVersion: 1, generatedAt: '2026-12-05T12:00:00Z', warnings: [], markets: { csi300: { week, month, source: 'https://gu.qq.com/', fetchedAt: '2026-12-05T12:00:00Z' } } }
    const row = (id: string, name: string, signal: string) => ({ id, name, signal, available: true, detail: 'x' })
    const rows = [row('valuation', '估值与赔率', 'neutral'), row('funding', '资金与杠杆', 'neutral'), row('breadth', '指数成分宽度', 'neutral'), row('macro', '国内流动性', 'neutral'), row('technical', '周 / 月技术', 'risk'), row('overseas', '海外环境', 'neutral')]
    const shadow = { version: 'cycle-shadow-v2', valuationZone: '中间区域', trendState: '防守', riskGate: '防守复核', dataQuality: '可作观察', confirmations: 0, weakWeeks: 0 }
    const m = (state: string) => ({ legacyState: state, shadow, rows })
    const record = (weekEnding: string, state: string) => ({ weekEnding, decisionAt: `${weekEnding}T12:00:00.000Z`, ruleVersion: 'cycle-shadow-v2', inputHash: 'a'.repeat(64), markets: { csi300: m(state), hsi: m(state), hstech: m(state) } })
    const report = { schemaVersion: 1, generatedAt: '2026-12-05T12:00:00.000Z', issues: [], records: [record('2026-12-05', '趋势防守'), record('2026-11-28', '趋势防守'), record('2026-11-21', '趋势防守'), record('2026-11-14', '震荡观察')] }
    const perf = (cagr: number, maxDrawdown: number) => ({ totalReturn: 0, cagr, maxDrawdown, volatility: 0.2 })
    const backtest = { schemaVersion: 1, version: 'cycle-backtest-v1', ruleVersion: 'cycle-observation-v1.3', asOf: '2026-12-04', method: {}, limitations: [], horizons: [],
      markets: { csi300: { label: 'A股 · 沪深300', start: '2012-05-04', end: '2026-12-04', weeks: 760, years: 14.6, buyHold: perf(0.027, -0.456), defense: { ...perf(0.026, -0.396), switches: 63 },
        variants: { lag1_cost10bp: { ...perf(0.0216, -0.4107), lag: 1, cost: 0.001 } }, timeInDefense: 0.4, defenseNow: true, episodeCount: 32, whipsaws: 19, closedEpisodes: 31, shortEpisodes: 10, medianEpisodeWeeks: 5,
        forward: {}, curve: [['2012-05-04', 1, 1, 1], ['2026-12-04', 1.47, 1.37, 0]] } } }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T04:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle.json')) return { ok: true, json: async () => snapshot }
      if (url.endsWith('market-cycle-report.json')) return { ok: true, json: async () => report }
      if (url.endsWith('market-cycle-backtest.json')) return { ok: true, json: async () => backtest }
      throw new Error('offline')
    }))
    try {
      renderView()
      expect(await screen.findByRole('heading', { name: '趋势防守' })).toBeTruthy()
      const basis = screen.getByRole('heading', { name: '判定依据' }).parentElement!
      expect(basis.textContent).toMatch(/只由 20 周线闸门决定/)
      expect(basis.textContent).toMatch(/2026-12-04 周收盘 110\.00，低于 20 周线（[\d,.]+）\d+\.\d%/)
      expect(basis.textContent).toMatch(/已连续 3 期周报为趋势防守/)
      expect(basis.textContent).toMatch(/任一完整周收盘回到 20 周线或以上/)
      expect(basis.textContent).toMatch(/其余五维本期不参与判定，下面的票数只作背景/)
      expect(within(basis).getByRole('link', { name: '周期位置' }).getAttribute('href')).toBe('/monitor?tab=cycles')
      expect(screen.getByText(/背景票数/).textContent).toBe('背景票数：有效 1/6 · 偏多 0 · 偏空 / 风险 1 · 偏低估 0')
      // 防守期间不写只统计向上确认的「趋势连续确认 0/2 周」
      expect(screen.queryByText(/趋势连续确认/)).toBeNull()
      const tested = screen.getByRole('group', { name: '检验状态' })
      expect(await within(tested).findByText(/含 10bp 成本、滞后一周成交：防守年化 2\.2%、最大回撤 −41\.1%，一直持有 2\.7%、−45\.6%；触发 32 次，已结束的 31 次里 19 次买回价不低于卖出价/)).toBeTruthy()
      // 一览是唯一的指数切换；选中行标 aria-current
      const table = screen.getByRole('table', { name: '五个指数六维读数' })
      expect(within(table).getAllByRole('row').find(r => r.getAttribute('aria-current'))?.textContent).toMatch(/^沪深300/)
      expect(within(table).getAllByText('偏空').length).toBeGreaterThan(0)
      expect(screen.getAllByText(/为观察版/)).toHaveLength(1)
      fireEvent.click(within(tested).getByRole('button', { name: '看回测' }))
      expect(screen.getByText(/与上方观察结论分开看/)).toBeTruthy()
    } finally { vi.useRealTimers() }
  })
  it('美股缺数据的维度写明缺什么，不只写数据不足', async () => {
    const time = '2026-12-01T10:00:00Z'
    const automatic = { schemaVersion: 1, generatedAt: time, issues: [], facts: [{ metricId: 'fwd_pe', market: 'spx', value: 22.1, observationDate: '2026-11-27', availableAt: null, firstSeenAt: time, fetchedAt: time,
      source: 'https://historyofmarket.com/api/sp500/forward-pe.json', unit: '倍', kind: 'observed', frequency: 'weekly', description: 'History of Market 自算' }] }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T04:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('market-cycle-auto.json')) return { ok: true, json: async () => automatic }
      throw new Error('offline')
    }))
    try {
      renderView()
      const table = await screen.findByRole('table', { name: '五个指数六维读数' })
      const spx = within(table).getAllByRole('row').find(r => within(r).queryByRole('button', { name: '美股 · 标普500' }))!
      expect(within(spx).getByText('缺近5年分位')).toBeTruthy()
      expect(within(spx).getByText('缺成分股宽度')).toBeTruthy()
      fireEvent.click(within(spx).getByRole('button', { name: '美股 · 标普500' }))
      expand('估值与赔率')
      expect(card('估值与赔率').getAllByText(/分位至少需要200个/).length).toBeGreaterThan(0)
    } finally { vi.useRealTimers() }
  })
})
