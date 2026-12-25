import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { CANDIDATES_KEY } from '../features/candidates/store'
import { KEY, loadBook } from '../features/decision-quality/storage'
import { example } from '../features/decision-quality/example'
import { STORAGE_KEY, serializeBackup } from '../features/return-attribution/storage'
import DecisionQuality from './DecisionQuality'

const raw = JSON.stringify([{ market:'us',code:'ABC',addedAt:'2022-01-01T00:00:00.000Z',note:'私人备注',
  decisions:[{at:'2022-02-01T00:00:00.000Z',action:'buy',why:'回款会增加',wrong:'坏账率翻倍',nextCheck:'2022-03-01'}] }])
const page = () => render(<MemoryRouter><DecisionQuality/></MemoryRouter>)
const click = (name:string) => fireEvent.click(screen.getByRole('button',{name}))
function assess() {
  const form = within(screen.getByRole('dialog'))
  fireEvent.click(form.getByLabelText('得到支持'))
  fireEvent.click(form.getByLabelText('按计划执行'))
  fireEvent.change(form.getByLabelText(/^依据/),{target:{value:'回款增长两成，坏账率稳定。'}})
  click('保存评估')
}

beforeEach(()=>{localStorage.clear();localStorage.setItem(CANDIDATES_KEY,raw)})
afterEach(()=>{cleanup();localStorage.clear()})

it('从原决策开始，证据不足时另约复查，追加后保留两次记录且只计一次',()=>{
  page()
  click('到期 1')
  click('开始评估')
  const form=within(screen.getByRole('dialog'))
  expect(form.getByText(/坏账率翻倍/)).toBeTruthy()
  fireEvent.click(form.getByLabelText('证据不足'))
  fireEvent.click(form.getByLabelText('暂无可核对的执行'))
  fireEvent.change(form.getByLabelText(/^依据/),{target:{value:'年报还没发布'}})
  fireEvent.change(form.getByLabelText(/^复查日期/),{target:{value:'2099-01-01'}})
  click('保存评估')
  expect(screen.getByText('到期 0')).toBeTruthy()
  click('证据不足 1')
  expect(screen.getByText(/待复查 · 2099-01-01/)).toBeTruthy()
  click('追加评估')
  assess()
  click('得到支持 1')
  expect(screen.getByText('年报还没发布')).toBeTruthy()
  expect(loadBook().book.reviews).toHaveLength(2)
  expect(localStorage.getItem(KEY)).not.toContain('私人备注')
  expect(localStorage.getItem(CANDIDATES_KEY)).toBe(raw)
  cleanup()
  localStorage.removeItem(CANDIDATES_KEY)
  page()
  expect(screen.getByText(/仅存评估快照/)).toBeTruthy()
  expect(screen.getByText('回款增长两成，坏账率稳定。')).toBeTruthy()
  click('删除该决策的评估')
  click('确认删除')
  expect(loadBook().book.reviews).toEqual([])
  expect(localStorage.getItem(CANDIDATES_KEY)).toBeNull()
})

it('示例可按动作和错误反查，也能试填，退出后恢复本机内容',()=>{
  page()
  click('查看示例')
  click('忽略反面证据 · 2 条 · 反复出现')
  expect(screen.getAllByRole('article')).toHaveLength(2)
  fireEvent.change(screen.getByLabelText('按决策动作查看'),{target:{value:'adjust'}})
  expect(screen.getAllByRole('article')).toHaveLength(1)
  click('追加评估')
  assess()
  click('退出示例')
  expect(screen.getByText(/ABC · 买入/)).toBeTruthy()
  expect(localStorage.getItem(KEY)).toBeNull()
  expect(localStorage.getItem(CANDIDATES_KEY)).toBe(raw)
})

