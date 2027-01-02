import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
// @ts-expect-error 登记簿使用 Node 解析器
import { buildRegistry } from '../../scripts/lib/research-registry.mjs'
import { derive } from '../../scripts/lib/cbond-forward.mjs'
import { ALERTS, alertsEnvelope, BACKTEST, FORWARD, NEXT, OLD } from '../features/cbond-guide/fixtures'
import { bondLedger, bondRecord } from '../features/strategy-health/cbondDecision.fixtures'
import { resetDataJsonCache } from '../utils/dataJson'
import CbondGuide from './CbondGuide'

const FAIL = () => new Response(null, { status: 404 })
const JSON_RESPONSE = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
const envelope = <T extends { asOf: string }>(data: T) => ({
  ...data, schemaVersion: 1, source: [{ id: 'test', url: null, fetchedAt: null }],
  calendar: 'cn', frequency: 'daily', expectedLagDays: 3, units: {}, currency: null,
  generatedAt: `${data.asOf}T09:00:00Z`,
})
function guideLedger(asOf: string, includesNext = asOf >= NEXT.rankDate) {
  const base = bondLedger('cbond', asOf)
  const picks = [...OLD.picks, ...NEXT.picks]
  const ledger = {
    ...base,
    rankings: includesNext ? [OLD, NEXT] : [OLD],
    bonds: Object.fromEntries(picks.map(([code, name]) => [code, { name, rates: [] }])),
    prices: base.prices.map(([day]) => [day, Object.fromEntries(picks.map(([code, , price]) => [code, price]))]),
  }
  return envelope({ ...ledger, ...derive(ledger) })
}
const CYCLE = guideLedger('2026-12-31')
const CYCLE_ALERTS = alertsEnvelope({ ...ALERTS, asOf: NEXT.rankDate, checkedAt: NEXT.recordedAt, generatedAt: NEXT.recordedAt })
const readResearch = (file: string) => readFileSync(`docs/research/${file}`, 'utf8')
const digest = (source: string) => createHash('sha256').update(source).digest('hex')
const ledgerText = readResearch('LEDGER.md')
const studiesText = readResearch('short-term-studies.csv')
const registered = buildRegistry(ledgerText, studiesText, { fileExists: existsSync })
const registry = {
  registryVersion: 3, ledgerSha256: digest(ledgerText), studiesSha256: digest(studiesText), status: 'complete',
  rows: registered.rows.filter(({ id }: { id: string }) => ['L-093', 'L-157'].includes(id)),
}

function marketResponse(expensive: boolean) {
  const date = '2026-12-04'
  const [medPrice, medPremium, medDoubleLow] = expensive ? [119, 62.6, 191.7] : [99, 15, 114]
  const history = [
    ...Array.from({ length: 7 }, (_, i) => [`2018-01-0${i + 2}`, 110, 30, 140, 300]),
    [date, medPrice, medPremium, medDoubleLow, 379],
  ]
  const pct = expensive ? 100 : 12.5
  return JSON_RESPONSE({
    schemaVersion: 1, asOf: date, generatedAt: '2026-12-04T12:00:00Z', source: [{ id: 'eastmoney', url: null, fetchedAt: null }], history,
    latest: { date, medPrice, medPremium, medDoubleLow, n: 379, pctPrice: pct, pctPremium: pct, pctDoubleLow: pct },
  })
}

function mockData(overrides: { forward?: () => Response; alerts?: () => Response; backtest?: () => Response; market?: () => Response; registry?: () => Response | Promise<Response> } = {}) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('cbond-forward/l093.json')) return overrides.forward?.() ?? JSON_RESPONSE(guideLedger('2026-12-04'))
    if (url.includes('cbond-guide/alerts.json')) return overrides.alerts?.() ?? JSON_RESPONSE(alertsEnvelope())
    if (url.includes('cbond-guide/backtest.json')) return overrides.backtest?.() ?? JSON_RESPONSE(BACKTEST)
    if (url.includes('cbond-guide/market.json')) return overrides.market?.() ?? marketResponse(true)
    if (url.includes('research-registry.json')) return overrides.registry?.() ?? JSON_RESPONSE(registry)
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const open = () => render(<MemoryRouter><CbondGuide /></MemoryRouter>)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-07T09:00:00Z'))
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  resetDataJsonCache()
})

