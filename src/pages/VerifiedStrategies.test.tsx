import React from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRegistryList } from '../features/research-registry/useRegistry'
import { realRegistry } from '../features/research-registry/realRegistry.fixture'
import { verifiedObjective } from './VerifiedStrategies.objective'
import daily from '../features/strategy-lab/data/verified-daily.json'
import recheck from '../features/strategy-lab/data/daily-recheck.json'
import sector from '../features/strategy-lab/data/sector-rotation.json'
import style from '../features/strategy-lab/data/style-rotation.json'
import StrategyLab, { LAB_STUDIES } from './StrategyLab'
import { findCandidate } from '../features/strategy-lab/data/objective-rescore'
import { RANKING } from '../features/strategy-lab/data/strategy-ranking'
import { gradeLabel } from '../features/strategy-lab/data/grade'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MQ } from '../styles/breakpoints'
import VerifiedStrategies, { DEFAULT_TAB, VERIFIED, VERIFIED_LEAD, resolveTab } from './VerifiedStrategies'

vi.mock('../features/research-registry/useRegistry', async importOriginal => ({
  ...await importOriginal<typeof import('../features/research-registry/useRegistry')>(),
  useRegistryList: vi.fn(),
}))

const reviewed = { data: realRegistry, loading: false, error: null, retry: vi.fn() }
beforeEach(() => {
  vi.mocked(useRegistryList).mockReturnValue(reviewed)
})

vi.mock('../features/combined-strategy/load', () => ({
  useCombinedStrategy: vi.fn(() => ({ status: 'ready', data: { current: { instruction: '股票仓位保持在你上限的 85%，本月不用调。' } } })),
}))

function renderAt(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/invest/verified" element={<VerifiedStrategies />} />
        <Route path="/invest/strategy-lab" element={<StrategyLab />} />
      </Routes>
    </MemoryRouter>,
  )
}


const legs = (a: string[]) => ({ 'V+': a[0], 'V-': a[1], 'M+': a[2], 'P+': a[3], 'S+': a[4], MKT: a[5] })
const reading = { mom: { 'V+': 0.16, 'V-': 0.08, 'M+': 0.12, 'P+': 0.14, 'S+': 0.2, MKT: 0.12 }, r1: ['S+', 'V+'], r2: { 'V+': 0.2, 'V-': 0, 'M+': 0.2, 'P+': 0.2, 'S+': 0.2, MKT: 0.2 } }
const emptyRet = { R1: null, R2: null, EW6: null, STATIC: null, MKT: null }
const STYLE_BODY = {
  since: '2026-12', until: '2027-11',
  groups: { us: { label: '美国', legs: legs(['IVE', 'IVW', 'MTUM', 'QUAL', 'IJR', 'IVV']) }, intl: { label: '海外发达市场', legs: legs(['EFV', 'EFG', 'IMTM', 'IQLT', 'SCZ', 'EFA']) } },
  legNames: { 'V+': '价值', 'V-': '成长', 'M+': '动量', 'P+': '高盈利', 'S+': '小盘', MKT: '大盘' },
  radar: { month: '2026-11', us: reading, intl: null },
  rows: [],
  summary: { through: null, us: { months: 0, cumulative: emptyRet }, intl: { months: 0, cumulative: emptyRet } },
}

afterEach(() => vi.unstubAllGlobals())

