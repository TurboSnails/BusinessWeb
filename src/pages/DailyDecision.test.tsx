// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadBoards } from '../features/invest-desk/model'
import { emptyLedger } from '../features/return-attribution/types'
import { serializeBackup, STORAGE_KEY } from '../features/return-attribution/storage'
import { saveLimits } from '../features/portfolio-risk/healthModel'
import { dailyVerdict, portfolioTasks } from '../features/invest-home/DailyTasks'
import { HomeToday } from '../features/invest-home/HomeToday'
import { CANDIDATES_KEY } from '../features/candidates/store'
import { example } from '../features/decision-quality/example'
import { saveBook } from '../features/decision-quality/storage'
import { DailyBoard } from '../features/invest-home/DailyBoard'
import DailyDecision from './DailyDecision'

vi.mock('../features/invest-desk/model',async original=>({
  ...await original<typeof import('../features/invest-desk/model')>(),loadBoards:vi.fn().mockResolvedValue([]),
}))
vi.mock('../features/invest-desk/posture',()=>({useDeskPosture:()=>({data:null})}))
vi.mock('../features/combined-strategy/load',()=>({loadCombinedStrategyDataset:async()=>null}))
// 示例里的复查日是写死的，日子一久会多出到期的；把今天定住，免得哪天突然不过
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date'],now:new Date('2026-12-26T02:00:00Z')})
  // 这些用例只需要本机记录。明确模拟远端数据缺失，避免相对地址在 Node 下触发两轮断线重试。
  vi.stubGlobal('fetch',async()=>new Response(null,{status:404}))
})
afterEach(()=>{cleanup();localStorage.clear();vi.useRealTimers();vi.unstubAllGlobals()})

it('图上说清收盘只是一天，月底条件看剩余几天的平均', () => {
  const line = { close: 7349.2, threshold: 7767.5, remaining: 7 }
  render(<MemoryRouter><DailyBoard checking={false} nextReview={null} candidates={[]}
    links={{ check: '/', simulate: '/', plan: '/', ledger: false }}
    tasks={[{ tone: 'info', kind: 'month-end', title: '月底可能换档', note: '', to: '/' }]}
    rules={{ loading: false, signals: [], cap: 100,
      plan: { tier: '偏进攻', share: 85, target: 85, date: '2026-11-30', unchanged: true, previous: 85, guidance: null, review: null },
      monthEnd: { status: 'change', from: 'lean-offense', to: 'neutral', direction: 'down', asOf: '2026-12-21', condition: '', remaining: line.remaining, line },
    }}/></MemoryRouter>)
  const chart = screen.getByRole('figure')
  expect(chart.querySelector('figcaption')?.textContent).toBe('接下来 7 个交易日，标普 500 平均收盘低于 7,768 点就算走弱，股票要少放一档。月底再定。')
  expect(within(chart).getByText('7 日平均值的门槛 7,768 点')).toBeTruthy()
  expect(within(chart).getByText('上次收盘 7,349 点，仅供对照')).toBeTruthy()
})

it('市场与正式档位不可用时保留本机事项，刷新后重新读取',async()=>{
  render(<MemoryRouter><DailyDecision/></MemoryRouter>)
  expect(screen.getByText('还没开始买。').querySelector('a')?.getAttribute('href')).toBe('/invest/my-rules#ip-owner-plan-domestic-title')
  expect(await screen.findByText(/行情暂不可用/)).toBeTruthy()
  expect(await screen.findByText(/登记簿暂时无法读取/)).toBeTruthy()
  expect(screen.getByText('模拟调仓').closest('a')?.getAttribute('href')).toBe('/invest/portfolio-risk?view=simulate')
  fireEvent.click(screen.getByText('刷新数据'))
  expect(await screen.findByText(/行情暂不可用/)).toBeTruthy()
  expect(loadBoards).toHaveBeenCalledTimes(2)
})

