import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { existsSync, readFileSync } from 'node:fs'
// @ts-expect-error 登记簿使用 Node 解析器
import { buildRegistry } from '../../scripts/lib/research-registry.mjs'
import type { RegistryRow } from '../features/research-registry/model'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { reportBase } from '../features/research-registry/candidateReviews'
import { useRegistryList } from '../features/research-registry/useRegistry'
import { auditedSource } from '../features/research-registry/nature-audit'
import StrategyGuide from './StrategyGuide'
import * as json from '../utils/dataJson'
import { refill } from '../features/strategy-health/managedDecisions.fixtures'

vi.mock('../features/research-registry/useRegistry', () => ({ useRegistryList: vi.fn() }))
afterEach(cleanup)

const read = (name: string) => readFileSync('docs/research/' + name, 'utf8')
const actual: RegistryRow[] = buildRegistry(read('LEDGER.md'), read('short-term-studies.csv'), { fileExists: existsSync }).rows
const load = (rows: RegistryRow[], registryVersion: number = auditedSource.registryVersion) => vi.mocked(useRegistryList).mockReturnValue({
  data: { ...auditedSource, rows, registryVersion, status: 'complete' }, error: null, retry: vi.fn(),
})
function open(search = '?q=L-093') {
  return render(<MemoryRouter initialEntries={['/invest/strategies' + search]}><StrategyGuide /></MemoryRouter>)
}

it('定位双低的独立登记，再切换到外部方法和短线观察组', () => {
  load(actual)
  const { container } = open()
  expect(container.querySelectorAll('.sg-item')).toHaveLength(1)
  fireEvent.click(screen.getByText('可转债双低轮动'))
  expect(screen.getByText(/追加记录/).getAttribute('href')).toContain('%3DL-093%232')
  fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
  fireEvent.change(screen.getByLabelText('策略来源'), { target: { value: '朋友' } })
  expect(screen.getByText(/Train 创业板 Y1 并行观察/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
  fireEvent.click(screen.getByRole('button', { name: /^短线 \d/ }))
  fireEvent.click(within(screen.getByRole('group', { name: '短线回测市场' })).getByText(/现金管理/))
  fireEvent.change(screen.getByLabelText('研究与采用'), { target: { value: '短线模拟观察' } })
  expect(screen.getByText(/闲置现金午后做一天期逆回购/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('当前建议'), { target: { value: '优先了解' } })
  expect(screen.getByRole('status').textContent).toContain('没有符合条件')
})

it('登记簿错误可重试，建议仍保留风险和来源', () => {
  const retry = vi.fn()
  vi.mocked(useRegistryList).mockReturnValue({ data: null, error: '无法读取', retry })
  open()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(retry).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: '转债增强' }))
  expect(screen.getByRole('region', { name: '按目标看建议' }).textContent).toContain('暂停建议')
  expect(screen.queryByText(/在主动策略中优先研究/)).toBeNull()
  expect(screen.getByText(/原检验前半段回撤比指数深/)).toBeTruthy()
  expect(screen.getByText('12.22% / −22.6%')).toBeTruthy()
  expect(screen.getByText('4.78% / −21.9%')).toBeTruthy()
  expect(screen.queryByText('复算与执行')).toBeNull()
})

it('按候选明细筛选，展示分项原判和对应报告，登记改变后不沿用旧解释', () => {
  load(actual)
  const view = open('?status=有候选明细&q=L-038')
  expect(screen.getByLabelText<HTMLSelectElement>('研究与采用').value).toBe('有候选明细')
  fireEvent.click(screen.getByText('A 股业绩惊喜、换手稳定与多因子'))
  const summary = screen.getByRole('list', { name: 'L-038 分项判定' })
  expect(summary.textContent).toContain('方向一致、证据不足')
  expect(summary.textContent).toContain('不通过，撤下')
  expect(screen.getByRole('link', { name: '核对分项报告' }).getAttribute('href')).toContain('/factorlab-confirm-2026Q4/RESULTS-cn.md')
  load(actual.map(r => r.id === 'L-038' ? { ...r, sourceSha256: 'c'.repeat(64) } : r))
  view.rerender(<MemoryRouter><StrategyGuide /></MemoryRouter>)
  expect(screen.queryByRole('list', { name: 'L-038 分项判定' })).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('没有符合条件')
})

