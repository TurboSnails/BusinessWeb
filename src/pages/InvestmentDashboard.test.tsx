// @vitest-environment jsdom
import React from 'react'
import { describe, it, vi, expect, afterEach, beforeEach } from 'vitest'
import { render, fireEvent, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import InvestmentDashboard from './InvestmentDashboard'
import { loadDataJson } from '../utils/dataJson'
import { historyFor } from '../features/invest-desk/archive'
import { loadCombinedStrategyDataset } from '../features/combined-strategy/load'
import { combinedStrategyFixture } from '../features/combined-strategy/fixture'
import { realRegistry } from '../features/research-registry/realRegistry.fixture'
import { useRegistryList } from '../features/research-registry/useRegistry'

vi.mock('../utils/dataJson',async orig=>({...await orig<typeof import('../utils/dataJson')>(),loadDataJson:vi.fn()}))
vi.mock('../features/combined-strategy/load', () => ({ loadCombinedStrategyDataset: vi.fn() }))
vi.mock('../features/research-registry/useRegistry', () => ({ useRegistryList: vi.fn() }))
const load=vi.mocked(loadDataJson)
const registry = vi.mocked(useRegistryList)
const confirmedRegistry = { data: realRegistry, error: null, loading: false, retry: vi.fn() }
const dashboard = () => <MemoryRouter initialEntries={['/invest/dashboard']}><InvestmentDashboard/></MemoryRouter>
const show=()=>render(dashboard())
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
function source(name:string) {
  if(name==='us-market-breadth.json')return {breadth:{ndx:{date:'2026-10-15',covered:100,total:101,above200:32,history:[]},spx:{date:'2026-10-15',covered:400,total:500,above200:43,history:[['2026-10-08',48]]}}}
  if(name.startsWith('portfolio-prices/')) {
    const symbol = name.includes('QQQ') ? 'QQQ' : 'SPY'
    return { symbol, seriesStatus:'ok', currency:'USD', dates:['2026-10-08','2026-10-15'], adjClose: symbol==='QQQ' ? [400,420] : [450,470] }
  }
  return {other:true}
}
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(2026,9,16,12));load.mockImplementation(async name=>source(name))
  registry.mockReturnValue(confirmedRegistry)
  vi.mocked(loadCombinedStrategyDataset).mockRejectedValue(new Error('offline'))
})
afterEach(()=>{cleanup();vi.useRealTimers();vi.resetAllMocks();localStorage.clear()})
describe('六维仪表盘联调',()=>{
  it('详情能打开和关闭，本机复盘保存、回放隔离实时组合、删除',async()=>{
    show()
    await screen.findByText('标普 500')
    click('查看走势好的股票多不多详情')
    expect(within(screen.getByRole('dialog')).getByText('复核条件')).toBeTruthy()
    fireEvent.keyDown(document,{key:'Escape'})
    expect(screen.queryByRole('dialog')).toBeNull()
    click('保存本次复盘')
    fireEvent.change(screen.getByRole('textbox',{name:/本周判断/}),{target:{value:'检查宽度是否恢复'}})
    click('确认保存')
    const item=historyFor('us').records[0]
    expect(item.note).toBe('检查宽度是否恢复')
    expect(historyFor('hk').records).toHaveLength(0)
    expect(JSON.stringify(item)).not.toContain('ledger')
    fireEvent.change(screen.getByRole('combobox'),{target:{value:String(item.stamp)}})
    expect(screen.getByText(/检查宽度是否恢复/)).toBeTruthy()
    expect(screen.queryByRole('region',{name:'投资建议'})).toBeNull()
    expect(screen.getByText('历史快照')).toBeTruthy()
    expect(screen.queryByText('我的组合')).toBeNull()
    click('删除记录');click('确认删除这条复盘')
    expect(historyFor('us').records).toEqual([])
    expect(screen.getByText('我的组合')).toBeTruthy()
  })
  it('按信号筛选六维，优先复核项直接打开对应维度，零项不可点', async () => {
    const { container } = show()
    await screen.findByText('标普 500')
    const filters = within(screen.getByRole('group', { name: '按信号筛选观察维度' }))
    const warning = filters.getByRole('button', { name: '需关注 1' })
    expect(filters.getByRole('button', { name: '风险预警 0' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(warning)
    expect(warning.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelectorAll('.idk-tile')).toHaveLength(1)
    expect(container.querySelector('.idk-tile')?.getAttribute('data-tone')).toBe('watch')
    fireEvent.click(within(screen.getByRole('region', { name: '投资建议' })).getByRole('button', { name: /查看依据/ }))
    expect(screen.getByRole('dialog').textContent).toContain('走势好的股票多不多')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(filters.getByRole('button', { name: '全部 6' }))
    expect(container.querySelectorAll('.idk-tile')).toHaveLength(6)
  })
  it('失败可重试，切换全球不保留单一市场的卡片',async()=>{
    load.mockRejectedValue(new Error('offline'))
    show()
    await screen.findByRole('alert')
    load.mockImplementation(async name=>source(name))
    click('重试')
    await screen.findByText('标普 500')
    fireEvent.click(screen.getByRole('link',{name:'全球'}))
    expect(await screen.findByRole('table')).toBeTruthy()
    expect(screen.queryByText('保存本次复盘')).toBeNull()
  })
  it('跳过被篡改的本机记录',()=>{
    localStorage.setItem('businessweb:decision-desk:v1:us:5','{"to":"javascript:bad"}')
    expect(historyFor('us').problem).toContain('跳过')
  })
})

it('SPY 与 QQQ 分开行情、宽度、专题和复盘，全球视图也能直达各专题',async()=>{
  const {container}=show()
  await screen.findByText('标普 500')
  expect(container.querySelector('.idk-level')?.textContent).toContain('$470')
  expect(screen.getByRole('link',{name:'贵不贵 · 指数估值'}).getAttribute('href')).toBe('/invest/index-valuation?index=spx')
  click('保存本次复盘');click('确认保存')
  click('120日')
  fireEvent.click(screen.getByRole('link',{name:'QQQ'}))
  await screen.findByText('纳指 100')
  expect(screen.getByRole('button',{name:'120日'}).getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('.idk-level')?.textContent).toContain('$420')
  expect(container.querySelector('.idk-grid')?.textContent).toContain('32%')
  expect(container.querySelectorAll('.idk-topic')).toHaveLength(6)
  expect(screen.getByRole('link',{name:'贵不贵 · 指数估值'}).getAttribute('href')).toBe('/invest/index-valuation?index=ndx')
  expect(screen.getByRole('link',{name:'走势好的股票多不多 · 市场宽度与成交'}).getAttribute('href')).toContain('index=ndx')
  expect(screen.getByRole('link',{name:'哪个行业强 · 美股科技 ETF 对比'}).getAttribute('href')).toBe('/invest/tech-etf-compare')
  expect(screen.getAllByRole('option')).toHaveLength(1)
  click('保存本次复盘');click('确认保存')
  expect(historyFor('us').records[0].fund).toBe('SPY')
  expect(historyFor('qqq').records[0].fund).toBe('QQQ')
  fireEvent.click(screen.getByRole('link',{name:'全球'}))
  const table=await screen.findByRole('table')
  expect(table.querySelectorAll('td a')).toHaveLength(24)
  expect(within(table).getByRole('link',{name:'美股 QQQ贵不贵专题'}).getAttribute('href')).toContain('index=ndx')
})

it('全球压力只展示一份，专题可直达，旧复盘不借用实时压力读数',async()=>{
  const date='2026-10-15'
  const stress={asOf:date,calendar:'us',expectedLagDays:3,status:'complete',
    rule:{components:23,threshold:0.4,delta:0.5,lookback:10,onWindow:10,minComponents:8},
    latest:{date,n:21,hits:3,share:0.1429,triggered:false,on:false,hitNames:['VIX','波动','利差'],missingNames:['甲','乙']},
    lastTrigger:{date:'2025-04-21'},recent:[[date,0.1429]]}
  load.mockImplementation(async name=>name==='stress-signal.json'?stress:source(name))
  const first=show()
  const card=await screen.findByRole('region',{name:'全球市场有没有突然一起变差'})
  expect(card.textContent).toContain('再有 6 项')
  expect(within(card).getByRole('link',{name:/全球市场有没有突然一起变差/}).getAttribute('href')).toBe('/monitor?tab=us-market&view=stress')
  fireEvent.click(within(card).getByText('主要压力来源与判断依据'))
  expect(card.textContent).toContain('甲、乙')
  click('保存本次复盘');click('确认保存')
  const saved=historyFor('us').records[0]
  expect(saved.stress?.latest.share).toBe(0.1429)
  fireEvent.change(screen.getByRole('combobox'),{target:{value:String(saved.stamp)}})
  expect(screen.getByText(/复盘存档/)).toBeTruthy()
  first.unmount()
  localStorage.setItem('businessweb:decision-desk:v1:us:'+saved.stamp,JSON.stringify({...saved,stress:undefined}))
  show()
  await screen.findByText('14.3%')
  fireEvent.change(screen.getByRole('combobox'),{target:{value:String(saved.stamp)}})
  expect(screen.getByText(/未保存压力读数/)).toBeTruthy()
  expect(screen.queryByText('14.3%')).toBeNull()
  load.mockClear()
  fireEvent.click(screen.getByRole('link',{name:'全球'}))
  await screen.findByRole('table')
  expect(screen.getAllByText('14.3%')).toHaveLength(1)
  expect(load.mock.calls.filter(([key])=>key==='stress-signal.json')).toHaveLength(1)
})

it('美股与全球共用标普攻守日线，按需展开全区间，保存只存当时的档位',async()=>{
  const {makeDailyFixture}=await import('../features/macro-posture/composite/daily.fixture')
  const daily={...makeDailyFixture({start:'2019-01-02',end:'2026-10-15',recessions:[['2020-02-01','2020-04-30']]}),
    asOf:'2026-10-15',status:'complete',calendar:'us',expectedLagDays:5}
  load.mockImplementation(async name=>name==='macro-posture-daily.json'?daily:source(name))
  show()
  const card=await screen.findByRole('region',{name:'美国宏观攻守'})
  expect(await within(card).findByText(/月中预估/)).toBeTruthy()
  expect(within(card).getByText(/最近月末/)).toBeTruthy()
  expect(within(card).getByRole('link',{name:/宏观攻守/}).getAttribute('href')).toBe('/invest/macro-posture?market=us')
  expect(screen.queryByTestId('mp-timeline-chart')).toBeNull()
  click('展开宏观攻守时间线')
  const chart=await screen.findByTestId('mp-timeline-chart')
  expect(chart.getAttribute('data-visible-days')).toBe(String(daily.rows.length))
  expect(within(card).getByRole('group',{name:'时间线可见区间'}).querySelectorAll('button')).toHaveLength(9)
  click('本月')
  expect(chart.getAttribute('data-visible-start')).toBe('2026-10-01')
  click('全部')
  expect(chart.getAttribute('data-visible-start')).toBe(daily.start)
  expect(within(card).getByRole('combobox').querySelectorAll('option').length).toBeGreaterThan(1)
  click('收起宏观攻守时间线')
  click('保存本次复盘');click('确认保存')
  const saved=historyFor('us').records[0]
  expect(saved.posture?.date).toBe(daily.end)
  expect(JSON.stringify(saved)).not.toContain(daily.start)
  fireEvent.change(screen.getByRole('combobox'),{target:{value:String(saved.stamp)}})
  expect(screen.queryByRole('button',{name:'展开宏观攻守时间线'})).toBeNull()
  expect(screen.getByRole('region',{name:'美国宏观攻守'}).textContent).toContain('复盘存档')
  for (const name of ['QQQ','全球']) {
    fireEvent.click(screen.getByRole('link',{name}))
    expect((await screen.findByRole('region',{name:'美国宏观攻守'})).textContent).toContain('标普 500')
  }
  fireEvent.click(screen.getByRole('link',{name:'A 股'}))
  await screen.findByRole('button',{name:'保存本次复盘'})
  expect(screen.queryByRole('region',{name:'美国宏观攻守'})).toBeNull()
})

it('宏观攻守缺源时保留六维卡片，独立重试不改变市场',async()=>{
  const {makeDailyFixture}=await import('../features/macro-posture/composite/daily.fixture')
  show()
  const retry=await screen.findByRole('button',{name:'重试宏观攻守'})
  expect(screen.getByText('标普 500')).toBeTruthy()
  const daily={...makeDailyFixture({start:'2026-09-01',end:'2026-10-15'}),
    asOf:'2026-10-15',status:'complete',calendar:'us',expectedLagDays:5}
  load.mockImplementation(async name=>name==='macro-posture-daily.json'?daily:source(name))
  fireEvent.click(retry)
  expect(await screen.findByRole('button',{name:'展开宏观攻守时间线'})).toBeTruthy()
  expect(load).toHaveBeenCalledWith('macro-posture-daily.json',expect.objectContaining({fresh:true}))
  expect(screen.getByRole('link',{name:'SPY'}).getAttribute('aria-current')).toBe('page')
})

it('研究登记重新核对时立即隐藏档位与比例，保留市场、持仓风险和已存档位', async () => {
  const { makeDailyFixture } = await import('../features/macro-posture/composite/daily.fixture')
  const date = '2026-10-15'
  const daily = { ...makeDailyFixture({ start: '2026-09-01', end: date }),
    asOf: date, status: 'complete', calendar: 'us', expectedLagDays: 5 }
  const lastOfficial = daily.rows.find(row => row[4] === 1)!
  lastOfficial[3] = 1
  load.mockImplementation(async name => name === 'macro-posture-daily.json' ? daily : source(name))
  const strategy = combinedStrategyFixture({ generatedAt: `${date}T22:00:00Z` })
  strategy.current.official = { month: '2026-09', tier: 'lean-offense', previousTier: 'neutral' }
  vi.mocked(loadCombinedStrategyDataset).mockResolvedValue({ data: strategy,
    freshness: { asOf: date, expected: date, lag: 0, unit: 'trading', stale: false, detail: '' } })
  registry.mockReturnValue({ ...confirmedRegistry, data: { ...realRegistry, rows: realRegistry.rows.filter(row => row.key !== 'L-158') } })
  const { rerender } = show()
  const brief = () => within(screen.getByRole('region', { name: '投资建议' }))
  const posture = () => within(screen.getByRole('region', { name: '美国宏观攻守' }))
  expect(await screen.findByText('85%')).toBeTruthy()
  expect(posture().getByText('最终档位')).toBeTruthy()
  click('保存本次复盘');click('确认保存')
  const saved = historyFor('us').records[0]

  registry.mockReturnValue({ ...confirmedRegistry, loading: true })
  rerender(dashboard())
  expect(brief().getByText(/正在核对研究登记/)).toBeTruthy()
  expect(brief().queryByText('85%')).toBeNull()
  expect(posture().queryByText('最终档位')).toBeNull()

  const rows = realRegistry.rows.map(row => row.key === 'L-028' ? { ...row, conclusion: '已变更' } : row)
  registry.mockReturnValue({ ...confirmedRegistry, data: { ...realRegistry, rows } })
  rerender(dashboard())
  expect(brief().getByText(/L-028/)).toBeTruthy()
  expect(posture().getByText('展开历史时间线')).toBeTruthy()
  expect(brief().getByRole('button', { name: /查看依据/ })).toBeTruthy()
  expect(screen.getByText('我的组合')).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: String(saved.stamp) } })
  expect(posture().getByText('最终档位')).toBeTruthy()
  expect(posture().getByText(/复盘存档/)).toBeTruthy()
  expect(screen.queryByRole('region', { name: '投资建议' })).toBeNull()

  click('返回最新')
  vi.setSystemTime(Date.now() + 1000)
  click('保存本次复盘');click('确认保存')
  expect(historyFor('us').records[0].posture).toBeUndefined()
  expect(historyFor('us').records[1].posture).toEqual(saved.posture)

  registry.mockReturnValue(confirmedRegistry)
  rerender(dashboard())
  expect(await brief().findByText('85%')).toBeTruthy()
})