it('模拟组合的事项排在本机入口之前，没有本机账本也不列为待办',async()=>{
  render(<MemoryRouter><DailyDecision/></MemoryRouter>)
  const owner=await screen.findByRole('region',{name:'作者模拟组合'})
  // 版面改为先列事项再列组合：模拟组合的事项仍排在本机事项前面
  const local=await screen.findByText('添加关注公司')
  const first=await screen.findByText('模拟组合的价格还没拿到')
  expect(first.compareDocumentPosition(local) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(owner.textContent).toContain('模拟持仓，非实盘')
  expect(document.body.textContent).not.toContain('还没有收益账本')
})

it('每日体检沿用同一上限，过期估值标明仅回看，未知不报零',()=>{
  const date='2025-01-10'
  const book=emptyLedger(date)
  book.entries=[{date,kind:'opening',symbol:'600000',id:'one',currency:'CNY',shares:'1',rate:'1',amount:'100.00',fee:'0.00',tax:'0.00'}]
  book.marks=[{currency:'CNY',symbol:'600000',shares:'1',amount:'100.00'}]
  localStorage.setItem(STORAGE_KEY,serializeBackup(book))
  saveLimits('ledger',{company:40,sector:null})
  const tasks=portfolioTasks('ledger','2025-01-20',{funds:new Map(),sectorAsOf:null,security:()=>({key:'cn:600000',name:'样本公司',symbol:'600000',sector:null})})
  expect(tasks[0].title).toContain('估值待更新')
  expect(tasks[1]).toMatchObject({tone:'risk',to:'/invest/portfolio-risk?view=check'})
  expect(tasks[1].note).toContain('仅回看')
  expect(portfolioTasks('ledger',date,undefined,true)[0].tone).toBe('unknown')
})

it('复查待办与首页同一口径：评估过或已延期的判断不再计入，直达决策质量的到期筛选',async()=>{
  const {items,book}=example()
  localStorage.setItem(CANDIDATES_KEY,JSON.stringify(items))
  saveBook(book,null)
  render(<MemoryRouter><DailyDecision/></MemoryRouter>)
  // 示例里 4 家的复查日已过，其中 3 条已评估（1 条证据不足、延期 7 天），只剩 1 条真正到期
  // 唯一要先处理的事，放在深色块里
  const hero=(await screen.findByRole('heading',{name:'投资逻辑复查 · 1 条判断'})).closest('section')!
  expect(within(hero).getByRole('link',{name:'去核对'}).getAttribute('href')).toBe('/invest/decision-quality?filter=due')
  expect(screen.getByText(/1 家公司到期或逾期/)).toBeTruthy()
})

it('归档项不进每日待办，到期复查也不再提醒',async()=>{
  const {items,book}=example()
  const archived=items.map(item=>item.code==='DEMO4'?{...item,archivedAt:'2026-12-10T00:00:00.000Z',archiveReason:'sold' as const}:item)
  localStorage.setItem(CANDIDATES_KEY,JSON.stringify(archived))
  saveBook(book,null)
  render(<MemoryRouter><DailyDecision/></MemoryRouter>)
  expect(await screen.findByText(/未来 7 天财报/)).toBeTruthy()
  expect(screen.queryByText(/投资逻辑复查/)).toBeNull()
})

it('每日结论：有事报件数，资料不全不说无事，真没事才说不用盯盘并给下次检查日',()=>{
  const t=(tone:'risk'|'watch'|'unknown'|'info'|'ok')=>({title:tone,note:'',to:'/',tone})
  expect(dailyVerdict([t('risk'),t('watch'),t('info')],{checking:false,nextReview:null})).toMatchObject({tone:'risk',text:expect.stringContaining('2 件事')})
  expect(dailyVerdict([t('unknown')],{checking:true,nextReview:null}).text).toContain('正在核对')
  expect(dailyVerdict([t('unknown'),t('info')],{checking:false,nextReview:null}).text).toContain('先不按它们买卖')
  expect(dailyVerdict([t('info'),t('ok')],{checking:false,nextReview:'2027-01-05'})).toEqual({tone:'ok',text:'今天没有需要处理的事，不用盯盘。下次计划检查日 2027-01-05。'})
})

it('网站首页也给一句结论，其余事项合成一行',async()=>{
  const {items,book}=example()
  localStorage.setItem(CANDIDATES_KEY,JSON.stringify(items))
  saveBook(book,null)
  render(<MemoryRouter><HomeToday/></MemoryRouter>)
  const verdict=await screen.findByRole('status')
  expect(verdict.textContent).toMatch(/今天|正在核对|暂无|投资逻辑复查/)
  expect(screen.getByRole('link',{name:/另外留意/}).getAttribute('href')).toBe('/invest/daily')
})
