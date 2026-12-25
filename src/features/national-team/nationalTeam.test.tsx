// @ts-ignore 测试在 Node 中运行
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import NationalTeam from '../../pages/NationalTeam'
import { changeRate, formatChange, formatShares, formatYuan, shortPeriod } from './format'
import type { NtMeta, StockRow } from './types'
import { datasetPayload } from '../../utils/datasetEnvelope'

const read = <T,>(file: string): T => JSON.parse(readFileSync(resolve('public/data/national-team', file), 'utf8')) as T
const meta = read<NtMeta>('meta.json')
// 统一外壳：数组文件的载荷在 data
const stocks = datasetPayload<StockRow[]>(read('stocks.json'))

beforeAll(() => {
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const file = String(url).split('/data/national-team/')[1]
    return { ok: true, json: async () => read(file) } as Response
  }))
})
afterEach(() => cleanup())
const renderAt = (path = '/invest/national-team') => render(<MemoryRouter initialEntries={[path]}><NationalTeam /></MemoryRouter>)

describe('格式化', () => {
  it('金额、股数、变化率', () => {
    expect(formatYuan(5.6e12)).toBe('5.60 万亿')
    expect(formatYuan(2.5e10)).toBe('250 亿')
    expect(formatYuan(3.4e8)).toBe('3.4 亿')
    expect(formatYuan(null)).toBe('—')
    expect(formatShares(2.5e8)).toBe('2.50 亿股')
    expect(formatChange(changeRate(120, 100))).toBe('+20.0%')
    expect(formatChange(changeRate(80, 100))).toBe('-20.0%')
    expect(formatChange(changeRate(5, null))).toBe('—')
    expect(shortPeriod('2026-06-30')).toBe('26H1')
  })
})

describe('已发布数据自洽', () => {
  it('个股数与总市值与 meta 一致，机构组都在定义里', () => {
    expect(stocks.length).toBe(meta.numStocks)
    const sum = stocks.reduce((a, s) => a + s.mv, 0)
    expect(Math.abs(sum - meta.totalMv) / meta.totalMv).toBeLessThan(0.0001)
    const defs = new Set(meta.groupDefs.map(g => g.id))
    for (const s of stocks) for (const g of s.groups) expect(defs.has(g), s.c).toBe(true)
  })

  it('不含已知误伤的持有人（中证金融类产品、同名私募等）', () => {
    const bad = /中证金融|证金私客|国新宏盛|徐国新|致衍梧桐树|博海汇金|嘉实中证/
    for (const s of stocks) for (const h of s.holders) expect(bad.test(h.h), `${s.c} ${h.h}`).toBe(false)
  })

  it('个股市值等于各持有人市值之和', () => {
    for (const s of stocks.slice(0, 200)) {
      const sum = s.holders.reduce((a, h) => a + h.mv, 0)
      expect(Math.abs(sum - s.mv), s.c).toBeLessThanOrEqual(2)
    }
  })

  it('报告期升序且最新期是 meta.reportDate', () => {
    expect([...meta.periods].sort()).toEqual(meta.periods)
    expect(meta.periods[meta.periods.length - 1]).toBe(meta.reportDate)
  })

  it('增减榜仅含持股数变动超 1% 的个股；机构市值之和≈总市值', () => {
    const changes = read<{ increased: { c: string }[]; decreased: { c: string }[] }>('changes.json')
    const upSet = new Set(changes.increased.map(s => s.c))
    const downSet = new Set(changes.decreased.map(s => s.c))
    for (const s of stocks) {
      if (s.numPrev == null || s.isNew) continue
      const rate = (s.num - s.numPrev) / s.numPrev
      if (rate > 0.01) expect(upSet.has(s.c), s.c).toBe(true)
      else if (rate > 0) expect(upSet.has(s.c), s.c).toBe(false)
      if (rate < -0.01) expect(downSet.has(s.c), s.c).toBe(true)
      else if (rate < 0) expect(downSet.has(s.c), s.c).toBe(false)
    }
    const groupSum = meta.groups.reduce((a, g) => a + g.mv, 0)
    expect(Math.abs(groupSum - meta.totalMv) / meta.totalMv).toBeLessThan(0.0001)
  })
})

