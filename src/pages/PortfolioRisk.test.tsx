// @vitest-environment jsdom
import { MemoryRouter } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { STORAGE_KEY, serializeBackup } from '../features/return-attribution/storage'
import { emptyLedger, type Ledger } from '../features/return-attribution/types'
import { resetPlanRepositoryForTests } from '../features/investment-plan/repository'
import { loadDataJson } from '../utils/dataJson'
import PortfolioRisk from './PortfolioRisk'

vi.mock('../utils/dataJson',()=>({loadDataJson:vi.fn()}))
const load = vi.mocked(loadDataJson)
const date='2025-01-10'
const funds = {holdings:{
  QQQ:{asOf:date,all:[['NVDA',0.2],['GOOG',0.3],['GOOGL',0.5]]},
  SPY:{asOf:date,top:[{ticker:'NVDA',weight:0.1},{ticker:'AAPL',weight:0.2}]},
  SMH:{asOf:date,top:[{ticker:'NVDA',weight:0.4}]},
}}
const index={asOf:date,items:[
  {m:'us',c:'NVDA',n:'英伟达',s:'信息技术'},
  {m:'us',c:'AAPL',n:'苹果',s:'信息技术'},
  {m:'us',c:'GOOGL',n:'谷歌',s:'通信服务'},
]}
function ledger():Ledger{
  const base={date,fee:'0.00',tax:'0.00'}
  const holdings=[['QQQ','50.00'],['SPY','20.00'],['NVDA','10.00']]
  return {
    ...emptyLedger(date),rates:{USD:'7'},
    entries:[...holdings.map(([symbol,amount])=>({...base,id:symbol,kind:'opening' as const,currency:'USD' as const,rate:'7',shares:'1',symbol,amount})),
      {...base,id:'cash',kind:'deposit',currency:'CNY',rate:'1',amount:'140.00'}],
    marks: holdings.map(([symbol,amount])=>({currency:'USD',shares:'1',symbol,amount})),
  }
}
const mount=(suffix='')=>render(<MemoryRouter initialEntries={['/invest/portfolio-risk'+suffix]}><PortfolioRisk/></MemoryRouter>)
const button=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
beforeEach(()=>{
  load.mockImplementation(async(file)=>file==='tech-etf-compare.json'?funds:index)
})
afterEach(()=>{cleanup();localStorage.clear();load.mockReset();resetPlanRepositoryForTests()})

it('无账本时不请求，不混入示例或研究持仓，体验后不写入',async()=>{
  mount()
  expect(screen.getByText('这里帮你查股票和基金有没有重复买到同一家公司。')).toBeTruthy()
  expect(screen.getByText(/先去收益账本记下已有的股票和基金/)).toBeTruthy()
  expect(screen.queryByText(/包括现金在内的总资产/)).toBeNull()
  expect(load).not.toHaveBeenCalled()
  button('查看示例')
  expect(await screen.findByText('合并后的集中度')).toBeTruthy()
  expect(screen.getByText(/包括现金在内的总资产/)).toBeTruthy()
  expect(screen.getByText(/虚拟权重/)).toBeTruthy()
  button('本机计划')
  expect(screen.getByText('本机还没有投资计划。')).toBeTruthy()
  expect(screen.queryByText('合并后的集中度')).toBeNull()
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
})

it('只用汇率折算一次，合并同类股、直接与基金，逐项核对行业、重合和模拟跌幅',async()=>{
  const original=serializeBackup(ledger())
  localStorage.setItem(STORAGE_KEY,original)
  const {container}=mount()
  await screen.findByText('合并后的集中度')
  expect(load.mock.calls.map(c=>c[0]).sort()).toEqual(['company-index.json','tech-etf-compare.json'])
  expect(container.querySelector('.pr-weight')?.textContent).toMatch(/66.00%.*14.00%.*20.00%/)
  const rects=Array.from(container.querySelectorAll('.pr-weight rect'))
  expect(rects.reduce((s,r)=>s+Number(r.getAttribute('width')),0)).toBeCloseTo(1)
  expect(container.querySelector('.pr-kpis')?.textContent).toMatch(/40.00%.*66.00%.*22.00%/)
  expect(container.querySelectorAll('.pr-detail')).toHaveLength(3)
  fireEvent.click(screen.getByRole('checkbox'))
  const only=container.querySelector('.pr-detail')!
  expect(only.textContent).toMatch(/英伟达.*3 个来源.*直接 10.00%.*基金 12.00%.*22.00%.*4.40%/)
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'30'}})
  expect(only.textContent).toContain('6.60%')
  button('行业集中')
  expect(container.querySelectorAll('.pr-detail')[1].textContent).toMatch(/信息技术.*26.00%.*7.80%/)
  button('两项重合')
  expect(screen.getByText('已知重合占总资产 2.00%')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('持仓二'),{target:{value:'USD:NVDA'}})
  expect(screen.getByText('已知重合占总资产 10.00%')).toBeTruthy()
  button('穿透明细')
  expect(screen.getByText('SPY · USD').closest('.pr-coverage')?.textContent).toContain('未穿透 14.00%')
  expect(localStorage.getItem(STORAGE_KEY)).toBe(original)
})

