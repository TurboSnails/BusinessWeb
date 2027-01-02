import React from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import data from '../features/strategy-lab/data/late-cycle.json'
import daily from '../features/strategy-lab/data/daily-execution.json'
import vt from '../features/strategy-lab/data/vol-target.json'
import vol from '../features/strategy-lab/data/etf-volume.json'
import confirm from '../features/strategy-lab/data/vol-confirm.json'
import multi from '../features/strategy-lab/data/multi-asset.json'
import audit from '../features/strategy-lab/data/overfit-audit.json'
import hedge from '../features/strategy-lab/data/option-hedge.json'
import deftrend from '../features/strategy-lab/data/defensive-trend.json'
import trend14 from '../features/strategy-lab/data/trend-14.json'
import heatLiq from '../features/strategy-lab/data/heat-liquidity.json'
import rotHeat from '../features/strategy-lab/data/rotation-heat.json'
import tm from '../features/strategy-lab/data/trend-momentum.json'
import ts from '../features/strategy-lab/data/tier-switch.json'
import liq from '../features/strategy-lab/data/liquidity-defense.json'
import rangeComp from '../features/strategy-lab/data/range-compression.json'
import { pct } from '../features/strategy-lab/LateCycleStudy'
import { FORWARD_JUDGE } from '../features/strategy-lab/ObjectiveOverview'
import { additionalBacktest } from '../features/strategy-lab/data/overview-backtests'
import { findCandidate } from '../features/strategy-lab/data/objective-rescore'
import StrategyLab, { CARD_OBJECTIVE, LAB_GROUPS, LAB_STUDIES, STRATEGY_LAB_LEAD, groupedStudies, isFailed, routeOf } from './StrategyLab'
import { resolveLabTab } from './StrategyLab.data'
import { RANKING } from '../features/strategy-lab/data/strategy-ranking'
import { gradeRank } from '../features/strategy-lab/data/grade'
import { MARKET_PICKS } from '../features/strategy-lab/data/market-picks'
import usCombo from '../features/strategy-lab/data/multi-factor-combo-us.json'
import { BASKET_ENTRIES, basketEntries } from '../features/strategy-lab/data/library-baskets'
import { MONITOR_RECORDS } from '../features/strategy-lab/monitor/records'
import { useRegistryList } from '../features/research-registry/useRegistry'
import { realRegistry } from '../features/research-registry/realRegistry.fixture'
import { useCombinedStrategy } from '../features/combined-strategy/load'

vi.mock('../features/research-registry/useRegistry', async importOriginal => ({
  ...await importOriginal<typeof import('../features/research-registry/useRegistry')>(),
  useRegistryList: vi.fn(),
}))
const reviewed = { data: realRegistry, error: null, loading: false, retry: vi.fn() }
beforeAll(() => { vi.mocked(useRegistryList).mockReturnValue(reviewed) })
beforeEach(() => { vi.mocked(useRegistryList).mockReturnValue(reviewed) })

vi.mock('../features/combined-strategy/load', () => ({
  useCombinedStrategy: vi.fn(() => ({ status: 'ready', data: { current: { instruction: '股票仓位保持在你上限的 85%，本月不用调。' } } })),
}))

function renderPage(path = '/invest/strategy-lab'): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <StrategyLab />
    </MemoryRouter>,
  )
}
const at = (tab: string): string => `/invest/strategy-lab?tab=${tab}`
/** 「按主题」里的二级切换按钮 */
const topic = (name: RegExp): HTMLElement => within(screen.getByRole('navigation', { name: '主题' })).getByRole('button', { name })

// 以下用例同步核对各主题的大量研究表格，先走一次真实的专题加载。
beforeAll(async () => {
  renderPage(at('trend'))
  await screen.findByTestId('lab-events', {}, { timeout: 25000 })
  cleanup()
}, 30000)

