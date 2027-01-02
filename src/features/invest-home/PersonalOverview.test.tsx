import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { example } from '../decision-quality/example'
import { KEY, saveBook } from '../decision-quality/storage'
import { emptyLedger } from '../return-attribution/types'
import { STORAGE_KEY, serializeBackup } from '../return-attribution/storage'
import type { ReadResult } from '../research-review/myReview'
import { AccountSummary, PersonalOverview } from './PersonalOverview'

const mocks = vi.hoisted(()=>({ calendar:vi.fn(), load:vi.fn(), failure:'' }))
vi.mock('./useUpcoming',()=>({useUpcoming:mocks.calendar}))
vi.mock('../return-attribution/benchmarkData',async orig=>({
  ...await orig<typeof import('../return-attribution/benchmarkData')>(),loadBenchmark:mocks.load,
}))
vi.mock('../decision-quality/useReports',async orig=>{
  const {verifyRows} = await orig<typeof import('../decision-quality/useReports')>()
  return {useReports:(rows:Parameters<typeof verifyRows>[0],today:string)=>({
    reports:verifyRows(rows,{},today,true), loading:false, problem:mocks.failure, retry:vi.fn(),
  })}
})

function mount(candidates:ReadResult={status:'empty'}) {
  return render(<MemoryRouter><PersonalOverview candidates={candidates}/></MemoryRouter>)
}
const link = (name:string|RegExp) => screen.getByRole('link',{name}).getAttribute('href')
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date']})
  vi.setSystemTime(new Date(2026,11,18,12))
  mocks.calendar.mockReturnValue({count:2,loading:false})
  mocks.failure=''
})
afterEach(()=>{cleanup();localStorage.clear();vi.clearAllMocks();vi.useRealTimers()})

it('无个人记录只给建账和记录入口，不请求基准，不填示例',()=>{
  mount()
  expect(link('录入期初持仓')).toBe('/invest/returns')
  expect(screen.queryByText('今日关注')).toBeNull()
  expect(mocks.load).not.toHaveBeenCalled()
  expect(localStorage.length).toBe(0)
})

it('复用明细的评估与目标口径，逐项跳转，隐藏证券和原始理由',()=>{
  const {items,book}=example()
  saveBook(book,null)
  const {container}=mount({status:'ok',items})
  expect(link('到期复查 1 条')).toBe('/invest/decision-quality?filter=due')
  expect(link('未达目标 1 项')).toBe('/invest/decision-quality?check=miss')
  expect(link('偏离计划 1 条')).toBe('/invest/decision-quality?filter=deviated')
  expect(link('达标 1 项')).toBe('/invest/decision-quality?check=met')
  expect(link('财报验证')).toBe('/invest/decision-quality?check=all')
  expect(link(/候选池 7 日内财报 2 家/)).toBe('/candidates?earnings=7')
  expect(container.textContent).toContain('反复出现的错误 1 类')
  expect(container.textContent).not.toMatch(/DEMO|老店翻新|回款/)
})

it('归档项的到期判断不计入今日关注的到期复查和财报家数',()=>{
  const {items,book}=example()
  saveBook(book,null)
  mount({status:'ok',items:items.map(item=>item.code==='DEMO4'?{...item,archivedAt:'2026-12-10T00:00:00.000Z',archiveReason:'dropped'}:item)})
  expect(screen.getByText(/到期复查/).textContent).toContain('0')
  expect(mocks.calendar.mock.calls.at(-1)?.[0].map((i:{code:string})=>i.code)).not.toContain('DEMO4')
})

it('来源缺失或本机数据损坏不显示零待办或假结论',()=>{
  const {items,book}=example()
  saveBook(book,null)
  mocks.failure='财务历史'
  mocks.calendar.mockReturnValue({count:null,loading:false})
  mount({status:'ok',items})
  expect(screen.getByText(/财务历史暂不可用/)).toBeTruthy()
  expect(link(/财报 待核实/)).toBe('/candidates?earnings=7')
  expect(screen.queryByText(/未达标/)).toBeNull()
  cleanup()
  localStorage.setItem(KEY,'bad')
  localStorage.setItem(STORAGE_KEY,'bad')
  mount()
  expect(screen.getByText('本机记录待检查')).toBeTruthy()
  expect(screen.getByText('检查账本')).toBeTruthy()
  expect(screen.queryByText(/到期复查/)).toBeNull()
  expect(localStorage.getItem(KEY)).toBe('bad')
})

it('持仓占总资产，期末与基准同窗，不泄露金额，过期提示可直达明细',async()=>{
  const d={currency:'CNY',rate:'1',fee:'0.00',tax:'0.00',date:'2025-12-01'} as const
  localStorage.setItem(STORAGE_KEY,serializeBackup({...emptyLedger('2026-12-01'),
    entries:[{...d,kind:'deposit',amount:'9000.00',id:'a'},
      {...d,kind:'buy',symbol:'PRIVATE',shares:'1',amount:'7000.00',id:'b'}],
    marks:[{currency:'CNY',symbol:'PRIVATE',amount:'8000.00',shares:'1'}]}))
  mocks.load.mockResolvedValue({prices:[['2025-12-01',100],['2026-12-01',105]],fx:[]})
  const {container}=mount()
  expect(await screen.findByText(/沪深300（不含分红）\+5.00%/)).toBeTruthy()
  expect(container.textContent).toMatch(/前三大占比 80.0%.*现金 20.0%/)
  expect(container.textContent).toMatch(/TWR \+11.11%.*XIRR \+11.11%/)
  expect(container.textContent).not.toMatch(/PRIVATE|8000|9000|10,000/)
  expect(link('我的持仓账本')).toBe('/invest/returns#positions')
  expect(link('收益归因')).toBe('/invest/returns#performance')
  expect(link('更新估值')).toBe('/invest/returns')
  const summary = render(<AccountSummary />).container.textContent
  expect(summary).toMatch(/2026-12-01.*估值待更新.*[+]11.11%.*80.0%.*20.0%/)
  expect(summary).not.toMatch(/PRIVATE|8000|9000|10,000/)
})

it('反复出现的问题直达原始决策，有记录才提示备份，次要工具可展开',()=>{
  const {items,book}=example()
  saveBook(book,null)
  mount({status:'ok',items})
  expect(link('忽略反面证据 · 2 条决策')).toBe('/invest/decision-quality?mistake=evidence')
  expect(link('备份本机记录')).toBe('/about#local-backup')
  expect(screen.getByText('组合风险、计划、测算与策略').closest('details')?.open).toBe(false)
})
