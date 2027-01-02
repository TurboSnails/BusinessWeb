import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ComprehensiveValuation from './ComprehensiveValuation'
import fixture from '../features/valuation/report.fixture.json'
import { saveLast } from '../features/valuation/session'
import { importReport } from '../features/valuation/storage'

beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
const open = (path = '/invest/comprehensive-valuation') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/invest/comprehensive-valuation" element={<ComprehensiveValuation />} />
    </Routes>
  </MemoryRouter>,
)

it('可手填乘数假设、选择主锚，离开回来仍保留证据和研究草稿', () => {
  const view = open()
  for (const [i, name] of ['悲观', '基准', '乐观'].entries()) {
    fireEvent.change(screen.getByLabelText(`${name}预测 EPS`), { target: { value: String(i + 1) } })
    fireEvent.change(screen.getByLabelText(`${name}目标 PE`), { target: { value: '20' } })
  }
  fireEvent.change(screen.getByLabelText('PE 倍数依据'), { target: { value: '同行15–25倍，正常化盈利取20倍。' } })
  fireEvent.change(screen.getByLabelText('公司名称 / 代码'), { target: { value: '研究公司' } })
  fireEvent.click(screen.getByRole('button', { name: '采用 PE 情景价' }))
  expect((screen.getByLabelText('基准未来每股价格') as HTMLInputElement).value).toBe('40')
  view.unmount()
  open()
  expect((screen.getByLabelText('公司名称 / 代码') as HTMLInputElement).value).toBe('研究公司')
  expect((screen.getByLabelText('PE 倍数依据') as HTMLTextAreaElement).value).toBe('同行15–25倍，正常化盈利取20倍。')
  expect((screen.getByLabelText('基准未来每股价格') as HTMLInputElement).value).toBe('40')
})

it('新建前可保留草稿，确认清空后重新打开仍是空稿', () => {
  const view = open()
  const start = () => fireEvent.click(screen.getByRole('button', { name: /新建研究/ }))
  const field = () => screen.getByLabelText('PE 倍数依据') as HTMLTextAreaElement
  start()
  expect(screen.queryByRole('button', { name: '清空并新建' })).toBeNull()
  fireEvent.change(field(), { target: { value: '这一份研究' } })
  start()
  expect(screen.getByText('新建会清空当前草稿。要保留这份研究，请先下载研究卡。')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '保留草稿' }))
  expect(field().value).toBe('这一份研究')
  start()
  fireEvent.click(screen.getByRole('button', { name: '清空并新建' }))
  expect(field().value).toBe('')
  view.unmount()
  open()
  expect(field().value).toBe('')
})

it('?market=&code= 有效时预填公司与币种', async () => {
  open('/invest/comprehensive-valuation?market=hk&code=700')
  await waitFor(() => expect((screen.getByLabelText('公司名称 / 代码') as HTMLInputElement).value).toBe('港股 00700'))
  expect((screen.getByLabelText('统一计价币种') as HTMLSelectElement).value).toBe('HKD')
  expect(screen.getByText(/已按链接预填 港股 00700/)).toBeTruthy()
})

it('?market=&code= 无效时保持空白并提示', () => {
  open('/invest/comprehensive-valuation?market=cn&code=1')
  expect((screen.getByLabelText('公司名称 / 代码') as HTMLInputElement).value).toBe('')
  expect(screen.getByText(/无法识别 cn:1/)).toBeTruthy()
})

it('显式导入最近工作台报告，展示来源、假设及三种方法，导出保留依据', () => {
  saveLast(importReport(JSON.stringify(fixture)))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const createUrl = vi.fn((_blob: Blob) => 'blob:research')
  vi.stubGlobal('URL', { createObjectURL: createUrl, revokeObjectURL: vi.fn() })
  open()
  fireEvent.click(screen.getByRole('button', { name: '导入所选工作台报告' }))
  expect((screen.getByLabelText('公司名称 / 代码') as HTMLInputElement).value).toBe('AAPL · AAPL')
  expect((screen.getByLabelText('基准预测 EPS') as HTMLInputElement).value).toBe(String(fixture.assumptions.scenarios.base.eps))
  expect((screen.getByLabelText('基准EPS 增长率 %') as HTMLInputElement).value).toBe('8')
  const panel = screen.getByRole('region', { name: 'PE、PEG、PB 估值分析' })
  expect(within(panel).getByText(/已导入：AAPL/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '下载研究卡' }))
  expect(createUrl).toHaveBeenCalledOnce()
  expect(createUrl.mock.calls[0][0]).toBeInstanceOf(Blob)
  click.mockRestore()
  vi.unstubAllGlobals()
})

it('第一屏说清这页是练习表，给出不用自己算的两个去处；来源说明默认收起', () => {
  open()
  const card = within(screen.getByTestId('cv-summary'))
  expect(card.getByText('这是一张自己给公司估价的练习表')).toBeTruthy()
  expect(card.getByRole('link', { name: '去一键估算' }).getAttribute('href')).toBe('/dcf')
  expect(card.getByRole('link', { name: '看公司库' }).getAttribute('href')).toBe('/research-notes')
  expect((screen.getByRole('heading', { name: '方法来源与适用边界' }).closest('details') as HTMLDetailsElement).open).toBe(false)
})

it('按证券隔离草稿，换分组能恢复，不能导入其他市场的报告', async () => {
  const path = (market: string, code: string) => '/invest/comprehensive-valuation?market=' + market + '&code=' + code
  const evidence = () => screen.getByLabelText('PE 倍数依据') as HTMLTextAreaElement
  const change = (value: string) => fireEvent.change(evidence(), { target: { value } })
  saveLast(importReport(JSON.stringify(fixture)))
  let view = open()
  change('通用记录')
  view.unmount()
  view = open(path('us', 'AAPL'))
  expect(evidence().value).toBe('')
  change('AAPL 手填依据')
  fireEvent.click(screen.getByRole('button', { name: '导入所选工作台报告' }))
  fireEvent.click(screen.getByRole('button', { name: '保留当前研究' }))
  expect(evidence().value).toBe('AAPL 手填依据')
  view.unmount()
  view = open(path('hk', '700'))
  expect(evidence().value).toBe('')
  expect((screen.getByRole('button', { name: '导入所选工作台报告' }) as HTMLButtonElement).disabled).toBe(true)
  const file = { size: 100, text: async () => JSON.stringify(fixture) }
  fireEvent.change(screen.getByLabelText('导入报告 JSON'), { target: { files: [file] } })
  expect(await screen.findByText(/报告与当前公司不一致/)).toBeTruthy()
  expect(evidence().value).toBe('')
  view.unmount()
  view = open(path('ndx', 'AAPL'))
  expect(evidence().value).toBe('AAPL 手填依据')
  fireEvent.click(screen.getByRole('button', { name: '导入所选工作台报告' }))
  fireEvent.click(screen.getByRole('button', { name: '确认替换并导入' }))
  expect(screen.getByText(/已导入：AAPL/)).toBeTruthy()
  view.unmount()
  open()
  expect(evidence().value).toBe('通用记录')
})
