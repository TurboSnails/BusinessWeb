import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import real from '../../../public/data/combined-strategy.json'
import { compositeFixture } from '../macro-posture/composite/fixture'
import { CAP_ROWS, SPX_HOLD, WORST_DRAWDOWN } from '../macro-posture/composite/capComparison'
import { findCandidate, OBJECTIVE_RAW } from '../strategy-lab/data/objective-rescore'
import { OWNER_RESCORE } from '../investment-plan/ownerRescore'
import { AUTHOR_VIEW, AUTHOR_VIEW_DATE, authorItemText } from './authorView'
import ChangePanel from './ChangePanel'
import EvidencePanel from './EvidencePanel'
import ViewPanel from './ViewPanel'
import { changeTimeline } from './decision'
import { combinedStrategyFixture } from './fixture'
import type { CombinedStrategyFile } from './types'

vi.mock('../macro-posture/composite/load', () => ({
  useCompositePosture: vi.fn(),
  tierDef: vi.fn((file: { tiers: { id: string; equityShare: number }[] }, id: string) => (
    file.tiers.find(t => t.id === id)
  )),
}))

import { useCompositePosture } from '../macro-posture/composite/load'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const withCaliber = (): CombinedStrategyFile => ({
  ...combinedStrategyFixture(),
  caliber: (real as unknown as CombinedStrategyFile).caliber,
})

describe('EvidencePanel（靠不靠得住）', () => {
  it('主结论采用 L-157 扣成本重测，四档上限沿用 L-142 当时引用的实验', () => {
    const full = CAP_ROWS.find(r => r.cap === 100)!
    const v22 = OBJECTIVE_RAW.candidates.find(c => c.study === 'L-007' && c.key === 'v22')!
    const current = findCandidate('L-007', 'v22')
    expect(current.before?.cagr).toBe(v22.cagr)
    expect(current.cagr).toBe(10.12)
    expect((full.cagr * 100).toFixed(1)).toBe(v22.cagr.toFixed(1))
    expect((full.maxDd * 100).toFixed(1)).toBe(v22.mdd.toFixed(1))
    expect((SPX_HOLD.maxDd * 100).toFixed(1)).toBe(v22.hold.mdd.toFixed(1))
    expect(WORST_DRAWDOWN.trough.slice(0, 4)).toBe('2020')

    render(<MemoryRouter><EvidencePanel data={withCaliber()} /></MemoryRouter>)
    expect(screen.getByTestId('cs-evidence-summary').textContent).toContain('照这条规则做，最惨时跌 33.0%，一直拿着标普，最惨时跌 55.3%')
    const backtest = screen.getByTestId('cs-evidence-backtest').textContent ?? ''
    expect(backtest).toContain('L-157 重测')
    expect(backtest).toContain('扣单边 0.10% 成本')
    expect(backtest).toContain('按日净值，年化 10.1%、最大回撤 −33.0%')
    expect(backtest).toContain('一直持有标普 11.0% / −55.3%')
    expect(backtest).toContain('年化少 0.90 个百分点，回撤浅 22.25 个百分点')
    expect(backtest).toContain('2008 年危机段最大回撤 −21.1%')
    expect(screen.getByText(/四档上限沿用 L-020 原实验/)).toBeTruthy()
    expect(screen.getByTestId('cap-compare').textContent).toContain('10.3%')
    const worst = screen.getByTestId('cs-evidence-worst').textContent ?? ''
    expect(worst).toContain('−33.0%（按日，2020 年 2–3 月）')
    expect(worst).toContain('2008 年那一轮比这浅')
    const rel = screen.getByTestId('cs-evidence-reliability').textContent ?? ''
    expect(rel).toContain('可信度：低')
    expect(rel).toContain('0.26')
    expect(rel).toContain('历史 6 次熊市里有效 4 次')
    expect(rel).toContain('L-128')
    expect(screen.getByTestId('cs-evidence-limit').textContent).toContain('2000、2008 两次大熊市')
    expect(screen.getByTestId('cs-evidence-limit').textContent).toContain('2015 年起每年比标普少赚约 3.66 个百分点')
    expect(screen.getByTestId('cs-evidence-caps').textContent).toContain('及格线是每年最多少赚 1 个百分点，只有 100% 及格')
    expect(screen.getByTestId('cap-compare')).toBeTruthy()
    // 回撤口径表收在折叠里，旧锚点 #cs-caliber 仍在
    const caliber = screen.getByTestId('cs-evidence-caliber') as HTMLDetailsElement
    expect(caliber.open).toBe(false)
    expect(within(caliber).getByTestId('cs-caliber')).toBeTruthy()
  })
})