describe('通过检验页', () => {
  it.each(VERIFIED.map(x => [x.id, x.anchor] as const))('缺 tab 时 #%s 按精确锚点选中所属策略并展开', (id, anchor) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified#' + anchor)
    expect(screen.getByTestId(`verified-panel-${id}`)).toBeTruthy()
    expect(document.getElementById(anchor)).toBeTruthy()
  })
  it('有效 tab 优先于锚点；无效 tab 才按锚点反查，未知锚点回默认', () => {
    const [a, b] = VERIFIED
    expect(resolveTab(b.id, '#' + a.anchor)).toBe(b.id)
    expect(resolveTab('bogus', '#' + b.anchor)).toBe(b.id)
    expect(resolveTab(null, '#' + b.anchor + '-x')).toBe(DEFAULT_TAB)
  })
  it('查看策略对照表链接触控高度不小于 44px', () => {
    const css = readFileSync(resolve(__dirname, '../styles/verified.css'), 'utf8')
    expect(css).toMatch(/\.vf-reading-head a \{[^}]*min-height: 44px/)
  })

  it.each(['verified-glance-title', 'vf-objective-title', 'verified-pc-title', 'lab-three-market-sizing'])('直达 #%s 时只展开目标所在的区域', id => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=three-market#' + id)
    expect(document.getElementById(id)).toBeTruthy()
    expect(screen.getByTestId('verified-glance').hasAttribute('open')).toBe(id === 'verified-glance-title')
    expect(screen.getByTestId('verified-details').hasAttribute('open')).toBe(id === 'lab-three-market-sizing')
  })

  it('电脑上对照表和详细理由直接铺开，换策略也不收回去', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === MQ.lg, media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified')
    const opened = () => ['verified-glance', 'verified-more', 'verified-details'].map(id => screen.getByTestId(id).hasAttribute('open'))
    expect(opened()).toEqual([true, true, false])
    fireEvent.click(within(screen.getByTestId('verified-glance')).getByRole('button', { name: VERIFIED[1].label }))
    expect(screen.getByTestId(`verified-panel-${VERIFIED[1].id}`)).toBeTruthy()
    expect(opened()).toEqual([true, true, false])
  })

  it('从无 tab 的锚点进入时，打开总表也保留锚点所属策略', () => {
    renderAt('/invest/verified#lab-defensive-tilt')
    fireEvent.click(screen.getByRole('link', { name: '查看策略对照表' }))
    expect(screen.getByTestId('verified-panel-tilt')).toBeTruthy()
    expect(screen.getByTestId('verified-glance').hasAttribute('open')).toBe(true)
  })
  it('页首可直接打开策略对照表，并保留当前策略', () => {
    renderAt('/invest/verified?tab=sector')
    const groups = within(screen.getByRole('group', { name: '通过检验的策略分组' })).getAllByRole('button')
    expect(groups.map(button => button.textContent)).toEqual(['仍值得看', '证据待补', '不建议照做'])
    for (const button of groups) {
      expect(document.querySelectorAll(`[id="${button.getAttribute('aria-controls')}"]`)).toHaveLength(1)
    }
    const link = screen.getByRole('link', { name: '查看策略对照表' })
    expect(link.getAttribute('href')).toBe('/invest/verified?tab=sector#verified-glance-title')
    fireEvent.click(link)
    expect(screen.getByTestId('verified-glance').hasAttribute('open')).toBe(true)
    expect(screen.getByTestId('verified-panel-sector')).toBeTruthy()
  })
  it('页头说明、导航当前页；板块轮动页签先写为什么没加入综合策略', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=sector')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('通过检验')
    expect(screen.getByTestId('verified-lead').textContent).toContain(VERIFIED_LEAD)
    const trio = screen.getByRole('navigation', { name: '策略相关页面' })
    expect(within(trio).getByRole('link', { name: '已通过 · 通过检验' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(VERIFIED.map(v => v.label))
    const why = screen.getByTestId('verified-why')
    expect(within(why).getAllByRole('listitem')).toHaveLength(VERIFIED.find(v => v.id === 'sector')!.reasons.length)
    expect(screen.getByTestId('lab-sector-table').textContent).toContain(sector.main.S1.verdict)
  })

  it('每个页签先给大白话结论和成绩表，理由与完整研究默认收起；已采用的写明在方案里', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=refill')
    const panel = screen.getByTestId('verified-panel-refill')
    const order = ['verified-plain', 'verified-overview', 'verified-advice', 'verified-why', 'verified-explain', 'verified-pros', 'verified-details']
      .map(id => screen.getByTestId(id))
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(within(panel).getAllByRole('heading', { level: 2 }).slice(0, 4).map(h => h.textContent)).toEqual(['谷底回补 + 管理期货', '以前的成绩', '结论与未采用原因', '策略原理与优势'])
    expect(screen.getByTestId('verified-status').textContent).toContain('在最终方案里（模拟）：按月调整的部分')
    expect(screen.getByTestId('verified-objective-groups').textContent).toContain('谷底回补 + 管理期货列入作者模拟方案，其余 8 项未纳入')
    expect((screen.getByTestId('verified-more') as HTMLDetailsElement).open).toBe(false)
    // 成绩表用按天重算的数字，不再是只看月末的 −20.55%
    const overview = within(screen.getByTestId('verified-overview')).getAllByRole('row')
    expect(overview).toHaveLength(5)
    expect(overview[1].textContent).toContain('12.28%')
    expect(overview[1].textContent).toContain('−32.81%')
    expect(overview[4].textContent).toContain('−55.25%')
    const details = screen.getByTestId('verified-details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(within(details).getByTestId('lab-strategy-optimize-r2')).toBeTruthy()
  })

  it('一览表：五项都在，点名字切页签', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified')
    const glance = screen.getByTestId('verified-glance')
    expect(within(glance).getAllByRole('row')).toHaveLength(VERIFIED.length + 1)
    fireEvent.click(within(glance).getByRole('button', { name: '管理期货卫星' }))
    expect(screen.getByTestId('verified-panel-mf')).toBeTruthy()
    expect(within(screen.getByTestId('verified-overview')).getAllByRole('row')).toHaveLength(6)
  })

  it('板块轮动影子读数：加载失败有提示；成功时显示当月入选', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=sector')
    expect(await screen.findByText('影子读数暂时加载不了')).toBeTruthy()
  })

  it('板块轮动影子读数：显示当月入选', async () => {
    const body = { since: '2026-12', until: '2027-11', rows: [], current: null, upcoming: { month: '2026-12', picks: { S1: ['XLE', 'XLK', 'XLB'], S2: null } } }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(body) })))
    renderAt('/invest/verified?tab=sector')
    expect(await screen.findByText(/2026-12 入选——S1：能源（XLE）、科技（XLK）、原材料（XLB）；S2：待上月底数据。/)).toBeTruthy()
  })

  it('按日复核：板块轮动页签列出 7 条门槛的月末与日线夏普差和大跌表，结论来自 L-040 结果', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=sector')
    const sec = screen.getByTestId('verified-recheck')
    expect(sec.textContent).toContain(`S1 ${recheck.sector.S1.verdict}`)
    expect(within(screen.getByTestId('verified-recheck-sector')).getAllByRole('row')).toHaveLength(8)
    const crash = within(screen.getByTestId('verified-recheck-crashes')).getAllByRole('row')
    expect(crash).toHaveLength(6)
    expect(crash[5].textContent).toContain('2020')
    expect(crash[5].textContent).toContain('−20% / −34%')
  })

  it('按日复核：防守倾斜页签显示 P2 结论与 G2 余量', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=tilt')
    const sec = screen.getByTestId('verified-recheck')
    expect(sec.textContent).toContain(`P2 ${recheck.tilt.P2.verdict}`)
    expect(sec.textContent).toContain('只深 0.34 个百分点')
    expect(within(screen.getByTestId('verified-recheck-tilt')).getAllByRole('row')).toHaveLength(6)
  })

  it('切到防守倾斜页签', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified')
    fireEvent.click(screen.getByRole('tab', { name: '防守倾斜' }))
    expect(screen.getByTestId('lab-defensive-tilt')).toBeTruthy()
    expect(screen.queryByTestId('lab-sector-rotation')).toBeNull()
  })

  it('切页签新增历史条目：返回键回到上一个页签', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    let nav: NavigateFunction = () => undefined
    function Grab(): null {
      nav = useNavigate()
      return null
    }
    render(
      <MemoryRouter initialEntries={['/invest/verified?tab=style']}>
        <Grab />
        <Routes>
          <Route path="/invest/verified" element={<VerifiedStrategies />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('tab', { name: '防守倾斜' }))
    expect(screen.getByTestId('verified-panel-tilt')).toBeTruthy()
    act(() => nav(-1))
    expect(screen.getByTestId('verified-panel-style')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '风格轮动' }).getAttribute('aria-selected')).toBe('true')
  })

  it('研究中不再收录通过的研究；旧链接跳到通过检验页', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    expect(LAB_STUDIES.some(s => s.status === 'pass')).toBe(false)
    renderAt('/invest/strategy-lab?tab=late#lab-defensive-tilt')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('通过检验')
    expect(screen.getByTestId('lab-defensive-tilt')).toBeTruthy()
  })

  it('旧的 ?tab=sector 链接跳到研究中 · 轮动的板块动量', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/strategy-lab?tab=sector')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('研究中')
    expect(await screen.findByTestId('lab-sector-rotation', {}, { timeout: 10000 })).toBeTruthy()
  })

  it('风格轮动页签：两个候选都通过，但写明一直持有正向腿几乎一样好；没有按日复核', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=style')
    expect(screen.getByTestId('verified-panel-style')).toBeTruthy()
    expect(screen.getByTestId('lab-style-rotation-table').textContent).toContain(style.markets.dxus.R1.sharpe.toFixed(3))
    expect(screen.getByTestId('lab-style-rotation-static').textContent).toContain(style.posthoc.dxus.static.sharpe.toFixed(3))
    expect(style.candidates.R1.verdict).toBe('通过')
    expect(screen.getByTestId('verified-why').textContent).toContain('轮动本身没有多赚')
    expect(screen.queryByTestId('verified-recheck-sector')).toBeNull()
    expect(screen.getByTestId('lab-style-lockbox-verdict').textContent).toContain(`R2「${style.confirm.verdicts.R2.verdict}」`)
    expect(screen.getByTestId('lab-style-lockbox').textContent).toContain(style.confirm.markets.us.R1.sharpe.toFixed(3))
  })

  it('风格轮动影子：显示当月读数表，缺数据的一组给提示', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(STYLE_BODY) })))
    renderAt('/invest/verified?tab=style')
    const table = await screen.findByTestId('mr-style-us')
    expect(within(table).getAllByRole('row')[1].textContent).toContain('小盘')
    expect(within(table).getAllByRole('row')[1].textContent).toContain('入选')
    expect(screen.getByTestId('mr-style-intl').textContent).toContain('暂无读数')
    expect(screen.getByTestId('lab-style-shadow').textContent).toContain('还没有完整月份')
  })

  it('管理期货卫星（L-055）：通过（历史），不建影子；不显示按日复核', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=mf')
    const study = screen.getByTestId('lab-managed-futures')
    expect(study.textContent).toContain('通过（历史）')
    expect(study.textContent).toContain('AQR Capital Management')
    expect(within(screen.getByTestId('lab-managed-futures-table')).getAllByRole('row').length).toBeGreaterThanOrEqual(5)
    const advice = screen.getByTestId('verified-advice')
    expect(advice.textContent).toContain('L-055 C1 的原判是「通过（历史）」')
    expect(advice.textContent).toContain('无杠杆 E1 是报告项，原判「部分成立」')
    expect(advice.textContent).toContain('L-078 R2 另外检验')
    expect(advice.textContent).toContain('不建')
    expect(advice.querySelector('a')?.getAttribute('href')).toContain('/managed-futures-2026-11-28/RESULTS.md')
    expect(screen.queryByTestId('verified-recheck-sector')).toBeNull()
  })

  it('港股高股息保留历史原判，将上市后实盘和锁箱样本分开说明', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=hk-dividend')
    expect(screen.getByTestId('verified-plain').textContent).toContain('已有港股额度时可比较高股息与恒指基金')
    expect(screen.getByTestId('verified-status').textContent).toContain('检验：通过当初的门槛')
    const pros = screen.getByTestId('verified-pros')
    expect(pros.textContent).toContain('3110 的实盘历史')
    expect(pros.textContent).not.toContain('真实的样本外')
    expect(pros.textContent).not.toContain('近期仍有效')
    const reasons = screen.getByTestId('verified-why')
    expect(reasons.textContent).toContain('原判是「历史未证伪」，本项未使用港股因子锁箱样本')
    expect(reasons.textContent).toContain('四只境内跟踪 ETF 相对人民币计恒指全收益的年化基本打平')
    const links = [...screen.getByTestId('verified-advice').querySelectorAll('a')].map(link => link.href)
    expect(links.some(link => link.endsWith('/hk-dividend-2026-11-30/RESULTS.md'))).toBe(true)
    expect(links.some(link => link.endsWith('/full-rebacktest-2026-12-22/alt/RESULTS.md'))).toBe(true)
  })

  it('ETF 动量轮动同时展示原池历史判定、换池反证与两份报告', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=etf-rotation')
    expect(screen.getByTestId('verified-plain').textContent).toContain('L-099 换池复核未通过')
    expect(screen.getByTestId('verified-overview').textContent).toContain('均未达到原门槛')
    expect(screen.getByTestId('verified-pros').textContent).toContain('25.73%')
    const advice = screen.getByTestId('verified-advice')
    expect(advice.textContent).toContain('原判为「历史未证伪」')
    expect(advice.textContent).toContain('预注册结论为「不能推广」')
    expect(advice.textContent).toContain('暂不采用这条轮动规则')
    expect(within(advice).getByRole('link', { name: 'L-092 原检验报告', hidden: true }).getAttribute('href')).toContain('/etf-rotation-cn-2026-11-30/RESULTS.md')
    expect(within(advice).getByRole('link', { name: 'L-099 换池复核报告', hidden: true }).getAttribute('href')).toContain('/rotation-generalize-2026-11-30/RESULTS.md')
  })

  it.each([
    ['calendar-cn', '暂不据此在 5 月减仓'],
    ['three-market', '暂不据此调整仓位'],
  ])('%s 的历史证据不足以支持实际调仓', (tab, conclusion) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=' + tab)
    const advice = screen.getByTestId('verified-advice')
    expect(screen.getByTestId('verified-status').textContent).toContain('检验：通过当初的门槛')
    expect(advice.textContent).toContain(conclusion)
    expect(advice.querySelector('a')?.getAttribute('href')).toContain('/full-rebacktest-2026-12-22/cn/RESULTS.md')
  })

  it('按新目标：页签按综合排名档位排，港股高股息（A）在前、D 档在后；默认打开排在最前的一项', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    expect(VERIFIED.map(v => `${v.id}:${v.obj.tier}:${v.obj.status}`)).toEqual([
      'hk-dividend:A:pass',
      'refill:A:pass',
      'calendar-cn:A:pass',
      'three-market:B:pass',
      'style:C:none',
      'etf-rotation:D:pass',
      'sector:D:pass',
      'tilt:D:pass',
      'mf:D:pass',
    ])
    // 档位与理由来自综合排名，不在本页另判
    for (const v of VERIFIED) expect(v.obj.tier).toBe(RANKING.find(r => r.id === v.rank)!.tier)
    // 同字母里不带减号的在前：谷底回补是 A−、三地四票是 B−（回测好、证据不足），归到「证据待补」
    expect(VERIFIED.map(v => gradeLabel(v.obj.rank)).slice(0, 4)).toEqual(['A', 'A−', 'A−', 'B−'])
    expect(VERIFIED.filter(v => v.obj.group === 'watch').map(v => v.id)).toEqual(['refill', 'calendar-cn', 'three-market', 'style'])
    expect(DEFAULT_TAB).toBe('hk-dividend')
    renderAt('/invest/verified')
    expect(screen.getByTestId('verified-panel-hk-dividend')).toBeTruthy()
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(VERIFIED.map(v => v.label))
  })

  it('按新目标：页首说明新目标、原结论不变，并分成两道关与三组', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified')
    const lead = screen.getByTestId('verified-objective')
    expect(lead.textContent).toContain('年化多出的百分点要大于最大回撤加深的百分点')
    expect(lead.textContent).toContain('年化最多少 1 个百分点')
    expect(lead.textContent).toContain('2008')
    expect(screen.getByTestId('verified-objective-discipline').textContent).toContain('这个结论不改')
    const groups = screen.getByTestId('verified-objective-groups')
    expect(groups.textContent).toContain(`${VERIFIED.length} 项均通过原定检验`)
    expect(screen.getByTestId('verified-objective').textContent).toContain('检验结果与采用情况')
    expect(screen.getAllByRole('tab').map(t => t.getAttribute('aria-selected'))).toHaveLength(VERIFIED.length)
    fireEvent.click(screen.getByRole('tab', { name: 'A 股 ETF 动量轮动' }))
    expect(screen.getByTestId('verified-panel-etf-rotation')).toBeTruthy()
  })

  it('导语先讲按现在的标准怎么看：1 项仍值得看、4 项证据待补、4 项不建议照做（按档位和减号数出来），并链接回研究库总览', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    const n = (g: string): number => VERIFIED.filter(v => v.obj.group === g).length
    expect([n('keep'), n('watch'), n('skip')]).toEqual([1, 4, 4])
    expect(VERIFIED_LEAD).toContain(`这 ${VERIFIED.length} 项当初按各自的门槛通过了检验。按现在的标准，1 项仍值得看、4 项证据待补、4 项不建议照做。`)
    renderAt('/invest/verified')
    const link = within(screen.getByTestId('verified-lead')).getByTestId('verified-lead-library')
    expect(link.getAttribute('href')).toBe('/invest/strategy-lab')
    fireEvent.click(link)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('研究中')
    expect(screen.getByTestId('lab-basket-use')).toBeTruthy()
  })

  it('按新目标：一览表每行有状态与档位；每个页签开头有读数卡，数字读复算数据', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified')
    const hk = findCandidate('L-098', 'C2')
    expect(screen.getByTestId('verified-glance-obj-hk-dividend').textContent).toContain('过线')
    expect(screen.getByTestId('verified-glance-obj-style').textContent).toContain('无法打分')
    const card = screen.getByTestId('verified-objcard')
    expect(card.textContent).toContain('A 档')
    expect(screen.getByTestId('verified-objcard-nums').textContent).toContain(`Δ年化 +${hk.dR.toFixed(2)}、Δ回撤 −${Math.abs(hk.dD).toFixed(2)}`)
    expect(screen.getByTestId('verified-objcard-nums').textContent).toContain('窗口不含 2008')
    expect(screen.getByTestId('verified-objcard-reason').textContent).toBe(RANKING.find(r => r.id === 'l098')!.objective)
    // 原来的内容保留：为什么没加入综合策略、影子记录
    expect(screen.getByTestId('verified-why')).toBeTruthy()
    expect(screen.getByTestId('verified-advice').textContent).toContain('影子记录')
  })

  it('按新目标：D 档项写明不建议照做的理由，含 2008 的最深回撤；无法打分的项说明原因', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=mf')
    expect(screen.getByTestId('verified-objcard').textContent).toContain('按新目标不建议照做')
    expect(screen.getByTestId('verified-objcard-reason').textContent).toContain('需要借钱')
    expect(screen.getByTestId('verified-objcard-nums').textContent).toContain(`含 2008 的整段最深 −${Math.abs(findCandidate('L-055', 'C1').worstDd2008!).toFixed(1)}%`)
    fireEvent.click(screen.getByRole('tab', { name: '风格轮动' }))
    expect(screen.getByTestId('verified-objcard').textContent).toContain('无法打分')
    expect(screen.getByTestId('verified-objcard-nums').textContent).toContain('没法按新目标打分')
  })
})