it.each([{ status: 'partial' as const }, { ledgerSha256: '无效' }, { studiesSha256: null }])('索引不完整时停止建议并可重试 %j', broken => {
  const retry = vi.fn()
  vi.mocked(useRegistryList).mockReturnValue({ data: { ...auditedSource, status: 'complete', rows: actual, ...broken }, error: null, retry })
  open()
  expect(screen.getByRole('region', { name: '按目标看建议' }).textContent).toContain('暂停建议')
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(retry).toHaveBeenCalledOnce()
})

it('按 L-055 找到杠杆策略，在历史检验和当前建议筛选中保留原入口', () => {
  load(actual.filter(r => r.key === 'L-055'))
  const { container } = open('?q=L-055')
  fireEvent.change(screen.getByLabelText('研究与采用'), { target: { value: '通过检验页收录' } })
  fireEvent.change(screen.getByLabelText('当前建议'), { target: { value: '暂不采用' } })
  expect(container.querySelectorAll('.sg-item')).toHaveLength(1)
  fireEvent.click(screen.getByText('管理期货卫星：杠杆版与不借钱的线索'))
  expect(screen.getByRole('link', { name: /管理期货卫星 · 原检验/ }).getAttribute('href')).toContain('/invest/verified?tab=mf')
  expect(screen.getByRole('link', { name: /L-078 R2 · 无杠杆/ }).getAttribute('href')).toContain('/invest/verified?tab=refill')
  expect(screen.getByRole('link', { name: /L-055 · 查看登记/ }).getAttribute('href')).toContain('q=%3DL-055')
  fireEvent.change(screen.getByLabelText('当前建议'), { target: { value: '有条件参考' } })
  expect(container.querySelectorAll('.sg-item')).toHaveLength(0)
})

it('A 股组合与港股对照标明各自口径，提供对应复核报告', () => {
  load(actual)
  open('')
  const choices = screen.getByRole('region', { name: '按目标看建议' })
  fireEvent.click(within(choices).getByRole('button', { name: 'A 股组合' }))
  expect(choices.textContent).toContain('L-152 原登记为「探索，不判定」')
  expect(choices.textContent).toContain('尚未登记专属前推')
  expect(choices.textContent).toContain('冻结后才追加')
  expect(choices.textContent).toContain('Holm 校正后，p 值为 0.181')
  expect(choices.textContent).toContain('每年恢复各半，空仓按年化 1.5% 计息')
  expect(choices.textContent).toContain('站点口径（510300 ÷ 510880）10.88% / −12.21%')
  expect(choices.textContent).toContain('研究主版本（000300 ÷ 000922）9.02% / −12.12%')
  expect(within(choices).getByRole('link', { name: 'L-157 A 股复核原文' }).getAttribute('href')).toBe(reportBase + 'full-rebacktest-2026-12-22/cn/RESULTS.md')
  fireEvent.click(within(choices).getByRole('button', { name: '已有港股' }))
  expect(choices.textContent).toContain('四只境内跟踪 ETF 自 2024 年 9 月以来，对人民币计恒指全收益的年化基本打平')
  expect(choices.textContent).toContain('港元')
  expect(within(choices).getByRole('link', { name: 'L-157 港股复核原文' }).getAttribute('href')).toBe(reportBase + 'full-rebacktest-2026-12-22/alt/RESULTS.md')
})