describe('研究中页签', () => {
  it('页头说明不影响仓位，导航里「研究中」为当前页', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('研究中')
    expect(screen.getByTestId('lab-lead').textContent).toBe(STRATEGY_LAB_LEAD)
    const trio = screen.getByRole('navigation', { name: '策略相关页面' })
    const lab = within(trio).getByRole('link', { name: '研究记录 · 研究中' })
    expect(lab.getAttribute('href')).toBe('/invest/strategy-lab')
    expect(lab.getAttribute('aria-current')).toBe('page')
    expect(within(trio).getByRole('link', { name: '已通过 · 通过检验' }).getAttribute('aria-current')).toBeNull()
    expect(within(trio).queryByRole('link', { name: '结论 · 综合策略' })).toBeNull()
  })

  it('回调事件表逐行对应研究结果，汇总表含扩张后段一行', () => {
    renderPage(at('trend'))
    const events = screen.getByTestId('lab-events')
    expect(within(events).getAllByRole('row')).toHaveLength(data.events.length + 1)
    const e2020 = data.events.find(e => e.peak === '2020-02-19')!
    expect(within(events).getByTitle(`${e2020.peak} → ${e2020.trough}`)).toBeTruthy()
    expect(screen.getByTestId('lab-groups').textContent).toContain('偏热且进攻侧（扩张后段）')
    expect(screen.getByTestId('lab-verdict-a').textContent).toContain(data.verdictA)
  })

  it('四个候选都显示预注册结论', () => {
    renderPage(at('trend'))
    const table = screen.getByTestId('lab-candidates')
    for (const id of ['K1', 'K2', 'K3', 'K4'] as const) {
      expect(within(table).getByTitle(data.verdictB[id]).textContent).toBe('不通过')
    }
    expect(within(table).getAllByText(/未达 \+0\.02/)).toHaveLength(4)
    expect(table.textContent).toContain(pct(data.strategies.base.full.dailyMaxDd))
  })

  it('按日执行研究：三个写法的预注册结论', () => {
    renderPage(at('trend'))
    expect(screen.getByTestId('lab-daily-answer').textContent).toContain(daily.answer)
    const table = screen.getByTestId('lab-daily-table')
    for (const id of ['D1', 'D2', 'D3'] as const) expect(within(table).getByTitle(daily.verdict[id]).textContent).toBe('不通过')
    expect(within(table).getAllByRole('row')).toHaveLength(5)
  })

  it('研究库页签覆盖总览 · 全部研究 · 中长线策略 · 哪天出结果 · 研究地图 · 方法与可信度 · 按主题；默认总览', () => {
    renderPage()
    const tabs = screen.getAllByRole('tab').map(t => t.textContent)
    const count = (tab: string): number => LAB_STUDIES.filter(x => x.tab === tab).length
    expect(tabs).toEqual(['总览', '全部研究', '查研究', '中长线策略', `哪天出结果 · ${MONITOR_RECORDS.length}`, '研究地图', `方法与可信度 · ${count('audit')}`, `按主题 · ${LAB_STUDIES.length - count('audit')}`])
    expect(screen.getByRole('tab', { name: '总览' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('lab-intro')).toBeTruthy()
    expect(screen.queryByTestId('lab-cards')).toBeNull()
    expect(screen.queryByTestId('lab-late-cycle')).toBeNull()
  })

  it('全部研究：汇总、分档与排名、每项研究的卡片三块；点卡片切到对应主题并显示那项研究', () => {
    renderPage(at('all'))
    expect(screen.getByRole('tab', { name: '全部研究' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('strategy-summary')).toBeTruthy()
    expect(screen.getByTestId('lab-ranking')).toBeTruthy()
    expect(within(screen.getByTestId('lab-cards')).getAllByRole('button')).toHaveLength(LAB_STUDIES.length)
    // 汇总在排名前，排名在卡片前
    expect(screen.getByTestId('strategy-summary').compareDocumentPosition(screen.getByTestId('lab-ranking')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('lab-ranking').compareDocumentPosition(screen.getByTestId('lab-cards')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByTestId('lab-card-lab-vol-confirm'))
    expect(screen.getByRole('tab', { name: /^按主题/ }).getAttribute('aria-selected')).toBe('true')
    expect(topic(/^仓位与分散/).getAttribute('aria-current')).toBe('true')
    expect(screen.getByTestId('lab-vol-confirm')).toBeTruthy()
    expect(screen.queryByTestId('lab-cards')).toBeNull()
  })

  it('总览默认展示作者模拟方案的五个条目，主指标读对应回测，研究细则默认收起', () => {
    renderPage()
    expect(screen.getAllByTestId(/^lab-bcard-/).map(x => x.dataset.testid)).toEqual(['l078', 'v22', 'l093', 'l152', 'l004'].map(id => 'lab-bcard-' + id))
    for (const plan of screen.getAllByTestId(/^lab-plan-/)) expect(plan.dataset.in).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '全部 ' + BASKET_ENTRIES.length }))
    expect(screen.getAllByTestId(/^lab-plan-/).filter(x => x.dataset.in === 'true')).toHaveLength(5)
    for (const id of ['l098', 'l152', 'l092']) {
      const card = screen.getByTestId('lab-bcard-' + id)
      const obj = BASKET_ENTRIES.find(e => e.rank.id === id)!.obj!
      expect(card.querySelector('dd')?.firstChild?.textContent).toBe(obj.cagr.toFixed(2) + '%')
      expect(card.querySelectorAll('dd')[1].firstChild?.textContent).toBe('−' + Math.abs(obj.mdd).toFixed(2) + '%')
      expect(card.querySelector('details')?.open).toBe(false)
    }
    expect(screen.getByTestId('lab-bcard-l098').textContent).toContain('历史证据较足')
    expect(screen.getByTestId('lab-bcard-l092').textContent).toContain('靠不住，不要用')
    // 档位高不等于在方案里：每张卡写明在不在最终方案
    expect(screen.getByTestId('lab-plan-l098').dataset.in).toBe('false')
    expect(screen.getByTestId('lab-plan-l152').textContent).toContain('每年恢复')
    const comparison = screen.getByTestId('lab-rebalance')
    expect(comparison.closest('details')).toBeNull()
    expect(comparison.textContent).toContain('每年一月（模拟方案频率）10.17%−12.35%')
    expect(screen.getByTestId('lab-l155-semi').textContent).toBe('固定半年（探索对照）10.51%−12.25%')
    const assessment = screen.getByTestId('evaluation-l152')
    fireEvent.click(assessment.querySelector('summary')!)
    expect(assessment.hasAttribute('open')).toBe(true)
    expect(within(assessment).getByTestId('lab-lowvol-broad')).toBeTruthy()
    expect(screen.getByTestId('evaluation-l098').textContent).toContain('0.667')
  })

  it('L-152 主读数、模拟方案年调和半年阈值观察各自标明口径', () => {
    renderPage()
    const card = within(screen.getByTestId('lab-bcard-l152'))
    expect(card.getByText('L-152 原方案回测从各半开始，此后不再平衡，空仓资金不计息。')).toBeTruthy()
    expect(card.getByTestId('lab-plan-l152').textContent).toContain('每年恢复')
    const row = screen.getByTestId('lab-l156-band3')
    expect(row.closest('details')).toBeNull()
    expect(row.textContent).toBe('半年检查，超出 47%–53% 才调（仅降频观察）10.53%−12.24%')
    const detail = screen.getByTestId('lab-threshold-details')
    expect(detail.closest('details')?.open).toBe(false)
    expect(detail.textContent).toContain('低于 47% 或高于 53%')
    expect(detail.textContent).toContain('13 次降至 5 次')
    expect(detail.textContent).toContain('调仓 7 次，年化 10.64%，最大回撤 −12.35%')
    expect(detail.textContent).toContain('未达到研究设定的收益与回撤门槛')
  })

  it('总览括号内显示同一窗口的基准年化和回撤，覆盖全部策略', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '全部 ' + BASKET_ENTRIES.length }))
    for (const { rank, obj } of BASKET_ENTRIES) {
      const results = screen.getByTestId('lab-bcard-' + rank.id).querySelector('.lab-choice__results')!
      const values = Array.from(results.querySelectorAll('dd small'), node => node.textContent)
      const data = obj ?? additionalBacktest(rank.id)!
      expect(values, rank.id).toEqual([data.hold.cagr, data.hold.mdd].map(n => '(' + n.toFixed(2).replace('-', '−') + '%)'))
    }
    for (const [id, label] of [['l098', '恒指 ETF 2800'], ['l152', '四宽基持有'], ['l092', '沪深300'], ['l117', '被动三地组合']]) {
      expect(screen.getByTestId('lab-bcard-' + id).querySelector('.lab-choice__results')?.textContent).toContain('括号里是一直拿着' + label)
    }
  })

  it('补充回测与研究输出一致，多因子按筛选市场切换收益与基准', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '全部 ' + BASKET_ENTRIES.length }))
    const numbers = (id: string) => Array.from(screen.getByTestId('lab-bcard-' + id).querySelectorAll('.lab-choice__results dd'), e => e.textContent)
    expect(numbers('l004')).toEqual(['6.81%(2.40%)', '−19.92%(−44.45%)'])
    expect(numbers('l152')).toEqual(['9.84%(3.68%)', '−12.39%(−44.15%)'])
    expect(numbers('l087')).toEqual(['6.09%(4.96%)', '−39.35%(−45.44%)'])
    expect(numbers('l110')).toEqual(['9.18%(6.62%)', '−22.56%(−46.13%)'])
    expect(numbers('l042')).toEqual(['6.05%(5.49%)', '−53.11%(−55.94%)'])
    expect(numbers('spread')).toEqual(['1.61%(0.40%)', '−65.77%(−71.37%)'])
    expect(numbers('l069')).toEqual(['12.59%(10.74%)', '−48.68%(−55.19%)'])
    expect(numbers('factors')).toEqual(['14.77%(7.00%)', '−24.51%(−29.22%)'])
    fireEvent.change(screen.getByLabelText('按市场筛选'), { target: { value: 'cn' } })
    expect(numbers('factors')).toEqual(['21.79%(12.81%)', '−64.13%(−68.65%)'])
    expect(screen.getByTestId('evaluation-factors').textContent).toContain('未扣交易成本')
    expect(screen.getByTestId('evaluation-factors').textContent).toContain('年化 21.79% 对 12.81%')
    expect(screen.getByTestId('evaluation-factors').textContent).not.toContain('无同口径')
  })

  it('总览按判断分组覆盖所有非基准策略，详细评价保留', () => {
    renderPage()
    const ids: string[] = []
    for (const b of ['use', 'weak', 'verify', 'drop'] as const) {
      fireEvent.click(screen.getByTestId('lab-basket-' + b))
      const shown = screen.getAllByTestId(/^lab-bcard-/).map(x => x.dataset.testid!.slice('lab-bcard-'.length))
      expect(shown).toEqual(basketEntries(b).map(e => e.rank.id))
      ids.push(...shown)
      if (b === 'weak') {
        expect(screen.getByTestId('evaluation-l093').textContent).toContain('8.42')
        expect(screen.getByTestId('evaluation-sellmay').textContent).toContain('4/10')
      }
      if (b === 'verify') expect(screen.getByTestId('lab-bcard-l042').textContent).toContain('L-042 R2')
    }
    expect(ids.sort()).toEqual(RANKING.filter(r => r.tier !== 'base').map(r => r.id).sort())
  })

  it('总览：历史首项沿用档位和排名表顺序，分别展示证据限制、模拟配置和研究对照', () => {
    renderPage()
    expect(MARKET_PICKS.map(p => `${p.slot}:${p.top?.id}`)).toEqual(['us:l078', 'cn:sellmay', 'hk:l098', 'satellite:l093'])
    for (const p of MARKET_PICKS) {
      expect(['A', 'B']).toContain(p.top!.tier)
      // 同一部分里没有比它档位更高、或同档排在它前面的
      const better = RANKING.filter(r => r.slot.includes(p.slot) && (gradeRank(r) < gradeRank(p.top!) || (gradeRank(r) === gradeRank(p.top!) && RANKING.indexOf(r) < RANKING.indexOf(p.top!))))
      expect(better, p.slot).toEqual([])
      expect(screen.getByTestId(`lab-pick-top-${p.slot}`).textContent).toContain(p.top!.name)
    }
    for (const slot of ['us', 'cn', 'satellite']) {
      expect(screen.getByTestId(`lab-pick-gap-${slot}`).textContent).toContain('仅供历史参考。证据不足')
    }
    expect(screen.queryByTestId('lab-pick-gap-hk')).toBeNull()
    expect(screen.getByTestId('lab-pick-mine-us').textContent).toContain('按月调整')
    expect(screen.getByTestId('lab-pick-mine-cn').textContent).toContain('④')
    expect(screen.getByTestId('lab-pick-mine-us').textContent).toMatch(/作者的模拟方案：.*40%.*40%/)
    expect(screen.getByTestId('lab-pick-mine-satellite').textContent).toContain('10%')
    expect(screen.getByTestId('lab-pick-mine-hk').textContent).toContain('没有配置')
    const us = screen.getByTestId('lab-pick-combo-us').textContent ?? ''
    expect(us).toContain('L-146 历史探索')
    expect(us).toContain('按月末净值算回撤')
    expect(us).toContain('加板块动量 + 低波')
    expect(us).toContain('研究对照为单独运行的 R2')
    expect(us).toContain(`${usCombo.current.cagr.toFixed(1)}%`)
    expect(us).toContain('两个写法对 R2 均未过线')
    const cn = screen.getByTestId('lab-pick-combo-cn').textContent
    expect(cn).toContain('L-147 历史探索')
    expect(cn).toContain('五月卖出半仓 + 300 / 红利低波各半 + 金债')
    expect(cn).toContain('研究对照为单独运行的规则④')
    expect(screen.queryByTestId('lab-pick-combo-hk')).toBeNull()
    expect(screen.getByTestId('lab-picks').closest('details')?.open).toBe(false)
    fireEvent.click(screen.getByText('查看各组合部分的历史排名首项'))
    fireEvent.click(screen.getByTestId('lab-pick-top-us'))
    expect(screen.getByRole('tab', { name: '全部研究' }).getAttribute('aria-selected')).toBe('true')
  })

  it('按市场筛选，空分类可以恢复', () => {
    renderPage()
    const filter = screen.getByLabelText('按市场筛选')
    fireEvent.change(filter, { target: { value: 'us' } })
    const shown = BASKET_ENTRIES.filter(e => screen.queryByTestId('lab-bcard-' + e.rank.id))
    expect(shown).toEqual(BASKET_ENTRIES.filter(e => e.rank.slot.includes('us')))
    fireEvent.change(filter, { target: { value: 'hk' } })
    fireEvent.click(screen.getByTestId('lab-basket-drop'))
    fireEvent.click(screen.getByText('看这个市场的全部策略'))
    expect(screen.getByTestId('lab-bcard-l098')).toBeTruthy()
  })

  it('综合排名：每一行有「市场 · 用在」一格', () => {
    renderPage()
    fireEvent.click(screen.getByRole('tab', { name: '全部研究' }))
    for (const r of RANKING) expect(screen.getByTestId(`lab-ranking-place-${r.id}`).textContent, r.id).toContain(r.use)
  })

  it('总览从回测详情跳到对应排名', () => {
    renderPage()
    const panel = screen.getByTestId('evaluation-l078')
    fireEvent.click(panel.querySelector('summary')!)
    fireEvent.click(within(panel).getByText('查看综合排名 →'))
    expect(screen.getByRole('tab', { name: '全部研究' }).getAttribute('aria-selected')).toBe('true')
    expect(document.getElementById('lab-rank-l078')).not.toBeNull()
  })

  it('哪天出结果：开头说明只有前推算数，判定按时间排；记录按下一个复核日排', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    renderPage(at('forward'))
    const lead = screen.getByTestId('lab-forward-lead')
    expect(lead.textContent).toContain('唯一真正没见过的数据')
    const judge = within(lead).getByTestId('lab-forward-judge')
    expect(judge.children).toHaveLength(FORWARD_JUDGE.length)
    for (const id of ['L-141', 'L-086', 'L-093', 'L-039', 'L-138']) expect(judge.textContent).toContain(id)
    // L-086（2029-11）最早
    expect(judge.children[0].textContent).toContain('L-086')
    expect(screen.getByTestId('strategy-monitor')).toBeTruthy()
    expect(await screen.findByTestId('mon-load-error')).toBeTruthy()
    vi.unstubAllGlobals()
  })

  it('方法与可信度：先讲「我们的纪律」五条，再是原规则可信度的研究，最后是历史版本', () => {
    renderPage(at('method'))
    expect(screen.getByRole('tab', { name: /^方法与可信度/ }).getAttribute('aria-selected')).toBe('true')
    const d = screen.getByTestId('lab-discipline')
    for (const id of ['prereg', 'lockbox', 'forward', 'no-flip', 'budget']) expect(within(d).getByTestId(`lab-discipline-${id}`)).toBeTruthy()
    for (const kw of ['预注册', '锁箱', '前推', '不翻改', '预算']) expect(d.textContent, kw).toContain(kw)
    for (const s of LAB_STUDIES.filter(x => x.tab === 'audit')) expect(document.getElementById(s.id), s.id).not.toBeNull()
    expect(d.compareDocumentPosition(screen.getByTestId('lab-overfit-audit')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(screen.getByTestId('lab-history')).getByTestId('lab-v01')).toBeTruthy()
  })

  it('按主题：五个主题二级切换，带研究数；每个主题的研究卡片都在', () => {
    renderPage(at('topic'))
    const nav = screen.getByRole('navigation', { name: '主题' })
    const count = (tab: string): number => LAB_STUDIES.filter(x => x.tab === tab).length
    expect(within(nav).getAllByRole('button').map(b => b.textContent)).toEqual(
      [`牛市后期 · ${count('late')}`, `防下跌 · ${count('trend')}`, `仓位与分散 · ${count('vol')}`, `轮动 · ${count('rotate')}`, `A 股 / 港股 · ${count('cn')}`])
    expect(topic(/^牛市后期/).getAttribute('aria-current')).toBe('true')
    for (const t of ['late', 'trend', 'vol', 'rotate', 'cn'] as const) {
      fireEvent.click(screen.getByTestId(`lab-topic-${t}`))
      expect(screen.getByTestId('lab-panel-topic').dataset.topic).toBe(t)
      for (const s of LAB_STUDIES.filter(x => x.tab === t)) expect(document.getElementById(s.id), s.id).not.toBeNull()
    }
    // 方法与可信度 + 五个主题合起来正好是全部研究，一项不少
    expect(LAB_STUDIES.every(s => ['audit', 'late', 'trend', 'vol', 'rotate', 'cn'].includes(s.tab))).toBe(true)
  }, 30_000)

  it('旧链接：每个旧 ?tab= 值都落到新页签（主题选中对应那个），地址改写成现在的写法', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    const cases: Array<[string, string, string | null, string]> = [
      ['overview', 'overview', null, ''],
      ['summary', 'all', null, '?tab=all'],
      ['rank', 'all', null, '?tab=all#lab-ranking'],
      ['audit', 'method', null, '?tab=method'],
      ['late', 'topic', 'late', '?tab=late'],
      ['trend', 'topic', 'trend', '?tab=trend'],
      ['vol', 'topic', 'vol', '?tab=vol'],
      ['rotate', 'topic', 'rotate', '?tab=rotate'],
      ['cn', 'topic', 'cn', '?tab=cn'],
      ['map', 'map', null, '?tab=map'],
      ['monitor', 'forward', null, '?tab=forward'],
    ]
    // 覆盖 2026-12-06 以前的全部页签值
    expect(cases.map(c => c[0]).sort()).toEqual(['audit', 'cn', 'late', 'map', 'monitor', 'overview', 'rank', 'rotate', 'summary', 'trend', 'vol'])
    for (const [old, tab, topicId, url] of cases) {
      const route = resolveLabTab(old)
      expect(route.tab, old).toBe(tab)
      expect(route.topic, old).toBe(topicId)
      let loc = ''
      function Probe(): null {
        const l = useLocation()
        loc = l.search + l.hash
        return null
      }
      render(
        <MemoryRouter initialEntries={[at(old)]}>
          <Probe />
          <StrategyLab />
        </MemoryRouter>,
      )
      expect(screen.getByTestId(`lab-panel-${tab}`), old).toBeTruthy()
      if (topicId) expect(screen.getByTestId('lab-panel-topic').dataset.topic, old).toBe(topicId)
      expect(loc, old).toBe(url)
      cleanup()
    }
    vi.unstubAllGlobals()
  }, 30_000)

  it('旧链接：#lab-xxx 锚点自动选中所在页签与主题，并能找到那项研究（抽样各分类）', () => {
    const sample = ['lab-overfit-audit', 'lab-recent-health', 'lab-late-cycle', 'lab-heat-more', 'lab-trend', 'lab-crypto-l039', 'lab-vol-confirm', 'lab-bofa-css',
      'lab-sector-rotation', 'lab-country-momentum', 'lab-etf-volume', 'lab-cbond-double-low', 'lab-dead-cat-bounce-us', 'lab-v01']
    for (const id of sample) {
      const s = LAB_STUDIES.find(x => x.id === id)
      renderPage(`/invest/strategy-lab#${id}`)
      const want = id === 'lab-v01' || s?.tab === 'audit' ? 'method' : 'topic'
      expect(screen.getByTestId(`lab-panel-${want}`), id).toBeTruthy()
      if (want === 'topic') expect(screen.getByTestId('lab-panel-topic').dataset.topic, id).toBe(s!.tab)
      expect(document.getElementById(id), id).not.toBeNull()
      cleanup()
    }
    // 锚点和旧 ?tab= 不一致时以锚点为准；研究里的子锚点没带 ?tab= 也能找到所在主题
    renderPage('/invest/strategy-lab?tab=late#lab-trend')
    expect(screen.getByTestId('lab-panel-topic').dataset.topic).toBe('trend')
    cleanup()
    renderPage('/invest/strategy-lab?tab=audit#lab-execution-audit-cn')
    expect(screen.getByTestId('lab-execution-audit-cn')).toBeTruthy()
    cleanup()
    expect(routeOf(null, 'lab-cn-select-frontier-dce-title')).toEqual({ tab: 'topic', topic: 'cn' })
    expect(routeOf('rank', '')).toEqual({ tab: 'all', topic: null, anchor: 'lab-ranking' })
    expect(routeOf('nonsense', '')).toEqual({ tab: 'overview', topic: null })
  }, 30_000)

  it('旧链接：全部 82 项研究的锚点都落到含有它的页签', () => {
    for (const s of LAB_STUDIES) {
      const r = routeOf(null, s.id)
      if (s.tab === 'audit') expect(r.tab, s.id).toBe('method')
      else expect(r, s.id).toEqual({ tab: 'topic', topic: s.tab })
    }
  })

  it('德鲁肯米勒核查里的链接跳到「防下跌」主题的趋势防下跌研究', () => {
    renderPage(at('late'))
    fireEvent.click(within(screen.getByTestId('lab-druckenmiller')).getByRole('link', { name: '趋势防下跌研究' }))
    expect(topic(/^防下跌/).getAttribute('aria-current')).toBe('true')
    expect(screen.getByTestId('lab-trend')).toBeTruthy()
  })

  const jumpButtons = (tab: keyof typeof LAB_GROUPS): number =>
    LAB_STUDIES.filter(s => s.tab === tab).length

  it('同一主题多项研究时有页内跳转；切主题只显示该类研究', () => {
    renderPage(at('vol'))
    const jump = screen.getByRole('navigation', { name: '本页研究' })
    expect(within(jump).getAllByRole('button')).toHaveLength(jumpButtons('vol'))
    expect(screen.queryByTestId('lab-daily-execution')).toBeNull()
    fireEvent.click(topic(/^A 股 \/ 港股/))
    expect(screen.getByTestId('lab-etf-volume')).toBeTruthy()
    expect(within(screen.getByRole('navigation', { name: '本页研究' })).getAllByRole('button')).toHaveLength(jumpButtons('cn'))
    expect(screen.queryByTestId('lab-vol-confirm')).toBeNull()
  })

  it('切页签、切主题、点卡片都新增历史条目：返回键回到上一个页签', () => {
    let nav: NavigateFunction = () => undefined
    let loc = ''
    function Probe(): null {
      nav = useNavigate()
      const l = useLocation()
      loc = l.search + l.hash
      return null
    }
    render(
      <MemoryRouter initialEntries={['/elsewhere', at('method')]} initialIndex={1}>
        <Probe />
        <StrategyLab />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('tab', { name: /^按主题/ }))
    expect(loc).toBe('?tab=late')
    fireEvent.click(topic(/^防下跌/))
    expect(loc).toBe('?tab=trend')
    const failedStudy = LAB_STUDIES.find(s => s.id === 'lab-trend-14')!
    const jump = screen.getByRole('navigation', { name: '本页研究' })
    fireEvent.click(within(jump).getByRole('button', { name: `不通过 ${failedStudy.title}` }))
    expect(loc).toBe('?tab=trend#lab-trend-14')
    act(() => nav(-1))
    expect(loc).toBe('?tab=trend')
    act(() => nav(-1))
    expect(loc).toBe('?tab=late')
    act(() => nav(-1))
    expect(loc).toBe('?tab=method')
    expect(screen.getByRole('tab', { name: /^方法与可信度/ }).getAttribute('aria-selected')).toBe('true')

    fireEvent.click(screen.getByRole('tab', { name: '全部研究' }))
    fireEvent.click(screen.getByTestId('lab-card-lab-vol-confirm'))
    expect(loc).toBe('?tab=vol#lab-vol-confirm')
    act(() => nav(-1))
    expect(loc).toBe('?tab=all')
    expect(screen.getByTestId('lab-cards')).toBeTruthy()
  })

  it('不通过的研究直接显示，同组有效的排在上面', () => {
    renderPage(at('trend'))
    const effective = screen.getByTestId('lab-group-trend-ma').querySelector('#lab-trend')!
    const failedGroup = within(screen.getByTestId('lab-group-trend-ma')).getByRole('region', { name: /^不通过.*项$/ })
    expect(failedGroup.querySelector('#lab-trend-14')).not.toBeNull()
    expect(effective.compareDocumentPosition(failedGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const s of LAB_STUDIES.filter(x => x.tab === 'trend')) {
      const study = document.getElementById(s.id)!
      expect(study.closest('details'), s.id).toBeNull()
      expect(!!study.closest('section.lab-fails'), s.id).toBe(isFailed(s))
    }
  })

  it('金银比 + VIX 双高只留一张卡片；旧锚点落到归纳表里对应的行', () => {
    for (const old of ['lab-gsr-vix', 'lab-gsr-vix-event', 'lab-gsr-half-silver']) {
      expect(LAB_STUDIES.some(s => s.id === old), old).toBe(false)
      renderPage(`/invest/strategy-lab#${old}`)
      const study = screen.getByTestId('lab-gsr-silver-forward')
      expect(study.querySelector(`#${old}`), old).not.toBeNull()
      cleanup()
    }
    expect(LAB_STUDIES.filter(s => s.title.includes('金银比'))).toHaveLength(1)
  })

  it('全仓白银两个月的锚点可打开研究，并显示历史 12 笔与前推区', () => {
    renderPage('/invest/strategy-lab#lab-gsr-silver-forward')
    const study = screen.getByTestId('lab-gsr-silver-forward')
    expect(study.textContent).toContain('前推中')
    expect(study.textContent).toContain('7.08%')
    const rows = within(within(study).getByTestId('lab-gsr-silver-forward-history')).getAllByRole('row')
    expect(rows).toHaveLength(13)
    const best = within(within(study).getByTestId('lab-gsr-silver-forward-history')).getByRole('row', { name: /^2020-07-13 2020-09-14/ })
    expect(within(best).getByText('40.45%')).toBeTruthy()
    const digest = within(study).getByTestId('lab-gsr-silver-forward-digest')
    expect(within(digest).getAllByRole('row')).toHaveLength(7)
    expect(digest.textContent).toContain('1.54%')
    expect(digest.textContent).toContain('13.28%')
  })

  it('旧链接指向不通过的研究时打开对应页签', () => {
    renderPage('/invest/strategy-lab#lab-late-cycle')
    const panel = screen.getByRole('tabpanel', { name: '按主题 · 防下跌' })
    expect(panel.querySelector('#lab-late-cycle')).not.toBeNull()
  })

  it('全部研究的卡片：有效的在上，不通过的直接显示在下方', () => {
    renderPage(at('all'))
    const failed = within(screen.getByTestId('lab-cards')).getByRole('region', { name: /^不通过.*项$/ })
    expect(within(failed).getAllByRole('button')).toHaveLength(LAB_STUDIES.filter(isFailed).length)
    const first = within(screen.getByTestId('lab-cards')).getAllByRole('button')[0]
    expect(LAB_STUDIES.find(s => `lab-card-${s.id}` === first.dataset.testid)?.status).not.toBe('fail')
  })

  it('子分组：每项研究都属于本页签的某个分组，且没有空分组', () => {
    for (const s of LAB_STUDIES) {
      expect(LAB_GROUPS[s.tab].map(g => g.id), s.id).toContain(s.group)
    }
    for (const [tab, groups] of Object.entries(LAB_GROUPS)) {
      for (const g of groups) expect(LAB_STUDIES.some(s => s.tab === tab && s.group === g.id), `${tab}/${g.id}`).toBe(true)
      expect(groupedStudies(tab as keyof typeof LAB_GROUPS).flatMap(g => g.studies)).toHaveLength(LAB_STUDIES.filter(s => s.tab === tab).length)
    }
  })

  it('防下跌页签按子分组显示，BTC 研究单独放在「其他资产」并注明与美股规则无关', () => {
    renderPage(at('trend'))
    const titles = screen.getAllByRole('heading', { level: 2 }).filter(h => h.classList.contains('lab-group__title')).map(h => h.firstChild?.textContent)
    // 有有效研究的分组在前，全是不通过的分组（执行频率与刹车、其他资产）在后
    expect(titles).toEqual(['均线破位', '执行频率与刹车', '期权保护', '其他资产'])
    const other = screen.getByTestId('lab-group-trend-other')
    expect(other.querySelector('#lab-crypto-l039')).not.toBeNull()
    expect(other.textContent).toContain('与美股仓位规则无关')
    expect(screen.getByTestId('lab-group-trend-ma').querySelector('#lab-crypto-l039')).toBeNull()
    const jump = screen.getByRole('navigation', { name: '本页研究' })
    for (const g of LAB_GROUPS.trend) expect(jump.textContent).toContain(g.label)
  })

  it('主题里每个子分组都有标题；研究卡片标出主题与子分组', () => {
    renderPage(at('cn'))
    expect(screen.getByTestId('lab-group-cn-timing').textContent).toContain('择时与仓位')
    expect(screen.getByTestId('lab-group-cn-select').textContent).toContain('选股、行业与防守资产')
    cleanup()
    renderPage(at('all'))
    expect(screen.getByTestId('lab-card-lab-overfit-audit').textContent).toContain('方法与可信度 · 现行规则审计')
    expect(screen.getByTestId('lab-card-lab-crypto-l039').textContent).toContain('防下跌 · 其他资产')
  })

  it('板块动量分组：纯动量（L-037）与启动型（L-065）都在轮动页签', () => {
    renderPage(at('rotate'))
    const sector = screen.getByTestId('lab-group-rotate-sector')
    expect(sector.querySelector('#lab-sector-rotation')).not.toBeNull()
    expect(sector.querySelector('#lab-sector-early-climb')).not.toBeNull()
    expect(screen.getByTestId('lab-sector-table').textContent).toContain('通过')
    expect(screen.getByTestId('lab-sector-early-climb-table').textContent).toMatch(/E1|E2/)
  })

  it('按档位切换行业（L-041）：在轮动页签，两种写法的结论与拆分表来自研究结果', () => {
    renderPage(at('rotate'))
    const table = screen.getByTestId('lab-tier-switch-table')
    expect(table.textContent).toContain(ts.C1.verdict)
    expect(table.textContent).toContain(ts.C2.verdict)
    expect(within(screen.getByTestId('lab-tier-switch-split')).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByTestId('lab-tier-switch-excess')).getAllByRole('row')).toHaveLength(4)
    expect(screen.getByTestId('lab-group-rotate-industry').querySelector('#lab-tier-switch')).not.toBeNull()
  })

  it('A 股流动性踩踏防守（L-047）：在 A 股页签择时子分组，结论与大跌段来自研究结果', () => {
    renderPage(at('cn'))
    const table = screen.getByTestId('lab-liquidity-defense-table')
    expect(table.textContent).toContain(liq.candidates.C1.verdict)
    expect(table.textContent).toContain(liq.candidates.C2.verdict)
    expect(within(screen.getByTestId('lab-liquidity-defense-episodes')).getAllByRole('row')).toHaveLength(liq.candidates.C1.episodes.length + 1)
    expect(screen.getByTestId('lab-group-cn-timing').querySelector('#lab-liquidity-defense')).not.toBeNull()
  })

  it('缩量横盘突破（L-048）：确认候选结论与相关表来自研究结果', () => {
    renderPage(at('cn'))
    const table = screen.getByTestId('lab-range-compression-table')
    expect(table.textContent).toContain(rangeComp.candidates.C1.verdict)
    expect(table.textContent).toContain(rangeComp.candidates.C2.verdict)
    expect(within(screen.getByTestId('lab-range-compression-corr')).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByTestId('lab-range-compression-explore')).getAllByRole('row')).toHaveLength(3)
    expect(screen.getByTestId('lab-group-cn-timing').querySelector('#lab-range-compression')).not.toBeNull()
  })

  it('2026-11-28 新增三项（L-049 / L-051 / L-052）：放在对应页签与分组', () => {
    renderPage(at('rotate'))
    expect(screen.queryByTestId('lab-group-rotate-style')).toBeNull()
    expect(LAB_GROUPS.rotate.map(g => g.label)).toEqual(['板块动量', '按档位切换行业', '多资产轮动', '跨国轮动'])
    cleanup()
    renderPage(at('vol'))
    expect(screen.getByTestId('lab-group-vol-lever').querySelector('#lab-spx-qqq-tilt')).not.toBeNull()
    cleanup()
    renderPage(at('cn'))
    const cn = screen.getByTestId('lab-group-cn-select')
    expect(cn.querySelector('#lab-dead-cat-bounce')).not.toBeNull()
    expect(cn.querySelector('#lab-theme-pe-cn')).not.toBeNull()
    expect(cn.querySelector('#lab-lowvol-core-cn')).not.toBeNull()
  })

  it('L-056 ETF 择时 2005–2010 确认检验：放在 A 股择时与仓位分组，按 2026-11-28 统一归类标「不通过」', () => {
    renderPage(at('cn'))
    expect(screen.getByTestId('lab-group-cn-timing').querySelector('#lab-etf-timing-confirm')).not.toBeNull()
    const s = LAB_STUDIES.find(x => x.id === 'lab-etf-timing-confirm')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    expect(s?.summary.startsWith('不通过：收益与回撤都过关的只有 5/15 个指数（确认需 9 个）')).toBe(true)
    expect(s?.summary).toContain('同仓位下波动没有降低（0/15）')
    expect(s?.summary).toContain('预注册等级为「部分确认」')
  })

  it('L-057 A 股股债性价比（ERP）历史核对：放在 A 股择时与仓位分组，按 2026-11-28 统一归类标「不通过」', () => {
    renderPage(at('cn'))
    expect(screen.getByTestId('lab-group-cn-timing').querySelector('#lab-erp-timing-cn')).not.toBeNull()
    const s = LAB_STUDIES.find(x => x.id === 'lab-erp-timing-cn')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    expect(s?.summary.startsWith('不通过：六道判定条件全部未过')).toBe(true)
    expect(s?.summary).toContain('预注册等级为「不稳定」')
    expect(s?.summary).toContain('已建的前推记录在后台自动继续，不影响仓位')
  })

  it('L-058 港股卖空持仓降仓：放在「A 股 / 港股 · 择时与仓位」，标「不通过」', () => {
    renderPage(at('cn'))
    expect(screen.getByTestId('lab-group-cn-timing').querySelector('#lab-hk-short-south')).not.toBeNull()
    const s = LAB_STUDIES.find(x => x.id === 'lab-hk-short-south')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    expect(s?.summary.startsWith('不通过：')).toBe(true)
    expect(s?.summary).toContain('预注册等级为「不稳定」')
    expect(s?.summary).toContain('不建前推记录')
  })

  it('L-053 A 股防守核心（红利低波）：放在 A 股选股、行业与防守资产分组，标「不通过」', () => {
    renderPage(at('cn'))
    expect(screen.getByTestId('lab-group-cn-select').querySelector('#lab-lowvol-core-cn')).not.toBeNull()
    const s = LAB_STUDIES.find(x => x.id === 'lab-lowvol-core-cn')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    expect(s?.summary).toContain('预注册等级为「不稳定」')
  })

  it('低频方案历史存档：保留历史规则和证据，指向现行入口，不请求或显示实时指令', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 404 }))
    vi.stubGlobal('fetch', fetcher)
    vi.mocked(useCombinedStrategy).mockClear()
    try {
      await act(async () => renderPage('/invest/strategy-lab#lab-v01'))
      const archive = within(screen.getByTestId('lab-v01'))
      expect(archive.getByRole('heading', { name: '低频方案（2026-11-26 版）：一条按月、一条按日' })).toBeTruthy()
      expect(archive.getByRole('link', { name: '综合策略' }).getAttribute('href')).toBe('/invest/strategy')
      expect(archive.getByRole('link', { name: '策略说明书' }).getAttribute('href')).toBe('/invest/strategy/spec')
      expect(archive.getByRole('link', { name: /L-056/ }).getAttribute('href')).toBe('/invest/strategy-lab#lab-etf-timing-confirm')
      expect(archive.getByTestId('lab-v01-archived').textContent).toContain('被归为「不通过」')
      expect(archive.getByText(/当时的交易假设/)).toBeTruthy()
      expect(archive.queryByText(/现在：|本月不用调|读数暂时加载不了|金叉可进场/)).toBeNull()
      expect(archive.queryByRole('link', { name: /逐只信号/ })).toBeNull()
      expect(useCombinedStrategy).not.toHaveBeenCalled()
      expect(fetcher).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('波动率目标：三个写法的结论、同等仓位对照与当前读数', () => {
    renderPage(at('vol'))
    const table = screen.getByTestId('lab-vt-table')
    for (const id of ['VT1', 'VT2', 'VT3'] as const) expect(within(table).getByTitle(vt.verdict[id]).textContent).toBe('不通过')
    expect(within(screen.getByTestId('lab-vt-events')).getAllByRole('row')).toHaveLength(9)
    expect(screen.getByTestId('lab-vt-now').textContent).toContain(vt.sigmaNow.k.toFixed(2))
  })

  it('A 股成交量检验：三个条件的判定', () => {
    renderPage(at('cn'))
    const table = screen.getByTestId('lab-etf-volume-table')
    for (const id of ['V1', 'V2', 'V3'] as const) expect(table.textContent).toContain(vol.decision[id].text)
    expect(within(table).getAllByRole('row')).toHaveLength(5)
  })

  it('降波动确认检验：10 个市场逐行、上限表 4 行', () => {
    renderPage(at('vol'))
    expect(within(screen.getByTestId('lab-vol-confirm-table')).getAllByRole('row')).toHaveLength(1 + 1 + confirm.overseas.length)
    expect(within(screen.getByTestId('lab-cap-table')).getAllByRole('row')).toHaveLength(5)
    expect(screen.getByTestId('lab-vol-confirm-answer').textContent).toContain('部分成立')
  })

  it('多资产检验：6 行比较、5 个条件、结论不通过', () => {
    renderPage(at('vol'))
    expect(within(screen.getByTestId('lab-multi-table')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-multi-checks')).getAllByRole('row')).toHaveLength(6)
    expect(multi.verdict.passed).toEqual([])
    expect(screen.getByTestId('lab-multi-answer').textContent).toContain('美股上限 80%')
  })

  it('回调事件表可按类型筛选，扩张后段只剩对应几次', () => {
    renderPage(at('trend'))
    const events = screen.getByTestId('lab-events')
    const group = screen.getByRole('group', { name: '按回调类型筛选' })
    const late = data.groups.find(g => g.label.includes('扩张后段'))!
    fireEvent.click(within(group).getByRole('button', { name: /扩张后段/ }))
    expect(within(group).getByRole('button', { name: /扩张后段/ }).getAttribute('aria-pressed')).toBe('true')
    expect(within(events).getAllByRole('row')).toHaveLength(late.n + 1)
    const rec = data.groups.find(g => g.label === '伴随衰退')!
    fireEvent.click(within(group).getByRole('button', { name: /^伴随衰退/ }))
    expect(within(events).getAllByRole('row')).toHaveLength(rec.n + 1)
  })

  it('过拟合审计：DSR 表按 N 逐行、置信集 6 个写法，判定来自研究结果', () => {
    renderPage(at('audit'))
    expect(within(screen.getByTestId('lab-audit-dsr')).getAllByRole('row')).toHaveLength(audit.T1.byN.length + 1)
    expect(within(screen.getByTestId('lab-audit-mcs')).getAllByRole('row')).toHaveLength(7)
    expect(screen.getByTestId('lab-audit-answer').textContent).toContain(audit.T1.verdict)
    expect(screen.getByTestId('lab-audit-answer').textContent).toContain(audit.T1.byN.find(r => r.N === 86)!.dsr.toFixed(2))
  })

  it('期权保护：17 次急跌逐行、两个候选的判定与研究结果一致', () => {
    renderPage(at('trend'))
    expect(within(screen.getByTestId('lab-hedge-events')).getAllByRole('row')).toHaveLength(hedge.events.length + 1)
    const main = screen.getByTestId('lab-hedge-main')
    expect(main.textContent).toContain(hedge.confirm.PPUT.verdict)
    expect(main.textContent).toContain(hedge.confirm.CLLZ.verdict)
    expect(within(screen.getByTestId('lab-hedge-explore')).getAllByRole('row')).toHaveLength(Object.keys(hedge.explore).length + 1)
  })

  it('防守部分趋势债券：14 国逐行，判定与研究结果一致', () => {
    renderPage(at('vol'))
    expect(within(screen.getByTestId('lab-deftrend-countries')).getAllByRole('row')).toHaveLength(deftrend.perCountry.length + 1)
    const main = screen.getByTestId('lab-deftrend-main')
    expect(main.textContent).toContain(deftrend.C1.verdict)
    expect(main.textContent).toContain(deftrend.C2.verdict)
  })

  it('十个月均线 14 国：各国逐行，判定与研究结果一致', () => {
    renderPage(at('trend'))
    expect(within(screen.getByTestId('lab-trend14-countries')).getAllByRole('row')).toHaveLength(trend14.perCountry.length + 1)
    expect(screen.getByTestId('lab-trend14-main').textContent).toContain(trend14.C1.verdict)
  })

  it('纳指与半导体超配、流动性两项：表格逐行，判定来自研究结果', () => {
    renderPage(at('late'))
    expect(within(screen.getByTestId('lab-heat-table')).getAllByRole('row')).toHaveLength(5)
    expect(screen.getByTestId('lab-heat-table').textContent).toContain(heatLiq.heat.N1.verdict)
    expect(within(screen.getByTestId('lab-liquidity-table')).getAllByRole('row')).toHaveLength(3)
    expect(screen.getByTestId('lab-liquidity-table').textContent).toContain(heatLiq.liquidity.Q1.verdict)
  })

  it('跨国动量轮动：两个候选与对只持有美国的比较，判定来自研究结果', () => {
    renderPage(at('rotate'))
    const table = screen.getByTestId('lab-momentum-table')
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(table.textContent).toContain(rotHeat.momentum.C1.verdict)
    expect(table.textContent).toContain(rotHeat.momentum.C2.verdict)
    expect(within(screen.getByTestId('lab-momentum-vsus')).getAllByRole('row')).toHaveLength(5)
  })

  it('多资产趋势 + 动量：两个写法与大熊市逐行，判定来自研究结果', () => {
    renderPage(at('rotate'))
    const table = screen.getByTestId('lab-tm-table')
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(table.textContent).toContain(tm.main.T1.verdict)
    expect(within(screen.getByTestId('lab-tm-bears')).getAllByRole('row')).toHaveLength(tm.bears.length + 1)
  })

  it('更多过热读数：五个指标逐行，49 行业面板判定来自研究结果', () => {
    renderPage(at('late'))
    const table = screen.getByTestId('lab-heat-more-table')
    expect(within(table).getAllByRole('row')).toHaveLength(6)
    expect(table.textContent).toContain(rotHeat.heat.A1.verdict)
    expect(screen.getByTestId('lab-heat-more-p49').textContent).toContain(rotHeat.p49.verdict)
  })

  it('旧的监控页签（?tab=monitor）落到「哪天出结果」：显示监控面板与纪律说明，不显示研究分组', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    renderPage(at('monitor'))
    expect(screen.getByRole('tab', { name: /^哪天出结果/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('lab-panel-forward')).toBeTruthy()
    expect(screen.getByTestId('mon-discipline').textContent).toContain('不据此临时改规则')
    expect(await screen.findByTestId('mon-load-error')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '本页研究' })).toBeNull()
    vi.unstubAllGlobals()
  })

  it('百分比用「−」号', () => {
    expect(pct(-0.338)).toBe('−33.8%')
    expect(pct(0.05, 1, true)).toBe('+5.0%')
    expect(pct(null)).toBe('—')
  })

  it('L-070 美股死猫跳回避：放在降波动 · 个股回避分组，标「不通过」，卡片写明无退市股', () => {
    renderPage(at('vol'))
    const group = screen.getByTestId('lab-group-vol-stock')
    expect(group.querySelector('#lab-dead-cat-bounce-us')).not.toBeNull()
    const s = LAB_STUDIES.find(x => x.id === 'lab-dead-cat-bounce-us')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    const answer = screen.getByTestId('lab-dead-cat-bounce-us-answer').textContent ?? ''
    expect(answer).toContain('美股上无效')
    expect(answer).toContain('没有一只退市股')
    expect(within(screen.getByTestId('lab-dead-cat-bounce-us-table')).getAllByRole('row')).toHaveLength(5)
  })

  it('按新目标小标：只给有可打分候选的卡片，读数来自复算（最好的候选 + 候选数），原状态标签保留', () => {
    // 映射：卡片 → 汇总里链到它的研究编号 → 复算候选
    expect(CARD_OBJECTIVE.get('lab-strategy-optimize')?.best).toBe(findCandidate('L-077', 'K2'))
    expect(CARD_OBJECTIVE.get('lab-strategy-optimize')?.total).toBe(2)
    expect(CARD_OBJECTIVE.get('lab-crypto-l039')?.best).toBe(findCandidate('L-039', 'K1'))
    // 只报夏普的研究没有小标
    expect(CARD_OBJECTIVE.has('lab-dead-cat-bounce-us')).toBe(false)
    for (const id of CARD_OBJECTIVE.keys()) expect(LAB_STUDIES.some(s => s.id === id)).toBe(true)
    renderPage(at('all'))
    const cards = screen.getByTestId('lab-cards')
    const k2 = screen.getByTestId('lab-card-lab-strategy-optimize')
    expect(within(k2).getByTestId('lab-obj-lab-strategy-optimize').textContent).toBe('按新目标 过线 · 2 个候选')
    expect(k2.querySelector('.lab-pill')?.textContent).toBe(LAB_STUDIES.find(s => s.id === 'lab-strategy-optimize')!.statusText)
    expect(within(screen.getByTestId('lab-card-lab-crypto-l039')).getByTestId('lab-obj-lab-crypto-l039').textContent).toBe('按新目标 被护栏挡')
    expect(within(screen.getByTestId('lab-card-lab-dead-cat-bounce-us')).queryByText(/按新目标/)).toBeNull()
    expect(cards.textContent).not.toContain('无法打分')
    expect(cards.querySelectorAll('.lab-obj')).toHaveLength(LAB_STUDIES.filter(s => CARD_OBJECTIVE.has(s.id)).length)
    // 被护栏挡住的写法如实标出
    const guarded = [...CARD_OBJECTIVE.entries()].find(([, o]) => o.best.status === 'guard')!
    expect(screen.getByTestId(`lab-obj-${guarded[0]}`).textContent).toContain('被护栏挡')
  })

  it('按新目标小标：专题页签的页内跳转里也显示', () => {
    renderPage(at('vol'))
    const jump = screen.getByRole('navigation', { name: '本页研究' })
    const withObj = LAB_STUDIES.filter(s => s.tab === 'vol' && CARD_OBJECTIVE.has(s.id))
    expect(withObj.length).toBeGreaterThan(0)
    expect(jump.querySelectorAll('.lab-obj')).toHaveLength(withObj.length)
  })
})

