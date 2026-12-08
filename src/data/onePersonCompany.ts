// 「AI 时代的一人公司」24 周课程、我的战略 V1.0 与每课作业点评。
// 来源：课程大纲 AI_one_person_company.pdf，第一课、第二课学习档案（2026-12-07）。
// 只记已经发生的事：分数、点评照档案原样转写；没做的事标「计划」，不写成已完成。

export const OPC_AS_OF = '2026-12-08'
/** 已上完的课对应到第几周；下一课是第 3 周「知识库与上下文管理」 */
export const OPC_WEEKS_DONE = 2
export const OPC_TOTAL_WEEKS = 24

export interface Role {
  name: string
  line: string
}

/** 如果只能学三样东西 */
export const THREE_ROLES: readonly Role[] = [
  { name: '导演', line: '把脑海里的想法，变成能影响人、打动人的作品。' },
  { name: '商人', line: '懂人的需求、欲望和购买动机，知道怎样创造价值、拿到收入。' },
  { name: '老板', line: '不亲自做完所有事：分解目标、组织 AI、验收成果、分配资源。' },
]

export interface CourseWeek {
  week: number
  title: string
  task: string
}

export interface CourseStage {
  no: number
  title: string
  goal: string
  weeks: readonly CourseWeek[]
}

export const COURSE_STAGES: readonly CourseStage[] = [
  {
    no: 1, title: 'AI 组织与管理', goal: '学会管理 AI，而不只是用 AI。',
    weeks: [
      { week: 1, title: 'AI 能力边界与任务分解', task: '把复杂目标拆成可执行的任务、交付物和验收标准。' },
      { week: 2, title: '多 Agent 协作', task: '建立研究员、策划、执行者、审核员的协作流程。' },
      { week: 3, title: '知识库与上下文管理', task: '建立能持续积累的个人知识与项目资料库。' },
      { week: 4, title: '自动化与质量控制', task: '做一条可重复执行、有人验收的完整工作流。' },
    ],
  },
  {
    no: 2, title: '审美与内容创作', goal: '能独立做出好内容。',
    weeks: [
      { week: 5, title: '视觉设计与审美', task: '色彩、构图、光影、字体、视觉风格。' },
      { week: 6, title: '文学与编剧', task: '人物塑造、故事结构、冲突与情绪曲线。' },
      { week: 7, title: '导演与影视制作', task: '分镜、景别、运镜、剪辑和声音设计。' },
      { week: 8, title: '音乐与原创 IP', task: '完成一支原创歌曲 MV 或一部微型短剧。' },
    ],
  },
  {
    no: 3, title: '商业洞察与市场研究', goal: '找到有商业价值的真实需求。',
    weeks: [
      { week: 9, title: '经济学与消费者心理', task: '需求、稀缺、价格、消费动机。' },
      { week: 10, title: '行业研究方法', task: '产业链、竞争格局、利润分布、行业壁垒。' },
      { week: 11, title: '需求挖掘', task: '用户访谈、竞品分析、找没被满足的需求。' },
      { week: 12, title: '商业机会验证', task: '筛 10 个商业创意，验证其中 3 个。' },
    ],
  },
  {
    no: 4, title: '产品设计与交付', goal: '把需求变成真正卖得出去的产品。',
    weeks: [
      { week: 13, title: '产品设计', task: '用户体验、价值主张、功能取舍。' },
      { week: 14, title: 'MVP 最小可行产品', task: '低成本做出并发布第一版。' },
      { week: 15, title: '商业模式与定价', task: '比较订阅、买断、服务、授权、广告。' },
      { week: 16, title: '用户反馈与迭代', task: '看真实使用行为，改进或淘汰。' },
    ],
  },
  {
    no: 5, title: '营销与销售', goal: '解决「有产品、没客户」。',
    weeks: [
      { week: 17, title: '品牌与定位', task: '找到目标受众，建立独特的品牌认知。' },
      { week: 18, title: '内容营销', task: '标题、封面、开头、传播逻辑。' },
      { week: 19, title: '渠道与流量', task: '短视频、搜索引擎、社区、独立站。' },
      { week: 20, title: '销售与转化', task: '销售文案、落地页、客户沟通、成交。' },
    ],
  },
  {
    no: 6, title: '一人公司经营', goal: '建立能持续运转的商业系统。',
    weeks: [
      { week: 21, title: '经营数据分析', task: '收入、成本、毛利、获客成本、留存。' },
      { week: 22, title: '业务流程自动化', task: '自动化内容生产、获客、交付和客服。' },
      { week: 23, title: '多项目资源管理', task: '项目筛选、投入、止损与扩张规则。' },
      { week: 24, title: '经营复盘', task: '决定继续、加码还是淘汰哪些项目。' },
    ],
  },
]

