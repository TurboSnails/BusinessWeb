import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import ResearchMap, { cellStatus, mapTally } from './ResearchMap'
import { RESEARCH_MAP, RESEARCH_QUEUE, RESEARCH_GAPS } from './data/research-map'
import { useRegistryList } from '../research-registry/useRegistry'
import diag from './data/portfolio-diagnosis.json'
import { auditedSource } from '../research-registry/nature-audit'
import type { RegistryRow } from '../research-registry/model'
import { existsSync, readFileSync } from 'node:fs'
// @ts-expect-error 使用生产登记解析器
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'

const verified = { ...auditedSource, status: 'complete' as const }
const ledger = readFileSync('docs/research/LEDGER.md', 'utf8')
const studies = readFileSync('docs/research/short-term-studies.csv', 'utf8')
const reviewedRows: RegistryRow[] = buildRegistry(ledger, studies, { fileExists: existsSync }).rows
vi.mock('../research-registry/useRegistry', () => ({
  useRegistryList: vi.fn(() => ({ error: null, retry: vi.fn(), data: null })),
}))

describe('研究中 · 研究地图', () => {
  it('14 个方向各有三个市场的格子；计数覆盖全部 42 格', () => {
    expect(RESEARCH_MAP).toHaveLength(14)
    for (const row of RESEARCH_MAP) for (const m of ['us', 'cn', 'hk'] as const) expect(row[m].length, `${row.name}/${m}`).toBeGreaterThan(0)
    const t = mapTally()
    expect(Object.values(t).reduce((a, b) => a + b, 0)).toBe(42)
    expect(t.mixed).toBeGreaterThan(0)
    expect(cellStatus([{ s: 'pass', text: '甲' }, { s: 'fail', text: '乙' }])).toBe('mixed')
    expect(cellStatus([{ s: 'ready', text: '数据' }, { s: 'warn', text: '缺口' }])).toBe('mixed')
    expect(RESEARCH_GAPS.map(g => g.title).join('')).not.toMatch(/日历效应|组合有效赌注数/)
    const items = RESEARCH_MAP.flatMap(r => [...r.cn, ...r.hk, ...r.us])
    for (const id of ['L-092', 'L-037']) {
      expect(items.find(c => c.text.includes(id) && c.text.includes('L-157'))?.s).toBe('fail')
    }
  })

  it('显示筛选覆盖率，旧登记可直接跳回原文', () => {
    const row = { id: 'L-413', key: 'L-413', date: '2026-12-29', title: '油价突破', market: '美股', method: 'oil', sourceSha256: '1'.repeat(64),
      verdict: '线索', conclusion: '防守线索', links: [], structured: true, confirm: 0, explore: 1 } as const
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-01T00:00Z'))
    try {
      vi.mocked(useRegistryList).mockReturnValue({
        data: { ...verified, rows: [{ ...row, links: [] },
          { ...row, id: 'L-415', key: 'L-415', title: '高收益债趋势', verdict: '不通过', links: [] },
          { ...row, id: 'L-038', key: 'L-038', verdict: '未能归类', structured: false, links: [] },
          { ...row, id: 'L-044', key: 'L-044', verdict: '进行中', structured: false, links: [] },
          { ...row, id: 'L-093', key: 'L-093#2', verdict: '进行中', structured: false,
            links: [{ label: '方案', path: 'docs/research/cbond-forward-2026-11-30/SPEC.md' }] }] },
        error: null, retry: vi.fn(),
      })
      render(<MemoryRouter><ResearchMap /></MemoryRouter>)
      const list = within(screen.getByRole('list', { name: '登记结论和下一步' }))
      expect(screen.queryByText('优先补数据')).toBeNull()
      expect(screen.getByRole('heading', { name: '研究进度筛选 · 5 / 5 条登记' })).toBeTruthy()
      expect(screen.getByRole('link', { name: '查阅全部 5 条登记 →' })).toBeTruthy()
      for (const [name, id] of [['美股因子锁箱', 'L-044'], ['可转债双低前推', 'L-093#2']]) {
        const archive = screen.getByRole<HTMLAnchorElement>('link', { name: new RegExp(name) })
        expect(new URL(archive.href).searchParams.get('q')).toBe('=' + id)
      }
      expect(list.getAllByRole('listitem')).toHaveLength(5)
      expect(screen.getByText(/机读登记 2 条/)).toBeTruthy()
      const details = screen.getByRole<HTMLAnchorElement>('link', { name: /按策略查看候选明细/ })
      expect(new URL(details.href).searchParams.get('status')).toBe('有候选明细')
      const link = screen.getByRole('link', { name: /核对尚未明确的历史登记/ })
      const params = new URL((link as HTMLAnchorElement).href).searchParams
      expect(Object.fromEntries(params)).toEqual({ tab: 'search', verdict: '未能归类', nature: '待复核' })
      expect(list.getByRole('link', { name: 'L-413' }).getAttribute('href')).toContain('q=%3DL-413')
      fireEvent.change(screen.getByRole('combobox', { name: '研究进度' }), { target: { value: '冷却中' } })
      expect(list.getAllByRole('listitem')).toHaveLength(1)
      expect(list.getByText(/2027-03-29 前/)).toBeTruthy()
      expect(screen.getByTestId('rm-queue').textContent).toContain('L-059')
    } finally {
      vi.useRealTimers()
      vi.mocked(useRegistryList).mockReturnValue({ data: null, error: null, retry: vi.fn() })
    }
  })

  it('索引读取失败时不继续推荐选题，允许重试', () => {
    const retry = vi.fn()
    vi.mocked(useRegistryList).mockReturnValueOnce({ data: null, error: '断网', retry })
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(screen.queryByText('优先补数据')).toBeNull()
    fireEvent.click(screen.getByText('重新读取'))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('重新读取期间不显示旧建议，即使上次索引完整', () => {
    vi.mocked(useRegistryList).mockReturnValueOnce({
      data: { ...verified, rows: reviewedRows }, loading: true, error: null, retry: vi.fn(),
    })
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(screen.getByText('正在核对研究登记…')).toBeTruthy()
    expect(screen.queryByText('优先补数据')).toBeNull()
  })

  it('按市场和关键词查历史复核，筛选时仍使用全量登记查找后续证据', () => {
    vi.mocked(useRegistryList).mockReturnValue({ data: { ...verified, rows: reviewedRows }, error: null, retry: vi.fn() })
    try {
      render(<MemoryRouter><ResearchMap /></MemoryRouter>)
      const list = within(screen.getByRole('list', { name: '登记结论和下一步' }))
      expect(list.getAllByRole('listitem')).toHaveLength(5)
      fireEvent.click(screen.getByRole('button', { name: '再显示 20 条' }))
      expect(list.getAllByRole('listitem')).toHaveLength(25)
      fireEvent.change(screen.getByRole('searchbox', { name: /按登记编号/ }), { target: { value: 'l-037 板块' } })
      const market = screen.getByRole('combobox', { name: '研究市场' })
      fireEvent.change(market, { target: { value: '美股' } })
      expect(list.getAllByRole('listitem')).toHaveLength(1)
      expect(list.getByText(/重测中未过线/)).toBeTruthy()
      expect(list.getByRole('link', { name: 'L-157' }).getAttribute('href')).toContain('q=%3DL-157')
      fireEvent.change(market, { target: { value: '港股' } })
      expect(list.queryAllByRole('listitem')).toHaveLength(0)
      fireEvent.click(screen.getByRole('button', { name: '清空筛选' }))
      expect(list.getAllByRole('listitem')).toHaveLength(5)
    } finally {
      vi.mocked(useRegistryList).mockReturnValue({ data: null, error: null, retry: vi.fn() })
    }
  })

  it('原文登记延迟年度回补及单因子确认后暂停对应建议，链接指向最新登记', () => {
    const appended = [
      '| L-9901 | 2027-01-01 | 标普趋势转弱时延迟年度回补买单 | 草稿 | 标普 〔市场=US；方法=trend-delayed-rebalancing；确认=0；探索=1〕 | 0 确认，1 项探索 | 进行中 |',
      '| L-9902 | 2027-01-01 | R9 低特质波动确认 | 草稿 | 美国 〔市场=US；方法=r9-resvar-confirmation；确认=1；探索=0〕 | 1 确认，0 项探索 | 进行中 |',
    ]
    const rows: RegistryRow[] = buildRegistry([ledger, ...appended].join('\n'), studies, { fileExists: existsSync }).rows
    for (const row of rows.slice(-2)) expect(row).toMatchObject({ structured: true, verdict: '进行中', warnings: [] })
    vi.mocked(useRegistryList).mockReturnValueOnce({ data: { ...verified, rows }, error: null, retry: vi.fn() })
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(screen.queryByText('优先补数据')).toBeNull()
    expect(screen.queryByText('核对确认条件')).toBeNull()
    expect(screen.queryByText(/纯噪声模拟/)).toBeNull()
    expect(screen.queryByText('查看小样本压力测试')).toBeNull()
    for (const [pattern, id] of [[/发现相近研究/, 'L-9901'], [/发现相关登记/, 'L-9902']] as const) {
      const link = within(screen.getByText(pattern)).getByRole<HTMLAnchorElement>('link', { name: id })
      expect(new URL(link.href).searchParams.get('q')).toBe('=' + id)
    }
  })

  it('复核日期之前不提前给出优先级和锁箱排期', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T10:00Z'))
    try {
      vi.mocked(useRegistryList).mockReturnValueOnce({ data: { ...verified, rows: reviewedRows }, error: null, retry: vi.fn() })
      render(<MemoryRouter><ResearchMap /></MemoryRouter>)
      expect(screen.getByText(/早于选题复核日/)).toBeTruthy()
      expect(screen.queryByText('优先补数据')).toBeNull()
      expect(screen.queryByText('核对确认条件')).toBeNull()
      expect(screen.queryByText(/纯噪声模拟/)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('依据登记保持原版本时，说明估值可知性、历史组合代理和锁箱审计范围', () => {
    vi.mocked(useRegistryList).mockReturnValueOnce({ data: { ...verified, rows: reviewedRows }, error: null, retry: vi.fn() })
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(screen.getByText('优先补数据')).toBeTruthy()
    expect(screen.getByText(/汇率.*事后估值/).textContent).toContain('R2')
    expect(screen.getByText(/SPY.*派付/).textContent).toContain('可用余额')
    expect(screen.getByText(/512890.*512100.*159915.*缺价/).textContent).toContain('停牌基金当天无法成交')
    expect(screen.getByText('停复牌与份额核查').getAttribute('href')).toMatch(/E2-ETF-NOTICES-2027-01-01\.md$/)
    expect(screen.getByText(/2020 年起.*合成净值/).textContent).toContain('AQR 模拟')
    expect(screen.getByText(/覆盖 2008 年的替代组合/).textContent).toContain('发布前回填')
    expect(screen.getByText(/旧脚本曾读取整表/).textContent).toContain('部分泄露')
    expect(screen.getByText(/旧脚本曾读取整表/).textContent).toContain('能核对的源码、提交和登记')
    expect(screen.getByText(/短样本检验在连续月份相关性较强时仍会误报/).textContent).toContain('冻结前不解封')
    const details = screen.getByText('短样本的误报和漏检风险有多大？').closest('details')!
    expect(details.textContent).toMatch(/690 个重叠窗口.*效应都为零.*80 个窗口.*达到预期效应.*249 个窗口.*39 个窗口四项全过/)
    expect(details.textContent).toContain('窗口比例不能当作未来概率')
    expect(details.textContent).toMatch(/纯噪声模拟.*只看统计门槛.*9\.92%.*8\.29%.*实际市场的误报率仍未知/)
    expect(details.textContent).toMatch(/独立验证.*4\.43%.*未参与校准.*6\.63%.*仍超过 5%/)
    expect(details.textContent).toMatch(/人为设定的/)
    expect(details.textContent).toMatch(/至少检出一项.*43\.06%.*15\.99%/)
    expect(screen.getByText('查看小样本压力测试').getAttribute('href')).toMatch(/L044-STRESS-2027-01-01\.md$/)
    expect(screen.getByText('检验功效估算与限制').getAttribute('href')).toMatch(/L044-POWER-2027-01-01\.md$/)
  })

  it('共同依据修订后，按最新登记复核并隐藏两份旧准备建议', () => {
    const rows = reviewedRows.map(row => row.id === 'L-157' ? { ...row, sourceSha256: 'a'.repeat(64) } : row)
    vi.mocked(useRegistryList).mockReturnValueOnce({ data: { ...verified, rows }, error: null, retry: vi.fn() })
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(screen.getByText(/相关登记有变化/)).toBeTruthy()
    expect(screen.getByText(/暂停沿用旧草案/)).toBeTruthy()
    expect(screen.queryByText('优先补数据')).toBeNull()
    expect(screen.queryByText(/旧脚本曾读取整表/)).toBeNull()
    expect(screen.queryByText('检验功效估算与限制')).toBeNull()
    expect(screen.queryByText('查看小样本压力测试')).toBeNull()
    expect(screen.queryByText(/纯噪声模拟/)).toBeNull()
    expect(screen.queryByText('停复牌与份额核查')).toBeNull()
  })

  it('渲染地图、排队研究与缺口；排队列出 L-050 / L-054 / L-059', () => {
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(within(screen.getByTestId('rm-rows')).getAllByRole('listitem').filter(li => li.classList.contains('rm-row'))).toHaveLength(14)
    const queue = screen.getByTestId('rm-queue')
    for (const id of ['L-050', 'L-054', 'L-059']) expect(queue.textContent).toContain(id)
    expect(queue.querySelectorAll(':scope > li')).toHaveLength(RESEARCH_QUEUE.length)
    expect(screen.getByTestId('rm-gaps').querySelectorAll(':scope > li')).toHaveLength(RESEARCH_GAPS.length)
  })

  it('将南向持股 F2 的前推条件和历史数据缺口都归于 L-058', () => {
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    const entry = within(screen.getByTestId('rm-rows')).getByText(/南向个股持股变化/)
    expect(entry.textContent).toMatch(/L-058 F2.*只安排前推.*首次实时写入.*另行预注册/)
    expect(within(entry.closest('li')!).getByText('缺数据')).toBeTruthy()
    const gap = within(screen.getByTestId('rm-gaps')).getByText('港股南向持股变化').closest('li')!
    expect(gap.textContent).toMatch(/L-058.*约两年.*港股因子锁箱期.*F2.*首次实时写入日期/)
    expect(gap.textContent).toMatch(/两所可买名单和调整公告.*榜单不能还原全表.*缺失比例不填零/)
    expect(gap.textContent).not.toContain('L-083')
  })

  it('组合诊断（L-061）：赌注数、相关矩阵与危机表来自诊断数据，标明描述不是推荐', () => {
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    const pd = screen.getByTestId('portfolio-diagnosis')
    expect(pd.textContent).toContain('描述，不是检验，也不是推荐')
    expect(within(screen.getByTestId('pd-corr')).getAllByRole('row').length).toBe(diag.corr.labels.length + 1)
    expect(within(screen.getByTestId('pd-crisis')).getAllByRole('row').length).toBe(diag.crisis.length + 1)
    expect(screen.getByTestId('pd-enb').children.length).toBe(diag.enb.length)
  })
})
