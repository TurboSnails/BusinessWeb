// 「AI 时代的一人公司」24 周课程、个人公司战略 V1.0 与第一条生产线。
// 来源：课程大纲 AI_one_person_company.pdf；个人公司战略规划_2027-2029.pdf（2026-12-13）；第一至第四课学习档案。
// 只记已经发生的事；没做的事标「计划」，不写成已完成。

export const OPC_AS_OF = '2026-12-13'
export const STRATEGY_VERSION = 'V1.0'
/** 已上完的课对应到第几周；第一阶段（第 1–4 周）已上完，下一课是第 5 周「视觉设计与审美」 */
export const OPC_WEEKS_DONE = 4
/** 上面这个课数最后一次核实的日期。页面只说「记录于某日已上完几课」，不把下一课说成「这周在学」 */
export const OPC_PROGRESS_AS_OF = '2026-12-08'
/** 记录超过这么多天没更新，页面提示进度待更新 */
export const OPC_PROGRESS_STALE_DAYS = 10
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

/** 这一周在学什么 */
export const THIS_WEEK = { week: 5, title: '视觉设计与审美', doing: '给投资研究和 AI 创作两个品牌定视觉：色彩、字体、图表和封面长什么样。' }

/** 第一阶段（前四周）记下来、贴在桌前的话 */
export const DESK_NOTES: readonly string[] = [
  '股票和视频不是客户。客户是有明确需求的人。',
  '技术是手段，客户拿到的结果才是商品。',
  '先手工跑通，再把稳定、重复的部分自动化。',
  '证据够才下有条件的结论；证据不够，只给事实，或者不发。',
  '别把「可能互相带客户」当成已经验证的事。',
  '自动化是为了价值，不为自动化而自动化。',
  '经营不是把所有事都做起来，而是决定哪些扩大、哪些调整、哪些停下。',
  '优先验证付费客户，避免把开发完成误认为商业成功。',
  '第一笔自己产品或服务的 100 元，金额不大，却是独立创造并兑现商业价值的验证。',
]

/** 战略一句话 */
export const STRATEGY_CREED =
  '以投资者的思维寻找商机，以工程师的能力实现商机，以企业家的方式经营商机，以 AI 放大个人生产力。'

export interface StrategyItem {
  key: string
  value: string
}

export const STRATEGY_V1: readonly StrategyItem[] = [
  { key: '定位', value: '低固定成本、多项目探索、由 AI 驱动的个人商业公司。目标不是押注某个行业一定成功，而是持续发现商机、低成本验证、建立相对竞争优势，并转化为利润与可积累的商业资产。' },
  { key: '使命', value: '用 AI 降低专业知识、数字内容和商业解决方案的生产成本，为个人和企业创造实际价值。' },
  { key: '经营模式', value: '先服务再产品：用自动化服务验证现金流；垂直软件争取订阅；内容建立获客；投资工具长期服务自己；创意实验不硬压盈利。' },
  { key: '竞争优势', value: '技术交付、AI 应用、投资判断、团队管理经验，加上跨领域兴趣；最大缺口在市场需求、营销获客、销售转化与消费者心理——要用真实经营补。' },
  { key: '经营原则', value: '轻资产、低固定成本、多方向小规模试错；按付费验证加投入；家庭生活储备与经营试错资金分开。' },
  { key: '长期目标', value: '有独立品牌、用户渠道、数据资产、原创 IP 和可持续收入的一人公司；从技术人员变成能独立发现、创造并兑现商业价值的经营者。' },
]

export interface Advantage {
  dim: string
  base: string
  value: string
}

/** 个人竞争优势（主观自评，不是对外成绩单） */
export const ADVANTAGES: readonly Advantage[] = [
  { dim: '技术能力', base: 'Android、Flutter，向全栈发展', value: '独立完成产品交付' },
  { dim: 'AI 应用', base: 'Agent、RAG、自动化开发', value: '降低研发和运营成本' },
  { dim: '资金条件', base: '有资产积累，家庭收入相对稳定', value: '具备一定试错空间' },
  { dim: '投资经验', base: '行业研究、周期判断、风险控制', value: '评估机会与分配资源' },
  { dim: '管理经验', base: '技术团队管理', value: '建立标准化生产流程' },
  { dim: '兴趣广度', base: '投资、音乐、视频、软件、电商', value: '探索多个市场' },
]

export const CAPABILITY_GAP =
  '市场需求挖掘、营销获客、销售转化、视觉审美、消费者心理尚需真实经营验证。最大的提升空间可能不是编程本身，而是找到值得解决的问题，并让客户愿意付钱。'

export interface BusinessLine {
  name: string
  role: string
  detail: string
  match: number
}

/**
 * 六个值得探索的商业方向。
 * match 为主观战略匹配分（能力、启动成本、变现路径、积累价值），不是盈利概率。
 */
