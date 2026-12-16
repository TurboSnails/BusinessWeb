import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TechEtfCompare from './TechEtfCompare'
import { resetDataJsonCache } from '../utils/dataJson'

const text = readFileSync(resolve(__dirname, '../../public/data/tech-etf-compare.json'), 'utf8')

afterEach(() => { cleanup(); vi.unstubAllGlobals(); resetDataJsonCache() })

function mount(body = text, ok = true): void {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 500, text: async () => body, headers: new Headers({ 'content-type': 'application/json' }) })))
  render(<MemoryRouter><TechEtfCompare /></MemoryRouter>)
}

describe('科技 ETF 对比页', () => {
  it('摘要、对比表（可排序、可切窗口）、走势图、起点表、大跌表与持仓都渲染', async () => {
    mount()
    expect(await screen.findByRole('heading', { name: '一眼看懂' })).toBeTruthy()
    expect(screen.getByText(/近 5 年跑赢 QQQ 的/)).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: '科技基金比较目录' })
    const anchors = within(nav).getAllByRole('link').map(a => a.getAttribute('href')!.slice(1))
    expect(anchors).toEqual(screen.getAllByRole('heading', { level: 2 }).map(h => h.id).filter(Boolean))
    expect(anchors.indexOf('tec-hold-title')).toBeLessThan(anchors.indexOf('tec-table-title'))
    const table = screen.getByRole('table', { name: '科技与成长 ETF 对比表' })
    // QQQ 固定在第一行
    expect(within(within(table).getAllByRole('row')[1]!).getByText('QQQ')).toBeTruthy()
    const sortBtn = within(table).getByRole('button', { name: /近 5 年超额/ })
    fireEvent.click(sortBtn)
    expect(sortBtn.closest('th')!.getAttribute('aria-sort')).toBe('descending')
    fireEvent.click(screen.getByRole('button', { name: '10 年', pressed: false }))
    expect(within(table).getByRole('button', { name: /近 10 年超额/ })).toBeTruthy()
    expect(screen.getAllByRole('img', { name: /\$10,000 增长/ }).length).toBe(1)
    expect(screen.getByRole('img', { name: /^回撤/ })).toBeTruthy()
    expect(screen.getByRole('region', { name: '不同起点持有到今天：年化超额' })).toBeTruthy()
    expect(screen.getByRole('region', { name: '历次大跌的最大回撤' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '怎么选' })).toBeTruthy()
  })

  it('选基金：最多 6 只，取消一只不改其他基金的颜色', async () => {
    mount()
    await screen.findByRole('heading', { name: '一眼看懂' })
    const chip = (s: string) => screen.getByRole('button', { name: s, pressed: undefined }) as HTMLButtonElement
    const smhSlot = chip('SMH').dataset.slot
    fireEvent.click(chip('XLK'))
    expect(chip('XLK').getAttribute('aria-pressed')).toBe('false')
    expect(chip('SMH').dataset.slot).toBe(smhSlot)
    for (const s of ['IGV', 'FDN', 'MGK']) fireEvent.click(chip(s))
    expect(chip('VUG').disabled).toBe(true)
  })

  it('文件缺失时显示加载失败与重试', async () => {
    mount('<!doctype html><html></html>')
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })
})