it('分开显示两条前推的判定时点和精确登记入口，切换时不沿用上一项', () => {
  load(actual)
  open()
  const choices = within(screen.getByRole('region', { name: '按目标看建议' }))
  fireEvent.click(choices.getByRole('button', { name: '转债增强' }))
  expect(choices.getByText(/满 36 个月.*60 个月/)).toBeTruthy()
  expect(choices.getByRole('link', { name: 'L-093 历史' }).getAttribute('href')).toContain('q=%3DL-093')
  expect(choices.getByRole('link', { name: 'L-093 前推' }).getAttribute('href')).toContain('q=%3DL-093%232')
  fireEvent.click(choices.getByRole('button', { name: '担心长熊' }))
  expect(choices.getByText(/满 3 段/)).toBeTruthy()
  expect(choices.getByText(/事后匹配/)).toBeTruthy()
  expect(choices.queryByRole('link', { name: 'L-093 前推' })).toBeNull()
  expect(choices.getByRole('link', { name: 'L-086' })).toBeTruthy()
})

it('前推状态变化时暂停该组，其他目标保留，切换到旧索引时不展示正向建议', () => {
  load(actual.map(r => r.key === 'L-093#2' ? { ...r, verdict: '不通过' } : r))
  const view = open()
  const region = screen.getByRole('region', { name: '按目标看建议' })
  fireEvent.click(within(region).getByRole('button', { name: '转债增强' }))
  expect(region.textContent).toContain('暂停建议')
  expect(region.textContent).toContain('L-093#2')
  expect(region.textContent).not.toContain('满 36 个月')
  expect(region.textContent).toContain('12.22%')
  expect(within(region).queryByText('复算与执行')).toBeNull()
  fireEvent.click(within(region).getByRole('button', { name: '已有港股' }))
  expect(region.textContent).not.toContain('暂停建议')
  expect(within(region).getByText('复算与执行')).toBeTruthy()
  load(actual, 1)
  view.rerender(<MemoryRouter><StrategyGuide /></MemoryRouter>)
  expect(region.textContent).toContain('暂停建议')
  expect(region.textContent).toContain('版本')
  expect(within(region).queryByText('复算与执行')).toBeNull()
})

it('六个目标各自显示复算边界及固定版本报告，切换目标时收起说明', () => {
  load(actual)
  open('')
  const choices = within(screen.getByRole('region', { name: '按目标看建议' }))
  const examples = [
    ['长期积累', '补低配的效果尚未单独检验', '标普含息口径', 'full-rebacktest-2026-12-22/us/RESULTS.md'],
    ['担心长熊', '共用原宏观仓位', 'L-078 复算与审计', 'full-rebacktest-2026-12-22/us/CROSS-audit.md'],
    ['转债增强', '转债的单项贡献尚待拆分', '资格更正与成交复核', 'full-rebacktest-2026-12-22/alt/RESULTS.md'],
    ['已有港股', '整体收益与行业集中度的变化尚待验证', 'L-111 境内 ETF 跟踪复核', 'hk-dividend-etf-cn-2026-11-30/RESULTS.md'],
    ['A 股组合', '同股票仓位的红利低波加现金近乎打平', '独立记账自查', 'full-rebacktest-2026-12-22/cn/RESULTS.md'],
    ['短线机会', '两腿错开成交会压低期指净利', '期指成交压力复核', 'short-term-cny-quotes-2026-12-28/RESULTS.md'],
  ]
  for (const [goal, finding, report, path] of examples) {
    fireEvent.click(choices.getByRole('button', { name: goal }))
    const summary = choices.getByText('复算与执行')
    const details = summary.closest('details')!
    expect(details.open).toBe(false)
    fireEvent.click(summary)
    expect(details.open).toBe(true)
    expect(details.textContent).toContain(finding)
    const evidence = within(details)
    expect(evidence.getAllByRole('listitem')).toHaveLength(4)
    expect(evidence.getByRole('link', { name: report }).getAttribute('href')).toContain(reportBase + path)
    for (const link of evidence.getAllByRole('link')) {
      expect(link.getAttribute('href')?.startsWith(reportBase)).toBe(true)
    }
  }
})