export interface ScoreLine {
  dim: string
  score: number
  max: number
  fix: string
}

export interface Lesson {
  no: number
  date: string
  title: string
  score: number
  verdict: string
  summary: string
  scores: readonly ScoreLine[]
  /** 这一课带走的几句话 */
  keep: readonly string[]
  next: string
}

export const LESSONS: readonly Lesson[] = [
  {
    no: 1, date: '2026-12-07', title: '从 AI 使用者到 AI 管理者', score: 82, verdict: '通过',
    summary: '有了一人公司的雏形，但还没形成商业闭环。重点要从「我能生产什么」转到「谁愿意付钱、为什么付钱」。',
    scores: [
      { dim: '商业方向与整体战略', score: 18, max: 20, fix: '验证三个方向之间能不能互相带客户' },
      { dim: '目标客户定位', score: 11, max: 15, fix: '写清具体人群和购买场景' },
      { dim: '价值主张', score: 9, max: 15, fix: '从「我有什么技术」转到「客户得到什么结果」' },
      { dim: 'AI 组织与分工', score: 13, max: 15, fix: '补上研究、运营、审核的职责' },
      { dim: '个人角色定位', score: 15, max: 15, fix: '再加上资源配置和退出决策' },
      { dim: '长期资产积累', score: 16, max: 20, fix: '沉淀数据、知识产权和标准化产品' },
    ],
    keep: [
      '股票和视频不是客户。客户是有明确需求的人或企业。',
      '技术是手段，客户拿到的结果才是商品。',
      '18 个岗位是逻辑职责，不是马上要建的 18 个 Agent；工作量稳定、任务能重复了，再把角色拆出去。',
      '三条线可以低成本试，但别把「可能互相带客户」当成已经验证的事实。',
    ],
    next: '目标分解与 AI 生产线设计',
  },
  {
    no: 2, date: '2026-12-07', title: '目标分解与 AI 生产线设计', score: 76, verdict: '通过',
    summary: '战略方向比流程设计成熟。最值得建的不是自动出视频的能力，而是稳定地产出有证据、可追溯、有独特视角的研究。',
    scores: [
      { dim: '生产目标', score: 18, max: 20, fix: '回测不保证未来收益，写清结论的边界' },
      { dim: '生产输入', score: 11, max: 15, fix: '补数据口径、事件来源、研究记忆' },
      { dim: '生产流程', score: 16, max: 20, fix: '把研究、验证、审核和内容生产分开' },
      { dim: '质量关卡', score: 14, max: 20, fix: '加数据、策略和证据审核' },
      { dim: '交付成果', score: 8, max: 10, fix: '结构化报告是母稿，文章和视频是衍生品' },
      { dim: '成本控制', score: 5, max: 10, fix: '算上设备、数据、人工和失败的成本' },
      { dim: '长期资产', score: 4, max: 5, fix: '积累数据、策略版本、研究信用和作品' },
    ],
    keep: [
      '用数据解释市场，用证据检验观点，用概率面对未来。',
      '证据够才下有条件的结论；证据不足，只给事实和数据，或者不发。',
      '自媒体是分发渠道，BusinessWeb 是长期研究和品牌阵地，AI 是生产力。',
      '先手工跑通，再把稳定、重复的部分自动化。',
    ],
    next: '知识管理与个人公司的长期资产',
  },
]

