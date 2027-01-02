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
  expect(within(nav).getByRole('button',{name:/比对照少/}).textContent).toContain('—')
  expect(screen.getByText(/没有最新成绩/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'刷新'}))
  await screen.findByRole('navigation',{name:'监测筛选'})
  expect(loadSource).toHaveBeenCalledWith('lvTiming',expect.anything(),true)
})
it('单源可用仍能看落后、切换回吐、搜索和打开记录',async()=>{
  const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
  vi.mocked(loadSource).mockImplementation(async key=>key==='lvTiming'?{data:{
    study:'L-110',since:dates[1],asOf:dates[4],status:'complete',basePoint:dates[0],state:{shadow:0},
    days:dates.map(d=>[d]),nav:{dates,LVF2:[1,1,1,0.98,0.99],HOLD300:dates.map(()=>1)},
  }}:{error:'断网'})
  const nav=await show()
  fireEvent.click(within(nav).getByRole('button',{name:/比对照少/}))
  expect(screen.getByTestId('location').textContent).toBe('?view=behind')
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.getByText(/从 2026-12-02 之后一直落后/)).toBeTruthy()
  fireEvent.click(screen.getByText('领先少了多少'))
  fireEvent.click(screen.getByRole('heading',{level:2}).querySelector('button')!)
  expect(screen.queryByText('领先少了多少')).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'找不到'}})
  expect(screen.getByText(/没有搜到/)).toBeTruthy()
})

function fixture(nav:number[]) {
  const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
  vi.mocked(loadSource).mockImplementation(async key=>key==='lvTiming'?{data:{
    study:'L-110',since:dates[1],asOf:dates[4],status:'complete',basePoint:dates[0],state:{shadow:0},
    days:dates.map(d=>[d]),nav:{dates,LVF2:nav,HOLD300:dates.map(()=>1)},
  }}:{error:'断网'})
}

it('没有提醒时说明全清单里多少个有成绩可比', async () => {
  fixture([1,1,1,1,1])
  const filters = await show()
  const total = within(filters).getByRole('button', { name: /全部/ }).querySelector('b')!.textContent
  const summary = screen.getByRole('region', { name: '总的情况' })
  expect(summary.textContent).toContain(`${total} 个策略中，1 个有正式成绩`)
  expect(summary.textContent).toContain('有正式成绩的 1 个，暂时都没触发复查提醒。')
  // 三个数加起来等于总数，读者不用猜剩下的去哪了
  const parts = [...summary.querySelector('strong')!.textContent!.matchAll(/(\d+) 个/g)].map(m => Number(m[1]))
  expect(parts.slice(1).reduce((a, b) => a + b, 0)).toBe(parts[0])
})

it('同一策略同时触发两个条件，表现预警计一次，预警解除后可查复盘',async()=>{
  fixture([1,1,0.94,0.95,0.99])
  await show('?view=alerts')
  const menu=screen.getByRole('group',{name:'提醒和报告'})
  expect(within(menu).getByRole('button',{name:/表现变差/}).textContent).toContain('1')
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.getAllByRole('button',{name:/标为已读/})).toHaveLength(2)
  expect(screen.getByText(/以前变差过几次（2 次）/)).toBeTruthy()
  expect(screen.queryByText('已判定没用')).toBeNull()
  fixture([1,1,0.94,0.95,1])
  fireEvent.click(screen.getByRole('button',{name:'刷新'}))
  await screen.findByText(/现在没有策略表现变差/)
  fireEvent.click(screen.getByRole('button',{name:/变差后恢复/}))
  expect(screen.getByTestId('location').textContent).toBe('?view=resolved')
  expect(screen.getAllByText('恢复')).toHaveLength(2)
  expect(screen.queryByRole('button',{name:/标为已读/})).toBeNull()
})

it('自动复盘直达与周月切换，策略入口清除与目标冲突的搜索',async()=>{
  fixture([1,1,0.96,0.99,1.01])
  await show('?view=recap')
  const report=within(screen.getByRole('region',{name:'周报和月报'}))
  expect(report.getByText(/变差 1 次，恢复 1 次/)).toBeTruthy()
  fireEvent.click(report.getByRole('button',{name:'月报'}))
  expect(report.getByRole('combobox').textContent).toContain('2026-12')
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'无匹配'}})
  fireEvent.click(report.getByRole('link'))
  expect(screen.getByTestId('location').textContent).toContain('strategy=lv-timing-l110')
  expect(screen.getByRole('region',{name:'最近变化'})).toBeTruthy()
})

it('小回撤能看到原因和阈值，失去数据时不冒充已恢复',async()=>{
  fixture([1,1,1,0.99,0.99])
  await show('?view=alerts')
  expect(screen.getByText('从最高点跌 1.00% · 2 天')).toBeTruthy()
  vi.mocked(loadSource).mockResolvedValue({error:'断网'})
  fireEvent.click(screen.getByRole('button',{name:'刷新'}))
  await screen.findByText(/还没有最新成绩/)
  expect(screen.queryByText('还不用提醒的')).toBeNull()
  expect(screen.queryByText(/现在没有策略表现变差/)).toBeNull()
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
  expect(within(nav).getByRole('button',{name:/只作参考/}).textContent).toContain('1')
  expect(within(nav).getByRole('button',{name:/有成绩/}).textContent).toContain('0')
  expect(within(nav).getByRole('button',{name:/还没涨回/}).textContent).toContain('—')
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'510000 测试基金0'}})
  expect(screen.getByText(/它 −5.00%/)).toBeTruthy()
  expect(screen.getByText(/−5.00 个百分点/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button',{name:/还没成绩/}))
  expect(screen.queryByRole('combobox')).toBeNull()
})