export const BUSINESS_LINES: readonly BusinessLine[] = [
  {
    name: 'AI 垂直行业软件 / SaaS', role: '重点发展', match: 95,
    detail: '找细分行业反复出现的痛点：小型跨境电商利润分析、教育评估、研发自动化测试与发布、小企业经营分析。独立研发，争取持续订阅。',
  },
  {
    name: 'AI 企业自动化服务', role: '优先验证现金流', match: 92,
    detail: '给小企业做经营日报、订单处理、销售分析、客户资料整理、营销内容生成。先服务，多个付费客户出现相同需求再产品化。',
  },
  {
    name: '投资数据与研究工具', role: '长期积累', match: 90,
    detail: '继续发展 BusinessWeb：财报与估值、产业链、策略回测与仓位、研究报告与图表、投资内容生产。没有外部收入，也先服务自己的投资研究。',
  },
  {
    name: 'AI 教育与技术自媒体', role: '建立获客渠道', match: 82,
    detail: '记录真实用 AI 开发软件、研究行业、经营个人事业的过程。内容可独立变现，也可为软件、咨询和其他业务带客户。',
  },
  {
    name: '小众电商与供需挖掘', role: '训练商业嗅觉', match: 78,
    detail: '看搜索量、差评、竞争数量、售价、供应链成本与未满足需求，找需求大于供给的小市场。初期不大量囤货，先验证付费需求。',
  },
  {
    name: 'AI 音乐、MV 与短剧', role: '长期创意实验', match: 70,
    detail: '积累原创歌曲、音乐视频和短剧，探索个人内容 IP。收入确定性低，不必过早施加盈利压力。',
  },
]

export interface ScoreCriterion {
  name: string
  weight: number
  question: string
}

/** 商机评分模型：权重随真实经营经验调整 */
export const OPPORTUNITY_SCORE: readonly ScoreCriterion[] = [
  { name: '真实需求与付费意愿', weight: 25, question: '客户是否真的愿意付款？' },
  { name: '供需不平衡程度', weight: 20, question: '现有供给是否不足或体验欠佳？' },
  { name: '自身相对竞争优势', weight: 20, question: '为什么客户会选择我？' },
  { name: '利润空间', weight: 10, question: '扣除全部成本后能否盈利？' },
  { name: '获客难度', weight: 10, question: '能否以合理成本接触客户？' },
  { name: '启动成本', weight: 5, question: '是否能够低成本试错？' },
  { name: '优势可持续性', weight: 10, question: '竞争出现后还能维持优势吗？' },
]

export const OPPORTUNITY_FLOW: readonly string[] = [
  '数据采集', '需求与竞争分析', '评分排序', '人工决策', 'MVP 与市场验证', '加大投入或淘汰',
]

export const OPPORTUNITY_NOTE =
  '数据来源：搜索趋势、用户差评、行业论坛、招聘需求、电商数据与行业新闻。AI 负责收集、整理和初步分析；人负责判断、战略、资源分配与风险控制。竞争少也可能意味着需求不足；AI 的判断不能替代客户行为和付款。'

export interface ProjectLayer {
  stage: string
  count: string
  rule: string
}

/** 像管理投资组合一样分层 */
export const PROJECT_LAYERS: readonly ProjectLayer[] = [
  { stage: '商机观察池', count: '20–50 个', rule: '持续收集信息' },
  { stage: '商机研究池', count: '5–10 个', rule: '分析商业可行性' },
  { stage: 'MVP 验证池', count: '2–3 个', rule: '小成本试错' },
  { stage: '重点经营池', count: '1–2 个', rule: '集中资源实现盈利' },
  { stage: '成熟项目', count: '按维护能力', rule: '尽量自动化运营' },
]

export interface TimeShare {
  area: string
  pct: number
}

/**
 * 将来每天有 6 小时经营时间时的示例分配。
 * 现在仍是不辞职、每周挤 8–10 小时，比例先照这个练；允许多项目并行，避免多个同时重投入。
 */
export const TIME_SHARES: readonly TimeShare[] = [
  { area: '商业项目开发与交付', pct: 30 },
  { area: '商机挖掘与市场验证', pct: 25 },
  { area: '投资研究', pct: 20 },
  { area: '内容创作与获客', pct: 15 },
  { area: '学习与经营复盘', pct: 10 },
]
/** 示例口径：每天 6 小时；页面上按此折算展示 */
export const DAILY_HOURS = 6
/** 兼容旧引用：按每天 6 小时 × 约 2.5 天 ≈ 一周示例时长 */
export const WEEKLY_HOURS = 15

export interface YearGoal {
  year: string
  title: string
  detail: string
}

export const YEAR_GOALS: readonly YearGoal[] = [
  {
    year: '2027', title: '商业能力建设',
    detail: '完善全栈与 AI，学营销、设计、销售和经营管理。建立商机雷达，完成至少 10 次真实市场验证，拿到第一笔非工资、非投资的商业收入。',
  },
  {
    year: '2028', title: '商业模式验证',
    detail: '从探索项目里筛一至两个能持续盈利的方向，尝试每月 5,000–10,000 元商业收入。',
  },
  {
    year: '2029', title: '商业系统化',
    detail: '成熟业务逐步自动化，积累用户、品牌、软件、数据和渠道；争取每月 1–3 万元商业收入，同时降低对个人时间的依赖。',
  },
]