describe('操作指南', () => {
  it('读数未返回时显示加载状态', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    open()
    expect(screen.getByText(/名单正在读取/)).toBeTruthy()
  })

  it('前推记录失败时保留研究回测并显示安全提示', async () => {
    mockData({ forward: FAIL })
    open()
    expect(await screen.findByText(/名单数据尚未发布/)).toBeTruthy()
    expect(await screen.findByText('小资金整手回测')).toBeTruthy()
    expect(screen.getByText('10.00%')).toBeTruthy()
    expect(screen.getByText('+5.22 个百分点')).toBeTruthy()
    expect(screen.getByText('只换不调（偏离规则的做法）').closest('details')?.open).toBe(false)
    expect(screen.queryByText(/模拟目标张数表/)).toBeNull()
  })

  it('提醒 404 时保留有效名单预览，整表停用数量', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: FAIL })
    open()
    expect(await screen.findByText(/开始模拟换仓，窗口到 1 月 6 日/)).toBeTruthy()
    expect(await screen.findByText(/赎回核查数据尚未发布/)).toBeTruthy()
    expect(screen.getByText('甲转债')).toBeTruthy()
    expect(screen.queryByText(/模拟目标张数表/)).toBeNull()
    expect(screen.queryByText(/^\d+ 张$/)).toBeNull()
  })

  it.each([
    { asOf: '2027-01-05' },
    { generatedAt: '2027-01-04T06:01:00Z' },
  ])('公告时间异常 %j 时停用张数并保留已发布公告', async overrides => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(alertsEnvelope({ ...CYCLE_ALERTS.data, ...overrides })) })
    open()
    expect(await screen.findByText(/相关转债暂停张数试算/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '看公告提醒' })).toBeTruthy()
    expect(screen.getByText('甲转债')).toBeTruthy()
    expect(screen.queryByText(/模拟目标张数表/)).toBeNull()
  })

  it.each([
    ['名单结构可读但未通过前推复核', { ...CYCLE, params: { ...CYCLE.params, cashAnnual: 0 } }, registry, /现金利率不符/],
    ['持仓投影被改写', { ...CYCLE, holdings: [] }, registry, /模型持仓或分期与前推账本不一致/],
    ['缺少第二条 L-093 登记', CYCLE, { ...registry, rows: registry.rows.filter(({ key }: { key: string }) => key !== 'L-093#2') }, /缺少登记 L-093#2/],
    ['登记来源不完整', CYCLE, { ...registry, studiesSha256: null }, /来源标记不完整/],
  ])('%s 时仅保留名单与风险提示', async (_, forward, registration, reason) => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(forward), alerts: () => JSON_RESPONSE(CYCLE_ALERTS), registry: () => JSON_RESPONSE(registration) })
    open()

    expect(await screen.findByText(reason)).toBeTruthy()
    expect(screen.getByText('甲转债')).toBeTruthy()
    expect(screen.getByRole('link', { name: '看公告提醒' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '看每月名单和模拟账' })).toBeTruthy()
    expect(screen.queryByText(/模拟目标张数表|开始模拟换仓/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    expect(screen.queryByText(/模拟买入 \/ 新入名单|模拟卖出 \/ 退出名单/)).toBeNull()
  })

  it('重新核对登记时立即撤下旧试算，登记读取失败后继续停用', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    let conclude: (response: Response) => void = () => {}
    const recheck = new Promise<Response>(resolve => { conclude = resolve })
    const registration = vi.fn<() => Response | Promise<Response>>()
      .mockReturnValueOnce(JSON_RESPONSE(registry))
      .mockReturnValue(recheck)
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS), registry: registration })
    open()

    expect(await screen.findByText(/模拟目标张数表/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    expect(screen.queryByText(/模拟目标张数表/)).toBeNull()
    expect(screen.getByRole('region', { name: '先看这里：有转债发了公告' })).toBeTruthy()
    expect(await screen.findByText(/正在核对前推记录/)).toBeTruthy()
    expect(await screen.findByRole('link', { name: '看公告提醒' })).toBeTruthy()

    await act(async () => conclude(FAIL()))
    expect(await screen.findByText(/登记簿暂时无法读取/)).toBeTruthy()
    expect(screen.queryByText(/模拟目标张数表/)).toBeNull()
    expect(screen.getByRole('link', { name: '看公告提醒' })).toBeTruthy()
  })

  it.each([
    ['前推不成立', { poor: true }, /前推不成立.*暂停新增指导/],
    ['漏记过多，只描述不判定', { misses: 8 }, /漏记过多，只描述不判定.*暂停新增指导/],
    ['前推确认', {}, /前推确认.*仅供模拟/],
  ])('展示已复核的判定「%s」及对应边界', async (_, options, message) => {
    const date = '2029-12-03'
    vi.setSystemTime(new Date(date + 'T10:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(envelope({ ...bondRecord('cbond', date, options), asOf: date })) })
    open()
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.getByRole('link', { name: '看每月名单和模拟账' })).toBeTruthy()
  })

  it.each([
    ['<html>回退页面</html>', /站点暂未返回数据/],
    ['{broken', /数据无法识别/],
  ])('分别提示 HTML 回退与坏数据', async (body, text) => {
    mockData({ alerts: () => new Response(body, { headers: { 'content-type': 'text/html' } }) })
    open()
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('讲清原理与规则：月中「你在这里」在第一步，问答直接回答「双低时才买吗」，逐年成绩领先 6 年', async () => {
    mockData()
    open()
    await screen.findByText(/模型当前不用换仓/)
    const steps = within(screen.getByRole('region', { name: '今天要做什么' })).getByRole('list', { name: '每个月的节奏' })
    const current = within(steps).getAllByRole('listitem').find(li => li.getAttribute('aria-current') === 'step')
    expect(current?.textContent).toContain('平时')
    expect(within(current!).getByText('你在这里')).toBeTruthy()
    expect(screen.getAllByText('你在这里')).toHaveLength(1)
    expect(within(screen.getByRole('region', { name: '今天要做什么' })).getByText(/还有 \d+ 个交易日/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: '双低想挑什么样的转债' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '买卖规则，就这几条' })).toBeTruthy()
    expect(screen.getByText('是等到「双低」的时候才买吗？')).toBeTruthy()
    expect(screen.getByText(/双低是模型的选债标准/)).toBeTruthy()
    expect(screen.getByText('2018–2026 逐年回测：明显领先 6 年、落后 2 年、接近 1 年')).toBeTruthy()
    expect(screen.getByText(/的名单里，.+收盘 .+ ≈ /)).toBeTruthy()
    expect(screen.getByRole('link', { name: '看公告提醒' }).getAttribute('href')).toBe('#cg-urgent')
  })

  it.each([
    [true, '截至 2026-12-04 收盘，转债整体很贵', '191.7'],
    [false, '截至 2026-12-04 收盘，转债整体便宜', '114'],
  ])('按当前数据判断市场位置（高位 %s）', async (expensive, conclusion, value) => {
    mockData({ market: () => marketResponse(expensive) })
    open()
    const market = within(screen.getByRole('region', { name: '转债市场现在在什么位置' }))
    expect((await market.findByText(conclusion, { exact: false })).closest('p')?.textContent).toContain(value)
    // 默认看溢价率，可切到价格、双低值
    expect(market.getByRole('img', { name: /转股溢价率中位数走势/ })).toBeTruthy()
    fireEvent.click(market.getByRole('button', { name: '双低值' }))
    expect(market.getByRole('img', { name: /双低值中位数走势/ })).toBeTruthy()
    fireEvent.click(market.getByRole('button', { name: '价格' }))
    expect(market.getByRole('img', { name: /价格中位数走势/ })).toBeTruthy()
    fireEvent.click(screen.getByText('现在是好时候开始吗？'))
    expect(screen.getByText(/名单里的转债也可能一起跌/)).toBeTruthy()
  })

  it('市场行情缺失时保留操作指南，并说明稍后再看', async () => {
    mockData({ market: FAIL })
    open()
    const market = within(screen.getByRole('region', { name: '转债市场现在在什么位置' }))
    expect(await market.findByText(/市场行情暂时看不到/)).toBeTruthy()
    expect(await screen.findByText(/模型当前不用换仓/)).toBeTruthy()
  })

  it('月末收盘前点亮第二步，并提示下一个交易日模拟换仓', async () => {
    vi.setSystemTime(new Date('2026-12-31T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(guideLedger('2026-12-30')) })
    open()
    await screen.findByText(/是月末最后一个交易日/)
    const card = within(screen.getByRole('region', { name: '今天要做什么' }))
    expect(card.getByText('你在这里').closest('li')?.textContent).toContain('月末出名单')
    expect(card.getByText('离模拟换仓还有 1 个交易日。')).toBeTruthy()
  })

  it('换仓日「你在这里」移到第三步', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    open()
    await screen.findByText(/开始模拟换仓，窗口到 1 月 6 日/)
    const steps = screen.getByRole('list', { name: '每个月的节奏' })
    const current = within(steps).getAllByRole('listitem').find(li => li.getAttribute('aria-current') === 'step')
    expect(current?.textContent).toContain('下一个交易日')
  })

  it('成交日中午还在等名单：讲清到点没出就不换，且不点亮任何一步', async () => {
    vi.setSystemTime(new Date('2027-01-04T05:15:00Z'))
    mockData({ forward: () => JSON_RESPONSE(guideLedger('2026-12-31', false)) })
    open()
    await screen.findByText(/新名单还没出来/)
    expect(screen.getByText(/模型本期沿用上期名单/)).toBeTruthy()
    const steps = screen.getByRole('list', { name: '每个月的节奏' })
    expect(within(steps).queryByText('你在这里')).toBeNull()
  })

  it('小资金回测缺失时省略该段，其他内容照常显示', async () => {
    mockData({ backtest: FAIL })
    open()
    expect(await screen.findByText(/模型当前不用换仓/)).toBeTruthy()
    expect(screen.queryByText('小资金整手回测')).toBeNull()
    expect(screen.getByText('这套方法靠谱吗')).toBeTruthy()
  })

  it.each([
    ['2026-12-23T06:59:00Z', '最后卖出日是 12 月 23 日。', '12 月 28 日（下周一）收盘前要转成股票。不转只能拿回每张 100.19 元。怎么转股，问券商。没买过就不用管。'],
    ['2026-12-26T04:00:00Z', '卖出期限已过。', '12 月 28 日（下周一）收盘前要转成股票。不转只能拿回每张 100.19 元。'],
    ['2026-12-28T01:00:00Z', '卖出期限已过。', '今天（12 月 28 日）收盘前要转成股票。'],
    ['2026-12-28T07:00:00Z', '卖出和转股期限都已过。', '最后转股日是 12 月 28 日。请向券商核对后续安排。'],
    ['2026-12-29T02:00:00Z', '卖出和转股期限都已过。', '最后转股日是 12 月 28 日。请向券商核对后续安排。'],
  ])('按北京时间先提醒持有人（%s）', async (at, deadline, next) => {
    vi.setSystemTime(new Date(at))
    mockData()
    open()
    const card = await screen.findByTestId('cg-plain')
    await waitFor(() => expect(card.querySelector('h3')?.textContent).toBe('若你持有广核转债，' + deadline))
    expect(card.textContent).toContain(next)
    if (at >= '2026-12-28T07') expect(card.textContent).not.toContain('要转成股票')
  })

  it('停止交易的券写停牌前最后价格，不写成当天收盘价', async () => {
    vi.setSystemTime(new Date('2026-12-26T04:00:00Z'))
    const prices = [...FORWARD.prices!, ['2026-12-23', { '127110': 130 }], ['2026-12-25', { '127110': 130 }]]
    mockData({ forward: () => JSON_RESPONSE({ ...FORWARD, prices }) })
    open()
    const row = (await screen.findByText('广核转债')).closest('li')!
    await waitFor(() => expect(row.textContent).toContain('12 月 23 日停止交易最后价格 130.000 元/张'))
    expect(row.textContent).not.toContain('收盘参考')
    expect(screen.getByTestId('cg-plain').textContent).toContain('停止交易前是每张 130 元（12 月 23 日）。')
  })

  it('没有公告时先给月度安排', async () => {
    const clear = { ...ALERTS, bonds: Object.fromEntries(Object.entries(ALERTS.bonds).map(([code, bond]) => [code, { ...bond, status: 'clear' as const }])) }
    mockData({ alerts: () => JSON_RESPONSE(alertsEnvelope(clear)) })
    open()
    const card = await screen.findByTestId('cg-plain')
    expect(within(card).getByRole('heading', { name: '模型处于持有期' })).toBeTruthy()
    expect(card.textContent).toContain('模型当前不用换仓')
    expect(within(card).queryByRole('link', { name: '看公告提醒' })).toBeNull()
  })

  it('平时就写清下次从哪天开始换、最晚哪天换完', async () => {
    mockData()
    open()
    const card = await screen.findByTestId('cg-plain')
    expect(card.textContent).toContain('2027-01-04（周一） 开始模拟换仓，窗口到 1 月 6 日收盘（15:00）结束。')
  })

  it('广核红条列出确切日期、最后转股日期、原公告与赎回价；长海到期兑付排在后面、不告急', async () => {
    mockData()
    open()
    const region = await screen.findByRole('region', { name: '先看这里：有转债发了公告' })
    const [urgent] = within(region).getAllByRole('alert')
    expect(urgent.className).toBe('cg-danger')
    expect(urgent.textContent).toContain('广核转债（127110）：已公告强赎')
    expect(urgent.textContent).toContain('2026-12-23（周三）')
    expect(urgent.textContent).toContain('2026-12-28（周一）')
    expect(urgent.textContent).toContain('100.19 元/张（含税）')
    expect(urgent.textContent).toContain('公告最后交易日')
    expect(urgent.textContent).toContain('最后转股日')
    expect(urgent.textContent).not.toContain('15:00 前可卖出')
    expect(within(urgent).getByRole('link', { name: '查看公告' }).getAttribute('href')).toBe(ALERTS.bonds['127110'].officialUrl)
    const maturity = within(region).getByRole('note')
    expect(maturity.textContent).toContain('长海转债（123091）：到期赎回')
    expect(maturity.textContent).toContain('到期兑付')
    expect(maturity.textContent).not.toContain('不用急')
    expect(within(region).getAllByRole('alert')).toHaveLength(1)
  })

  it('到期最后交易日当天标明公告日口径，不保证仍可卖出', async () => {
    vi.setSystemTime(new Date('2026-12-17T02:00:00Z'))
    mockData()
    open()
    const maturity = within(await screen.findByRole('region', { name: '先看这里：有转债发了公告' })).getByRole('note')
    expect(maturity.textContent).toContain('长海转债（123091）：到期赎回')
    expect(maturity.textContent).toContain('按公告，今天是最后交易日')
    expect(maturity.textContent).toContain('能否交易以盘面与公告为准')
    expect(maturity.textContent).not.toContain('不用急')
    expect(maturity.textContent).not.toContain('还可卖出')
  })

  it('局部未知只禁对应行；切换模式后给出退出、新入、续持预览', async () => {
    vi.setSystemTime(new Date('2027-01-04T06:00:00Z'))
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    open()
    expect(await screen.findByText('目标张数表', { exact: false })).toBeTruthy()
    expect(screen.getByText('乙转债').closest('li')?.textContent).toContain('待核实')
    expect(screen.getByText('乙转债').closest('li')?.textContent).not.toMatch(/\d+ 张/)
    expect(screen.getByText('甲转债').closest('li')?.textContent).toMatch(/\d+ 张/)
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    expect(screen.getByLabelText('可用现金（元）')).toBeTruthy()
    expect(screen.getByText(/卖出 \/ 退出名单/)).toBeTruthy()
    expect(screen.getByText(/买入 \/ 新入名单/)).toBeTruthy()
    expect(screen.queryByText(/^\d+ 张$/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '模拟从零开始' }))
    const capital = screen.getByLabelText('专项资金（元）')
    expect(capital).toBeTruthy()
    fireEvent.change(capital, { target: { value: '30000' } })
    expect(within(screen.getByRole('region', { name: '你的情况' })).getByText(/四分之一资金留在现金/)).toBeTruthy()
  })

  it('localStorage 读写抛错时仍能切换模式和继续输入', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage unavailable') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage unavailable') })
    mockData()
    open()
    await screen.findByText(/模型当前不用换仓/)
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    const cash = screen.getByLabelText('可用现金（元）') as HTMLInputElement
    fireEvent.change(cash, { target: { value: '2000' } })
    expect(cash.value).toBe('2000')
  })

  it('手动刷新与回前台都重新请求五份数据', async () => {
    const fetch = mockData()
    open()
    await screen.findByText(/模型当前不用换仓/)
    expect(fetch).toHaveBeenCalledTimes(5)
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(10))
    await screen.findByText(/模型当前不用换仓/)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(15))
    visibility.mockRestore()
  })

  it('到点不用刷新就改成「模拟换仓窗口内」，个人清单保留', async () => {
    mockData({ forward: () => JSON_RESPONSE(CYCLE), alerts: () => JSON_RESPONSE(CYCLE_ALERTS) })
    // 控制系统钟和定时器，保留真实计时以完成异步数据读取。
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2027-01-04T06:59:59.950Z'))
    open()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('目标张数表', { exact: false })).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    expect(screen.getByText(/模拟窗口到 1 月 6 日/)).toBeTruthy()
    expect(screen.getByText('甲转债').closest('li')?.textContent).toMatch(/\d+ 张/)
  })

  it('顶部卡片用大白话说结论，说明部分默认收起且每块有一句结果', async () => {
    mockData()
    open()
    const card = await screen.findByTestId('cg-plain')
    expect(within(card).getByRole('heading', { name: '若你持有广核转债，最后卖出日是 12 月 23 日。' })).toBeTruthy()
    await waitFor(() => expect(card.textContent).toContain('公告提醒2 只发了公告'))
    await waitFor(() => expect(card.textContent).toContain('转债贵不贵很贵'))
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds.map(d => d.parentElement!.id)).toEqual(['cg-market', 'cg-calendar', 'cg-intro', 'cg-beginner', 'cg-why', 'cg-rules', 'cg-faq', 'cg-record', 'cg-closing'])
    expect(folds.every(d => !d.open)).toBe(true)
    expect(document.querySelector('#cg-market .pf-plain')?.textContent).toBe('现在很贵：按价格和溢价合起来的分数，2018 年以来有 100% 的交易日不比现在贵。')
  })

  it('点页内目录直接打开对应的收起块', async () => {
    mockData()
    open()
    await screen.findByTestId('cg-plain')
    const nav = within(screen.getByRole('navigation', { name: '本页目录' }))
    for (const [label, id] of [['市场位置', 'cg-market'], ['原理', 'cg-why'], ['过去成绩', 'cg-record']]) {
      fireEvent.click(nav.getByRole('link', { name: label }))
      expect(document.querySelector<HTMLDetailsElement>(`#${id} > details`)!.open).toBe(true)
    }
  })

  it('名单和行情读不到时，不给「不用换仓」或贵贱结论', async () => {
    mockData({ forward: FAIL, market: FAIL })
    open()
    expect(await screen.findByText(/名单数据尚未发布/)).toBeTruthy()
    expect(screen.queryByTestId('cg-plain')).toBeNull()
    await waitFor(() => expect(document.querySelector('#cg-market .pf-plain')?.textContent).toBe('行情这会儿读不到，换仓安排不受影响。'))
  })

  it('读取中不出结论卡片', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    open()
    expect(screen.queryByTestId('cg-plain')).toBeNull()
    expect(document.querySelector('#cg-market .pf-plain')?.textContent).toBe('行情还在读取。')
  })
})