describe('国家队持仓页面', () => {
  it('默认总览：报告期、关键数字、机构与行业榜', async () => {
    renderAt()
    expect(await screen.findByText(meta.reportDate)).toBeTruthy()
    const stats = await screen.findByRole('region', { name: '关键数字' })
    expect(within(stats).getByText('持仓个股')).toBeTruthy()
    expect(within(stats).getByText(`${meta.numStocks} 只`)).toBeTruthy()
    expect(within(stats).getByText(`本期扫描十大流通股东 ${meta.coverage} 只`)).toBeTruthy()
    expect(await screen.findByRole('heading', { name: /按机构/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /按行业/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /本期变动/ }).textContent).toMatch(/超过 1%/)
  })

  it('个股页：搜索、按机构筛选、展开详情看到完整十大流通股东', async () => {
    const target = stocks[0]
    renderAt('/invest/national-team?tab=stocks')
    expect(await screen.findByRole('button', { name: /占总股本/ })).toBeTruthy()
    const search = await screen.findByPlaceholderText('代码或名称')
    fireEvent.change(search, { target: { value: target.c } })
    // 精确输入代码时自动展开详情（从总览榜单跳过来就是这样）
    expect(await screen.findByText('完整十大流通股东')).toBeTruthy()
    await waitFor(() => expect(document.querySelectorAll('.nt-top10 li').length).toBeGreaterThan(0))
    // 再点一次收起
    fireEvent.click(screen.getByRole('button', { name: new RegExp(target.n) }))
    await waitFor(() => expect(screen.queryByText('完整十大流通股东')).toBeNull())
    // 筛选一个不存在的行业时给出空状态
    fireEvent.change(search, { target: { value: '不存在的公司名' } })
    expect(await screen.findByText('没有符合条件的个股。')).toBeTruthy()
  })

  it('双股类持有人能核对两地收盘与折算汇率', async () => {
    const stock = stocks.find(s => s.holders.some(h => h.pricing))!
    const p = stock.holders.find(h => h.pricing)!.pricing!
    renderAt('/invest/national-team?tab=stocks')
    fireEvent.change(await screen.findByPlaceholderText('代码或名称'), { target: { value: stock.c } })
    expect((await screen.findByRole('link', { name: '查看报告' })).parentElement?.textContent).toContain(`每港元折 ${p.hkdCny} 元人民币`)
  })

  it('并列名次的十大流通股东也能展开且条目数完整', async () => {
    const top10 = datasetPayload<Record<string, { rank: number; holder: string }[]>>(read('top10.json'))
    const tied = Object.entries(top10).find(([, list]) => new Set(list.map(x => x.rank)).size !== list.length)
    expect(tied, 'fixture 应含并列名次样本').toBeTruthy()
    const [code, list] = tied!
    renderAt(`/invest/national-team?tab=stocks&q=${code}`)
    expect(await screen.findByText('完整十大流通股东')).toBeTruthy()
    await waitFor(() => expect(document.querySelectorAll('.nt-top10 li').length).toBe(list.length))
    expect(screen.getByText(list[0].holder)).toBeTruthy()
    expect(screen.getByText(list.find((x, i) => list.findIndex(y => y.rank === x.rank) !== i)!.holder)).toBeTruthy()
  })

  it('ETF 原件区分实名年报和中报结构，退出前十名不显示清仓或零持有', async () => {
    renderAt('/invest/national-team?tab=etf')
    const note = await screen.findByText(/为什么有了新中报/)
    fireEvent.click(note)
    const links = note.parentElement!.querySelectorAll('a[href*="#page="]')
    expect(links.length).toBe(8)
    expect(screen.getByRole('link', { name: '510300 2026 中报持有人结构' }).getAttribute('href')).toContain('#page=60')
    fireEvent.change(screen.getByLabelText('状态'), { target: { value: 'exited' } })
    const table = screen.getByRole('table')
    expect(table.textContent).toContain('未上榜')
    expect(table.textContent).not.toMatch(/0\.00%|100\.0%|0 万/)
  })

  it('按机构筛选只留下该机构持有的个股', async () => {
    const group = meta.groups[0].id
    renderAt(`/invest/national-team?tab=stocks&g=${encodeURIComponent(group)}`)
    const expected = stocks.filter(s => s.groups.includes(group)).length
    expect(await screen.findByText(`${expected} / ${stocks.length} 只`)).toBeTruthy()
  })

  it('行业页可排序；走势页有图和数据表；说明页讲清口径', async () => {
    renderAt('/invest/national-team?tab=industries')
    expect(await screen.findByRole('columnheader', { name: /行业/ })).toBeTruthy()
    cleanup()
    renderAt('/invest/national-team?tab=trend')
    expect(await screen.findByRole('img', { name: /国家队持仓总市值走势/ })).toBeTruthy()
    cleanup()
    renderAt('/invest/national-team?tab=guide')
    expect(await screen.findByText('怎么认出「国家队」')).toBeTruthy()
    expect(screen.getByText(/下限/)).toBeTruthy()
    expect(screen.getByText(/约等于/)).toBeTruthy()
    expect(screen.getByText(/超过 1%/)).toBeTruthy()
  })
})

describe('国家队结论卡', () => {
  it('写截至日期、总市值、和上期比、谁最多，并提醒市值变多不等于买入', async () => {
    renderAt()
    const card = await screen.findByTestId('nt-plain')
    const top = [...meta.groups].sort((a, b) => b.mv - a.mv)[0]
    expect(card.textContent).toContain(`国家队手里的股票值 ${formatYuan(meta.totalMv)}元`)
    expect(card.textContent).toContain(meta.totalMv > meta.totalMvPrev! ? '比上期多' : '比上期少')
    expect(card.textContent).toContain(`${top.id}，${formatYuan(top.mv)}`)
    expect(card.textContent).toContain('别照着买')
    expect(card.textContent).toContain('股价涨了总值也会变多，光看这个数看不出买了多少。')
    expect([...card.querySelectorAll('dt')].map(el => el.textContent)).toEqual(['持有最多的'])
  })
  it('读取失败：只给失败提示，不出结论卡', async () => {
    vi.resetModules()
    const good = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) }) as Response))
    const { default: Fresh } = await import('../../pages/NationalTeam')
    render(<MemoryRouter><Fresh /></MemoryRouter>)
    expect((await screen.findByRole('alert')).textContent).toContain('数据加载失败')
    expect(screen.queryByTestId('nt-plain')).toBeNull()
    vi.stubGlobal('fetch', good)
  })
})
