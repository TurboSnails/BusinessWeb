/**
 * 伯格公式（Bogle）：长期股票名义预期收益拆成投资收益 + 投机收益。
 *
 *   R = DY + g + s
 *   s = (PE_end / PE_start)^(1/N) − 1
 *
 * DY、g、s、R 一律用「百分数」输入输出（1.17 表示 1.17%），避免和站内其它页混用小数。
 */

export type BogleInput = {
  /** 初始股息率 % */
  dividendYield: number
  /** 预期盈利年化增速 %（长期名义，不是明年一致预期） */
  earningsGrowth: number
  /** 起点估值倍数 */
  peStart: number
  /** 终点估值倍数（持有期末假设） */
  peEnd: number
  /** 持有年数 */
  years: number
}

export type BogleResult = {
  /** DY + g */
  investmentReturn: number
  /** 估值变化的年化贡献 */
  speculativeReturn: number
  /** 三者之和 */
  expectedReturn: number
  /** 持有期末累计名义收益 %：(1+R/100)^N − 1 */
  cumulative: number
}

export type BoglePresetId = 'spx-cape' | 'spx-fwd' | 'csi300' | 'hsi'

export type BoglePreset = {
  id: BoglePresetId
  label: string
  peLabel: string
  note: string
  asOf: string
  input: BogleInput
}

/** 预设：数字可改；asOf 与口径写在 note 里，避免和「点位实时」混为一谈 */
export const BOGLE_PRESETS: BoglePreset[] = [
  {
    id: 'spx-cape',
    label: '标普 500 · CAPE',
    peLabel: 'CAPE',
    asOf: '2026-11',
    note: '股息率用 multpl 月表；起点 CAPE≈36.4；终点取长期常见中枢 17；盈利增速用长期名义约 5.5%，不是明年一致预期。',
    input: { dividendYield: 1.17, earningsGrowth: 5.5, peStart: 36.44, peEnd: 17, years: 10 },
  },
  {
    id: 'spx-fwd',
    label: '标普 500 · 前瞻 PE',
    peLabel: '前瞻 PE',
    asOf: '2026-12',
    note: '股息率同左；起点用站内成分汇总前瞻 PE≈16.2；终点取近十年中位附近 18（可改）；增速仍用长期名义。',
    input: { dividendYield: 1.17, earningsGrowth: 5.5, peStart: 16.2, peEnd: 18, years: 10 },
  },
  {
    id: 'csi300',
    label: '沪深 300',
    peLabel: '滚动 PE',
    asOf: '2026-12',
    note: '起点用站内沪深 300 滚动 PE≈13.0；终点取近年中位附近 12；股息率按宽基常见 2.3% 起手（可改）；增速按名义 GDP+一点溢价约 6%。',
    input: { dividendYield: 2.3, earningsGrowth: 6, peStart: 13.02, peEnd: 12, years: 10 },
  },
  {
    id: 'hsi',
    label: '恒生指数',
    peLabel: 'PE',
    asOf: '2026-09',
    note: '起点用站内参考 PE≈10.5；终点取 12；股息率按恒指常见 3.5% 起手（可改）；增速按名义约 5%。',
    input: { dividendYield: 3.5, earningsGrowth: 5, peStart: 10.48, peEnd: 12, years: 10 },
  },
]

export function speculativeReturn(peStart: number, peEnd: number, years: number): number | null {
  if (!(peStart > 0) || !(peEnd > 0) || !(years > 0)) return null
  return (Math.pow(peEnd / peStart, 1 / years) - 1) * 100
}

export function bogleReturn(input: BogleInput): BogleResult | null {
  const { dividendYield: dy, earningsGrowth: g, peStart, peEnd, years } = input
  if (![dy, g, peStart, peEnd, years].every(Number.isFinite)) return null
  if (!(years > 0) || !(peStart > 0) || !(peEnd > 0)) return null
  const s = speculativeReturn(peStart, peEnd, years)
  if (s === null) return null
  const investmentReturn = dy + g
  const expectedReturn = investmentReturn + s
  const cumulative = (Math.pow(1 + expectedReturn / 100, years) - 1) * 100
  return { investmentReturn, speculativeReturn: s, expectedReturn, cumulative }
}

/** 同一套 DY/g/起点 PE，扫三种终点估值：更贵 / 不变 / 回归 */
export function bogleScenarios(
  base: Omit<BogleInput, 'peEnd'>,
  ends: { label: string; peEnd: number }[],
): { label: string; peEnd: number; result: BogleResult | null }[] {
  return ends.map(({ label, peEnd }) => ({
    label,
    peEnd,
    result: bogleReturn({ ...base, peEnd }),
  }))
}

export function clampInput(partial: Partial<BogleInput>, base: BogleInput): BogleInput {
  const n = (v: number | undefined, fallback: number, min: number, max: number): number => {
    if (v === undefined || !Number.isFinite(v)) return fallback
    return Math.min(max, Math.max(min, v))
  }
  return {
    dividendYield: n(partial.dividendYield, base.dividendYield, 0, 20),
    earningsGrowth: n(partial.earningsGrowth, base.earningsGrowth, -20, 40),
    peStart: n(partial.peStart, base.peStart, 1, 80),
    peEnd: n(partial.peEnd, base.peEnd, 1, 80),
    years: n(partial.years, base.years, 1, 40),
  }
}

export function fmtPct(v: number, digits = 1): string {
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(digits)}%`
}
