// 金额、占比、股数的统一写法（MasterCards 继续导出，旧引用不变）

export function fmtWeight(ratio: number): string {
  const pct = ratio * 100
  if (pct > 0 && pct < 0.1) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

export function fmtUsd(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e8) return `${(value / 1e8).toFixed(abs >= 1e10 ? 0 : 1)} 亿美元`
  if (abs >= 1e4) return `${Math.round(value / 1e4).toLocaleString('en-US')} 万美元`
  return `${Math.round(value).toLocaleString('en-US')} 美元`
}

export function fmtShares(shares: number): string {
  if (shares >= 1e8) return `${(shares / 1e8).toFixed(2)} 亿股`
  if (shares >= 1e4) return `${(shares / 1e4).toFixed(1)} 万股`
  return `${Math.round(shares).toLocaleString('en-US')} 股`
}

/** 股数变化：+42.7% / −23.3%（用真正的减号），保留一位小数 */
export function fmtChange(pct: number): string {
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : ''
  return `${sign}${Math.abs(pct).toFixed(1)}%`
}