const summaryName='strategy-health-summary.json'
function summary(age=0) {
  return {version:1,generatedAt:new Date(Date.now()-age).toISOString(),total:2,fresh:1,failed:0,
    counts:{review:0,behind:0,recovery:1,data:0,paired:1,reference:1,waiting:0,restricted:0},
    focus:[{id:'lv-timing-l110',name:'原名',reason:'recovery',value:-0.021,date:'2026-10-13',days:5}]}
}
it('跨市场摘要与全球视图共用筛选，历史回看不混入实时监测',async()=>{
  load.mockImplementation(async name=>name===summaryName?summary():source(name))
  show()
  await screen.findByText('一半红利股，一半看沪深 300 走势')
  await screen.findByText('标普 500')
  expect(screen.getByRole('link',{name:/一半红利股/}).getAttribute('href')).toBe('/invest/strategy-health?strategy=lv-timing-l110#health-lv-timing-l110')
  expect(load.mock.calls.filter(([name])=>name===summaryName)).toHaveLength(1)
  expect(load.mock.calls.some(([name])=>name.includes('forward'))).toBe(false)
  click('保存本次复盘');click('确认保存')
  const item=historyFor('us').records[0]
  expect(JSON.stringify(item)).not.toContain('原名')
  fireEvent.change(screen.getByRole('combobox'),{target:{value:String(item.stamp)}})
  expect(screen.queryByRole('region',{name:'策略失效监测'})).toBeNull()
  click('返回最新')
  await screen.findByText('一半红利股，一半看沪深 300 走势')
  load.mockImplementation(async name=>{if(name===summaryName)return summary();throw Error('offline')})
  fireEvent.click(screen.getByRole('link',{name:'全球'}))
  await screen.findByRole('alert')
  expect((await screen.findByRole('link',{name:/还没涨回/})).getAttribute('href')).toBe('/invest/strategy-health?view=recovery')
})
it('异常摘要不阻塞市场，重试绕过缓存并标明陈旧读数',async()=>{
  show()
  await screen.findByText('标普 500')
  expect(await screen.findByText(/暂时无法读取策略监测数据/)).toBeTruthy()
  load.mockImplementation(async name=>name===summaryName?summary(86400001):source(name))
  click('重试策略监测')
  await screen.findByText(/这是旧记录/)
  expect(load).toHaveBeenCalledWith(summaryName,expect.objectContaining({fresh:true}))
  load.mockImplementation(async name=>name===summaryName?summary():source(name))
  click('重试策略监测')
  await screen.findByText(/全部市场 · 2026-10-16 UTC/)
  expect(screen.queryByText(/这是旧记录/)).toBeNull()
  vi.setSystemTime(Date.now()+86400001)
  fireEvent.focus(window)
  expect(await screen.findByText(/这是旧记录/)).toBeTruthy()
})