it('损坏、缺估值与纯现金独立处理，跨标签页刷新后不保留旧分析',async()=>{
  localStorage.setItem(STORAGE_KEY,serializeBackup(ledger()))
  mount()
  await screen.findByText('合并后的集中度')
  const change=(raw:string)=>act(()=>{localStorage.setItem(STORAGE_KEY,raw);window.dispatchEvent(new Event('storage'))})
  change('bad')
  expect(screen.getByText(/校验未通过/)).toBeTruthy()
  expect(screen.queryByText('合并后的集中度')).toBeNull()
  change(serializeBackup({...ledger(),marks:[]}))
  expect(screen.getByText(/还缺少期末估值/)).toBeTruthy()
  change(serializeBackup({...emptyLedger(date),entries:ledger().entries.slice(-1)}))
  expect(screen.getByText(/现金占总资产 100%/)).toBeTruthy()
})

it('资料失败时可重试，晚于估值日的基金清单不回填',async()=>{
  localStorage.setItem(STORAGE_KEY,serializeBackup(ledger()))
  load.mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error())
  mount()
  await screen.findByRole('alert')
  load.mockResolvedValueOnce({holdings:{...funds.holdings,QQQ:{...funds.holdings.QQQ,asOf:'2025-01-11'}}})
  button('重新加载')
  await waitFor(()=>expect(screen.getByText(/有基金清单晚于估值日/)).toBeTruthy())
  button('穿透明细')
  expect(screen.getByText(/晚于估值日，未采用/)).toBeTruthy()
  expect(load.mock.calls[2][1]?.fresh).toBe(true)
})

it('单源失败时仅展示能识别的部分，不能把未知基金当直接持股',async()=>{
  localStorage.setItem(STORAGE_KEY,serializeBackup(ledger()))
  load.mockRejectedValueOnce(Error())
  const {container}=mount()
  expect((await screen.findByRole('alert')).textContent).toContain('ETF 成分')
  expect(container.querySelector('.pr-weight')?.textContent).toMatch(/10.00%.*70.00%.*20.00%/)
  button('两项重合')
  expect(screen.getByText(/至少需要两项/)).toBeTruthy()
})

it('持有的基金清单数据异常时单独提示，不混在普通未穿透里',async()=>{
  localStorage.setItem(STORAGE_KEY,serializeBackup(ledger()))
  load.mockImplementation(async file=>file==='tech-etf-compare.json'
    ? {holdings:{...funds.holdings,SPY:{asOf:date,all:[['NVDA',0.5],['AAPL',0.55]]}}} : index)
  const {container}=mount()
  const alert=await screen.findByText(/该基金持仓数据异常，未穿透/)
  expect(alert.closest('[role=alert]')?.textContent).toMatch(/SPY.*20.00%.*权重合计 105.00%，超过 100%/)
  // SPY 占 20%，QQQ 与 NVDA 已完全识别，普通未穿透为零，不再出现第二条提示
  expect(container.querySelector('.pr-gaps')).toBeNull()
  button('穿透明细')
  expect(screen.getByText('SPY · USD').closest('.pr-coverage')?.textContent).toMatch(/持仓数据异常，未穿透 · 权重合计 105.00%/)
  fireEvent.click(screen.getByRole('button',{name:/^组合体检/}))
  expect(screen.getByText(/该基金持仓数据异常，未穿透/)).toBeTruthy()
})

