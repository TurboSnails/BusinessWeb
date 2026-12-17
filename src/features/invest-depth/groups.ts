import type { TabItem } from '../../components/ui/PageTabs'
import type { SourceId } from '../../pages/IndustryLandscape.data'

/** 产业方向：产业格局与主题研究共用同一套叫法，两页的同类赛道落在同名分组 */
export const OVERVIEW = '总览'
export const COMPUTE = '算力与芯片'
export const TERMINAL = '智能终端'
export const ENERGY = '能源与材料'
export const MEDICAL = '医疗'
export const SPACE = '空天与前沿'
export const CONSUMER = '消费与金融'

/** 产业格局：18 份资料树 + 主题研究卡。Record 键写全，新增 SourceId 时类型检查会报缺 */
export const INDUSTRY_GROUP_OF: Record<SourceId | 'cards', string> = {
  cards: OVERVIEW,
  semi: COMPUTE, ai: COMPUTE, aiapp: COMPUTE,
  robot: TERMINAL, ev: TERMINAL, consumer: TERMINAL,
  solid: ENERGY, pv: ENERGY, nuclear: ENERGY, material: ENERGY,
  drug: MEDICAL, onco: MEDICAL,
  lowalt: SPACE, space: SPACE, military: SPACE, frontier: SPACE,
  baijiu: CONSUMER, bank: CONSUMER,
}

/** 主题研究：核心是总览；固态电池是能源专题。没有消费与金融类赛道，不为对齐硬造 */
export const TREND_GROUP_OF: Record<string, string> = {
  core: OVERVIEW,
  ai: COMPUTE, aiapp: COMPUTE, semi: COMPUTE,
  adas: TERMINAL, robot: TERMINAL,
  'solid-state': ENERGY, newenergy: ENERGY, material: ENERGY,
  biotech: MEDICAL,
  aerospace: SPACE, frontier: SPACE,
}

/** AI Token 十一个页签：总览 / 需求与价格 / 产业链 / 研究结论 */
export const AI_TOKEN_GROUP_OF = {
  overview: OVERVIEW,
  usage: '需求与价格', openrouter: '需求与价格', rivals: '需求与价格', price: '需求与价格',
  middle: '产业链', cloud: '产业链', gpu: '产业链', memory: '产业链', labs: '产业链',
  invest: '研究结论',
} as const

export const INDUSTRY_GROUP_ORDER = [OVERVIEW, COMPUTE, TERMINAL, ENERGY, MEDICAL, SPACE, CONSUMER]
export const TREND_GROUP_ORDER = [OVERVIEW, COMPUTE, TERMINAL, ENERGY, MEDICAL, SPACE]

/** 给页签加上分组并按分组排序（同组内保持原顺序）；未登记的页签放最后、不分组，不会丢 */
export function groupTabItems<T extends string>(
  items: readonly TabItem<T>[],
  groupOf: Readonly<Record<string, string>>,
  order: readonly string[],
): TabItem<T>[] {
  const rank = (item: TabItem<T>): number => {
    const at = order.indexOf(groupOf[item.id])
    return at < 0 ? order.length : at
  }
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map(({ item }) => (groupOf[item.id] ? { ...item, group: groupOf[item.id] } : item))
}
