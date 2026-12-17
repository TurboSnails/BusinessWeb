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
