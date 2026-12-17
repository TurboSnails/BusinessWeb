import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import DecisionQuality from '../../pages/DecisionQuality'
import { CANDIDATES_KEY } from '../candidates/store'
import { resetDataJsonCache } from '../../utils/dataJson'
import { KEY, loadBook } from './storage'

const record = { at:'2020-02-01T10:00:00.000Z', action:'watch', why:'预计新渠道产生收入',
  wrong:'2021年报营收同比低于10%', nextCheck:'2022-01-31' }
const candidates = JSON.stringify([{market:'ndx',code:'SAMP',addedAt:record.at,decisions:[record]}])
const annual = { schemaVersion:1,asOf:'2022-01-01',items:[{m:'us',c:'SAMP',n:'样本',ccy:'USD',fy:'2021-12-25',
  at:'2022-01-01',years:[['2021',110e8,10e8,4e8],['2020',100e8,7e8,3e8]]}]}
const events = {schemaVersion:1,asOf:'2022-01-20',events:[{market:'us',code:'SAMP',name:'样本',
  date:'2022-01-15',period:'FY2021Q4',periodEnd:null,forecasts:[],result:{
    asOf:'2022-01-16',currency:'USD',epsActual:1.12,revenueActual:null,revenuePeriodEnd:null,source:'yahoo'}}]}
const click = (name:string)=>fireEvent.click(screen.getByRole('button',{name}))
function mount() { render(<MemoryRouter><DecisionQuality/></MemoryRouter>) }
function start(fail=false) {
  localStorage.setItem(CANDIDATES_KEY,candidates)
  const fetcher=vi.fn(async (url:string)=>url.endsWith('dcf-prefill.json') && fail ? new Response('',{status:500}):
    new Response(JSON.stringify(url.endsWith('dcf-prefill.json')?annual:events)))
  vi.stubGlobal('fetch',fetcher)
  mount()
  return fetcher
}
afterEach(()=>{cleanup(); localStorage.clear(); vi.unstubAllGlobals(); resetDataJsonCache()})

it('按原文核对年报，未上传证券或判断，不自动打分，用户确认后留存证据',async()=>{
  const fetcher=start()
  await screen.findByText('达到目标 1')
  expect(fetcher.mock.calls.map(([url])=>url).sort()).toEqual(['/data/dcf-prefill.json','/data/earnings-track.json'])
  expect(localStorage.getItem(KEY)).toBeNull()
  click('带入评估依据')
  const form=within(screen.getByRole('dialog'))
  expect(form.getAllByRole('radio').every(r=>!(r as HTMLInputElement).checked)).toBe(true)
  fireEvent.click(form.getByLabelText('得到支持'))
  fireEvent.click(form.getByLabelText('暂无可核对的执行'))
  click('保存评估')
  const r=loadBook().book.reviews[0]
  expect(r.evidence).toContain('10%')
  expect(r.evidence).toContain('2021-12-25')
  expect(r.evidence).toContain('2022-01-01')
  expect(localStorage.getItem(CANDIDATES_KEY)).toBe(candidates)
})

it('财务库失败时仍可比较 EPS，事后设定仅回看，刷新和移除不改原判断',async()=>{
  start(true)
  await screen.findByText(/财务历史加载失败/)
  click('设定财报目标')
  const form=within(screen.getByRole('dialog'))
  fireEvent.change(form.getByLabelText('财报口径'),{target:{value:'event'}})
  fireEvent.change(form.getByLabelText('目标财期'),{target:{value:'FY2021Q4'}})
  fireEvent.change(form.getByLabelText(/目标值/),{target:{value:'1'}})
  click('保存财报目标')
  expect(screen.getByText('仅供回看 1')).toBeTruthy()
  expect(screen.getByText('等待核实 1')).toBeTruthy()
  expect(loadBook().book.targets?.[0]).toMatchObject({metric:'eps',threshold:1,unit:'USD'})
  cleanup()
  mount()
  await screen.findByText('仅供回看 1')
  click('移除目标')
  click('确认移除')
  expect(loadBook().book.targets).toEqual([])
  expect(localStorage.getItem(CANDIDATES_KEY)).toBe(candidates)
})
