// 指标注册表：同一个读数在不同页面必须是同一口径。新增页面引用 PE 分位、股债利差时先查这里，不要另定窗口。
// 背景（2026-11-30 审计 4.7）：沪深 300 PE 分位在指数估值页 59%（2011 年起月度）、今天几星 52%（近 10 年日度）、
// 指数全景又是近 10 年；同一个数三个答案。统一为：窗口近 10 年、只用真实观测、口径写在读数旁边。

export interface PercentileRule {
  /** 回看窗口（年），以最新观测为终点 */
  years: number
  /** 至少多少个月的真实观测才给分位 */
  minMonths: number
  label: string
}

/** 指数 PE 历史分位：近 10 年；月度序列满 24 个月才显示（与 index-catalog hasHistory 一致） */
export const PE_PERCENTILE: PercentileRule = { years: 10, minMonths: 24, label: '近 10 年' }

/** 指数价格分位：近 10 年月收盘（满 120 个月） */
export const PRICE_PERCENTILE: PercentileRule = { years: 10, minMonths: 120, label: '近 10 年' }

/** PE 口径说明：中证官网 index-perf / indexValuation 的 `peg` 字段是滚动市盈率（官网文案「PETTM:滚动市盈率」），不是 PEG */
export const PE_CALIBER = {
  csindexPeg: '中证官网滚动市盈率（PE TTM；接口字段名 peg，不是 PEG 比率）',
  membersForward: '成分股 Forward PE 市值加权调和平均（多类股只计一次，预期亏损按负盈利计入）',
  membersTtm: '成分股滚动 PE（TTM）市值加权调和平均',
} as const

/** 把序列截到以最后一个点为终点的近 years 年（含首月） */
export function lastYears<T extends [string, number]>(points: T[], years: number): T[] {
  const last = points[points.length - 1]
  if (!last) return []
  const [y, m] = last[0].slice(0, 7).split('-').map(Number)
  const from = `${y - years}-${String(m).padStart(2, '0')}`
  return points.filter(p => p[0].slice(0, 7) > from)
}
