import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import KeyMetricsTable from './KeyMetricsTable'
import LynchMetrics, { fmtLynch, lynchPeAsOfLabel } from './LynchMetrics'

afterEach(cleanup)

const MRVL: [string, string][] = [
  ['价格锚点', 'US$140.54（2026-11-27T13:00:01-05:00；腾讯延迟行情；供应商最后报价，非交易所认证收盘）'],
  ['行情核验时间', '2026-11-27T22:30:09.735883+00:00；原始证据 research/data-refresh-2026-11-27/tencent-quotes.json'],
  ['研究与模型状态', '本轮刷新行情及供应商摘要；原研究的财报、评级与估值假设未自动重新认证。'],
  ['本轮供应商 TTM PE', '46.23×；供应商滚动口径，需核实原文'],
  ['上轮价格锚点（原研究口径）', '$263.27（2026-09-29 收盘）'],
  ['TTM 营收 / 净利', '$9.45bn（+30.6%） / $2.64bn'],
  ['质量与杠杆', '负债/资产 32.7%；流动比率 3.17；FCF [MISSING]'],
  ['Bear / Base / Bull', '$37 / $145 / $206'],
  ['人工复核', '2026-10-05：中标 F/A-XX 合同'],
]

describe('KeyMetricsTable：关键指标分组数据表', () => {
  it('按 行情 / 估值 / 财务 / 情景 / 研究复核 分组，数值与备注分列', () => {
    const { container } = render(<KeyMetricsTable metrics={MRVL} market="us" />)
    const table = screen.getByRole('region', { name: '关键指标表' })
    const heads = [...table.querySelectorAll('.cd-metrics__group-head th')].map(th => th.textContent)
    expect(heads).toEqual(['行情', '估值', '财务', '情景', '研究复核'])
    const price = within(table).getByRole('rowheader', { name: '价格锚点' }).closest('tr')!
    expect(price.querySelector('.cd-metrics__value')!.textContent).toBe('US$140.54')
    expect(price.querySelector('.cd-metrics__note')!.textContent).toContain('腾讯延迟行情')
    // 子项：营收带涨跌幅，美股绿涨（data-tone=up 由 CSS 按市场取色）
    const rev = within(table).getByRole('rowheader', { name: 'TTM 营收 / 净利 · TTM 营收' }).closest('tr')!
    expect(rev.querySelector('.cd-metrics__figure')!.textContent).toBe('$9.45bn')
    expect(rev.querySelector('.cd-metrics__chg')!.getAttribute('data-tone')).toBe('up')
    expect(container.querySelector('.cd-metrics')!.getAttribute('data-market')).toBe('us')
  })

  it('[MISSING] 显示为「未取得」，弱化样式', () => {
    render(<KeyMetricsTable metrics={MRVL} market="us" />)
    const fcf = screen.getByRole('rowheader', { name: '质量与杠杆 · FCF' }).closest('tr')!
    const fig = fcf.querySelector('.cd-metrics__figure')!
    expect(fig.textContent).toBe('未取得')
    expect(fig.className).toContain('is-missing')
    expect(document.body.textContent).not.toContain('[MISSING]')
  })

  it('口径与存档折叠在表下，原文完整保留', () => {
    const { container } = render(<KeyMetricsTable metrics={MRVL} market="us" />)
    const details = container.querySelector('details.cd-metrics__archive') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')!.textContent).toContain('口径与存档 · 3 项')
    const archive = within(details).getByRole('region', { name: '口径与存档' })
    expect(archive.textContent).toContain('research/data-refresh-2026-11-27/tencent-quotes.json')
    expect(archive.textContent).toContain('$263.27（2026-09-29 收盘）')
    // 存档行不进主表
    expect(within(screen.getByRole('region', { name: '关键指标表' })).queryByText('行情核验时间')).toBeNull()
  })

  it('没有存档行时不渲染折叠区', () => {
    const { container } = render(<KeyMetricsTable metrics={[['价格锚点', '12.23 元']]} market="cn" />)
    expect(container.querySelector('details')).toBeNull()
  })
})

describe('LynchMetrics：列表关键指标小表', () => {
  it('格式化：PE 一位小数、增速带号、缺失为 —', () => {
    expect(fmtLynch(46.230263, 'pe')).toBe('46.2×')
    expect(fmtLynch(11, 'pe')).toBe('11×')
    expect(fmtLynch(30.6, 'pct')).toBe('+30.6%')
    expect(fmtLynch(-9, 'pct')).toBe('-9%')
    expect(fmtLynch(0.934, 'peg')).toBe('0.93')
    expect(fmtLynch(null, 'pe')).toBe('—')
    expect(fmtLynch(undefined, 'pct')).toBe('—')
  })

  it('PE / PEG / 利润 / 两年年化 固定四格，股息与盈利位置有才显示', () => {
    const { container, rerender } = render(<LynchMetrics info={{ pe: 46.230263, g: null, c: 40, peg: null, ph: null, dy: null }} market="us" />)
    const labels = [...container.querySelectorAll('dt')].map(d => d.textContent)
    expect(labels).toEqual(['PE', 'PEG', '利润', '两年年化'])
    const values = [...container.querySelectorAll('dd')]
    expect(values.map(d => d.textContent)).toEqual(['46.2×', '—', '—', '+40%'])
    expect(values[1].className).toBe('is-missing')
    expect(values[3].getAttribute('data-tone')).toBe('up')
    expect(container.querySelector('.rn-lm__asof')).toBeNull()
    rerender(<LynchMetrics info={{ pe: 12.39, g: -50, c: 2, peg: 0.93, ph: '盈利下行', dy: 1.2 }} market="hk" />)
    expect([...container.querySelectorAll('dt')].map(d => d.textContent)).toContain('股息')
    expect(container.querySelector('.rn-lm__phase')!.textContent).toBe('盈利下行')
    expect(container.querySelector('.rn-lm')!.getAttribute('data-market')).toBe('hk')
    expect([...container.querySelectorAll('dd')][2].getAttribute('data-tone')).toBe('down')
  })

  it('有 peAsOf 时标 PE行情日，缺日不填补、不用价格日冒充', () => {
    expect(lynchPeAsOfLabel('2026-12-10')).toBe('PE行情日 2026-12-10')
    expect(lynchPeAsOfLabel('2026-12-10T15:04:10+08:00')).toBe('PE行情日 2026-12-10')
    expect(lynchPeAsOfLabel(null)).toBeNull()
    expect(lynchPeAsOfLabel(undefined)).toBeNull()
    expect(lynchPeAsOfLabel('待核')).toBeNull()
    const { container } = render(
      <LynchMetrics info={{ pe: 174.26666, g: -41, c: -12, peg: null, ph: '盈利下行', dy: null, peAsOf: '2026-12-10' }} market="cn" />,
    )
    expect(container.querySelector('.rn-lm__asof')!.textContent).toBe('PE行情日 2026-12-10')
    expect(container.textContent).not.toContain('2026-12-16')
  })
})

it('同比没写正号的正数补「+」并按涨上色，净利率不动', () => {
  const { container } = render(<KeyMetricsTable market="cn" metrics={[['2026H1收入 / 同比', '62.72 亿元 / 21.95%'], ['2026H1净利率', '12.5%']]} />)
  const cell = [...container.querySelectorAll('.cd-metrics__figure')].find(e => e.textContent === '+21.95%')
  expect(cell?.getAttribute('data-tone')).toBe('up')
  expect([...container.querySelectorAll('.cd-metrics__figure')].find(e => e.textContent === '12.5%')?.getAttribute('data-tone')).toBeNull()
})