it('跨市场示例可分开复查，境内基金只纳入明确披露权重并提供来源',async()=>{
  const {container}=mount('?source=cross')
  await screen.findByText('按市场分开')
  expect(container.querySelector('.pr-kpis')?.textContent).toContain('601318 / 02318')
  expect(container.querySelector('.pr-detail')?.textContent).toContain('配对依据')
  const allocation=container.querySelector('.pr-weight')?.textContent
  button('按市场分开')
  expect(container.querySelector('.pr-kpis')?.textContent).not.toContain('601318 / 02318')
  expect(container.querySelector('.pr-weight')?.textContent).toBe(allocation)
  button('穿透明细')
  expect(screen.getAllByText('核对基金持仓 ↗').some(x=>x.closest('a')?.href.includes('510300'))).toBe(true)
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
})

it('回放按需取固定区间，换窗不沿用旧结果，缺行情时不报零收益',async()=>{
  mount('?source=example')
  await screen.findByText('合并后的集中度')
  const dates=['2020-02-21','2020-02-28','2020-03-06','2020-03-13','2020-03-20']
  load.mockResolvedValueOnce({id:'covid',start:dates[0],end:dates.at(-1),prices:{'USD:QQQ':{dates,values:[100,95,90,75,80],weekly:true}}})
  fireEvent.click(screen.getByRole('button',{name:/历史压力回放/}))
  expect(await screen.findByText('−8.75%')).toBeTruthy()
  expect(screen.getAllByText('−7.00%').length).toBeGreaterThan(0)
  expect(screen.getByText(/可能遗漏周内低点/)).toBeTruthy()
  const slider=screen.getByRole('slider')
  fireEvent.change(slider,{target:{value:'1'}})
  expect(slider.getAttribute('aria-valuetext')).toContain('2020-02-28')
  expect(load.mock.calls.at(-1)?.[0]).toBe('portfolio-replay-covid.json')
  load.mockRejectedValueOnce(new Error('network'))
  fireEvent.change(screen.getByLabelText(/历史区间/),{target:{value:'rates'}})
  expect(await screen.findByText('重新读取')).toBeTruthy()
  expect(screen.queryByText('−8.75%')).toBeNull()
  load.mockResolvedValueOnce({id:'rates',start:'2022-01-07',end:'2022-10-14',prices:{'USD:OTHER':{dates,values:[1,2,3,4,5]}}})
  button('重新读取')
  expect(await screen.findByText(/暂不计算涨跌/)).toBeTruthy()
})

it('全持仓按基金替换，明确缺行和权重为零，回切时还原摘要',async()=>{
  mount('?source=cross')
  await screen.findByText('合并后的集中度')
  const initial=document.querySelector('.pr-weight')?.textContent
  const members=Array.from({length:12},(_,i)=>({currency:'CNY',symbol:String(600100+i),weight:i?0.08:0,name:'样本'+i}))
  load.mockResolvedValueOnce({usd:{},domestic:{funds:[{
    symbol:'510300',name:'样本基金',asOf:'2026-06-30',members,source:'eastmoney',
    reportedCount:13,unparsedCount:1,tailRoundedCount:1,
  }]}})
  button('全持仓穿透')
  await screen.findByText(/本次读入 1 份明细/)
  expect(document.querySelector('.pr-weight')?.textContent).not.toBe(initial)
  button('穿透明细')
  expect(screen.getByText(/原表 13 项/).textContent).toContain('未识别 1 项')
  expect(screen.getByText(/样本基金/).textContent).toContain('部分清单')
  button('最新摘要')
  expect(document.querySelector('.pr-weight')?.textContent).toBe(initial)
  expect(load.mock.calls.filter(c=>c[0]==='portfolio-full.json')).toHaveLength(1)
})

it('外币现金可单独回放，缺少汇率不能借用固定结果',async()=>{
  const cash={...emptyLedger('2025-01-11'),entries:[{...ledger().entries.at(-1)!,currency:'USD' as const,rate:'7'}],rates:{USD:'7'}}
  localStorage.setItem(STORAGE_KEY,serializeBackup(cash))
  mount()
  const dates=['2020-02-21','2020-03-05','2020-03-20']
  load.mockResolvedValueOnce({id:'covid',start:dates[0],end:dates[2],prices:{},fx:{USD:{dates,values:[7,6.9,7.7]}}})
  fireEvent.click(screen.getByRole('button',{name:/历史压力回放/}))
  expect(await screen.findByText(/汇率影响 \+10.00 个百分点/)).toBeTruthy()
  load.mockResolvedValueOnce({id:'rates',start:'2022-01-07',end:'2022-10-14',prices:{}})
  fireEvent.change(screen.getByLabelText(/历史区间/),{target:{value:'rates'}})
  expect(await screen.findByText(/区间汇率暂不可用/)).toBeTruthy()
})