describe('通过检验结论卡', () => {
  it('第一屏写几项还值得看、真正用上哪一项；检验标准收起但打得开', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified')
    const card = screen.getByTestId('verified-summary')
    expect(card.textContent).toContain('9 项通过了当初的检验，按现在的标准 1 项还值得看、4 项证据不够、4 项不建议照做')
    expect(card.textContent).toContain('作者的模拟方案包含「谷底回补 + 管理期货」。')
    // 正在用的那条同时排在「证据不够」里，要说清楚，不能让人以为自相矛盾
    expect(card.querySelector('.plain-card__do')?.textContent).toContain('证据还不够，所以继续记录效果。你看这页不用操作。')
    const fold = document.querySelector<HTMLDetailsElement>('#verified-standard > details')!
    expect(fold.open).toBe(false)
    expect(within(fold).getByTestId('verified-objective')).toBeTruthy()
    fireEvent.click(fold.querySelector('summary')!)
    expect(fold.open).toBe(true)
  })
})


describe('候选与登记依据', () => {
  it('不同页签只取自己说明的候选，不能用同研究的最高分替代', () => {
    expect(Object.fromEntries(VERIFIED.map(x => [x.ledger, x.obj.candidate?.key ?? null]))).toEqual({
      'L-026': 'P2', 'L-037': 'S1', 'L-042': null, 'L-055': 'C1', 'L-078': 'R2',
      'L-092': 'C1', 'L-096': 'C1', 'L-098': 'C2', 'L-117': 'C1',
    })
    const hk = VERIFIED.find(x => x.id === 'hk-dividend')!
    expect(() => verifiedObjective({ ...hk, objectiveKey: 'C1' })).toThrow(/候选与排名依据不符/)
    expect(() => verifiedObjective({ ...hk, objectiveKey: 'C8' })).toThrow()
  })

  it.each([
    ['refill', 'L-078/R2', '−20.55%'],
    ['etf-rotation', 'L-092/C1', '25.70%'],
    ['calendar-cn', 'L-096/C1', '9.76%'],
    ['hk-dividend', 'L-098/C2', '8.50%'],
    ['three-market', 'L-117/C1', '6.81%'],
  ] as const)('%s 的年化、最大回撤和夏普使用同一次日频重测', (tab, id, old) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=' + tab)
    const { strategy, window } = daily[id]
    const overview = screen.getByTestId('verified-overview')
    const highlighted = overview.querySelectorAll('.vf-self')
    expect(highlighted).toHaveLength(1)
    const pct = (n: number) => (n * 100).toFixed(2).replace('-', '−') + '%'
    expect([...highlighted[0].querySelectorAll('td')].map(x => x.textContent)).toEqual([pct(strategy.cagr), pct(strategy.mdd), strategy.sharpe.toFixed(2)])
    expect(overview.textContent).toContain(window.join(' 至 '))
    const pros = screen.getByTestId('verified-pros')
    expect(pros.textContent).toContain(id)
    expect(pros.textContent).toContain(pct(strategy.cagr))
    expect(pros.textContent).toContain(pct(strategy.mdd))
    expect(pros.textContent).not.toContain(old)
    if (tab === 'calendar-cn') {
      expect(overview.textContent).toContain('4 月末收盘')
      expect(screen.getByTestId('verified-explain').textContent).toContain('10 月最后一个交易日收盘恢复满仓')
    }
    expect(screen.getByTestId('verified-objcard-nums').textContent).toContain(id.replace('/', ' '))
  })

  it.each(['sector', 'tilt', 'style'])('%s 一年只复盘，获准续记后才有正式判定', tab => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    renderAt('/invest/verified?tab=' + tab)
    expect(screen.getByTestId('verified-advice').textContent).toMatch(/2027-12 只复盘.*同意续记.*2029-12 首次判定.*2031-12 终判/)
  })

  it('关联复核改变，只停用受影响页签的结论和对照表建议，保留报告和历史数字', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    const rows = realRegistry.rows.map(r => r.id === 'L-111' ? { ...r, conclusion: '出现新反证' } : r)
    vi.mocked(useRegistryList).mockReturnValue({ ...reviewed, data: { ...realRegistry, rows } })
    renderAt('/invest/verified')
    expect(screen.getByTestId('verified-summary').textContent).toContain('1 项建议暂停展示')
    expect(screen.getByTestId('verified-plain').textContent).toContain('L-111')
    expect(screen.getByTestId('verified-plain').textContent).not.toContain('已有港股额度')
    expect(screen.getByTestId('verified-advice').textContent).not.toContain('可以比较')
    expect(screen.getByTestId('verified-advice').textContent).toContain('L-098 原检验报告')
    expect(screen.getByTestId('verified-overview').textContent).toContain('8.02%')
    expect(screen.getByTestId('verified-glance-obj-hk-dividend').closest('tr')?.textContent).toContain('暂停建议')
    expect(screen.getByTestId('verified-glance-obj-refill').closest('tr')?.textContent).toContain('影子记录中')
    const groups = screen.getByTestId('verified-objective-groups')
    expect(groups.textContent).toContain('谷底回补 + 管理期货列入作者模拟方案，7 项未纳入')
    expect(groups.textContent).toContain('港股高股息的采用情况待核对')
  })

  it.each(['缺少', '更正'])('L-086 登记%s时，采用摘要只暂停受影响条目', change => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    const rows = change === '缺少'
      ? realRegistry.rows.filter(r => r.id !== 'L-086')
      : realRegistry.rows.map(r => r.id === 'L-086' ? { ...r, conclusion: '出现新反证' } : r)
    vi.mocked(useRegistryList).mockReturnValue({ ...reviewed, data: { ...realRegistry, rows } })
    renderAt('/invest/verified?tab=refill')

    expect(screen.getByTestId('verified-plain').textContent).toContain('暂停建议')
    const groups = screen.getByTestId('verified-objective-groups')
    expect(groups.textContent).toContain('9 项均通过原定检验')
    expect(groups.textContent).toContain('7 项未纳入，谷底回补 + 管理期货、管理期货卫星的采用情况待核对')
    expect(groups.textContent).not.toContain('列入作者模拟方案')
  })

  it('刷新中、失败或索引不完整时不能沿用旧建议，重新核对成功后恢复', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    const registry = vi.mocked(useRegistryList)
    const retry = vi.fn()
    registry.mockReturnValue({ ...reviewed, loading: true })
    const page = () => <MemoryRouter initialEntries={['/invest/verified?tab=refill']}><VerifiedStrategies /></MemoryRouter>
    const { rerender } = render(page())
    const groups = () => screen.getByTestId('verified-objective-groups').textContent
    expect(screen.getByTestId('verified-plain').textContent).toContain('正在核对研究登记')
    expect(groups()).toContain('采用情况待核对')
    expect(groups()).not.toMatch(/列入作者模拟方案|项未纳入/)
    expect(screen.queryByRole('button', { name: '重新核对登记' })).toBeNull()
    registry.mockReturnValue({ ...reviewed, error: 'offline', retry })
    rerender(page())
    expect(screen.getByTestId('verified-plain').textContent).toContain('登记簿暂时无法读取')
    expect(screen.getByTestId('verified-status').textContent).not.toContain('按月调整')
    expect(screen.getByTestId('verified-summary').textContent).not.toContain('项还值得看')
    expect(groups()).not.toMatch(/列入作者模拟方案|项未纳入/)
    fireEvent.click(screen.getByRole('button', { name: '重新核对登记' }))
    expect(retry).toHaveBeenCalledOnce()
    registry.mockReturnValue({ ...reviewed, data: { ...realRegistry, status: 'partial' } })
    rerender(page())
    expect(screen.getByTestId('verified-plain').textContent).toContain('登记索引不完整')
    expect(groups()).not.toMatch(/列入作者模拟方案|项未纳入/)
    registry.mockReturnValue(reviewed)
    rerender(page())
    expect(screen.getByTestId('verified-advice').textContent).toContain('影子记录中')
    expect(screen.getByTestId('verified-status').textContent).toContain('按月调整')
    expect(groups()).toContain('谷底回补 + 管理期货列入作者模拟方案，其余 8 项未纳入')
  })
})
