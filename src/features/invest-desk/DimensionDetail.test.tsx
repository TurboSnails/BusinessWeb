// @vitest-environment jsdom
import React from 'react'
import { readFileSync } from 'node:fs'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Readings } from './Readings'
import { DimensionDetail } from './DimensionDetail'
import { historyFor, saveReview } from './archive'
import { inputs, makeBoard } from './model'
import { tapeInputs } from './tape'
import { techRotation } from './techRotation'
import type { Datasets } from './types'

afterEach(()=>{cleanup();localStorage.clear()})

it.each(['us','qqq','cn','hk'] as const)('四市场的情绪、榜单与历史随快照保存 %s',market=>{
  const data:Datasets = {}
  for(const name of [...inputs[market], ...tapeInputs[market]]) {
    if(!name.startsWith('return-benchmark-')) data[name]=JSON.parse(readFileSync('public/data/'+name+'.json','utf8'))
  }
  const board=makeBoard(market,'2099-01-01',data)
  expect(board.activity?.length).toBeGreaterThan(0)
  expect(board.mood?.length).toBeGreaterThan(0)
  saveReview(board,'测试')
  const saved=historyFor(market).records[0]
  expect(saved.mood).toEqual(board.mood)
  expect(saved.activity).toEqual(board.activity)
  expect(saved.rotation).toEqual(board.rotation)
  render(<MemoryRouter><DimensionDetail board={saved} archived initial="activity" close={vi.fn()}/></MemoryRouter>)
  expect(screen.getByText(/复盘快照/)).toBeTruthy()
  expect(screen.getByRole('dialog').textContent).toContain(saved.activity![0].rows[0].name)
  fireEvent.click(screen.getByRole('button',{name:'哪个行业强'}))
  if(market==='qqq'){
    fireEvent.click(screen.getByRole('button',{name:/FDN/}))
    fireEvent.click(screen.getByText(/查看滚动四周/))
    expect(screen.getByRole('group',{name:/FDN 相对 QQQ · 滚动四周历史折线/})).toBeTruthy()
    fireEvent.click(screen.getByText(/返回样本对比/))
    expect(screen.getByText(/同日样本对比/)).toBeTruthy()
  }
})

it('旧快照缺少情绪读数时保留空状态，切换到趋势仍能看到当时保存的收盘历史',()=>{
  const board=makeBoard('us','2026-01-06',{})
  delete board.mood
  board.fund='SPY'
  board.daily=[['2026-01-05',100],['2026-01-06',105]]
  render(<MemoryRouter><DimensionDetail board={board} archived initial="mood" close={vi.fn()}/></MemoryRouter>)
  expect(screen.getByText(/没有可供比较/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'走势好的股票多不多'}))
  expect(screen.getByText('当前读数').parentElement?.textContent).toContain('105 美元')
})

it('滚动四周只比较同周起止的有效正值，剔除未来周和不完整的窗口',()=>{
  const dates=['02','09','16','23','30'].map(d=>'2026-01-'+d)
  const funds={QQQ:{start:0,v:[100,101,102,103,110]},FDN:{start:0,v:[50,51,52,53,60]},
    SMH:{start:1,v:[10,20,30,40]},IGV:{start:0,v:[0,10,20,30,40]}}
  const file={benchmark:'QQQ',weekly:{funds,dates}}
  expect(techRotation(file,dates[3])).toEqual([])
  const result=techRotation(file,dates[4])
  expect(result).toHaveLength(1)
  expect(result[0].points[0][1]).toBeCloseTo(10)
  expect(techRotation({...file,benchmark:'SPY'},dates[4])).toEqual([])
})

it('本周变化直达发生变化的次指标',()=>{
  const board=makeBoard('cn','2026-01-16',{})
  const metric={label:'主指标',unit:'%',note:'',source:'测试',frequency:'日' as const}
  board.readings[0].metrics=[
    {...metric,points:[['2026-01-16',11]]},
    {...metric,label:'次指标',points:[['2026-01-09',10],['2026-01-16',12]]},
  ]
  render(<MemoryRouter><Readings board={board}/></MemoryRouter>)
  fireEvent.click(screen.getByRole('button',{name:/次指标/}))
  expect(screen.getByRole('group',{name:/次指标历史折线/})).toBeTruthy()
})

it('切换指标后顶部说明跟随所选指标，切回首项恢复维度说明',()=>{
  const board=makeBoard('us','2026-01-16',{})
  const base={unit:'倍',note:'',source:'测试',frequency:'月' as const}
  const months=(start:number)=>Array.from({length:24},(_,i):[string,number]=>[`${2024+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}-01`,start+i])
  const valuation=board.readings.find(r=>r.id==='valuation')!
  valuation.state='估值中性'
  valuation.observation='实际PE 的维度说明。'
  valuation.metrics=[{...base,label:'实际PE',points:months(10)},{...base,label:'CAPE',points:months(30)}]
  render(<MemoryRouter><DimensionDetail board={board} initial="valuation" close={vi.fn()}/></MemoryRouter>)
  const intro=()=>document.querySelector('.dx-intro')!.textContent!
  expect(intro()).toContain('实际PE 的维度说明')
  fireEvent.change(screen.getByRole('combobox',{name:'切换指标'}),{target:{value:'1'}})
  expect(intro()).toContain('CAPE')
  expect(intro()).toContain('最新 53倍（2025-12-01')
  expect(intro()).toContain('24 个月度观测')
  expect(intro()).not.toContain('维度说明')
  fireEvent.change(screen.getByRole('combobox',{name:'切换指标'}),{target:{value:'0'}})
  expect(intro()).toContain('实际PE 的维度说明')
})
