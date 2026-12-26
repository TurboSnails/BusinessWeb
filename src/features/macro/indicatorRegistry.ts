// 指标注册表：同一个读数在不同页面必须是同一口径。新增页面引用 PE 分位、股债利差时先查这里，不要另定窗口。
// 背景（2026-11-30 审计 4.7）：沪深 300 PE 分位在指数估值页 59%（2011 年起月度）、今天几星 52%（近 10 年日度）、
// 指数全景又是近 10 年；同一个数三个答案。统一为：窗口近 10 年、只用真实观测、口径写在读数旁边。
// 可共享的常量放在 indicatorRegistry.json（指数全景静态页经 scripts/index-panorama-sync.mjs 生成 indicator-registry.js 引用同一份）。
import shared from './indicatorRegistry.json'

export interface PercentileRule {
  /** 回看窗口（年），以最新观测为终点 */
  years: number
  /** 至少多少个月的真实观测才给分位 */
  minMonths: number
  label: string
}

/** 指数 PE 历史分位：近 10 年；月度序列满 24 个月才显示（与 index-catalog hasHistory 一致） */
export const PE_PERCENTILE: PercentileRule = shared.pePercentile

/** 指数价格分位：近 10 年月收盘（满 120 个月） */
export const PRICE_PERCENTILE: PercentileRule = shared.pricePercentile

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

/** 股债利差的一种写法：用哪个指数、哪个市盈率、哪个收益率 */
export interface ErpDefinition {
  id: string
  name: string
  formula: string
  index: string
  pe: string
  yield: string
  pages: string[]
  /** 规范口径的数据起点 */
  since?: string
  /** 变体：为什么另用这个口径 */
  why?: string
}

/**
 * A 股股债利差（4.7 对账，2026-12-01）：同一天「指数估值」写 6.16、「今天几星」写 4.63，差在指数与市盈率，
 * 不是算错。规范口径 = 沪深 300（乐咕乐股滚动市盈率）− 10 年期国债；其余页面用的是变体，读数旁必须写明。
 */
export const CN_ERP: { canonical: ErpDefinition; variants: ErpDefinition[] } = shared.cnErp

export function cnErpVariant(id: string): ErpDefinition | undefined {
  return CN_ERP.variants.find(v => v.id === id)
}

/** 读数旁的一句口径说明：「变体：…；本站规范口径是…」 */
export function erpVariantNote(id: string): string {
  const v = cnErpVariant(id)
  if (!v) return ''
  return `口径变体：${v.formula}，指数为${v.index}。本站规范口径是${CN_ERP.canonical.name}（${CN_ERP.canonical.formula}，见「指数估值 · 股债息差」）。${v.why ?? ''}`
}

/** 标普 500 趋势的一种写法 */
export interface TrendDefinition {
  id: 'ten-month' | 'twenty-week' | 'two-hundred-day'
  name: string
  /** 价格与均线怎么取 */
  rule: string
  /** primary：进入综合策略的仓位结论；diagnostic：只作诊断，不改仓位 */
  role: 'primary' | 'diagnostic'
  /** 哪个页面在用、用来回答什么 */
  usedBy: string
  /** 回测与检验出处 */
  evidence: string
}

/**
 * 标普 500 趋势三种定义（5.2 一个权威状态机，2026-12-01）。只有十个月均线进入仓位（宏观攻守 v2.2 的战术修正层），
 * 另两种是别的页面的诊断读数；三者常在月中给出不同答案（例如日线已跌破 200 日线、月均价仍在十个月均线上方），
 * 分歧时按十个月均线执行，月中不动。
 */
/**
 * 市场雷达分位口径（审计 5.3 / L-114 展示层，2026-12-01）。
 * 计分仍用各序列全史分位（与指数估值页「近 10 年」不同）；页面另列近 20 年分位只作对照。
 * 同一读数（如标普 PE）在「指数估值」与「市场雷达」会给出不同分位——以本登记为准，不要混用。
 */
export const RADAR_PERCENTILE = {
  scored: {
    window: 'full-history' as const,
    label: '全史',
    role: 'scored' as const,
    note: '计分与冷热分位用序列全部可得历史；2000 年后估值中枢上移，全史分位更容易偏热。',
  },
  display20y: {
    years: 20,
    label: '近 20 年',
    role: 'display' as const,
    note: '只展示、不计分；与 PE_PERCENTILE（近 10 年）也不同。',
  },
  vsIndexValuation: {
    peYears: PE_PERCENTILE.years,
    note: `指数估值 / 今天几星等页的 PE 分位按注册表近 ${PE_PERCENTILE.years} 年；雷达计分用全史，旁注近 20 年只作对照。`,
  },
} as const