describe('ChangePanel（什么时候会变）', () => {
  it('现在的档位、月末翻档条件、前推时间线、降级条件', () => {
    vi.mocked(useCompositePosture).mockReturnValue({ status: 'ready', data: compositeFixture() })
    const data = combinedStrategyFixture()
    render(<MemoryRouter><ChangePanel data={data} /></MemoryRouter>)
    const position = screen.getByTestId('cs-change-position').textContent ?? ''
    expect(position).toContain('现在是偏进攻，股票占 85%')
    expect(within(screen.getByTestId('cs-change-position')).getByRole('link').getAttribute('href')).toBe('#cs-position')
    // 翻档条件复用 TriggersPanel，旧锚点 #cs-triggers 在这一块里
    const triggers = document.getElementById('cs-triggers')
    expect(triggers && screen.getByTestId('cs-change').contains(triggers)).toBe(true)
    expect(screen.getByTestId('cs-triggers-down').textContent).toContain('月底满足什么条件，股票比例才会降到 70%？')

    const items = screen.getByTestId('cs-change-timeline').querySelectorAll('li')
    const timeline = changeTimeline()
    expect(items).toHaveLength(timeline.length)
    // A 股选股规则 2026 年 12 月已确认过一次，下一次再判在 2027 年 12 月，不再排第一
    expect(items[0].textContent).toContain('2027 年 1 月')
    expect(screen.getByTestId('cs-change-L-038 / L-043').textContent).toContain('2027 年 12 月')
    expect(screen.getByTestId('cs-change-L-141').textContent).toContain('2030 年 1 月')
    expect(screen.getByTestId('cs-change-L-141').textContent).toContain('板块轮动 + 管理期货')
    expect(screen.getByTestId('cs-change-L-044').textContent).toContain('2027 年 1 月')
    expect(screen.getByTestId('cs-change-L-044').textContent).toMatch(/短样本误报风险.*预注册与冻结前不解封/)
    expect(screen.getByTestId('cs-change-downgrade').querySelectorAll('li')).toHaveLength(3)
  })
})

describe('ViewPanel（我的看法）', () => {
  it('作者的话逐条和设计稿原文一致，署 2026-12-06；「你自己的持仓」一条是 2026-12-22 更新的', () => {
    const spec = readFileSync(resolve(__dirname, '../../../docs/superpowers/specs/2026-12-06-strategy-module-redesign-design.md'), 'utf8')
    const section = spec.slice(spec.indexOf('## 作者的话'))
    expect(section).toContain(`**我的看法**（${AUTHOR_VIEW_DATE}）`)
    const original = section.split('\n')
      .filter(line => /^> \d\. /.test(line))
      .map(line => line.replace(/^> \d\. /, '').replace(/\*\*/g, ''))
    expect(original).toHaveLength(6)
    const shown = AUTHOR_VIEW.map(authorItemText)
    const own = original.findIndex(t => t.startsWith('你自己的持仓'))
    expect(shown.filter((_, i) => i !== own)).toEqual(original.filter((_, i) => i !== own))
    // 改写的一条：标明更新日期，保留原来的两层意思，读数与现组合重算一致
    expect(shown[own]).toContain('你自己的持仓（2026-12-22 更新）')
    expect(shown[own].slice(shown[own].indexOf('你选择保留'))).toBe(original[own].slice(original[own].indexOf('你选择保留')))
    expect(shown[own]).toContain('押选股能力的赌注')
    expect(shown[own]).toContain('什么时候会变')
    expect([OWNER_RESCORE.real.status, OWNER_RESCORE.pureBeta.status]).toEqual(['pass', 'fail'])
    expect(shown[own]).toContain('按真实走势回测过线，但去掉选股成分后不过线')
    const tenths = (n: number): string => '零一二三四五六七八九'[Math.round(Math.abs(n) / 10)]
    expect(shown[own]).toContain(`估计会跌${tenths(OWNER_RESCORE.crises.find(c => c.id === 'gfc2008')!.mdd)}成左右`)
    expect(shown[own]).toContain(`更坏的情形约${tenths(OWNER_RESCORE.simultaneousWorst)}成`)

    render(<MemoryRouter><ViewPanel /></MemoryRouter>)
    expect(screen.getByRole('link', { name: '整笔钱怎么分' }).getAttribute('href')).toBe('/invest/my-rules#ip-owner-plan-title')
    const items = screen.getByTestId('cs-view-list').querySelectorAll('li')
    expect([...items].map(li => li.textContent)).toEqual(shown)
    expect(screen.getByTestId('cs-view').querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-06')
    // 原文加粗的片段保留加粗
    expect(items[0].querySelector('strong')?.textContent).toBe('仓位比挑什么更重要。')
  })
})

it('回测上限只改变历史对照与高亮，不写入个人上限', () => {
  const cap = localStorage.getItem('mp-equity-cap')
  render(<EvidencePanel data={combinedStrategyFixture()} />)
  const toggle = within(screen.getByRole('group', { name: '选择回测上限' }))
  const sample = toggle.getByRole('button', { name: '70%' })
  fireEvent.click(sample)
  expect(sample.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByTestId('cap-compare').querySelector('tr.is-highlight th')?.textContent).toBe('70%')
  expect(screen.getByText('不及格')).toBeTruthy()
  expect(localStorage.getItem('mp-equity-cap')).toBe(cap)
})