export const YEAR_GOALS_NOTE =
  '以上是经营目标，不是收入预测或保证，应根据付费验证结果和家庭实际情况调整。'

export interface PrinciplePair {
  pursue: string
  avoid: string
}

export const PRINCIPLES: readonly PrinciplePair[] = [
  { pursue: '低固定成本', avoid: '盲目扩大经营规模' },
  { pursue: '高人均产出', avoid: '过早大量招聘' },
  { pursue: '多元收入来源', avoid: '依赖单一业务' },
  { pursue: '可积累的商业资产', avoid: '只出售个人时间' },
  { pursue: '持续发现新机会', avoid: '固守逐渐衰退的行业' },
]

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

/**
 * 需求挖掘实验 #1：从投资工具的差评、投诉和求助里找没被满足的需求。
 * 计划，还没开始。预算和通过线写在开始之前，到上限就复盘，不事后改线。
 */
export const DEMAND_TRIAL = {
  title: '需求挖掘实验 #1：投资工具',
  status: '计划，还没开始',
  question: '个人投资者用现有的投资工具时，反复抱怨、却一直没人好好解决的是什么？有没有人愿意为解决它付钱？',
}

export const DEMAND_TRIAL_BUDGET: readonly { item: string; limit: string }[] = [
  { item: '时间盒', limit: '6 周' },
  { item: '人工上限', limit: '20 小时' },
  { item: '花钱上限', limit: '500 元' },
]

export const DEMAND_TRIAL_SOURCES: readonly { source: string; what: string }[] = [
  { source: '应用商店评论', what: '股票、基金、量化类 App 的 1–3 星公开评论' },
  { source: '投诉平台', what: '和投资 App、投顾服务有关的公开投诉' },
  { source: '投资社区求助帖', what: '雪球、集思录、知乎上「有没有工具能……」这类提问' },
  { source: '开源工具的 issue', what: 'AKShare、vn.py 这类项目里反复出现的功能请求' },
]

export const DEMAND_TRIAL_STEPS: readonly { name: string; detail: string; gate: string }[] = [
  {
    name: '圈定样本',
    detail: '选 8–10 个工具，覆盖行情选股、基金组合、量化回测、数据查询四类。',
    gate: '每个来源记下日期、条数和怎么抽的，说不清来路的不用。',
  },
  {
    name: 'AI 归类',
    detail: '让 AI 按「想做成什么事却做不成」归类，不按情绪归类；每类留 3 条原话。',
    gate: '我随机抽 50 条复核，归类对得上的不到八成，就改提示词重来。',
  },
  {
    name: '筛需求',
    detail: '把类别按出现次数和抱怨程度排好，先去找反证。',
    gate: '同一个需求至少在 3 个工具或 2 类来源里出现；已有免费工具解决得不错的划掉；碰到荐股、代客理财、保证收益的直接划掉。',
  },
  {
    name: '算账',
    detail: '谁付钱、同类产品卖多少、做出第一版要多少小时、要不要买授权数据。',
    gate: '能收钱的第一版 40 小时内做得出来，用到的数据能合法使用和展示。',
  },
  {
    name: '找人验证',
    detail: '挑最好的 1 个，做原型或落地页，找 10 个目标用户聊。',
    gate: '10 人里至少 3 人愿意预付、留下付费意向或约好下次试用；不到就算不通过。',
  },
]

/** 开始前先写下的猜想，免得事后改口。猜中不算通过，以第 3、5 关为准。 */
export const DEMAND_TRIAL_GUESSES: readonly string[] = [
  '钱分散在几个券商和基金平台，没法合起来看总收益、总仓位和真实风险。',
  '回测工具要么门槛高，要么不扣手续费和滑点，结果好看却误导人。',
  '基金买多了，说不清自己到底重仓了哪些行业、哪些股票。',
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

export interface CourseStatus {
  done: number
  total: number
  finished: boolean
  /** 下一课；全部上完时为 null */
  next: CourseWeek | null
  /** 下一课打算做什么：只有 THIS_WEEK 正好是下一课时才有 */
  nextDoing: string | null
  asOf: string
  ageDays: number
  stale: boolean
}

/** 课程进度的诚实读法：以带日期的已上完课数为准，下一课从大纲推出 */
export function courseStatus(today: string, done = OPC_WEEKS_DONE, asOf = OPC_PROGRESS_AS_OF): CourseStatus {
  const capped = Math.min(Math.max(done, 0), OPC_TOTAL_WEEKS)
  const finished = capped >= OPC_TOTAL_WEEKS
  const next = finished ? null : COURSE_STAGES.flatMap(s => s.weeks).find(w => w.week === capped + 1) ?? null
  const ageDays = Math.max(0, Math.round((Date.parse(today) - Date.parse(asOf)) / 86400000))
  return {
    done: capped, total: OPC_TOTAL_WEEKS, finished, next,
    nextDoing: next && THIS_WEEK.week === next.week ? THIS_WEEK.doing : null,
    asOf, ageDays: Number.isFinite(ageDays) ? ageDays : 0,
    stale: !finished && Number.isFinite(ageDays) && ageDays > OPC_PROGRESS_STALE_DAYS,
  }
}
