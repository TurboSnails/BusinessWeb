// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { loadDataJson } from '../../utils/dataJson'
import { contributionModel } from './contributionModel'
import { RiskContribution } from './RiskContribution'
import type { Portfolio } from './types'

vi.mock('../../utils/dataJson',()=>({loadDataJson:vi.fn()}))
const load = vi.mocked(loadDataJson)
const dates=Array.from({length:40},(_,i)=>new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10))
const base:Portfolio = {asOf:'2025-02-09',total:100n,cash:20n,holdings:[{currency:'USD',symbol:'ABC',value:80n}]}
const values=dates.map((_,i)=>i===25?80:100)
const prices={'USD:ABC':{dates,values}}
const press=(name:RegExp)=>fireEvent.click(screen.getByRole('button',{name}))
afterEach(()=>{cleanup();load.mockReset()})

it('展开请求固定公共包，换窗和切换峰谷分解复用行情',async()=>{
  load.mockResolvedValue({prices})
  render(<RiskContribution portfolio={base}/>)
  expect(load).not.toHaveBeenCalled()
  press(/风险贡献度/)
  expect(await screen.findByText('年化波动贡献合计')).toBeTruthy()
  expect(screen.getByText('−16.00%')).toBeTruthy()
  press(/90 天/)
  press(/回撤贡献/)
  expect(screen.getByText('回撤贡献合计')).toBeTruthy()
  expect(screen.getByText(dates[25])).toBeTruthy()
  expect(screen.getAllByText('−16.00 个百分点')).toHaveLength(2)
  expect(load).toHaveBeenCalledTimes(1)
  expect(load.mock.calls[0][0]).toBe('portfolio-correlation.json')
  press(/折算人民币/)
  expect(screen.getByText(/区间汇率缺失/)).toBeTruthy()
  expect(screen.queryByText('−16.00%')).toBeNull()
})
it('读取失败重试，缺样本不给零波动，缺行情列明原因',async()=>{
  load.mockRejectedValueOnce(Error()).mockResolvedValueOnce({prices:{'USD:ABC':{dates:dates.slice(0,28),values:values.slice(0,28)}}})
  render(<RiskContribution portfolio={base}/>)
  press(/风险贡献度/)
  await screen.findByRole('alert')
  press(/重新读取/)
  expect(await screen.findByText(/至少需要 30 段/)).toBeTruthy()
  expect(screen.getByText(/日线不足/)).toBeTruthy()
  expect(screen.getAllByText('—')).toHaveLength(2)
  expect(load.mock.calls[1][1]?.fresh).toBe(true)
})
it('纯外币现金按实际观测日期折算，无端点填充，固定汇率不伪造持仓',async()=>{
  const cash={...base,holdings:[],cash:100n,cashByCurrency:{USD:80n,CNY:20n},asOf:'2025-02-20'}
  load.mockResolvedValue({prices:{},fx:{USD:{dates,values}}})
  render(<RiskContribution portfolio={cash}/>)
  press(/风险贡献度/)
  expect(await screen.findByText('现金 · USD',{selector:'.pr-rc-row b'})).toBeTruthy()
  expect(screen.getByText('−16.00%')).toBeTruthy()
  expect(screen.getByText(/行情距估值日超过/)).toBeTruthy()
  press(/固定汇率/)
  expect(screen.getByText(/现金在固定汇率下/)).toBeTruthy()
})
it('连续固定比例下跌时零波动不丢掉回撤',async()=>{
  load.mockResolvedValue({prices:{'USD:ABC':{dates,values:dates.map((_,i)=>100*0.99**i)}}})
  render(<RiskContribution portfolio={base}/>)
  press(/风险贡献度/)
  expect(await screen.findByText(/波动接近零/)).toBeTruthy()
  press(/回撤贡献/)
  expect(screen.getByText('回撤贡献合计')).toBeTruthy()
})
it('同日汇率抵消证券下跌，人民币 ETF 保留本身价格',()=>{
  const p:Portfolio={...base,holdings:[{...base.holdings[0],value:40n},{currency:'CNY',symbol:'510300',value:40n}]}
  const data={prices:{...prices,'CNY:510300':{dates,values}},fx:{USD:{dates,values:values.map(x=>700/x)}}}
  const fixed=contributionModel(p,data,90,false)
  const cny=contributionModel(p,data,90,true)
  expect(cny.history?.drawdown).toBeCloseTo(-0.08,10)
  expect(cny.vol.annual).toBeCloseTo(fixed.vol.annual!/2,10)
  expect(cny.vol.rows.find(r=>r.key==='USD:ABC')?.share).toBeCloseTo(0,10)
})
it('收益样本足够但中间长期缺价时保留波动，拒算回撤',()=>{
  const gap=dates.map((d,i)=>i<20?d:new Date(Date.parse(d)+30*86400000).toISOString().slice(0,10))
  const result=contributionModel({...base,asOf:gap[39]},{prices:{'USD:ABC':{dates:gap,values}}},90,false)
  expect(result.vol.n).toBe(38)
  expect(result.vol.skipped).toBe(1)
  expect(result.history).toBeNull()
})
