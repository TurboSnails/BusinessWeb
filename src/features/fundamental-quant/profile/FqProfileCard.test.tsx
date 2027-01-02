import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useScreen } from '../data'
import { FLAG } from '../types'
import type {
  DisplayUnit, FactorGroup, FactorKey, PresetKey, ScreenFile,
} from '../types'
import { FqProfileCard } from './FqProfileCard'

vi.mock('../data', () => ({ useScreen: vi.fn() }))
const mockedUseScreen = vi.mocked(useScreen)

const FACTORS: { key: FactorKey; short: string; group: FactorGroup; unit: DisplayUnit }[] = [
  { key: 'cn_ep_ttm', short: 'PE', group: '价值', unit: 'x' },
  { key: 'cn_ep_ded_ttm', short: '扣非 PE', group: '价值', unit: 'x' },
  { key: 'cn_bp', short: 'PB', group: '价值', unit: 'x' },
  { key: 'cn_sp_ttm', short: 'PS', group: '价值', unit: 'x' },
  { key: 'cn_cfp_ttm', short: '现金流收益率', group: '价值', unit: 'pct' },
  { key: 'cn_dy_ttm', short: '股息率', group: '股东回报', unit: 'pct' },
  { key: 'cn_roe_ttm', short: 'ROE', group: '盈利', unit: 'pct' },
  { key: 'cn_gpa_ttm', short: '毛利 / 资产', group: '盈利', unit: 'pct' },
  { key: 'cn_accruals', short: '应计 / 资产', group: '质量', unit: 'pct' },
  { key: 'cn_asset_growth', short: '资产同比', group: '投资', unit: 'pct' },
  { key: 'cn_np_growth_yoy', short: '扣非利润同比', group: '成长', unit: 'pct' },
  { key: 'cn_sue', short: '盈余惊喜', group: '盈余惊喜', unit: 'sd' },
  { key: 'cn_sur', short: '营收惊喜', group: '盈余惊喜', unit: 'sd' },
]
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'cn_multi4', label: '惊喜 + 换手稳定 + 价值' },
  { key: 'cn_vqs', label: '价值 + 质量 + 惊喜' },
  { key: 'cn_pead2', label: '盈余 + 营收惊喜' },
  { key: 'cn_quality', label: '质量（简化）' },
  { key: 'cn_value_rev_lowvol', label: '价值 + 反转 + 低波 + 低换手' },
  { key: 'cn_fscore_cheap', label: '便宜 + 基本面改善' },
  { key: 'cn_dy_ttm', label: '高股息' },
  { key: 'cn_ep_ttm', label: '盈利收益率（低 PE）' },
  { key: 'cn_ep_ttm_neutral', label: '盈利收益率（行业市值中性）' },
]

function factorColumn<T>(value: T): Record<FactorKey, T[]> {
  return Object.fromEntries(FACTORS.map(({ key }) => [key, [value]])) as Record<FactorKey, T[]>
}
function presetColumn<T>(value: T): Record<PresetKey, T[]> {
  return Object.fromEntries(PRESETS.map(({ key }) => [key, [value]])) as Record<PresetKey, T[]>
}
function makeData(): ScreenFile {
  return {
    schema: 'fq-screen-cn/1', asof: '2026-11-30', generatedAt: '2026-12-05T00:00:00Z',
    dataSnapshot: { prices: '测试', fin: '测试', latestReportPeriod: '2026-09-30' },
    universe: { listed: 5000, inUniverse: 4500, afterSizeCut: 3846, rules: [] }, selectionRules: [],
    factors: FACTORS.map(meta => ({
      ...meta, label: meta.short, direction: 1, doc: '测试', financialsApplicable: true,
    })),
    presets: PRESETS.map(({ key, label }) => ({
      key, label, short: label, components: [], round: '测试', verdict: 'reference', verdictNote: '测试',
      verdictSource: '测试', verdictMetric: 'tmu_cap', posthoc: false,
    })),
    industries: ['银行'],
    rows: {
      code: ['600000'], name: ['测试股份'], ind: [0], mcap: [1500], mcapFloat: [1234.5], amt20: [3],
      sizeTier: [1], flags: [0], reportPeriod: ['2026-09-30'], f8: [6],
      display: factorColumn<number | null>(10), pct: factorColumn<number | null>(80), pctScope: factorColumn<0 | 1>(0),
      scores: presetColumn<number | null>(85), rank: presetColumn<number | null>(null), top: presetColumn<0 | 1>(0),
    },
  }
}