export const SPX_TREND: Record<TrendDefinition['id'], TrendDefinition> = {
  'ten-month': {
    id: 'ten-month',
    name: '十个月均线',
    rule: '标普 500 月均价对其最近 10 个月均价的平均；月末低于均线时，在熔断后的档位上下调一档，已在防守档则维持（下一个月执行）。',
    role: 'primary',
    usedBy: '综合策略 / 宏观攻守 v2.2 的战术修正层',
    evidence: 'L-027（1872–1934）、L-031（14 国）：作用真实但很小；随宏观攻守整体回测，见说明书第六章。',
  },
  'twenty-week': {
    id: 'twenty-week',
    name: '20 周线',
    rule: '周收盘对最近 20 周收盘的平均；连续两根完整周线收在下方记「趋势防守」。',
    role: 'diagnostic',
    usedBy: '牛熊周期面板（宏观温度 · 牛熊周期）的周 / 月技术维度',
    evidence: '本站口径，未经预注册检验；只作复核提示。',
  },
  'two-hundred-day': {
    id: 'two-hundred-day',
    name: '200 日线',
    rule: '日收盘对最近 200 个交易日收盘的平均；跌破即记偏谨慎。',
    role: 'diagnostic',
    usedBy: '宏观大师页的短线档位、宏观攻守外圈预警、市场雷达展示项',
    evidence: '月中跌破均线就减仓（L-016）、改成按日调档（L-017）都检验过，不通过；只作提示。',
  },
}

/** 只作提示的诊断读数（不进评分、档位与综合策略） */
export interface DiagnosticSignalDefinition {
  id: string
  name: string
  /** 怎么算、什么算触发 */
  rule: string
  role: 'diagnostic'
  /** 哪个页面在用、用来回答什么 */
  usedBy: string
  /** 研究出处与结论 */
  evidence: string
  /** 读数文件（public/data 下） */
  file: string
  /** 研究卡片 */
  studyLink: string
  /** 触发门槛（share，0–1） */
  threshold: number
}

/**
 * 美银临界压力信号（CSS）复刻（L-119，2026-12-01 接入宏观温度 · 美股市场）。每个美股交易日由 scripts/stress-signal.mjs 重算，
 * 与研究的 run.py 逐日一致（docs/research/bofa-css-2026-12-01/parity.mjs）。研究结论不支持拿它调仓，只显示读数。
 */
export const STRESS_SIGNAL: DiagnosticSignalDefinition = {
  id: 'bofa-css-replica',
  name: '全球市场有没有突然一起变差',
  rule: '23 个免费日线分项（各国股市与汇率波动、信用与资金利差、SKEW、VIX 期限结构、货币基金流入）各按截至当天的历史标准化；10 个交易日内升幅超过 0.5 个标准差算「上升」。上升的占有读数分项（至少 8 个）的 40% 及以上算触发，触线日及随后 9 个交易日内都算「触发中」。另算扩充版（L-124，只作参考）：再加德债利率波动、欧元区主权利差、欧元政府短债与隔夜利差、欧元与美元兑日元 5 项共 28 项，日经、恒指、斯托克 50、美债、原油、黄金与新兴市场波动有期权隐含波动时改用隐含波动，规则相同。',
  role: 'diagnostic',
  usedBy: '投资决策仪表盘与宏观温度 · 美股市场的「压力信号」卡片，不进宏观攻守、市场雷达评分与综合策略',
  evidence: 'L-119（探索）：「16 次里 15 次在低点附近」不超基准率；触发后一个月平均比平时多涨 2–3 个百分点（1990 年代与 2013 年后），3 个月以上不稳定；逆向加仓、触发时减仓都不比固定仓位好。L-120：触发后加到 1.3 倍也不比固定仓位好，全期回撤深 5.7 个百分点。L-124（探索）：扩充版与原版信号日期大体相同（原版 46 次里 42 次在扩充版前后 10 天内也有），2000–2025 年对上美银 21 / 31 次（原版 17 次）、时点更贴近，但报了 40 次（原版 27 次），F1 0.59 对 0.59，触发后收益没有变好。',
  file: 'stress-signal.json',
  studyLink: '/invest/strategy-lab?tab=vol#lab-bofa-css',
  threshold: 0.4,
}