it('从集中度指标和未穿透提示定位风险来源，分类与公司可相互核对',async()=>{
  const original=serializeBackup(ledger())
  localStorage.setItem(STORAGE_KEY,original)
  const {container}=mount()
  await screen.findByText('合并后的集中度')
  const inspect=(name:RegExp)=>fireEvent.click(screen.getByRole('button',{name}))
  inspect(/最大公司占比/)
  expect(container.querySelector('.pr-detail[open]')?.textContent).toContain('谷歌')
  inspect(/多处持有的公司/)
  expect(container.querySelectorAll('.pr-detail')).toHaveLength(1)
  expect(container.querySelector('.pr-detail')?.textContent).toContain('英伟达')
  button('清除筛选')
  expect(container.querySelectorAll('.pr-detail')).toHaveLength(3)
  inspect(/前五大公司合计/)
  expect(screen.getByRole('button',{name:'前五大'}).getAttribute('aria-pressed')).toBe('true')
  inspect(/最大行业占比/)
  expect(container.querySelector('.pr-detail[open]')?.textContent).toContain('通信服务')
  inspect(/谷歌.*↗/)
  expect(container.querySelector('.pr-detail[open]')?.textContent).toContain('谷歌')
  inspect(/核对来源/)
  expect(container.querySelectorAll('.pr-coverage')).toHaveLength(1)
  expect(container.querySelector('.pr-coverage')?.textContent).toContain('SPY')
  inspect(/只看未完全穿透/)
  expect(container.querySelectorAll('.pr-coverage')).toHaveLength(3)
  expect(localStorage.getItem(STORAGE_KEY)).toBe(original)
})

it('切换工具时保留压力测算和回放选择，延迟加载并复用已读取的行情',async()=>{
  mount('?source=example')
  await screen.findByText('合并后的集中度')
  fireEvent.change(screen.getByLabelText(/假设单个公司/),{target:{value:'50'}})
  expect(load).toHaveBeenCalledTimes(2)
  const tool=(name:RegExp)=>fireEvent.click(screen.getByRole('button',{name}))
  tool(/历史压力回放/)
  fireEvent.change(screen.getByLabelText(/历史区间/),{target:{value:'rates'}})
  await screen.findByText('重新读取')
  tool(/持仓穿透/)
  expect((screen.getByLabelText(/假设单个公司/) as HTMLSelectElement).value).toBe('50')
  tool(/历史压力回放/)
  expect((screen.getByLabelText(/历史区间/) as HTMLSelectElement).value).toBe('rates')
  expect(load.mock.calls.filter(([name])=>name==='portfolio-replay-rates.json')).toHaveLength(1)
})

it('体检自设上限按来源隔离，模拟输入在工具间保留且不写交易账本',async()=>{
  const raw=serializeBackup(ledger())
  localStorage.setItem(STORAGE_KEY,raw)
  const {container}=mount('?view=check')
  const set=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}})
  await screen.findByText('保存本机上限')
  set('单家公司上限（%）','30')
  button('保存本机上限')
  expect(container.querySelector('.pw-check .pw-state')?.textContent).toBe('1 项超限')
  button('模拟调整占比')
  set('USD:QQQ 目标占比','80')
  expect(screen.getByRole('alert').textContent).toMatch(/超过总资产/)
  set('USD:QQQ 目标占比','25')
  expect(container.querySelector('.pw-compare')?.textContent).toContain('45.00%')
  button('查看体检规则')
  expect((screen.getByLabelText('单家公司上限（%）') as HTMLInputElement).value).toBe('30')
  button('模拟调整占比')
  expect((screen.getByLabelText('USD:QQQ 目标占比') as HTMLInputElement).value).toBe('25')
  button('重置模拟')
  expect((screen.getByLabelText('USD:QQQ 目标占比') as HTMLInputElement).value).toBe('')
  button('查看体检规则')
  button('查看示例')
  await screen.findByText('应用示例上限')
  set('单家公司上限（%）','10')
  button('应用示例上限')
  button('收益账本')
  await screen.findByText('保存本机上限')
  expect((screen.getByLabelText('单家公司上限（%）') as HTMLInputElement).value).toBe('30')
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw)
})
