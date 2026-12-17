import type { SourceId } from '../../pages/IndustryLandscape.data'

/**
 * 产业格局 ↔ 主题研究 ↔ 中线题材 ↔ AI Token 的对应。只登记内容确实重合的一对，
 * 对不上的（军工、消费电子、白酒、银行等）不挂，宁缺毋滥。
 */
export interface RelatedLink { kind: string; label: string; to: string }

const MID = {
  ai: { label: 'AI 主题', to: '/invest/mid-term/ai' },
  oncology: { label: '定制抗癌', to: '/invest/mid-term/oncology' },
  adas: { label: '智能驾驶', to: '/invest/mid-term/adas' },
  robotics: { label: '智能机器人', to: '/invest/mid-term/robotics' },
  'cn-semis': { label: '中国半导体突破', to: '/invest/mid-term/cn-semis' },
  'biotech-global': { label: '创新药出海', to: '/invest/mid-term/biotech-global' },
} as const
export type MidId = keyof typeof MID
export const MID_THEME_LINKS = MID

/** 主题研究赛道：id 与标签（标签取页签短名，测试里与 TRENDS 数据核对） */
export const TREND_LABEL: Record<string, string> = {
  'solid-state': '固态电池', ai: '人工智能', aiapp: 'AI 应用', adas: '智能驾驶', robot: '机器人与具身智能',
  biotech: '创新药', aerospace: '航空航天', newenergy: '新能源', semi: '半导体与先进制造', material: '新材料',
  frontier: '脑机接口、量子计算与合成生物',
}
/** 产业格局资料树的标签 */
export const INDUSTRY_LABEL: Record<SourceId, string> = {
  solid: '固态电池', semi: '半导体产业链', ai: 'AI算力', aiapp: 'AI应用', robot: '机器人', ev: '新能源车与智驾',
  pv: '光伏与储能', drug: '创新药', onco: '精准肿瘤', lowalt: '低空经济', space: '商业航天', military: '军工',
  nuclear: '核电与电网', consumer: '消费电子', baijiu: '白酒', bank: '银行', material: '新材料', frontier: '前沿科技',
}

interface Relation { trends?: string[]; industries?: SourceId[]; mids?: MidId[]; aiToken?: boolean }

/** 产业格局页签 → 其它栏目 */
export const INDUSTRY_RELATION: Partial<Record<SourceId, Relation>> = {
  solid: { trends: ['solid-state'] },
  semi: { trends: ['semi'], mids: ['cn-semis'] },
  ai: { trends: ['ai'], mids: ['ai'], aiToken: true },
  aiapp: { trends: ['aiapp'], mids: ['ai'], aiToken: true },
  robot: { trends: ['robot'], mids: ['robotics'] },
  ev: { trends: ['adas'], mids: ['adas'] },
  pv: { trends: ['newenergy'] },
  nuclear: { trends: ['newenergy'] },
  drug: { trends: ['biotech'], mids: ['biotech-global'] },
  onco: { mids: ['oncology'] },
  lowalt: { trends: ['aerospace'] },
  space: { trends: ['aerospace'] },
  material: { trends: ['material'] },
  frontier: { trends: ['frontier'] },
}

/** 主题研究赛道 → 其它栏目 */
export const TREND_RELATION: Record<string, Relation> = {
  'solid-state': { industries: ['solid'] },
  ai: { industries: ['ai'], mids: ['ai'], aiToken: true },
  aiapp: { industries: ['aiapp'], mids: ['ai'], aiToken: true },
  semi: { industries: ['semi'], mids: ['cn-semis'] },
  adas: { industries: ['ev'], mids: ['adas'] },
  robot: { industries: ['robot'], mids: ['robotics'] },
  biotech: { industries: ['drug', 'onco'], mids: ['biotech-global', 'oncology'] },
  newenergy: { industries: ['pv', 'nuclear'] },
  aerospace: { industries: ['lowalt', 'space'] },
  material: { industries: ['material'] },
  frontier: { industries: ['frontier'] },
}

const AI_TOKEN_LINK: RelatedLink = { kind: 'AI Token', label: '价格、需求与产业链增速', to: '/invest/ai-token-economics' }

function build(rel: Relation | undefined, self: 'industry' | 'trend'): RelatedLink[] {
  if (!rel) return []
  const out: RelatedLink[] = []
  if (self === 'industry') for (const id of rel.trends ?? []) out.push({ kind: '主题研究', label: TREND_LABEL[id], to: `/future-trends?tab=${id}` })
  else for (const id of rel.industries ?? []) out.push({ kind: '产业格局', label: INDUSTRY_LABEL[id], to: `/industry-landscape?tab=${id}` })
  for (const id of rel.mids ?? []) out.push({ kind: '中线题材', label: MID[id].label, to: MID[id].to })
  if (rel.aiToken) out.push(AI_TOKEN_LINK)
  return out
}

export const relatedForIndustry = (id: SourceId): RelatedLink[] => build(INDUSTRY_RELATION[id], 'industry')
export const relatedForTrend = (id: string): RelatedLink[] => build(TREND_RELATION[id], 'trend')
