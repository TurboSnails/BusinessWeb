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
