// 自动 DCF 能不能用来下判断（公司页信号与对账、买入提醒、筛选、条件价、雷达页、价位线都用这一份）。规则先定，不随结果调整：
// 合理价 ÷ 现价在 1/2 到 2 倍之内（含两端）才参与，高估与低估按同一倍数处理。
// 2 倍沿用估值对账「超过 2 倍算分歧过大」的既有门槛。不改 DCF 参数去贴合股价；DCF 页照常可看。
// 本人保存的 DCF 用的是自己的假设，不受此限。
import type { DcfSummary } from './filter.ts'

export const AUTO_DCF_MAX_MULTIPLE = 2

/** 自动 DCF 不参与判断的原因；可以参与、或不是自动 DCF 时返回 null */
export function autoDcfExclusion(dcf: Partial<DcfSummary> | undefined): { short: string; reason: string } | null {
  if (!dcf || dcf.source === 'mine' || dcf.price == null) return null
  const ratio = dcf.current != null && dcf.current > 0 ? dcf.price / dcf.current : null
  if (ratio == null) return { short: '缺少现价', reason: '缺少现价，无法判断是否可用' }
  const times = ratio.toFixed(2)
  if (ratio < 1 / AUTO_DCF_MAX_MULTIPLE) return {
    short: '偏离现价过大',
    reason: `合理价只有现价的 ${times} 倍，低于 0.5 倍的可用下限。自动估算按近三期平均现金流外推，增速最高只给 15%，高增长或正在大额投资的公司容易算低`,
  }
  if (ratio > AUTO_DCF_MAX_MULTIPLE) return {
    short: '偏离现价过大',
    reason: `合理价是现价的 ${times} 倍，高于 2 倍的可用上限。可能是现金流处在高点，或股本、现金口径把结果算高`,
  }
  if (dcf.credibility === 'low') return { short: '模型可信度低', reason: '模型可信度低：近年自由现金流有负值，外推不可靠' }
  return null
}
