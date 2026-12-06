import React from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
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
import { OBJECTIVE, findCandidate, pp } from '../features/strategy-lab/data/objective-rescore'
import StrategyLab, { CARD_OBJECTIVE, LAB_GROUPS, LAB_STUDIES, STRATEGY_LAB_LEAD, groupedStudies, isFailed } from './StrategyLab'
import { MONITOR_RECORDS } from '../features/strategy-lab/monitor/records'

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

  it('页签：六个分类带研究数；默认总览列出全部研究卡片和有效策略初版', () => {
    renderPage()
    const tabs = screen.getAllByRole('tab').map(t => t.textContent)
    const count = (tab: string): number => LAB_STUDIES.filter(x => x.tab === tab).length
    expect(tabs).toEqual(['总览', '全部汇总', '综合排名', `规则可信度 · ${count('audit')}`, `牛市后期 · ${count('late')}`, `防下跌 · ${count('trend')}`, `仓位与分散 · ${count('vol')}`, `轮动 · ${count('rotate')}`, `A 股 / 港股 · ${count('cn')}`, '研究地图', `监控 · ${MONITOR_RECORDS.length}`])
    expect(screen.getByRole('tab', { name: '总览' }).getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByTestId('lab-cards')).getAllByRole('button')).toHaveLength(LAB_STUDIES.length)
    expect(screen.getByTestId('lab-v01')).toBeTruthy()
    expect(screen.queryByTestId('lab-late-cycle')).toBeNull()
  })

  it('点总览卡片切到对应页签并显示那项研究', () => {
    renderPage()
    fireEvent.click(screen.getByTestId('lab-card-lab-vol-confirm'))
    expect(screen.getByRole('tab', { name: /^仓位与分散/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('lab-vol-confirm')).toBeTruthy()
    expect(screen.queryByTestId('lab-cards')).toBeNull()
  })

  it('总览顶部有综合排名与监控两个入口', () => {
    renderPage()
    const start = screen.getByTestId('lab-start')
    expect(within(start).getByTestId('lab-start-rank').textContent).toContain('综合排名')
    expect(within(start).getByTestId('lab-start-monitor').textContent).toContain(`${MONITOR_RECORDS.length} 条`)
    fireEvent.click(screen.getByTestId('lab-start-rank'))
    expect(screen.getByRole('tab', { name: '综合排名' }).getAttribute('aria-selected')).toBe('true')
  })

  it('总览开头按新目标写：现在怎么做、什么过线、各前推何时判', () => {
    renderPage()
    const lead = screen.getByTestId('lab-objective-lead')
    const now = within(lead).getByTestId('lab-objective-now').textContent ?? ''
    for (const kw of ['v2.2', '100%', '高股息', '5%']) expect(now, kw).toContain(kw)
    expect(within(lead).getByTestId('lab-objective-rule').textContent).toContain('年化最多少 1 个百分点')
    const meets = within(lead).getByTestId('lab-objective-meets').textContent ?? ''
    const n = OBJECTIVE.counts
    expect(meets).toContain(`${n.scorable} 个能比的候选里 ${n.pass} 个过线、${n.guard} 个被年化护栏挡住、${n.fail} 个不过线`)
    expect(meets).toContain(pp(findCandidate('L-098', 'C2').dR))
    const fwd = within(lead).getByTestId('lab-objective-forward')
    expect(fwd.children).toHaveLength(FORWARD_JUDGE.length)
    for (const id of ['L-141', 'L-086', 'L-093', 'L-039', 'L-138']) expect(fwd.textContent).toContain(id)
    expect(fwd.textContent).toContain('2029-12')
    // 在「先看这两页」之前
    expect(lead.compareDocumentPosition(screen.getByTestId('lab-start')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('旧链接 #lab-xxx 直接打开对应页签；?tab= 可分享', () => {
    renderPage('/invest/strategy-lab#lab-late-cycle')
    expect(screen.getByRole('tab', { name: /^防下跌/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('lab-late-cycle')).toBeTruthy()
  })

  it('德鲁肯米勒核查里的链接跳到「防下跌」页签的趋势防下跌研究', () => {
    renderPage(at('late'))
    fireEvent.click(within(screen.getByTestId('lab-druckenmiller')).getByRole('link', { name: '趋势防下跌研究' }))
    expect(screen.getByRole('tab', { name: /^防下跌/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('lab-trend')).toBeTruthy()
  })

  const jumpButtons = (tab: keyof typeof LAB_GROUPS): number =>
    LAB_STUDIES.filter(s => s.tab === tab).length

  it('同一页签多项研究时有页内跳转；切页签只显示该类研究', () => {
    renderPage(at('vol'))
    const jump = screen.getByRole('navigation', { name: '本页研究' })
    expect(within(jump).getAllByRole('button')).toHaveLength(jumpButtons('vol'))
    expect(screen.queryByTestId('lab-daily-execution')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: /^A 股 \/ 港股/ }))
    expect(screen.getByTestId('lab-etf-volume')).toBeTruthy()
    expect(within(screen.getByRole('navigation', { name: '本页研究' })).getAllByRole('button')).toHaveLength(jumpButtons('cn'))
    expect(screen.queryByTestId('lab-vol-confirm')).toBeNull()
  })

  it('切页签、点卡片都新增历史条目：返回键回到上一个页签', () => {
    let nav: NavigateFunction = () => undefined
    let loc = ''
    function Probe(): null {
      nav = useNavigate()
      const l = useLocation()
      loc = l.search + l.hash
      return null
    }
    render(
      <MemoryRouter initialEntries={['/elsewhere', at('audit')]} initialIndex={1}>
        <Probe />
        <StrategyLab />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('tab', { name: /^防下跌/ }))
    expect(loc).toBe('?tab=trend')
    const failedStudy = LAB_STUDIES.find(s => s.id === 'lab-trend-14')!
    const jump = screen.getByRole('navigation', { name: '本页研究' })
    fireEvent.click(within(jump).getByRole('button', { name: `不通过 ${failedStudy.title}` }))
    expect(loc).toBe('?tab=trend#lab-trend-14')
    act(() => nav(-1))
    expect(loc).toBe('?tab=trend')
    act(() => nav(-1))
    expect(loc).toBe('?tab=audit')
    expect(screen.getByRole('tab', { name: /^规则可信度/ }).getAttribute('aria-selected')).toBe('true')

    fireEvent.click(screen.getByRole('tab', { name: '总览' }))
    fireEvent.click(screen.getByTestId('lab-card-lab-vol-confirm'))
    expect(loc).toBe('?tab=vol#lab-vol-confirm')
    act(() => nav(-1))
    expect(loc).toBe('')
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
    const panel = screen.getByRole('tabpanel', { name: '防下跌' })
    expect(panel.querySelector('#lab-late-cycle')).not.toBeNull()
  })

  it('总览：有效的研究卡片在上，不通过的直接显示在下方', () => {
    renderPage(at('overview'))
    const failed = screen.getByRole('region', { name: /^不通过.*项$/ })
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

  it('只有一项研究的页签也显示子分组标题；总览卡片标出页签与子分组', () => {
    renderPage(at('cn'))
    expect(screen.getByTestId('lab-group-cn-timing').textContent).toContain('择时与仓位')
    expect(screen.getByTestId('lab-group-cn-select').textContent).toContain('选股、行业与防守资产')
    cleanup()
    renderPage()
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

  it('有效策略初版：美股读数来自综合策略，A 股读数加载失败时有提示', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderPage()
    expect(screen.getByTestId('lab-v01-us-now').textContent).toBe('股票仓位保持在你上限的 85%，本月不用调。')
    expect(await screen.findByText('读数暂时加载不了')).toBeTruthy()
    expect(within(screen.getByTestId('lab-v01')).getByRole('link', { name: 'ETF 择时观察（逐只信号）' }).getAttribute('href')).toBe('/lab/etf-timing')
    vi.unstubAllGlobals()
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

  it('监控页签（?tab=monitor）：显示监控面板与纪律说明，不显示研究分组', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    renderPage(at('monitor'))
    expect(screen.getByRole('tab', { name: /^监控/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('lab-panel-monitor')).toBeTruthy()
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
    renderPage()
    const cards = screen.getByTestId('lab-cards')
    const k2 = screen.getByTestId('lab-card-lab-strategy-optimize')
    expect(within(k2).getByTestId('lab-obj-lab-strategy-optimize').textContent).toBe('按新目标 过线 · 2 个候选')
    expect(k2.querySelector('.lab-pill')?.textContent).toBe(LAB_STUDIES.find(s => s.id === 'lab-strategy-optimize')!.statusText)
    expect(within(screen.getByTestId('lab-card-lab-crypto-l039')).getByTestId('lab-obj-lab-crypto-l039').textContent).toBe('按新目标 过线')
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
