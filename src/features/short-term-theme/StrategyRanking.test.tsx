import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { useRegistryList } from '../research-registry/useRegistry'
import reports from './reports.json'
import StrategyRanking from './StrategyRanking'
import { catalog, levels, markets, selectStrategies } from './strategyCatalog'

vi.mock('../research-registry/useRegistry', () => ({ useRegistryList: vi.fn() }))
const complete = { data: realRegistry, error: null, loading: false, retry: vi.fn() }
beforeEach(() => { vi.mocked(useRegistryList).mockReturnValue(complete) })

it('更正任一执行复核后，受影响的组只列历史，不计入今日观察', () => {
  const changed = realRegistry.rows.map(r => r.key === 'L-351' ? { ...r, sourceSha256: 'd'.repeat(64) } : r)
  vi.mocked(useRegistryList).mockReturnValue({ ...complete, data: { ...realRegistry, rows: changed } })
  const { rerender } = render(<StrategyRanking />)
  expect(screen.getByRole('button', { name: '观察中 10' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '待核查 1' }))
  expect(document.querySelectorAll('.sr-entry')).toHaveLength(1)
  expect(screen.getByText(/L-351.*暂停模拟观察/)).toBeTruthy()
  fireEvent.click(screen.getByText(/查看回测依据/))
  expect(screen.getByRole('link', { name: /L-351.*春节中盘/ }).getAttribute('href')).toContain('short-term-cny-pairs-2026-12-28/RESULTS.html')
  vi.mocked(useRegistryList).mockReturnValue(complete)
  rerender(<StrategyRanking />)
  expect(screen.getByRole('button', { name: '观察中 11' })).toBeTruthy()
  expect(screen.queryByText('待核查')).toBeNull()
})

it('旧索引、刷新及读取失败均不能恢复观察，允许重试且保留原报告', () => {
  const retry = vi.fn()
  vi.mocked(useRegistryList).mockReturnValue({ ...complete, retry, error: 'offline' })
  const { rerender } = render(<StrategyRanking />)
  fireEvent.click(screen.getByRole('button', {name:'重新核对登记'}))
  expect(retry).toHaveBeenCalledOnce()
  for (const flags of [{loading:true}, { data:{ ...realRegistry, registryVersion: 2 } }]) {
    vi.mocked(useRegistryList).mockReturnValue({ ...complete, ...flags })
    rerender(<StrategyRanking />)
    expect(screen.getByRole('button', { name: '观察中 0' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '待核查 11' })).toBeTruthy()
    expect(screen.getAllByText(/查看回测依据/)).toHaveLength(11)
  }
})

