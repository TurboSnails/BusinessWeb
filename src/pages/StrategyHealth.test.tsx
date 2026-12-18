import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSource } from '../features/strategy-lab/StrategyMonitor'
import StrategyHealth from './StrategyHealth'

vi.mock('../features/strategy-lab/StrategyMonitor',()=>({loadSource:vi.fn()}))
vi.mock('../utils/dataJson',async original=>({...await original(),loadDataJson:vi.fn(async()=>null)}))
function Location() { return <output data-testid="location">{useLocation().search}</output> }
function show(search='') {
  render(<MemoryRouter initialEntries={['/invest/strategy-health'+search]}><StrategyHealth/><Location/></MemoryRouter>)
  return screen.findByRole('navigation',{name:'监测筛选'})
}
beforeEach(()=>{
  vi.setSystemTime(new Date('2026-12-04T12:00Z'))
  vi.mocked(loadSource).mockResolvedValue({error:'断网'})
})
afterEach(()=>{cleanup();vi.useRealTimers();vi.resetAllMocks()})

it('无可比数据不报零，支持筛选直达与强制重读',async()=>{
  const nav=await show('?view=behind')
  expect(within(nav).getByRole('button',{name:/累计落后/}).textContent).toContain('—')
  expect(screen.getByText(/没有更新及时的可比记录/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'刷新记录'}))
  await screen.findByRole('navigation',{name:'监测筛选'})
  expect(loadSource).toHaveBeenCalledWith('lvTiming',expect.anything(),true)
})
it('单源可用仍能看落后、切换回吐、搜索和打开记录',async()=>{
  const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
  vi.mocked(loadSource).mockImplementation(async key=>key==='lvTiming'?{data:{
    study:'L-110',since:dates[1],asOf:dates[4],status:'complete',basePoint:dates[0],
    days:dates.map(d=>[d]),nav:{dates,LVF2:[1,1,1,0.98,0.99],HOLD300:dates.map(()=>1)},
  }}:{error:'断网'})
  const nav=await show()
  fireEvent.click(within(nav).getByRole('button',{name:/累计落后/}))
  expect(screen.getByTestId('location').textContent).toBe('?view=behind')
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.getByText(/上次不落后是 2026-12-02/)).toBeTruthy()
  fireEvent.click(screen.getByText('相对净值回吐'))
  fireEvent.click(screen.getByRole('heading',{level:2}).querySelector('button')!)
  expect(screen.queryByText('相对净值回吐')).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'找不到'}})
  expect(screen.getByText(/没有符合搜索条件/)).toBeTruthy()
})

function fixture(nav:number[]) {
  const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
  vi.mocked(loadSource).mockImplementation(async key=>key==='lvTiming'?{data:{
    study:'L-110',since:dates[1],asOf:dates[4],status:'complete',basePoint:dates[0],
    days:dates.map(d=>[d]),nav:{dates,LVF2:nav,HOLD300:dates.map(()=>1)},
  }}:{error:'断网'})
}

it('同一策略同时触发两个条件，表现预警计一次，预警解除后可查复盘',async()=>{
  fixture([1,1,0.94,0.95,0.99])
  await show('?view=alerts')
  const menu=screen.getByRole('group',{name:'预警与自动复盘'})
  expect(within(menu).getByRole('button',{name:/表现预警/}).textContent).toContain('1')
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.getAllByRole('button',{name:/标为已读/})).toHaveLength(2)
  expect(screen.getByText(/预警历史（2 次）/)).toBeTruthy()
  expect(screen.queryByText('前推不成立')).toBeNull()
  fixture([1,1,0.94,0.95,1])
  fireEvent.click(screen.getByRole('button',{name:'刷新记录'}))
  await screen.findByText(/没有尚未解除的表现预警/)
  fireEvent.click(screen.getByRole('button',{name:/曾解除预警/}))
  expect(screen.getByTestId('location').textContent).toBe('?view=resolved')
  expect(screen.getAllByText('解除')).toHaveLength(2)
  expect(screen.queryByRole('button',{name:/标为已读/})).toBeNull()
})

it('自动复盘直达与周月切换，策略入口清除与目标冲突的搜索',async()=>{
  fixture([1,1,0.96,0.99,1.01])
  await show('?view=recap')
  const report=within(screen.getByRole('region',{name:'策略自动复盘'}))
  expect(report.getByText(/新触发 1 次预警，解除 1 次/)).toBeTruthy()
  fireEvent.click(report.getByRole('button',{name:'月报'}))
  expect(report.getByRole('combobox').textContent).toContain('2026-12')
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'无匹配'}})
  fireEvent.click(report.getByRole('link'))
  expect(screen.getByTestId('location').textContent).toContain('strategy=lv-timing-l110')
  expect(screen.getByRole('region',{name:'自动复盘'})).toBeTruthy()
})

it('小回撤能看到原因和阈值，失去数据时不冒充已恢复',async()=>{
  fixture([1,1,1,0.99,0.99])
  await show('?view=alerts')
  expect(screen.getByText('回撤 1.00% · 2 天')).toBeTruthy()
  vi.mocked(loadSource).mockResolvedValue({error:'断网'})
  fireEvent.click(screen.getByRole('button',{name:'刷新记录'}))
  await screen.findByText(/暂无最新正式净值/)
  expect(screen.queryByText('尚未触发的观察项')).toBeNull()
  expect(screen.queryByText(/没有尚未解除/)).toBeNull()
})

it('参考曲线不参与正式落后及回撤筛选，76 只 ETF 可独立核对',async()=>{
  const {loadDataJson}=await import('../utils/dataJson')
  const asOf='2026-12-01', base='2026-11-30'
  const items=Array.from({length:76},(_,i)=>({code:String(510000+i),name:'测试基金'+i}))
  vi.mocked(loadDataJson).mockImplementation(async file=>file==='forward-etfs.json'?{
    version:1,rows:[[asOf,base,items.map((i,n)=>[i.code,base,n ? 0.99 : 0.95,1])]],
  }:null)
  vi.mocked(loadSource).mockImplementation(async key=>key==='etf'?{data:{
    status:'complete',asOf,latest:{asOf,complete:true,items},
  }}:{error:'断网'})
  const nav=await show('?view=reference')
  expect(within(nav).getByRole('button',{name:/参考对照/}).textContent).toContain('1')
  expect(within(nav).getByRole('button',{name:/可比净值/}).textContent).toContain('0')
  expect(within(nav).getByRole('button',{name:/回撤未恢复/}).textContent).toContain('—')
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'510000 测试基金0'}})
  expect(screen.getByText(/策略 −5.00%/)).toBeTruthy()
  expect(screen.getByText(/累计落后基准 5.00 个百分点/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button',{name:/等待结算/}))
  expect(screen.queryByRole('combobox')).toBeNull()
})