it('其他页面已写入时保留表单，拒绝覆盖',()=>{
  page()
  click('开始评估')
  const external = JSON.stringify(example().book)
  localStorage.setItem(KEY,external)
  assess()
  expect(screen.getByRole('alert').textContent).toContain('冲突')
  expect(screen.getByDisplayValue('回款增长两成，坏账率稳定。')).toBeTruthy()
  expect(localStorage.getItem(KEY)).toBe(external)
})

it('备份合并需确认，同一备份再次导入不会重复',async()=>{
  page()
  function upload() {
    const file={size:1024,text:async()=>JSON.stringify(example().book)}
    fireEvent.change(screen.getByLabelText('选择评估备份'),{target:{files:[file]}})
  }
  upload()
  const confirm=await screen.findByText('确认追加 3 次评估、2 项财报目标')
  expect(localStorage.getItem(KEY)).toBeNull()
  fireEvent.click(confirm)
  expect(loadBook().book.reviews).toHaveLength(3)
  upload()
  expect(await screen.findByText('没有新的评估可导入。')).toBeTruthy()
  expect(localStorage.getItem(CANDIDATES_KEY)).toBe(raw)
})

it('账本损坏时不会展示误导性的空统计或覆盖旧值',()=>{
  localStorage.setItem(KEY,'{')
  page()
  expect(screen.getByRole('alert').textContent).toContain('停止写入')
  expect(screen.queryByText('开始评估')).toBeNull()
  expect(localStorage.getItem(KEY)).toBe('{')
})

it('按投资逻辑和代码缩小统计范围，清除后恢复全部',()=>{
  page()
  click('查看示例')
  fireEvent.change(screen.getByLabelText('按投资逻辑查看'),{target:{value:'growth'}})
  expect(screen.getAllByRole('article')).toHaveLength(2)
  fireEvent.change(screen.getByLabelText('查找证券代码'),{target:{value:'demo3'}})
  expect(screen.getByText('决策概览 · 1 条')).toBeTruthy()
  expect(screen.getByText('证据不足 1')).toBeTruthy()
  click('清除筛选')
  expect(screen.getAllByRole('article')).toHaveLength(5)
})

it('关联成交列出日期类型份额；过冷静期且无成交时提示去账本关联',()=>{
  const at = '2022-02-01T00:00:00.000Z'
  localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
    { market:'us', code:'ABC', addedAt:at, decisions:[{ at, action:'buy', why:'回款会增加', wrong:'坏账率翻倍', nextCheck:'2022-03-01' }] },
    { market:'hk', code:'00700', addedAt:'2022-01-01T00:00:00.000Z', decisions:[{ at:'2022-04-01T00:00:00.000Z', action:'plan-buy', why:'游戏流水恢复', wrong:'月活连续下滑', nextCheck:'2022-05-01' }] },
  ]))
  localStorage.setItem(STORAGE_KEY, serializeBackup({
    version:1, asOf:'2026-12-20', marks:[], rates:{},
    entries:[
      { id:'b1', date:'2026-12-05', kind:'buy', currency:'USD', amount:'100.00', rate:'7.2', fee:'0.00', tax:'0.00', symbol:'ABC', shares:'10',
        decision:{ market:'ndx', code:'ABC', at } },
      { id:'s1', date:'2026-12-20', kind:'sell', currency:'USD', amount:'60.00', rate:'7.2', fee:'0.00', tax:'0.00', symbol:'ABC', shares:'5',
        decision:{ market:'us', code:'ABC', at } },
    ],
  }))
  page()
  expect(screen.getByText('账本成交 2 笔：2026-12-05 买入 10 份 · 2026-12-20 卖出 5 份')).toBeTruthy()
  const hint = screen.getByRole('link', { name: '账本里还没有关联成交（若已成交，可在收益账本编辑那笔流水关联）' })
  expect(hint.getAttribute('href')).toBe('/invest/returns')
})