describe('换仓窗口（1 月 4 日开始，最晚 1 月 6 日收盘）', () => {
  const clear = alertsEnvelope({
    ...CYCLE_ALERTS.data,
    bonds: Object.fromEntries(Object.keys(ALERTS.bonds).map(code => [code, { name: ALERTS.bonds[code].name, status: 'clear' as const }])),
    coverage: { ...ALERTS.coverage, failed: [] },
  })
  // 成交日收盘数据到了以后：holdings 已换成新名单，旧持仓只能从上一期名单取
  const AFTER = guideLedger('2027-01-04')
  const at = (time: string, forward: unknown = AFTER, alerts: unknown = alertsEnvelope({
    ...clear.data, checkedAt: time, generatedAt: time, asOf: time.slice(0, 10),
  })) => {
    vi.setSystemTime(new Date(time))
    mockData({ forward: () => JSON_RESPONSE(forward), alerts: () => JSON_RESPONSE(alerts) })
    open()
    return screen.findByTestId('cg-plain')
  }

  it.each([
    ['2027-01-04T11:00:00+08:00', CYCLE, '今天是模拟换仓日', '窗口到 1 月 6 日收盘（15:00）结束'],
    ['2027-01-04T15:01:00+08:00', CYCLE, '模拟换仓窗口内', '模拟窗口到 1 月 6 日收盘（15:00）结束。'],
    ['2027-01-05T11:00:00+08:00', AFTER, '模拟换仓窗口内', '模拟窗口到 1 月 6 日收盘（15:00）结束'],
    ['2027-01-06T14:59:00+08:00', AFTER, '模拟换仓窗口内', '模拟窗口到 1 月 6 日收盘（15:00）结束'],
    ['2027-01-06T15:01:00+08:00', AFTER, '模型处于持有期', '模型当前不用换仓'],
  ])('%s', async (time, forward, title, text) => {
    const card = await at(time, forward)
    expect(within(card).getByRole('heading', { name: title })).toBeTruthy()
    expect(card.textContent).toContain(text)
  })

  it.each([
    ['收盘数据未到', CYCLE],
    ['收盘数据已到', AFTER],
  ])('第 2 天仍能看到要卖的旧债、要买的新债，并按实际持仓换算张数（%s）', async (_, forward) => {
    await at('2027-01-05T11:00:00+08:00', forward)
    fireEvent.click(screen.getByRole('button', { name: '我已经有仓位' }))
    fireEvent.change(screen.getByLabelText('可用现金（元）'), { target: { value: '50000' } })
    for (const input of screen.getAllByRole('spinbutton').filter(el => el.closest('.cg-positions'))) {
      const old = /广核|长海/.test(input.closest('label')!.textContent!)
      fireEvent.change(input, { target: { value: old ? '100' : '0' } })
    }
    const list = within(screen.getByRole('region', { name: '清单' }))
    const sell = within(list.getByRole('heading', { name: /卖出 \/ 退出名单/ }).closest('section')!)
    expect(sell.getByText('广核转债').closest('li')?.textContent).toMatch(/卖出100 张/)
    expect(sell.getByText('长海转债')).toBeTruthy()
    // 卖出成交后把旧债改成 0 张，买入张数随之给出
    for (const input of screen.getAllByRole('spinbutton').filter(el => el.closest('.cg-positions'))) {
      fireEvent.change(input, { target: { value: '0' } })
    }
    const buy = within(list.getByRole('heading', { name: /买入 \/ 新入名单/ }).closest('section')!)
    expect(buy.getByText('甲转债').closest('li')?.textContent).toMatch(/买入\d+ 张/)
  })

  it('换成新名单后，没卖掉的旧债有公告仍然提醒；窗口过了才撤下', async () => {
    await at('2027-01-05T11:00:00+08:00', AFTER, CYCLE_ALERTS)
    expect(within(screen.getByRole('region', { name: '先看这里：有转债发了公告' })).getByText(/广核转债（127110）/)).toBeTruthy()
    cleanup()
    resetDataJsonCache()
    await at('2027-01-06T15:01:00+08:00', AFTER, CYCLE_ALERTS)
    expect(screen.queryByRole('region', { name: '先看这里：有转债发了公告' })).toBeNull()
  })
})