describe('研究中 · 最上面的结论卡', () => {
  it('说清方案里用了几条、要做什么', () => {
    renderPage()
    const card = screen.getByTestId('lab-summary-card')
    expect(card.textContent).toContain('作者的模拟方案采用了这 5 项研究')
    expect(card.textContent).toContain('今天不用根据这张研究表操作。想看作者本月怎么安排，打开「我的策略」。')
    expect(within(card).getByRole('link', { name: '「我的策略」' }).getAttribute('href')).toBe('/invest/my-rules')
  })
})

it('中长线按同组同窗口排名，修改样本不会改变另一市场的比较', () => {
  renderPage(at('long'))
  const [world, domestic] = screen.getAllByRole('table', { name: /^L-38[89]/ })
  const first = (table: HTMLElement) => within(table).getAllByRole('rowheader')[0].textContent
  expect(first(world)).toContain('β 最低')
  expect(first(domestic)).toContain('股六债四')
  expect(domestic.textContent).toContain('7.39%')
  const currency = screen.getByRole('table', { name: 'L-392 1981-2025' })
  expect(first(currency)).toContain('实际汇率最弱五国')
  expect(currency.textContent).toContain('12.26%')
  const transfer = screen.getByRole('table', { name: /L-395/ })
  expect(first(transfer)).toContain('本币股市最强五地')
  expect(transfer.textContent).toContain('差 +1.00')
  const windows = screen.getAllByLabelText('样本与压力测试')
  const etf = screen.getByRole('table', { name: /L-399/ })
  expect(within(etf).getAllByRole('rowheader')).toHaveLength(2)
  expect(etf.textContent).toContain('差 +0.14')
  fireEvent.change(windows[4], { target: { value: '延后一天 · 全期' } })
  expect(etf.textContent).toContain('差 +0.42')
  expect(etf.textContent).toContain('6.35%')
  fireEvent.change(windows[4], { target: { value: '期末 · 三倍成本 · 全期' } })
  expect(first(etf)).toContain('全池等权')
  expect(etf.textContent).toContain('差 −0.17')
  const bonds = screen.getByRole('table', { name: /L-405/ })
  expect(within(bonds).getAllByRole('rowheader')).toHaveLength(4)
  expect(first(bonds)).toContain('按期限利差选债')
  expect(bonds.textContent).toContain('差 +0.13')
  fireEvent.change(windows[5], { target: { value: '1994 至 2025 年' } })
  expect(first(bonds)).toContain('固定五年债')
  fireEvent.change(windows[5], { target: { value: '2019 至 2025 年' } })
  expect(first(bonds)).toContain('固定一年债')
  fireEvent.change(windows[3], { target: { value: '2022 至 2025 年' } })
  expect(transfer.textContent).toContain('差 −0.08')
  fireEvent.change(windows[2], { target: { value: '2022-2025' } })
  expect(currency.textContent).toContain('差 −0.13')
  expect(first(currency)).toContain('弱汇率加本币股市筛选')
  expect(currency.textContent).toContain('差 +1.37')
  fireEvent.change(windows[0], { target: { value: '2003-2025' } })
  expect(world.textContent).toContain('差 −0.76')
  expect(first(domestic)).toContain('股六债四')
  fireEvent.change(screen.getAllByLabelText('组内排序')[1], { target: { value: 'drawdown' } })
  expect(first(domestic)).toContain('分红增长较快')
  expect(screen.getAllByRole('link', { name: '回测报告' })[0].getAttribute('href')).toContain('research/long-term/long-term-2026-12-29/RESULTS.html')
})