it('没建账本时不逐条提示去关联成交',()=>{
  const at = '2022-02-01T00:00:00.000Z'
  localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
    { market:'us', code:'ABC', addedAt:at, decisions:[{ at, action:'plan-buy', why:'回款会增加', wrong:'坏账率翻倍', nextCheck:'2022-03-01' }] },
  ]))
  page()
  expect(screen.getByText(/ABC · 准备买入/)).toBeTruthy()
  expect(screen.queryByText(/账本里还没有关联成交/)).toBeNull()
})

it('别的标签页写入账本后成交块更新',()=>{
  const at = '2022-02-01T00:00:00.000Z'
  localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
    { market:'us', code:'ABC', addedAt:at, decisions:[{ at, action:'buy', why:'回款会增加', wrong:'坏账率翻倍', nextCheck:'2022-03-01' }] },
  ]))
  localStorage.setItem(STORAGE_KEY, serializeBackup({
    version:1, asOf:'2026-12-20', marks:[], rates:{},
    entries:[{ id:'d1', date:'2026-12-01', kind:'deposit', currency:'USD', amount:'1000.00', rate:'7.2', fee:'0.00', tax:'0.00' }],
  }))
  page()
  expect(screen.getByRole('link', { name: '账本里还没有关联成交（若已成交，可在收益账本编辑那笔流水关联）' })).toBeTruthy()
  localStorage.setItem(STORAGE_KEY, serializeBackup({
    version:1, asOf:'2026-12-20', marks:[], rates:{},
    entries:[
      { id:'d1', date:'2026-12-01', kind:'deposit', currency:'USD', amount:'1000.00', rate:'7.2', fee:'0.00', tax:'0.00' },
      { id:'b1', date:'2026-12-05', kind:'buy', currency:'USD', amount:'100.00', rate:'7.2', fee:'0.00', tax:'0.00', symbol:'ABC', shares:'10',
        decision:{ market:'us', code:'ABC', at } },
    ],
  }))
  fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY }))
  expect(screen.getByText('账本成交 1 笔：2026-12-05 买入 10 份')).toBeTruthy()
  expect(screen.queryByText(/账本里还没有关联成交/)).toBeNull()
})

it('账本损坏时不显示成交块也不报错',()=>{
  localStorage.setItem(STORAGE_KEY, '{')
  page()
  expect(screen.getByText(/ABC · 买入/)).toBeTruthy()
  expect(screen.queryByText(/账本成交/)).toBeNull()
  expect(screen.queryByText(/账本里还没有关联成交/)).toBeNull()
})

it('重新读取同等条数的不同本机记录时废弃旧导入预览',async()=>{
  const base=example().book.reviews
  localStorage.setItem(KEY,JSON.stringify({version:1,reviews:[base[0]]}))
  page()
  fireEvent.change(screen.getByLabelText('选择评估备份'),{target:{files:[{size:80,text:async()=>JSON.stringify({version:1,reviews:[base[1]]})}]}})
  expect(await screen.findByText('确认追加 1 次评估')).toBeTruthy()
  localStorage.setItem(KEY,JSON.stringify({version:1,reviews:[base[2]]}))
  fireEvent(window,new StorageEvent('storage',{key:KEY}))
  click('重新读取')
  expect(screen.queryByText('确认追加 1 次评估')).toBeNull()
  expect(loadBook().book.reviews).toEqual([base[2]])
})

it('第一屏说清这页干什么；没记录时不用做事，记录读坏时不冒出这句',()=>{
  localStorage.clear()
  page()
  expect(screen.getByText(/回头看当初买卖的理由对不对/)).toBeTruthy()
  expect(screen.getByText('还没有记录，不用做事')).toBeTruthy()
  expect((screen.getByText('怎么开始（三步）').closest('details') as HTMLDetailsElement).open).toBe(false)
  cleanup()
  localStorage.setItem(KEY,'{坏掉')
  page()
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(screen.queryByText('还没有记录，不用做事')).toBeNull()
})