export interface StrategyItem {
  key: string
  value: string
}

export const STRATEGY_V1: readonly StrategyItem[] = [
  { key: '使命', value: '用 AI 降低专业知识、数字内容和商业解决方案的生产成本，为个人和企业创造实际价值。' },
  { key: '经营模式', value: '垂直媒体建立品牌与信任；独立网站展示作品和方案；商业服务验证需求；逐步孵化标准化产品。' },
  { key: '竞争优势', value: '跨领域学习、组织 AI 的能力、专业判断，以及一直在积累的数据、生产体系和验证过的案例。' },
  { key: '经营原则', value: '轻资产、低固定成本、多方向小规模试错，按真实数据加投入，不盲目扩张。' },
  { key: '长期目标', value: '有独立品牌、用户渠道、数据资产、原创 IP 和可持续收入的一人公司。' },
]

export interface BusinessLine {
  name: string
  customer: string
  value: string
  income: string
  role: string
}

export const BUSINESS_LINES: readonly BusinessLine[] = [
  {
    name: '投资研究媒体', role: '建立专业影响力',
    customer: '有独立投资能力、缺研究时间的个人投资者',
    value: '降低研究成本，辅助独立决策',
    income: '订阅、数据工具、合规的知识服务',
  },
  {
    name: 'AI 创意媒体', role: '建立流量与原创 IP',
    customer: '娱乐观众、音乐听众；内容创作者、商家（学制作方法）',
    value: '娱乐和情绪体验；掌握生产能力、少走弯路',
    income: '内容收入、合法授权、教程、制作服务',
  },
  {
    name: 'FDE 商业服务', role: '接触真实商业需求',
    customer: '想用 AI 提效的中小企业和创业者',
    value: '把重复的资料整理、客户跟进、报告制作自动化，算清省了多少时间和钱',
    income: '定制项目、长期服务',
  },
  {
    name: '商业产品孵化', role: '把重复需求变成产品',
    customer: '前三条线里反复出现的同一类需求',
    value: '标准化之后更便宜、更快拿到结果',
    income: '可扩展的产品收入',
  },
]

export interface TimeShare {
  area: string
  pct: number
}

/** 前两个月的试验性时间配置，按每周 15 小时示例 */
export const TIME_SHARES: readonly TimeShare[] = [
  { area: '投资研究与媒体', pct: 35 },
  { area: 'AI 音乐与影视', pct: 30 },
  { area: 'FDE 与商业需求验证', pct: 20 },
  { area: '营销、销售与新方向探索', pct: 15 },
]
export const WEEKLY_HOURS = 15

export const PIPELINE_STEPS: readonly { name: string; detail: string }[] = [
  { name: '选题', detail: '数据更新 + 热点 / 人工选题 / 系统信号' },
  { name: '研究规划', detail: '定义问题、假设、范围、需要的数据' },
  { name: '并行研究', detail: '基本面 ｜ 适用时做量化回测 ｜ 独立的反方论证' },
  { name: '研究母稿', detail: '事实、证据、假设、风险和来源' },
  { name: '证据分支', detail: '充分 → 有条件结论；有限 → 情景分析；不足 → 只整理事实，或不发' },
  { name: '人工审核 → 内容制作', detail: '文章、图表、脚本、视频' },
  { name: '发布审核 → 分发', detail: '归档、追踪兑现、纠错' },
]

export const QUALITY_GATES: readonly { id: string; name: string; check: string }[] = [
  { id: 'G1', name: '选题', check: '热点真实、研究问题明确、对目标读者有价值。' },
  { id: 'G2', name: '数据', check: '来源、日期、口径、完整性一致；有异常退回数据层。' },
  { id: 'G3', name: '策略', check: '适用时查样本外验证、偏差和交易成本；不适用就写明。' },
  { id: 'G4', name: '研究', check: '有反方观点和风险，证据强度配得上结论；我亲自批准母稿。' },
  { id: 'G5', name: '内容', check: '文章、视频里的数字、观点、图表和母稿一致。' },
  { id: 'G6', name: '发布', check: '成片质量、授权、合规、有没有误导性说法；我确认后才发。' },
]