const ui = (code = '600000') => <MemoryRouter><FqProfileCard code={code} eager /></MemoryRouter>
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.restoreAllMocks() })

describe('基本面量化画像', () => {
  it('渲染概览、13 个分族因子、标记和选股器链接', () => {
    const data = makeData()
    data.rows.flags = [FLAG.ST | FLAG.FINANCIAL]
    data.rows.pctScope.cn_sue = [1]
    mockedUseScreen.mockReturnValue({ state: 'ok', data })
    render(ui())

    expect(screen.getByRole('region', { name: '基本面量化画像' })).toBeTruthy()
    expect(screen.getByText('数据日期 2026-11-30')).toBeTruthy()
    expect(screen.getByText('测试股份')).toBeTruthy()
    expect(screen.getByText('1,235 亿元')).toBeTruthy()
    expect(screen.getByText('中间 40%')).toBeTruthy()
    expect(screen.getByText('6 / 8')).toBeTruthy()
    expect(screen.getByText('ST')).toBeTruthy()
    expect(screen.getByText('金融业')).toBeTruthy()
    expect(document.querySelectorAll('.fq-pf-factor')).toHaveLength(13)
    expect(document.querySelectorAll('.fq-pf-group')).toHaveLength(7)
    expect(screen.getAllByText('行业百分位 80')).toHaveLength(12)
    expect(screen.getByText('全市场百分位 80')).toBeTruthy()
    expect(screen.getByRole('link', { name: '在选股器查看' }).getAttribute('href')).toBe('/invest/fundamental-quant?sq=600000&list=all&min30=1&out=1')
    expect(screen.getByText('入选仅反映当期排名。研究判定可能晚于选股截面，不能作为当时的买入依据。')).toBeTruthy()
  })

  it('加载中、数据不可用、代码不在截面中都有平实状态', () => {
    mockedUseScreen.mockReturnValue({ state: 'loading' })
    const view = render(ui('920001'))
    expect(screen.getByRole('status').textContent).toContain('加载中')

    mockedUseScreen.mockReturnValue({ state: 'error' })
    view.rerender(ui('920001'))
    expect(screen.getByRole('alert').textContent).toContain('基本面量化数据暂不可用')
    expect(screen.getByRole('alert').textContent).toContain('本页其他内容不受影响')

    mockedUseScreen.mockReturnValue({ state: 'ok', data: makeData() })
    view.rerender(ui('920001'))
    expect(screen.getByText('该代码暂无基本面量化画像')).toBeTruthy()
    expect(screen.getByText(/920001 不在 2026-11-30 的截面中/)).toBeTruthy()
    expect(screen.getByText(/北交所新股、已经退市/)).toBeTruthy()
  })

  it('归母与扣非亏损显示亏损，真正缺失的原始值和百分位显示横线', () => {
    const data = makeData()
    data.rows.flags = [FLAG.LOSS]
    data.rows.display.cn_ep_ttm = [null]
    data.rows.display.cn_ep_ded_ttm = [null]
    data.rows.pct.cn_ep_ded_ttm = [0]
    data.rows.display.cn_bp = [null]
    data.rows.pct.cn_bp = [null]
    mockedUseScreen.mockReturnValue({ state: 'ok', data })
    render(ui())

    const pe = screen.getByText('PE', { exact: true }).closest('li')!
    const deductedPe = screen.getByText('扣非 PE', { exact: true }).closest('li')!
    const pb = screen.getByText('PB', { exact: true }).closest('li')!
    expect(within(pe).getByText('亏损')).toBeTruthy()
    expect(within(deductedPe).getByText('亏损')).toBeTruthy()
    expect(within(deductedPe).getByText('行业百分位 0')).toBeTruthy()
    expect(within(pb).getByText('—')).toBeTruthy()
    expect(within(pb).getByText('百分位 —')).toBeTruthy()
    expect(within(pb).queryByText('亏损')).toBeNull()
  })

  it('列出各自的有效排名分母、研究判定和快照提示', () => {
    const data = makeData()
    data.rows.top.cn_multi4 = [1]
    data.rows.rank.cn_multi4 = [1, 2, 3]
    data.rows.top.cn_dy_ttm = [1]
    data.rows.rank.cn_dy_ttm = [1, null, 2]
    mockedUseScreen.mockReturnValue({ state: 'ok', data, notice: '名单仅供历史研究。' })
    render(ui())

    const rules = screen.getByRole('region', { name: '进入规则前 20%' })
    expect(within(rules).getAllByRole('listitem')).toHaveLength(2)
    expect(within(rules).getByText('惊喜 + 换手稳定 + 价值')).toBeTruthy()
    expect(rules.textContent).toContain('第 1 名 / 有效排名 3 只')
    expect(screen.getByText('名单仅供历史研究。')).toBeTruthy()
    expect(rules.textContent).toContain('对照')
    expect(within(rules).getByText('高股息')).toBeTruthy()
    expect(rules.textContent).toContain('第 1 名 / 有效排名 2 只')
    expect(within(rules).queryByText('质量（简化）')).toBeNull()
  })

  it('没有入选规则时给出空说明', () => {
    mockedUseScreen.mockReturnValue({ state: 'ok', data: makeData() })
    render(ui())
    expect(screen.getByText('未进入任何规则的前 20%。')).toBeTruthy()
  })

  it('快照结构异常由卡片内部捕获', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // React 开发模式经 window error 事件重抛渲染异常；不拦下的话 jsdom 会把预期中的堆栈直接写到 stderr
    const swallow = (event: ErrorEvent) => event.preventDefault()
    window.addEventListener('error', swallow)
    const data = makeData()
    const malformed = { ...data, rows: { ...data.rows, code: null } } as unknown as ScreenFile
    mockedUseScreen.mockReturnValue({ state: 'ok', data: malformed })
    try {
      render(ui())
    } finally {
      window.removeEventListener('error', swallow)
    }
    expect(screen.getByRole('alert').textContent).toContain('基本面量化画像暂不可用')
    expect(screen.getByRole('alert').textContent).toContain('本页其他内容不受影响')
  })

  it('默认不加载：没有 IntersectionObserver 时显示按钮，点击后才读截面', () => {
    mockedUseScreen.mockClear()
    mockedUseScreen.mockReturnValue({ state: 'loading' })
    render(<MemoryRouter><FqProfileCard code="600000" /></MemoryRouter>)
    expect(mockedUseScreen).not.toHaveBeenCalled()
    screen.getByRole('button', { name: '查看基本面量化画像' }).click()
    return Promise.resolve().then(() => expect(mockedUseScreen).toHaveBeenCalled())
  })

  it('有 IntersectionObserver 时进入视口才加载', async () => {
    mockedUseScreen.mockClear()
    mockedUseScreen.mockReturnValue({ state: 'loading' })
    let fire: ((entries: { isIntersecting: boolean }[]) => void) | null = null
    class FakeObserver { constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { fire = cb } observe(): void {} disconnect(): void {} }
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    try {
      render(<MemoryRouter><FqProfileCard code="600000" /></MemoryRouter>)
      expect(mockedUseScreen).not.toHaveBeenCalled()
      const { act } = await import('@testing-library/react')
      act(() => { fire?.([{ isIntersecting: true }]) })
      expect(mockedUseScreen).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
