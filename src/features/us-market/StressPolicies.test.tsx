import React from 'react'
import {afterEach,expect,it} from 'vitest'
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {StressForward, type ForwardBook} from './StressPolicies'

afterEach(cleanup)
const empty:ForwardBook={rule:'v3-20261218',since:'2026-12-18',rows:[],events:[],paths:null}

it('从空账本开始，历史回测不算作真实前推',()=>{
  render(<StressForward book={empty} asOf="2026-12-16"/>)
  fireEvent.click(screen.getByText(/等待首个收盘记录/))
  expect(screen.getByText(/还没有前推样本/)).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
})
it('展示累计收益与已执行仓位，断档和未成熟的事件回报不当零',()=>{
  const r={total:.03,maxDD:-.01,weight:.75,trades:1}
  const book:ForwardBook={...empty,rows:[{date:'2027-02-02',streak:0,peak:null,gap:true,tally:null,extra:'--00000',
    seenAt:'2027-02-02T22:30:00.000Z',extraDate:'2027-01-29',trendOk:null}],
    events:[{date:'2027-01-06',entry:'2027-01-07',r21:null,r63:null}],paths:{main:r,base:r,hold:{...r,weight:1},dynamic:r,half:r,both:r,trend:r}}
  render(<StressForward book={book} asOf="2027-02-03"/>)
  fireEvent.click(screen.getByText(/V3 独立前推/))
  expect(screen.getByText(/暂停产生新目标/)).toBeTruthy()
  expect(screen.getByText(/收盘断档 1 处/)).toBeTruthy()
  expect(screen.getByText(/日期不一致/)).toBeTruthy()
  expect(screen.getByRole('table',{name:'V3 前推累计表现'}).textContent).toContain('3.00%-1.00%75.00%')
  expect(screen.getByRole('table',{name:'触发后 ACWI 价格回报'}).textContent).toContain('——')
})