it('行动、目标与目录使用同一份回补判定，刷新取不到记录时不沿用旧信号', async () => {
  vi.useFakeTimers({toFake:['Date']})
  vi.setSystemTime(new Date('2027-07-06T12:00:00Z'))
  load(actual)
  const data = { ...refill([0, 7], [0]), schemaVersion:1, frequency:'monthly', expectedLagDays:45, calendar:'days', units:{},
    currency:'USD', source:[{id:'test', url:null, fetchedAt:null}], generatedAt:'2027-07-06T10:00:00Z' }
  let online = true
  const fetchBook = vi.spyOn(json, 'loadDataJson').mockImplementation(async name => {
    if (name === 'refill-shadow/l086.json' && online) return data
    throw new Error('offline')
  })
  try {
    const {container, rerender} = open('?q=L-086')
    await act(async () => {})
    const region = screen.getByRole('region', {name:'按目标看建议'})
    fireEvent.click(within(region).getByRole('button', {name:'担心长熊'}))
    const item = () => within(screen.getByLabelText('策略行动清单')).getByText('谷底回补与管理期货').closest('details')!
    expect(fetchBook.mock.calls.filter(([name]) => name === 'refill-shadow/l086.json')).toHaveLength(1)
    expect(item().textContent).toContain('谷底回补 · 前推不成立')
    expect(item().textContent).not.toContain('模拟比例')
    expect(region.textContent).toMatch(/暂停建议.*前推不成立.*另一分项待判定/)
    expect(container.querySelector('.sg-item summary')?.textContent).toMatch(/暂不采用.*前推不成立/)
    fireEvent.change(screen.getByLabelText('研究与采用'), {target:{value:'前推不成立'}})
    expect(container.querySelectorAll('.sg-item')).toHaveLength(1)
    const registry = vi.mocked(useRegistryList).mock.results.at(-1)!.value
    vi.mocked(useRegistryList).mockReturnValue({...registry, loading:true})
    await act(async () => { fireEvent.click(screen.getByLabelText('刷新策略信号')) })
    expect(region.textContent).toContain('正在核对前推记录')
    expect(region.textContent).toContain('研究登记')
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(item().textContent).not.toContain('前推不成立')
    expect(screen.getByLabelText('刷新策略信号').hasAttribute('disabled')).toBe(true)
    vi.mocked(useRegistryList).mockReturnValue({...registry, loading:false})
    rerender(<MemoryRouter><StrategyGuide /></MemoryRouter>)
    expect(item().textContent).toContain('谷底回补 · 前推不成立')
    online = false
    await act(async () => { fireEvent.click(screen.getByLabelText('刷新策略信号')) })
    expect(region.textContent).toContain('未取得前推账本')
    expect(item().getAttribute('data-gap')).toBe('true')
    expect(container.querySelectorAll('.sg-item')).toHaveLength(0)
    fireEvent.change(screen.getByLabelText('研究与采用'), {target:{value:'前推待核对'}})
    expect(container.querySelector('.sg-item summary')?.textContent).toContain('核查资料')
  } finally {
    fetchBook.mockRestore()
    vi.useRealTimers()
  }
})

it('短线建议与排名共用执行复核，其他观察组更新只影响计数', () => {
  const changed = (key: string) => actual.map(r => r.key === key ? { ...r, sourceSha256:'e'.repeat(64) } : r)
  load(changed('L-300'))
  const view = open('')
  const region = screen.getByRole('region', {name: '按目标看建议'})
  fireEvent.click(within(region).getByRole('button', {name: '短线机会'}))
  expect(region.textContent).toContain('10 组，1 组待核查')
  expect(region.textContent).not.toContain('暂停建议')
  load(changed('L-351'))
  view.rerender(<MemoryRouter><StrategyGuide /></MemoryRouter>)
  expect(region.textContent).toContain('L-351')
  expect(region.textContent).toContain('暂停建议')
  expect(region.textContent).toContain('10 组，1 组待核查')
  expect(within(region).queryByText('复算与执行')).toBeNull()
})