export const EVIDENCE_TAGS: readonly { tag: string; nature: string; output: string }[] = [
  { tag: 'E1', nature: '官方披露、可核实的事实', output: '客观数据' },
  { tag: 'E2', nature: '多来源证据与合理推导', output: '基本面观点' },
  { tag: 'E3', nature: '历史统计规律，验证有限', output: '概率分析与假设' },
  { tag: 'E4', nature: '过了样本外检验的模型', output: '条件化的策略研究' },
  { tag: 'U', nature: '证据不足或互相矛盾', output: '只整理信息，或暂停' },
]

export const QUANT_CHECKLIST: readonly string[] = [
  '没有未来数据泄露', '处理了幸存者偏差', '规则可复现',
  '样本和市场环境覆盖合理', '样本外验证', '算了手续费、滑点',
  '回撤和风险收益指标', '合理的基准', '查过拟合与多重筛选',
  '存下策略版本、回测时间、数据来源',
]

export const FOUR_WEEK_PLAN: readonly { week: number; action: string }[] = [
  { week: 1, action: '手工跑通 3 个真实选题：3 份研究报告、3 部视频。' },
  { week: 2, action: '统一数据来源、证据标签、回测和审核规则，写出研究 SOP V1.0。' },
  { week: 3, action: '定视频风格、图表、配音、字幕和文章模板，做出 3 套模板。' },
  { week: 4, action: '只自动化稳定、重复的部分，复盘质量、成本和读者反馈。' },
]

export const RISKS: readonly { risk: string; answer: string }[] = [
  { risk: '做了一堆，没有客户', answer: '早发布、早接触客户，验证有没有人付钱。' },
  { risk: '项目太多、注意力散', answer: '小规模并行试，限制同时深投入的项目数。' },
  { risk: '自动化建过头', answer: '先手工验证有价值，再建生产线。' },
  { risk: '版权、数据与合规', answer: '商业化前查清投资咨询监管、数据授权、AI 音乐与影视素材的使用权限。' },
]

export const HALF_YEAR_TARGETS: readonly { item: string; target: string }[] = [
  { item: '原创视频作品', target: '30 部' },
  { item: '商业需求验证', target: '10 个' },
  { item: '正式发布的产品', target: '3 个' },
  { item: '可复用 AI 工作流', target: '10 套' },
  { item: '垂直内容账号', target: '2–3 个' },
  { item: '真实付费客户', target: '至少 1 个' },
]

export const MINDSET_SHIFT: readonly { engineer: string; owner: string }[] = [
  { engineer: '我会什么技术？', owner: '市场有什么需求？' },
  { engineer: '我能做什么产品？', owner: '谁愿意付钱？' },
  { engineer: '怎么实现自动化？', owner: '哪个业务值得自动化？' },
  { engineer: '怎么提高生产效率？', owner: '怎么提高商业价值？' },
  { engineer: '还要学什么工具？', owner: '我还缺什么商业能力？' },
]

export const WEEKLY_REVIEW: readonly string[] = [
  '这周发布了什么作品或产品？',
  '接触了哪些用户？发现了什么需求？',
  '拿到哪些真实反馈或付费信号？',
  '投入了多少时间和钱？',
  '沉淀了哪些可复用的资产？',
  '下周继续、调整还是暂停哪些项目？',
]

/** 当前所在的阶段（按已上完的周数推算） */
export function currentStage(weeksDone = OPC_WEEKS_DONE): CourseStage {
  const next = Math.min(weeksDone + 1, OPC_TOTAL_WEEKS)
  return COURSE_STAGES.find(s => s.weeks.some(w => w.week === next)) ?? COURSE_STAGES[COURSE_STAGES.length - 1]
}

export function weekState(week: number, weeksDone = OPC_WEEKS_DONE): 'done' | 'current' | 'todo' {
  if (week <= weeksDone) return 'done'
  if (week === weeksDone + 1) return 'current'
  return 'todo'
}