describe('默认资金跟着「我的策略」的总本金', () => {
  const input = async () => {
    const clear = { ...ALERTS, bonds: Object.fromEntries(Object.entries(ALERTS.bonds).map(([code, bond]) => [code, { ...bond, status: 'clear' as const }])) }
    mockData({ alerts: () => JSON_RESPONSE(alertsEnvelope(clear)) })
    open()
    await screen.findByText(/模型当前不用换仓/)
    return (screen.getByLabelText('专项资金（元）') as HTMLInputElement).value
  }

  it('没填总本金：5 万元，不写比例说明', async () => {
    expect(await input()).toBe('50000')
    expect(screen.queryByText(/按你填的总本金/)).toBeNull()
  })

  it('填了 5 万：只算 5,000 元，说明不够买', async () => {
    localStorage.setItem('owner-plan-domestic-wan', '5')
    expect(await input()).toBe('5000')
    expect(screen.getByText('按你填的总本金 5 万的 10% 算。')).toBeTruthy()
    expect(screen.queryByText(/模拟资金凑不齐/)).toBeNull()
  })

  it('填了 100 万：按 10 万元算', async () => {
    localStorage.setItem('owner-plan-domestic-wan', '100')
    expect(await input()).toBe('100000')
    expect(screen.getByText('按你填的总本金 100 万的 10% 算。')).toBeTruthy()
  })

  it('没改过资金时，总本金改了跟着变；自己改过就用自己的', async () => {
    localStorage.setItem('owner-plan-domestic-wan', '100')
    expect(await input()).toBe('100000')
    cleanup()
    resetDataJsonCache()
    localStorage.setItem('owner-plan-domestic-wan', '200')
    expect(await input()).toBe('200000')
    fireEvent.change(screen.getByLabelText('专项资金（元）'), { target: { value: '80000' } })
    expect(screen.queryByText(/按你填的总本金/)).toBeNull()
    cleanup()
    resetDataJsonCache()
    expect(await input()).toBe('80000')
  })

  it('模拟资金不足时写明最少要多少', async () => {
    localStorage.setItem('owner-plan-domestic-wan', '1')
    expect(await input()).toBe('1000')
    expect(screen.getByText(/^模拟资金凑不齐 2 只，最少约要 [\d,]+ 元。$/)).toBeTruthy()
  })
})
