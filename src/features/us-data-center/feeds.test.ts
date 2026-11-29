import { describe, expect, it } from 'vitest'
import { flashUrl, isLinkableTicker, parseFlash, parseMemory, parseUsNews, periodChange, relativeTime, topTickers } from './feeds'

describe('美股新闻解析', () => {
  it('丢弃非 http 链接与无效时间，保留代码数组', () => {
    const data = parseUsNews({
      fetchedAt: '2026-11-29T12:00:00Z', source: 'Yahoo', sourceUrl: 'https://finance.yahoo.com/', status: { searchFailed: ['^DJI: HTTP 429'] },
      items: [
        { id: 'a', title: 'A', url: 'https://x.test/a', publisher: 'P', time: '2026-11-29T10:00:00Z', tickers: ['SPY', 3] },
        { id: 'b', title: 'B', url: 'javascript:alert(1)', publisher: null, time: '2026-11-29T10:00:00Z', tickers: [] },
        { id: 'c', title: 'C', url: 'https://x.test/c', publisher: null, time: 'bad', tickers: [] },
      ],
    })
    expect(data.items.map(item => item.id)).toEqual(['a'])
    expect(data.items[0].tickers).toEqual(['SPY'])
    expect(data.searchFailed).toEqual(['^DJI: HTTP 429'])
    expect(() => parseUsNews({ items: 'x' })).toThrow('数据格式异常')
  })

  it('筛选按钮取出现至少两次的代码；指数与未上市代码不链接到个股页', () => {
    const item = (tickers: string[]) => ({ id: tickers.join(), title: '', url: '', publisher: null, time: '', tickers })
    expect(topTickers([item(['NVDA', '^GSPC']), item(['NVDA', 'AAPL']), item(['^GSPC'])])).toEqual(['NVDA', '^GSPC'])
    expect(isLinkableTicker('BRK-B')).toBe(true)
    expect(isLinkableTicker('^GSPC')).toBe(false)
    expect(isLinkableTicker('OPAI.PVT')).toBe(false)
    expect(isLinkableTicker('EURUSD=X')).toBe(false)
  })

  it('相对时间', () => {
    const now = Date.parse('2026-11-29T12:00:00Z')
    expect(relativeTime('2026-11-29T11:59:50Z', now)).toBe('刚刚')
    expect(relativeTime('2026-11-29T11:15:00Z', now)).toBe('45 分钟前')
    expect(relativeTime('2026-11-29T02:00:00Z', now)).toBe('10 小时前')
    expect(relativeTime('2026-11-26T12:00:00Z', now)).toBe('3 天前')
  })
})

describe('东方财富 7×24 快讯解析', () => {
  it('去掉正文开头重复的【标题】，标红为重要，接口错误码抛错', () => {
    const items = parseFlash({ code: '1', data: { fastNewsList: [
      { code: '202611293942488969', title: '某公司召回移动电源', summary: '【某公司召回移动电源】据市场监管局消息……', showTime: '2026-11-29 17:54:55', titleColor: 0 },
      { code: '202611293942490231', title: '联军：正在实施打击', summary: '联军：正在实施打击', showTime: '2026-11-29 18:01:53', titleColor: 3 },
      { code: 'x', title: '', showTime: '2026-11-29 18:01:53' },
      { code: 'y', title: '缺时间', showTime: 'bad' },
    ] } })
    expect(items).toEqual([
      { id: '202611293942488969', title: '某公司召回移动电源', body: '据市场监管局消息……', time: '2026-11-29 17:54:55', important: false, url: 'https://finance.eastmoney.com/a/202611293942488969.html' },
      { id: '202611293942490231', title: '联军：正在实施打击', body: '', time: '2026-11-29 18:01:53', important: true, url: 'https://finance.eastmoney.com/a/202611293942490231.html' },
    ])
    expect(() => parseFlash({ code: '-1', message: 'bad', data: null })).toThrow('快讯接口返回错误')
  })

  it('请求地址带 7×24 全部栏目与防缓存参数', () => {
    const url = new URL(flashUrl(20, 123))
    expect(url.host).toBe('np-listapi.eastmoney.com')
    expect(url.searchParams.get('fastColumn')).toBe('102')
    expect(url.searchParams.get('pageSize')).toBe('20')
    expect(url.searchParams.get('req_trace')).toBe('123')
  })
})

describe('存储芯片价格', () => {
  const history: [string, number][] = [
    ['2026-10-01', 50], ['2026-10-27', 52], ['2026-11-02', 54], ['2026-11-20', 57], ['2026-11-26', 59], ['2026-11-27', 60],
  ]

  it('1 日 / 1 周 / 1 月按最近一个满足最短间隔的观测计算', () => {
    expect(periodChange(history, 'd1')).toEqual({ pct: (60 / 59 - 1) * 100, base: '2026-11-26' })
    expect(periodChange(history, 'w1')).toEqual({ pct: (60 / 57 - 1) * 100, base: '2026-11-20' })
    expect(periodChange(history, 'm1')).toEqual({ pct: (60 / 52 - 1) * 100, base: '2026-10-27' })
  })

  it('对比日太旧或缺失时返回空值（周更品项没有 1 日涨跌）', () => {
    const weekly: [string, number][] = [['2026-11-02', 10], ['2026-11-16', 11]]
    expect(periodChange(weekly, 'd1')).toEqual({ pct: null, base: null })
    expect(periodChange(weekly, 'w1').base).toBe('2026-11-02')
    expect(periodChange(weekly, 'w1').pct).toBeCloseTo(10)
    expect(periodChange(weekly, 'm1')).toEqual({ pct: null, base: null })
    expect(periodChange([['2026-11-27', 1]], 'd1')).toEqual({ pct: null, base: null })
    expect(periodChange([], 'w1')).toEqual({ pct: null, base: null })
  })

  it('解析文件：丢弃无均价或无历史的品项与坏的历史点', () => {
    const data = parseMemory({
      fetchedAt: '2026-11-29T00:00:00Z', source: 'DRAMeXchange', sourceUrl: 'https://www.dramexchange.com/', unit: 'USD',
      groups: [{ id: 'dram', label: 'DRAM', note: '', cadence: 'daily', date: '2026-11-27', time: '18:10', rangeLabel: '日内高 / 低' }],
      items: [
        { id: 'dram:a', group: 'dram', name: 'A', latest: { date: '2026-11-27', avg: 60, high: 71, low: 45, change: -0.7 }, history: [['2026-11-26', 59], ['bad', 1], ['2026-11-27', 60]] },
        { id: 'dram:b', group: 'dram', name: 'B', latest: { date: '2026-11-27', avg: null }, history: [['2026-11-27', 1]] },
      ],
    })
    expect(data.items).toHaveLength(1)
    expect(data.items[0].history).toEqual([['2026-11-26', 59], ['2026-11-27', 60]])
    expect(data.groups[0].cadence).toBe('daily')
    expect(() => parseMemory({ ...data, groups: [{ id: 'x', label: 'x', date: '11/27' }] })).toThrow('数据格式异常')
  })
})
