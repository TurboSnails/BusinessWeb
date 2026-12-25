import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import JixingStar from './JixingStar'
import { starFixture } from '../../features/jixing-star/fixtures'
import { asJixingStar } from '../../features/jixing-star/model'

const renderPage = () => render(<MemoryRouter initialEntries={['/jixing']}><JixingStar /></MemoryRouter>)
const stub = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('今天几星 · 今日星级', () => {
  it('星级、区间、较前一日变化、三项输入、历史与对照', async () => {
    stub(starFixture()); renderPage()
    expect(await screen.findByText('各行业分别计算后取平均，今天 4.6 星')).toBeTruthy()
    expect(screen.getByText(/把整个市场合在一起算，今天 4.2 星/)).toBeTruthy()
    expect(screen.getAllByText('部分低估')[0].className).toContain('ui-badge--down')
    expect(screen.getByText('+0.1 星').className).toContain('mm-down')
    expect(screen.getByText(/2026-11-17，4.5 星/)).toBeTruthy()
    expect(screen.getByRole('img', { name: /星级尺：当前 4.6 星/ })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '今日星级' }).getAttribute('aria-selected')).toBe('true')
    const [industries, inputs] = screen.getAllByRole('table')
    const energy = within(industries).getAllByRole('row')[1]
    expect(within(energy).getByText('10（旧 00）')).toBeTruthy()
    expect(within(energy).getByText('2016-11-18（518 周）')).toBeTruthy()
    expect(within(energy).getByText('2016-11-25（517 周）')).toBeTruthy()
    expect(screen.getByText(/9\/9 个行业参与计算/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /牛熊信号板 · 股债性价比/ }).getAttribute('href')).toBe('/jixing/signals')
    expect(within(inputs).getByText('91.6%')).toBeTruthy()
    expect(within(inputs).getAllByText('2016-11-18 起 2427 个交易日')).toHaveLength(3)
    expect(screen.getAllByText(/不做盘中更新/).length).toBeGreaterThan(1)
    expect(screen.getByRole('img', { name: '行业中性历史星级（近 3 年）' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '历史星级区间' })).getByText('全部'))
    expect(screen.getByRole('img', { name: '行业中性历史星级（全部）' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '历史星级口径' })).getByText('中证全指口径'))
    expect(screen.getByRole('img', { name: '中证全指口径历史星级（全部）' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '输入历史曲线' })).getByText('股债性价比'))
    expect(screen.getByRole('img', { name: '股债性价比 周线' })).toBeTruthy()
    expect(screen.getByText('≈5.9（极低）')).toBeTruthy()
    expect(screen.getByText('样本不足')).toBeTruthy()
    expect(screen.getByText('2014-01-03 起（76 周）')).toBeTruthy()
    expect(screen.getByText(/2021-12-10 中证行业分类修订/)).toBeTruthy()
    expect(screen.getByText('5.2 星（偏差 −0.7）')).toBeTruthy()
    expect(screen.getByText('5.4 星（偏差 −0.5）')).toBeTruthy()
    expect(screen.getByText(/旧版 06 金融地产整体剔除/)).toBeTruthy()
    expect(screen.getByText(/ln\(1.25\)/)).toBeTruthy()
    expect(screen.getByText(/与银行螺丝钉官方无关/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/建议买入|建议卖出|定投建议/)
  })

  it('星级和结论一直露着，下面的长内容收起并各说一句', async () => {
    stub(starFixture()); const { container } = renderPage()
    await screen.findByText('各行业分别计算后取平均，今天 4.6 星')
    expect(screen.getByTestId('jx-plain').textContent).toContain('A 股现在 4.6 星')
    expect(screen.getByText('各行业分别计算后取平均，今天 4.6 星').closest('details')).toBeNull()
    const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds).toHaveLength(5)
    expect(folds.some(f => f.open)).toBe(false)
    for (const id of ['js-industries', 'js-inputs', 'js-history']) {
      expect(container.querySelector(`#${id} .pf-plain`)?.textContent).toMatch(/。$/)
    }
  })

  it('兼容旧文件并以中证全指口径回退', async () => {
    const { neutral, ...legacy } = starFixture()
    expect(neutral).toBeDefined()
    stub(legacy); renderPage()
    expect(await screen.findByText('把整个市场合在一起算，今天 4.2 星')).toBeTruthy()
    expect(screen.getByText('暂无行业中性数据。')).toBeTruthy()
  })

  it('行业中性快照异常时继续显示全指口径和其对照历史', async () => {
    const fixture = starFixture()
    stub({ ...fixture, neutral: { ...fixture.neutral, count: 0 } })
    renderPage()
    expect(await screen.findByText('把整个市场合在一起算，今天 4.2 星')).toBeTruthy()
    expect(screen.getByText('暂无行业中性数据。')).toBeTruthy()
    expect(screen.getByRole('img', { name: '中证全指口径历史星级（近 3 年）' })).toBeTruthy()
  })

  it('数据缺失或格式异常时显示 LoadError 与重试', async () => {
    stub(null, false); renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.queryByTestId('jx-plain')).toBeNull()
  })

  it('校验器拒绝越界星级、字符串数字与历史末日不等于数据日', () => {
    expect(asJixingStar(starFixture())).not.toBeNull()
    expect(asJixingStar({ ...starFixture(), star: 6.5 })).toBeNull()
    expect(asJixingStar({ ...starFixture(), star: '4.2' })).toBeNull()
    expect(asJixingStar({ ...starFixture(), history: [['2026-11-16', 4.1]] })).toBeNull()
    expect(asJixingStar({ ...starFixture(), sources: [{ label: 'x', url: 'https://example.com/' }] })).toBeNull()
    expect(asJixingStar({ ...starFixture(), neutral: { ...starFixture().neutral, count: 0 } })?.neutral).toBeUndefined()
    expect(asJixingStar('<html>')).toBeNull()
  })
  it('站内数据文件通过校验（不钉死日期）', () => {
    const body: unknown = JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/jixing-star.json'), 'utf8'))
    const data = asJixingStar(body)
    expect(data?.neutral?.history.length).toBeGreaterThan(500)
    expect(data?.neutral?.history[0]?.[0]).toBe('2017-01-06')
    expect(data?.checks).toHaveLength(9)
    expect(data?.neutral?.checks[0]).toMatchObject({ date: '2015-06-12', star: null, window: { min: 76, max: 76 } })
    expect(data?.neutral?.checks.slice(1).every(c => c.star !== null && c.window)).toBe(true)
  })
})
