import type { LabDirection } from './aiLab'

export type LabDirectionSummary = Pick<LabDirection, 'slug' | 'title' | 'reason'>

/** 站点地图与搜索只需 slug / title / reason（aiLabDirections.test.ts 校验与 LAB_DIRECTIONS 一致） */
export const LAB_DIRECTION_SUMMARIES: readonly LabDirectionSummary[] = [
  { slug: 'ai-skills', title: 'AI Skills 工具库', reason: '开发团队与投资 Skill 已可下载，先自用再公开分享' },
  { slug: 'indie-dev', title: '独立产品开发', reason: '程序员本行，第一个产品从书里长出来' },
  { slug: 'free-tools', title: '免费在线工具', reason: '做一次长期获客，和书互相引流' },
  { slug: 'digital-goods', title: '数字商品', reason: '无库存、几乎不用客服' },
  { slug: 'blog', title: '博客', reason: '沉淀自己的读者，也整理思路' },
  { slug: 'image-tools', title: '垂直图片工具 · 按次收费', reason: '从商品图或宠物纪念画切入，先验证付费与单笔利润' },
  { slug: 'mini-program', title: '家庭财务体检小程序', reason: '复用财务内容与开发能力，先验证需求，再决定微信入口' },
  { slug: 'newsletter', title: 'Newsletter', reason: '读者归自己，等有读者再开' },
  { slug: 'video', title: '视频', reason: '曝光大但很耗时，先做录屏 + 字幕' },
  { slug: 'game-guides', title: '游戏攻略与工具站 · 广告变现', reason: '只做熟悉的一款游戏，靠原创攻略和实用工具验证流量' },
  { slug: 'dropshipping', title: '无货源电商', reason: '供应商一件代发：用 30 天、小预算验证利润与履约，再考虑自动化' },
  { slug: 'outsourcing', title: 'AI 外包接单', reason: '仍是拿时间换钱，和时间自主相反' },
  { slug: 'content-farm', title: '代写 / 内容农场', reason: '损害个人品牌，平台规则风险高' },
  { slug: 'paid-signals', title: '付费投资群 / 荐股', reason: '违背书里“不荐股”，且有合规风险' },
]
