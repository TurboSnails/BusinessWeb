// 「仓位控制建议」组件：赔率、胜率输入、手填赔率、林奇分类对照、排序过滤与批量胜率。持仓与研究数据全是虚构的。
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument } from '../types'
import type { HoldingResearch } from '../holdingResearch'
import { FAKE_OWNER_ROWS } from './modelPortfolioTestData'
import { PositionSizingSection, type SizingLine } from './PositionSizingSection'

vi.mock('../../portfolio-rebalance/data', async () => (await import('./modelPortfolioTestData')).priceDataMock)

const doc: PlanDocument = { ...createEmptyPlan('2026-11-25T21:00:00.000Z', 'sizing'), research: FAKE_OWNER_ROWS.map(r => ({ ...r })) }
const LINES: SizingLine[] = [
  { code: 'MSFT', name: '微软', theme: '科技', label: 'MSFT 微软', target: 14 },
  { code: 'GOOGL', name: '谷歌', theme: '科技', label: 'GOOGL 谷歌', target: 9 },
  { code: 'BTC', name: '比特币', theme: '加密', label: 'BTC 比特币', target: 12, kind: 'crypto' },
]
const RESEARCH: Record<string, HoldingResearch> = {
  // b = (520 − 400) ÷ (400 − 340) = 2
  MSFT: { scenario: { market: 'us', price: 400, priceDate: '2026-11-27', bear: 340, base: 520 }, lynch: { t: '稳健型', g: 10, rg: 12, pe: 30 } },
  // 现价高于基准：上限记 0，不给手填
  GOOGL: { scenario: { market: 'us', price: 180, priceDate: '2026-11-27', bear: 100, base: 150 }, lynch: { t: '缓慢增长型', g: -60, rg: 25, pe: 600 } },
  BTC: { scenario: null, lynch: null },
}

const renderIt = () =>
  render(
    <MemoryRouter>
      <PositionSizingSection doc={doc} lines={LINES} themeCap={0.2} drawdownLine={0.25} loadResearch={async () => RESEARCH} />
    </MemoryRouter>,
  )