describe('短线策略回测分类', () => {
  it('每份报告只归入一组，复核不额外占用名额，分组分级完整', () => {
    const sources = catalog.flatMap(group => group.sources).sort((a, b) => a - b)
    expect(sources).toEqual(Object.keys(reports).map(Number).sort((a, b) => a - b))
    expect(new Set(catalog.map(row => row.market))).toEqual(new Set(markets))
    expect(new Set(catalog.map(row => row.level))).toEqual(new Set(levels))
    const sorted = selectStrategies('', '', 'evidence')
    expect(sorted.slice(0, 11).map(group => group.sources[0])).toEqual([267, 265, 283, 300, 333, 354, 362, 364, 374, 378, 385])
    expect(sorted.filter(row => row.level === '观察中')).toHaveLength(11)
    expect(sorted.map(row => levels.indexOf(row.level))).toEqual(sorted.map(row => levels.indexOf(row.level)).sort())
  })

  it.each(['5', '10'])('%s 日收益只排同一持有期的净均，排除年化、相对差额与金额', days => {
    const values = selectStrategies('', '', days).map(row => {
      if (!('days' in row.metric)) throw Error(row.title)
      expect(row.metric.days).toBe(Number(days))
      return row.metric.net
    })
    expect(values).toEqual([...values].sort((a, b) => b - a))
    expect(values[0]).toBe(days === '5' ? 1.957 : 3.03)
    expect(values.at(-1)).toBeLessThan(0)
  })

  it('复核编号、旧策略和主题词都能定位，最新复核排在最前', () => {
    expect(selectStrategies('', 'l-284', 'evidence')[0].sources[0]).toBe(283)
    expect(selectStrategies('', '做 T', 'evidence').some(item => item.sources.includes(159))).toBe(true)
    expect(selectStrategies('A 股选股', '阴缩阳放', 'evidence').some(item => item.sources.includes(173))).toBe(true)
    expect(selectStrategies('', '', 'recent').slice(0, 10).map(row => row.sources)).toEqual([
      [414], [283, 284, 297, 412], [410], [408], [407], [406], [362, 404], [378, 379, 381, 403], [402], [354, 356, 357, 361, 401],
    ])
    expect(selectStrategies('海外市场', 'L-390', '5')[0]).toMatchObject({
      level: '有收益但未过线', sources: [390], metric: { days: 5, net: 0.281 },
    })
    expect(selectStrategies('海外市场', 'L-391', '5')[0]).toMatchObject({
      level: '亏损或落后', sources: [391], metric: { days: 5, net: 0.120 },
    })
    expect(selectStrategies('A 股选股', 'L-393', 'recent')[0].finding).toContain('26.88 基点')
    expect(selectStrategies('现金管理', 'L-394', 'recent')[0].metric).toMatchObject({ value: '−115.70 元' })
    expect(selectStrategies('基金与指数', 'L-397', '5')[0]).toMatchObject({
      level: '有收益但未过线', sources: [397], metric: { days: 5, net: 0.137 },
    })
    expect(selectStrategies('海外市场', 'L-398', 'recent')[0].metric).toMatchObject({ value: '−0.375%' })
    expect(selectStrategies('海外市场', 'L-400', 'recent')[0].metric).toMatchObject({ value: '−13.31 基点' })
    expect(selectStrategies('可转债', 'L-401', 'recent')[0].finding).toContain('3.78%')
    expect(selectStrategies('海外市场', 'L-402', 'recent')[0].metric).toMatchObject({ value: '−47.46 基点' })
    expect(selectStrategies('基金与指数', 'L-403', 'recent')[0].finding).toContain('1,082 个旧净值')
    expect(selectStrategies('A 股选股', 'L-404', 'recent')[0].finding).toContain('28.26%')
    expect(selectStrategies('海外市场', 'L-406', 'recent')[0].metric).toMatchObject({ value: '−21.97 基点' })
    expect(selectStrategies('基金与指数', 'L-407', 'recent')[0].level).toBe('有收益但未过线')
    expect(selectStrategies('A 股选股', 'L-408', 'recent')[0].finding).toContain('−0.294%')
    expect(selectStrategies('可转债', 'L-412', 'recent')[0].finding).toContain('25 段少亏')
    expect(selectStrategies('海外市场', 'L-414', 'recent')[0].metric).toMatchObject({ value: '−0.784%' })
    expect(selectStrategies('海外市场', 'L-410', 'recent')[0].finding).toContain('UST 一笔净亏')
    for (const id of [396, 398, 400, 402, 403, 404, 406, 407, 408, 410, 412, 414]) expect(selectStrategies('', 'L-' + id, '5')).toHaveLength(0)
    for (const id of [388, 389, 392, 395]) expect(selectStrategies('', 'L-' + id, 'recent')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-387', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [387], metric: { days: 10, net: 0.327 },
    })
    expect(selectStrategies('', 'L-387', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '红利税', 'recent')[0]).toMatchObject({
      level: '观察中', sources: [385, 386, 393], metric: { label: '高派息组晚卖平均增量', value: '+52.21 基点' },
    })
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-385', days)).toHaveLength(0)
    expect(selectStrategies('', 'L-386', 'recent')[0].finding).toContain('6.36 至 64.82 元')
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-386', days)).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-384', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [384], metric: { label: '相对全申购每次期望差', value: '−3.99 元' },
    })
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-384', days)).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-383', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [383], metric: { label: '比全申购每次多得', value: '+2.21 元' },
    })
    expect(selectStrategies('可转债', 'L-354', 'recent')[0].finding).toContain('亏 2,284.85 元')
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-383', days)).toHaveLength(0)
    expect(selectStrategies('A 股选股', '行政处罚', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [382], metric: { days: 10, net: 0.616 },
    })
    expect(selectStrategies('', 'L-382', '5')).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-381', 'recent')[0].finding).toContain('暂卖底仓四项均未过线')
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-381', days)).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-380', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [380], metric: { label: '南方每次平均避损', value: '+0.693 个百分点' },
    })
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-380', days)).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-378', 'recent')[0]).toMatchObject({
      level: '观察中', sources: [378, 379, 381, 403], metric: { label: '513520 每次平均避损', value: '+0.626 个百分点' },
    })
    expect(selectStrategies('基金与指数', 'L-379', 'recent').map(item => item.sources)).toEqual([[378, 379, 381, 403]])
    expect(selectStrategies('', 'L-379', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-378', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-378', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-377', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [377], metric: { label: '持 1 晚全期户均相对现金', value: '−22,286 元' },
    })
    expect(selectStrategies('', 'L-377', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-377', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-376', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [376], metric: { days: 10, net: 0.159 },
    })
    expect(selectStrategies('', 'L-376', '5')).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-375', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [375], metric: { label: '每户年均相对计息', value: '−2.41 元' },
    })
    expect(selectStrategies('', 'L-375', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-375', '10')).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-374', 'recent')[0]).toMatchObject({
      level: '观察中', sources: [374], metric: { label: '每次遇到发行的净增量', value: '+172.24 元' },
    })
    expect(selectStrategies('', 'L-374', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-374', '10')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-373', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [373], metric: { label: 'SPY 触发夜净均', value: '−7.33 基点' },
    })
    expect(selectStrategies('', 'L-373', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-373', '10')).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-369', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [369, 370, 371, 372], metric: { label: '首批四只中跑赢持有', value: '2 只' },
    })
    expect(selectStrategies('基金与指数', 'L-370', 'recent')[0].sources).toEqual([369, 370, 371, 372])
    expect(selectStrategies('基金与指数', 'L-371', 'recent')[0].sources).toEqual([369, 370, 371, 372])
    expect(selectStrategies('基金与指数', 'L-372', 'recent')[0].sources).toEqual([369, 370, 371, 372])
    expect(selectStrategies('', 'L-372', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-372', '10')).toHaveLength(0)
    expect(selectStrategies('', 'L-371', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-371', '10')).toHaveLength(0)
    expect(selectStrategies('', 'L-370', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-369', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-369', '10')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-368', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [368], metric: { label: '前 30 名卖单日均增益', value: '−8.85 基点' },
    })
    expect(selectStrategies('', 'L-368', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-368', '10')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-367', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [367], metric: { label: '两日形态次日盘中净均', value: '−0.425%' },
    })
    expect(selectStrategies('', 'L-367', '5')).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-366', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [366], metric: { label: '日经账户累计差', value: '−0.991 个百分点' },
    })
    expect(selectStrategies('', 'L-366', '5')).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-364', 'evidence')[0]).toMatchObject({
      level: '观察中', sources: [364, 365], metric: { label: '513520 每次平均避损', value: '+0.903 个百分点' },
    })
    expect(selectStrategies('', 'L-364', '5')).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-365', 'recent')[0].sources).toEqual([364, 365])
    expect(selectStrategies('', 'L-365', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '打新', 'recent').slice(0, 2).map(row => row.sources)).toEqual([[362, 404], [377]])
    expect(selectStrategies('A 股选股', 'L-363', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [363], metric: { label: '全期相对现金均值', value: '−332.39 元' },
    })
    expect(selectStrategies('A 股选股', '打新', 'evidence')[0]).toMatchObject({
      level: '观察中', sources: [362, 404], metric: { label: '每次申购期望净额', value: '+78.49 元' },
    })
    expect(selectStrategies('', 'L-362', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-360', '5')[0]).toMatchObject({
      level: '亏损或落后', sources: [360], metric: { days: 5, net: -1.233 },
    })
    expect(selectStrategies('', 'L-360', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '政府补助', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [323], metric: { days: 10, net: -0.006 },
    })
    expect(selectStrategies('', 'L-323', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', '盈利预警', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [324], metric: { days: 10, net: -2.351 },
    })
    expect(selectStrategies('', 'L-324', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '高管辞职', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [329], metric: { days: 10, net: 0.057 },
    })
    expect(selectStrategies('', 'L-329', '5')).toHaveLength(0)
    expect(selectStrategies('期货期权', '金银夜盘', 'evidence')[0]).toMatchObject({
      level: '亏损或落后', sources: [328], metric: { label: '沪金尾盘净均', value: '−5.888 基点' },
    })
    expect(selectStrategies('', 'L-328', '10')).toHaveLength(0)
    expect(selectStrategies('期货期权', 'L-326', 'evidence')[0].sources[0]).toBe(267)
    expect(selectStrategies('期货期权', 'L-327', 'evidence')[0]).toMatchObject({
      level: '亏损或落后', metric: { label: '尾盘净均', value: '−5.456 基点' },
    })
    expect(selectStrategies('', 'L-327', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '协议转让价', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [325], metric: { days: 10, net: -3.746 },
    })
    expect(selectStrategies('', 'L-325', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', '经济预测', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [321], metric: { label: '隔夜净均', value: '+3.18 基点' },
    })
    expect(selectStrategies('', 'L-321', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-321', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '预留授予', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [320], metric: { days: 10, net: 0.084 },
    })
    expect(selectStrategies('', 'L-320', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-318', '5')[0]).toMatchObject({
      level: '有收益但未过线', sources: [266, 318], metric: { days: 5, net: 1.148 },
    })
    expect(selectStrategies('', 'L-318', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '一致性评价', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [317], metric: { days: 10, net: 0.252 },
    })
    expect(selectStrategies('', 'L-317', '5')).toHaveLength(0)
    expect(selectStrategies('期货期权', 'L-316', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [316], metric: { days: 10, net: -0.051 },
    })
    expect(selectStrategies('', 'L-316', '5')).toHaveLength(0)
    expect(selectStrategies('现金管理', 'L-330', 'evidence')[0].sources).toEqual([265, 281, 315, 330])
    expect(selectStrategies('A 股选股', 'L-331', '5')[0]).toMatchObject({
      level: '亏损或落后', metric: { days: 5, net: -0.604 },
    })
    expect(selectStrategies('A 股选股', 'L-359', '5')).toEqual(selectStrategies('A 股选股', 'L-173', '5'))
    expect(selectStrategies('A 股选股', 'L-359', 'recent')[0].finding).toContain('低 2.44 个百分点')
    expect(selectStrategies('A 股选股', '定增终止', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [332], metric: { days: 10, net: -1.254 },
    })
    expect(selectStrategies('期货期权', '币本位', '10')[0]).toMatchObject({
      level: '观察中', sources: [333, 335], metric: { days: 10, net: 0.216 },
    })
    expect(selectStrategies('A 股选股', '承诺不减持', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [334], metric: { days: 10, net: 0.202 },
    })
    expect(selectStrategies('A 股选股', '高送转', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [336], metric: { days: 10, net: 0.647 },
    })
    expect(selectStrategies('期货期权', '季度与永续', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [337], metric: { days: 10, net: -0.058 },
    })
    expect(selectStrategies('现金管理', '华宝添益日内', 'evidence')[0]).toMatchObject({
      level: '亏损或落后', sources: [338], metric: { value: '−1,733.08 元' },
    })
    expect(selectStrategies('A 股选股', '试生产', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [339], metric: { days: 10, net: -0.214 },
    })
    expect(selectStrategies('', 'L-339', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-338', '10')).toHaveLength(0)
    expect(selectStrategies('', 'L-337', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-336', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-335', '10')[0].finding).toContain('4.306%')
    expect(selectStrategies('', 'L-335', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-334', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-333', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-332', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-331', '10')).toHaveLength(0)
    expect(selectStrategies('', 'L-330', '10')).toHaveLength(0)
    expect(selectStrategies('', 'L-315', '5')).toHaveLength(0)
    expect(selectStrategies('可转债', '中签', 'evidence').find(row => row.sources[0] === 314)).toMatchObject({
      level: '有收益但未过线', sources: [314], metric: { value: '+65.09 元' },
    })
    expect(selectStrategies('', 'L-314', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-314', '10')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'EIA', 'evidence')[0]).toMatchObject({
      level: '有收益但未过线', sources: [313], metric: { value: '+28.62 基点' },
    })
    expect(selectStrategies('', 'L-313', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-313', '10')).toHaveLength(0)
    expect(selectStrategies('基金与指数', '内地春节换仓的净值', 'evidence')[0]).toMatchObject({
      level: '有收益但未过线', sources: [203, 163, 187, 194, 202, 311, 312],
    })
    expect(selectStrategies('', 'L-312', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-312', '10')).toHaveLength(0)
    expect(selectStrategies('基金与指数', '越南春节', 'evidence')[0]).toMatchObject({
      level: '有收益但未过线', sources: [203, 163, 187, 194, 202, 311, 312],
    })
    expect(selectStrategies('', 'L-311', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-311', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '补充质押', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [310], metric: { days: 10, net: 0.031 },
    })
    expect(selectStrategies('', 'L-310', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '摘帽', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [309], metric: { days: 10, net: -2.097 },
    })
    expect(selectStrategies('', 'L-309', '5')).toHaveLength(0)
    expect(selectStrategies('期货期权', '合成期货', 'evidence')[0]).toMatchObject({
      level: '亏损或落后', sources: [308], metric: { value: '−1,068 元' },
    })
    expect(selectStrategies('', 'L-308', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-308', '10')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'SVXY', '5')[0]).toMatchObject({
      level: '亏损或落后', sources: [307], metric: { days: 5, net: -0.05 },
    })
    expect(selectStrategies('', 'L-307', '10')).toHaveLength(0)
    expect(selectStrategies('可转债', '暂停转股', '5')[0]).toMatchObject({
      level: '亏损或落后', sources: [306], metric: { days: 5, net: -0.06 },
    })
    expect(selectStrategies('', 'L-306', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '电网订单', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [305], metric: { days: 10, net: -0.254 },
    })
    expect(selectStrategies('', 'L-305', '5')).toHaveLength(0)
    expect(selectStrategies('期货期权', '季度合约', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [304], metric: { days: 10, net: 0.072 },
    })
    expect(selectStrategies('', 'L-304', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '复牌', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [303], metric: { days: 10, net: -0.75 },
    })
    expect(selectStrategies('', 'L-303', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', '欧洲央行', 'evidence')[0]).toMatchObject({
      level: '有收益但未过线', sources: [302], metric: { value: '+6.31 基点' },
    })
    expect(selectStrategies('', 'L-302', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-302', '10')).toHaveLength(0)
    expect(selectStrategies('期货期权', '资金费', '10')[0]).toMatchObject({
      level: '观察中', metric: { days: 10, net: 0.265 }, sources: [300, 301, 319, 322, 340],
    })
    expect(selectStrategies('期货期权', 'OKX', '10')[0].sources).toContain(340)
    expect(selectStrategies('可转债', 'L-355', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [355], metric: { label: '全期期望净额', value: '+33.07 元' },
    })
    for (const days of ['5', '10']) expect(selectStrategies('', 'L-355', days)).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-354', 'recent')[0]).toMatchObject({
      level: '观察中', sources: [354, 356, 357, 361, 401], metric: { label: '每次申购期望净额', value: '+6.69 元' },
    })
    expect(selectStrategies('A 股选股', '诉讼和解', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [358], metric: { days: 10, net: 0.523 },
    })
    expect(selectStrategies('', 'L-358', '5')).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-361', 'recent')[0].finding).toContain('9.94%')
    expect(selectStrategies('可转债', 'L-357', 'recent')[0].finding).toContain('4.18%')
    expect(selectStrategies('可转债', '补款', 'evidence')[0].sources).toContain(357)
    expect(selectStrategies('可转债', 'L-356', 'recent')[0].sources).toEqual([354, 356, 357, 361, 401])
    expect(selectStrategies('可转债', 'L-354', '5')).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-354', '10')).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-353', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [353], metric: { label: '五日相对持有', value: '−0.479 个百分点' },
    })
    expect(selectStrategies('可转债', 'L-353', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-352', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [352], metric: { days: 10, net: -0.433 },
    })
    expect(selectStrategies('期货期权', 'L-351', 'recent')[0]).toMatchObject({
      level: '观察中', sources: [267, 271, 268, 287, 290, 326, 351], metric: { value: '+28,511 元' },
    })
    expect(selectStrategies('', '复市量价', 'recent')[0].sources[0]).toBe(267)
    expect(selectStrategies('A 股选股', 'L-350', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [350], metric: { label: '持现金占总预算增量', value: '−4.89 基点' },
    })
    expect(selectStrategies('', 'L-350', '10')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-349', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [349], metric: { label: 'SPY 相对普通日', value: '+1.10 基点' },
    })
    expect(selectStrategies('', 'L-349', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-348', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [348], metric: { days: 10, net: 1.69 },
    })
    expect(selectStrategies('', 'L-348', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', 'L-347', 'recent')[0]).toMatchObject({
      level: '亏损或落后', sources: [347], metric: { label: 'OEF 相对相邻周', value: '−13.85 基点' },
    })
    expect(selectStrategies('', 'L-347', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-346', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [346], metric: { label: '现金方案占总预算增量', value: '+6.43 基点' },
    })
    expect(selectStrategies('', 'L-346', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-345', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [345], metric: { days: 10, net: -2.569 },
    })
    expect(selectStrategies('', 'L-345', '5')).toHaveLength(0)
    expect(selectStrategies('期货期权', 'L-344', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [344], metric: { label: '中证 500 比收盘买平均省', value: '2.71 基点' },
    })
    for (const days of ['5', '10'] as const) {
      expect(selectStrategies('', 'L-344', days)).toHaveLength(0)
    }
    expect(selectStrategies('A 股选股', 'L-343', 'recent')[0]).toMatchObject({
      level: '有收益但未过线', sources: [343], metric: { label: '财报高开户累计增量', value: '+22,260 元' },
    })
    for (const days of ['5', '10'] as const) {
      expect(selectStrategies('', 'L-343', days)).toHaveLength(0)
    }
    expect(selectStrategies('A 股选股', '异动公告', '10')[0]).toMatchObject({
      level: '亏损或落后', sources: [342], metric: { days: 10, net: -2.274 },
    })
    expect(selectStrategies('', 'L-342', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', 'L-341', '10')[0]).toMatchObject({
      level: '有收益但未过线', sources: [341], metric: { days: 10, net: 0.076 },
    })
    expect(selectStrategies('', 'L-341', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-340', 'recent')[0].finding).toContain('21.87')
    expect(selectStrategies('', 'L-300', '5')).toHaveLength(0)
    expect(selectStrategies('期货期权', 'Bybit', 'evidence')[0].sources).toEqual([300, 301, 319, 322, 340])
    expect(selectStrategies('期货期权', 'XRP', '10')[0].sources).toEqual([300, 301, 319, 322, 340])
    expect(selectStrategies('', 'L-322', 'recent')[0].finding).toContain('一笔两小时未平清')
    expect(selectStrategies('', 'L-319', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-301', '10')[0].metric).toEqual({ days: 10, net: 0.265 })
    expect(selectStrategies('A 股选股', '年报问询函', '10')[0]).toMatchObject({
      level: '有收益但未过线', metric: { days: 10, net: 2.39 }, sources: [299],
    })
    expect(selectStrategies('', 'L-299', '5')).toHaveLength(0)
    expect(selectStrategies('海外市场', '亚太休市', 'evidence')[0].level).toBe('亏损或落后')
    expect(selectStrategies('', 'L-298', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-298', '10')).toHaveLength(0)
    expect(selectStrategies('可转债', 'L-297', 'evidence')[0].level).toBe('观察中')
    expect(selectStrategies('', 'L-297', '5')).toHaveLength(0)
    expect(selectStrategies('基金与指数', 'L-296', 'evidence')[0].level).toBe('亏损或落后')
    expect(selectStrategies('', 'L-296', '5')).toHaveLength(0)
    expect(selectStrategies('', 'L-296', '10')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '业绩预增', '10')[0].metric).toEqual({ days: 10, net: -0.102 })
    expect(selectStrategies('', 'L-295', '5')).toHaveLength(0)
    expect(selectStrategies('A 股选股', '填息', '5')[0].metric).toEqual({ days: 5, net: -0.278 })
    expect(selectStrategies('', 'L-294', '10')).toHaveLength(0)
    expect(selectStrategies('可转债', '发行量', 'evidence')[0].sources[0]).toBe(293)
    expect(selectStrategies('可转债', 'L-293', '5')).toHaveLength(0)
    expect(selectStrategies('可转债', '回售', '5')[0].metric).toEqual({ days: 5, net: -0.264 })
    expect(selectStrategies('海外市场', 'VVIX', '5')[0].metric).toEqual({ days: 5, net: 0.03 })
    expect(selectStrategies('', 'L-290', 'evidence')[0].sources[0]).toBe(267)
  })

  it('按复核明细名称找到原策略，展开后可直接查看多份复核', () => {
    render(<StrategyRanking />)
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: '董监高实际买卖核查' } })
    fireEvent.click(screen.getByText(/查看回测依据/))
    expect(screen.getByRole('link', { name: '董监高实际买卖核查' }).getAttribute('href'))
      .toBe(import.meta.env.BASE_URL + 'research/short-term/short-term-volume-2026-12-25/holders/RESULTS.html')
    fireEvent.change(search, { target: { value: 'L-233' } })
    fireEvent.click(screen.getByText(/查看回测依据/))
    for (const name of ['L-233 交互图', '公告独立复核', '三组对照复算']) {
      expect(screen.getByRole('link', { name })).toBeTruthy()
    }
  })

  it('概览按组计数，筛选后只点亮匹配的组，同期限净收益条的零轴和刻度不变', () => {
    const { container } = render(<StrategyRanking />)
    expect(screen.getByRole('link', { name: '分类总览与下载' }).getAttribute('href'))
      .toBe(import.meta.env.BASE_URL + 'research/short-term/short-term-index.html')
    const lit = () => container.querySelectorAll('.sr-ticks [data-lit=true]').length
    expect(lit()).toBe(catalog.length)
    expect(container.querySelector('.sr-return')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '观察中 11' }))
    expect(lit()).toBe(11)
    fireEvent.click(screen.getByRole('button', { name: '全部 125' }))
    fireEvent.change(screen.getByLabelText('排序方式'), { target: { value: '10' } })
    const width = () => screen.getByText('+1.81%').parentElement!.querySelector('.sr-positive')!.getAttribute('width')!
    const globalWidth = width()
    expect(Number.parseFloat(globalWidth)).toBeCloseTo(50 * 1.81 / 3.746)
    fireEvent.change(screen.getByLabelText('策略分类'), { target: { value: 'A 股选股' } })
    expect(width()).toBe(globalWidth)
    expect(screen.getByText('+2.39%')).toBeTruthy()
    expect(screen.getByText('+1.69%')).toBeTruthy()
    expect(container.querySelectorAll('.sr-negative')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: /展开其余/ }))
    expect(screen.getByText('+0.252%')).toBeTruthy()
    expect(container.querySelectorAll('.sr-negative')).toHaveLength(14)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'L-289' } })
    expect(lit()).toBe(1)
    expect(container.querySelector('.sr-positive')).toBeNull()
  })

  it('展开后按市场、期限和结论交叉筛选，空结果可一键恢复', () => {
    render(<StrategyRanking />)
    const count = () => document.querySelectorAll('.sr-entry').length
    expect(count()).toBe(11)
    fireEvent.click(screen.getByRole('button', { name: /展开其余/ }))
    expect(count()).toBe(catalog.length)
    fireEvent.change(screen.getByLabelText('策略分类'), { target: { value: 'A 股选股' } })
    fireEvent.change(screen.getByLabelText('排序方式'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /亏损或落后/ }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '龙虎榜' } })
    expect(count()).toBe(1)
    const group = within(document.querySelector<HTMLElement>('.sr-entry')!)
    expect(group.getByText('−0.715%')).toBeTruthy()
    fireEvent.click(group.getByText(/查看回测依据/))
    expect(group.getByRole('link', { name: /L-289.*龙虎榜/ }).getAttribute('href'))
      .toBe(import.meta.env.BASE_URL + 'research/short-term/short-term-seats-2026-12-27/RESULTS.html')
    fireEvent.click(screen.getByRole('button', { name: /观察中/ }))
    fireEvent.click(screen.getByRole('button', { name: /清除筛选/ }))
    expect(count()).toBe(11)
    expect(screen.getByText('春节六日做多中证 500、做空沪深 300')).toBeTruthy()
  })
})