describe('总览和综合排名共用登记核对', () => {
  it('刷新期间不闪现旧方案或整页待核对卡片，恢复后保留所选分组', () => {
    const registry = vi.mocked(useRegistryList)
    const page = () => <MemoryRouter initialEntries={[at('overview')]}><StrategyLab /></MemoryRouter>
    registry.mockReturnValue(reviewed)
    const { rerender } = render(page())
    fireEvent.click(screen.getByTestId('lab-basket-use'))
    registry.mockReturnValue({ ...reviewed, loading: true })
    rerender(page())
    expect(screen.getByText(/完成后显示筛选结果/)).toBeTruthy()
    expect(screen.queryAllByTestId(/^lab-bcard-/)).toHaveLength(0)
    expect(screen.queryByTestId('lab-pick-mine-us')).toBeNull()
    registry.mockReturnValue(reviewed)
    rerender(page())
    expect(screen.getByTestId('lab-basket-use').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('lab-bcard-l098')).toBeTruthy()
  })

  const without = (...keys: string[]) => ({
    ...reviewed, data: { ...realRegistry, rows: realRegistry.rows.filter(r => !keys.includes(r.key)) },
  })

  it('缺转债前推暂停整套比例，不从其余四条拼装模拟方案，独立研究保留', () => {
    vi.mocked(useRegistryList).mockReturnValue(without('L-093#2'))
    renderPage()
    expect(screen.getByTestId('lab-summary-card').textContent).toContain('L-093#2')
    expect(screen.queryByTestId('lab-plan-l078')).toBeNull()
    expect(screen.queryByTestId('lab-pick-mine-us')).toBeNull()
    expect(screen.queryByTestId('lab-pick-top-satellite')).toBeNull()
    expect(screen.getByTestId('lab-pick-top-us')).toBeTruthy()
    expect(screen.getByTestId('lab-bcard-l093').dataset.basket).toBe('paused')
    expect(screen.getByTestId('lab-bcard-l093').textContent).toContain('12.22%')
    expect(screen.queryByTestId('lab-assessment-l093')).toBeNull()
    expect(screen.getByTestId('lab-assessment-l098').textContent).toContain('替换价值待核实')
  })

  it('港股复核缺失只撤下本项，原排序不自动递补，组合核验各自独立', () => {
    vi.mocked(useRegistryList).mockReturnValue(without('L-111', 'L-147'))
    renderPage()
    expect(screen.getByTestId('lab-summary-card').textContent).toContain('5 项研究')
    expect(screen.queryByTestId('lab-pick-top-hk')).toBeNull()
    expect(screen.queryByTestId('lab-pick-combo-cn')).toBeNull()
    expect(screen.getByTestId('lab-pick-combo-us')).toBeTruthy()
    expect(screen.getByTestId('lab-basket-use').textContent).toContain('0')
    fireEvent.click(screen.getByRole('button', { name: '待核对 1' }))
    expect(screen.getByTestId('lab-bcard-l098').textContent).toContain('L-111')
    expect(screen.getByTestId('lab-bcard-l098').textContent).not.toContain('历史证据较足')
    expect(screen.queryByTestId('lab-plan-l098')).toBeNull()
  })

  it('索引不完整时隐藏示例比例、现行判断和各档首项，重试成功才恢复', () => {
    const registry = vi.mocked(useRegistryList)
    const retry = vi.fn()
    const page = () => <MemoryRouter initialEntries={[at('all')]}><StrategyLab /></MemoryRouter>
    registry.mockReturnValue({ ...reviewed, data: { ...realRegistry, status: 'partial' }, retry })
    const { rerender } = render(page())
    expect(screen.getByTestId('lab-example-paused').textContent).toContain('登记索引不完整')
    expect(screen.queryByTestId('lab-ranking-plan')).toBeNull()
    expect(screen.queryByTestId('lab-ranking-grade-l098')).toBeNull()
    expect(screen.getByTestId('lab-ranking-row-l098').textContent).toContain('8.02%')
    fireEvent.click(screen.getByRole('button', { name: '重新核对登记' }))
    expect(retry).toHaveBeenCalledOnce()
    registry.mockReturnValue({ ...reviewed, loading: true })
    rerender(page())
    expect(screen.getByTestId('lab-ranking-paused-l078').textContent).toContain('正在核对')
    expect(screen.queryByTestId('lab-ranking-plan')).toBeNull()
    registry.mockReturnValue({ ...reviewed, error: 'offline' })
    rerender(page())
    expect(screen.getByTestId('lab-summary-card').textContent).toContain('无法读取')
    registry.mockReturnValue(reviewed)
    rerender(page())
    expect(screen.getByTestId('lab-ranking-plan')).toBeTruthy()
    expect(screen.getByTestId('lab-ranking-grade-l098').textContent).toBe('A')
  })

  it('历史示例的独立依据失效不会隐藏已核对的模拟方案', () => {
    vi.mocked(useRegistryList).mockReturnValue(without('L-113'))
    renderPage(at('all'))
    expect(screen.getByTestId('lab-example-paused').textContent).toContain('L-113')
    expect(screen.getByTestId('lab-summary-card').textContent).toContain('5 项研究')
    expect(screen.queryByTestId('lab-ranking-plan')).toBeNull()
  })
})