const rowOf = (code: string) => within(screen.getByTestId('ip-sizing-table')).getByRole('row', { name: new RegExp(code) })

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('PositionSizingSection', () => {
  it('从研究情景算赔率与凯利；没有研究页的可手填赔率', async () => {
    renderIt()
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    // p = 50%，b = 2 → 全凯利 25%，半凯利 12.5%；档位 14%（科技合计 23% > 20% → 主题分摊 20 × 14/23 ≈ 12.2%）
    const msft = rowOf('MSFT')
    expect(msft.textContent).toContain('25.0%')
    expect(msft.textContent).toContain('12.5%')
    expect(msft.textContent).toContain('主题分摊 12.2%')
    expect(msft.textContent).toContain('胜率要高于 33% 凯利才大于 0')

    const googl = rowOf('GOOGL')
    expect(googl.textContent).toContain('已经比估的正常价贵，不加仓')
    expect(googl.textContent).toContain('建议上限 0.0%')
    expect(googl.textContent).not.toContain('只按硬上限')
    expect(within(googl).queryByRole('spinbutton', { name: /手填/ })).toBeNull()
    expect(screen.getByTestId('ip-sizing-above-base').textContent).toMatch(/^谷歌：已经比估的正常价贵，不加仓.*不是叫你卖出/)

    const btc = rowOf('BTC')
    expect(btc.textContent).toContain('不是公司，没有研究页情景')
    expect(btc.textContent).toContain('没有赔率，只按硬上限')
    fireEvent.change(within(btc).getByRole('spinbutton', { name: 'BTC 赔率 b（手填）' }), { target: { value: '3' } })
    // b = 3，p = 50% → 全凯利 33.3%
    expect(rowOf('BTC').textContent).toContain('33.3%')
    expect(JSON.parse(localStorage.getItem('ip-position-sizing-v1')!).b).toEqual({ BTC: 3 })
  })

  it('以前手填过赔率的，现价比正常价贵时也不算数；估值初稿照实标', async () => {
    localStorage.setItem('ip-position-sizing-v1', JSON.stringify({ p: { GOOGL: 90 }, b: { GOOGL: 9 } }))
    const research = { ...RESEARCH, MSFT: { ...RESEARCH.MSFT, scenario: { ...RESEARCH.MSFT.scenario!, draft: true } } }
    render(<MemoryRouter><PositionSizingSection doc={doc} lines={LINES} loadResearch={async () => research} /></MemoryRouter>)
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('估值是初稿，还没认证'))
    expect(rowOf('GOOGL').textContent).toContain('建议上限 0.0%')
    expect(rowOf('GOOGL').textContent).not.toContain('初稿')
  })

  it('白银没写退出价和到期日：上限没用满也写明先不加仓', async () => {
    render(<MemoryRouter><PositionSizingSection doc={doc} lines={[...LINES, { code: 'SLV', name: '白银', theme: '贵金属', label: 'SLV 白银', target: 7 }]} loadResearch={async () => RESEARCH} /></MemoryRouter>)
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    expect(rowOf('SLV').textContent).toContain('还没写退出价和到期日，补齐前不加仓')
    expect(rowOf('BTC').textContent).not.toContain('补齐前')
  })

  it('胜率是主观输入：改了重算并记在本机', async () => {
    renderIt()
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    fireEvent.change(within(rowOf('MSFT')).getByRole('spinbutton', { name: /MSFT 胜率/ }), { target: { value: '30' } })
    // p = 30%，b = 2 → 0.3 − 0.7/2 < 0 → 0
    expect(rowOf('MSFT').textContent).toContain('0.0%')
    expect(JSON.parse(localStorage.getItem('ip-position-sizing-v1')!).p).toEqual({ MSFT: 30 })
    cleanup()
    renderIt()
    await waitFor(() => expect((within(rowOf('MSFT')).getByRole('spinbutton', { name: /MSFT 胜率/ }) as HTMLInputElement).value).toBe('30'))
  })

  it('批量胜率与恢复默认 50%，不改存储键', async () => {
    renderIt()
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    fireEvent.change(screen.getByTestId('ip-sizing-batch-p'), { target: { value: '60' } })
    fireEvent.click(screen.getByTestId('ip-sizing-batch-apply'))
    expect(JSON.parse(localStorage.getItem('ip-position-sizing-v1')!).p).toEqual({ MSFT: 60, GOOGL: 60, BTC: 60 })
    // p = 60%，b = 2 → 0.6 − 0.4/2 = 0.4
    expect(rowOf('MSFT').textContent).toContain('40.0%')
    fireEvent.click(screen.getByTestId('ip-sizing-reset-p'))
    expect(JSON.parse(localStorage.getItem('ip-position-sizing-v1')!).p).toEqual({})
    expect((within(rowOf('MSFT')).getByRole('spinbutton', { name: /MSFT 胜率/ }) as HTMLInputElement).value).toBe('50')
  })

  it('默认按超出排序；可切回持仓顺序；只看高于上限可过滤', async () => {
    renderIt()
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    const sort = screen.getByTestId('ip-sizing-sort') as HTMLSelectElement
    expect(sort.value).toBe('excess')
    const codes = () =>
      within(screen.getByTestId('ip-sizing-table'))
        .getAllByRole('row')
        .slice(1)
        .map(r => r.textContent?.match(/\b(MSFT|GOOGL|BTC)\b/)?.[0])
    // 虚构价格下 BTC / GOOGL 往往更超限，至少三行都在
    expect(codes().sort()).toEqual(['BTC', 'GOOGL', 'MSFT'])
    fireEvent.change(sort, { target: { value: 'holdings' } })
    expect(codes()).toEqual(['MSFT', 'GOOGL', 'BTC'])
    fireEvent.click(screen.getByTestId('ip-sizing-only-over'))
    const filtered = codes()
    expect(filtered.length).toBeGreaterThan(0)
    expect(filtered.every(Boolean)).toBe(true)
    for (const code of filtered) {
      expect(rowOf(code!).className).toContain('is-over')
    }
  })

  it('林奇对照表合成：括注叫法、用途、对照判断；基金习惯不是个人配方；方法说明默认折叠', async () => {
    renderIt()
    const cls = screen.getByTestId('ip-sizing-class')
    await waitFor(() => expect(cls.textContent).toContain('稳健型（稳健成长股）'))
    expect(cls.textContent).toContain('他管理基金时的配置习惯，不是给个人的配方')
    expect(cls.textContent).toContain('快速增长型（快速成长股）')
    expect(cls.textContent).toContain('资产型（隐蔽资产型）')
    expect(cls.textContent).toContain('获取高额收益')
    expect(cls.textContent).toContain('降低组合波动')
    expect(within(cls).getByRole('row', { name: /未分类/ }).textContent).toContain('BTC')
    expect(screen.getByTestId('ip-sizing-compare-稳健型').textContent).toMatch(/高于|在范围内|低于/)
    expect(screen.getByTestId('ip-sizing-compare-困境反转型').textContent).toBe('—')
    expect(screen.getByTestId('ip-sizing-odd').textContent).toContain('GOOGL 显示为缓慢增长型')
    expect(screen.getByTestId('ip-sizing-compare').textContent).toContain('持仓 3 只（含比特币）')
    expect(screen.getByText(/他没有给个人开过百分比配方/)).toBeTruthy()
    expect(screen.getByTestId('ip-sizing-lynch-lead').textContent).toContain('约 29.2%')
    expect(screen.getByTestId('ip-sizing-kpis').textContent).toContain('高于建议上限')
    // 计算步骤默认收起
    const steps = screen.getByText('计算步骤：赔率、胜率、半凯利与三道硬上限怎么来的').closest('details')
    expect(steps).toBeTruthy()
    expect((steps as HTMLDetailsElement).open).toBe(false)
    // 已删掉散落的「他自己基金的类别分布」那条
    expect(screen.queryByText(/他自己基金的类别分布/)).toBeNull()
  })

  it('作者组合各仓独立计算，不按主题或回撤线缩放', async () => {
    render(
      <MemoryRouter>
        <PositionSizingSection doc={doc} lines={LINES} loadResearch={async () => RESEARCH} />
      </MemoryRouter>,
    )
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    expect(screen.getByTestId('ip-sizing-kpi-cap').textContent).toContain('不另设')
    expect(screen.queryByTestId('ip-sizing-scale')).toBeNull()
    expect(document.body.textContent).not.toMatch(/回撤线|主题分摊|同一主题合计上限/)
    expect(rowOf('MSFT').textContent).toContain('14.0%')
  })
})
