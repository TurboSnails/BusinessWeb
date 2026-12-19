// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { loadBoards } from '../features/invest-desk/model'
import { emptyLedger } from '../features/return-attribution/types'
import { serializeBackup, STORAGE_KEY } from '../features/return-attribution/storage'
import { saveLimits } from '../features/portfolio-risk/healthModel'
import { portfolioTasks } from '../features/invest-home/DailyTasks'
import DailyDecision from './DailyDecision'

vi.mock('../features/invest-desk/model',async original=>({
  ...await original<typeof import('../features/invest-desk/model')>(),loadBoards:vi.fn().mockResolvedValue([]),
}))
vi.mock('../features/invest-desk/posture',()=>({useDeskPosture:()=>({data:null})}))
vi.mock('../features/combined-strategy/load',()=>({loadCombinedStrategyDataset:async()=>null}))
afterEach(()=>{cleanup();localStorage.clear()})

it('市场与正式档位不可用时保留本机事项，刷新后重新读取',async()=>{
  render(<MemoryRouter><DailyDecision/></MemoryRouter>)
  expect(await screen.findByText(/行情暂不可用/)).toBeTruthy()
  expect(screen.getByText(/暂不显示目标比例/)).toBeTruthy()
  expect(screen.getByText('模拟调仓').closest('a')?.getAttribute('href')).toBe('/invest/portfolio-risk?view=simulate')
  fireEvent.click(screen.getByText('刷新数据'))
  expect(await screen.findByText(/行情暂不可用/)).toBeTruthy()
  expect(loadBoards).toHaveBeenCalledTimes(2)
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
