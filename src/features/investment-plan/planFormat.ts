// 投资计划 2026 页共用的格式化与输入校验函数（纯函数，无 React 依赖）

export const num = (s: string) => (s.trim() === '' ? NaN : parseFloat(s))
export const fmtMoney = (n: number) => (Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 1 }) : '—')
export const fmtPct = (n: number, d = 1) => (Number.isFinite(n) ? `${n.toFixed(d)}%` : '—')

/** 金额：空=未填；须为 ≥0 的数字才参与合计与再平衡。 */
export function amountError(raw: string): string | null {
  if (raw.trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n)) return '请输入数字'
  if (n < 0) return '金额需 ≥ 0'
  return null
}

/** 目标占比：空=未填；须 > 0。 */
export function targetError(raw: string): string | null {
  if (raw.trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n)) return '请输入数字'
  if (n <= 0) return '目标需 > 0'
  return null
}

export const dayDiff = (a: Date, b: Date) =>
  Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000)

/** 语气色：驱动 Pill / Note / 卡片色条 */
export type Tone = 'green' | 'yellow' | 'red' | 'blue' | 'gray'
