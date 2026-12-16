// 回国后的双线发展：AI 远程就业与个人事业（2026.12 规划，12 个月路线）
// 来源：个人规划 PDF「AI 远程就业与个人事业发展路线图」（6 页）。家庭收支数字不上公开页。

export const DT_VERSION = '2026.12'
export const DT_CHECKED = '2026-12-16'

export const DT_CORE =
  '先取得一份合法、可持续的远程 AI 内容工程岗位，获得现金流和真实产业经验；同时持续建设自己的内容、代码、数据、用户和产品资产。不是先辞职再找方向，也不是放弃原有的软件工程积累。'

export interface TrackCard { id: string; name: string; roles: string; gain: string }

export const TRACKS: readonly TrackCard[] = [
  {
    id: '主线',
    name: '远程就业',
    roles: 'AI 短剧工程师、AI 视频内容工程师、AIGC 工作流工程师；以 AI 视频生成组长为进阶目标。',
    gain: '收入、商业交付经验、团队管理和行业需求洞察。',
  },
  {
    id: '副线',
    name: '独立经营',
    roles: '财经研究内容、原创音乐 MV、AI 漫剧和可复用的内容自动化系统。',
    gain: '自主版权、用户、作品集、软件与长期品牌。',
  },
]

export const WHY_FIT =
  '多年 Android 开发与小团队管理经验是核心优势；转型重点是多模态生成、影视表达、全栈服务与内容交付，而非从零学习编程。已有投资研究平台（就是这个网站）和原创歌曲，可以直接用真实业务验证所学。'

export const PREMISE =
  '400 万可投资资产是目标，不是已核实的余额。优先保住生活现金流，收入和资产收益都不作保证。远程岗位的雇主、合同和兼职条款必须独立核实。阶段目标按回国时间、招聘情况和实际学习进度调整。'

export interface RoleRow { role: string; tier: string; need: string }

export const ROLES: readonly RoleRow[] = [
  { role: 'AI 短剧工程师', tier: '第一梯队', need: '工作流、人物一致性、模型部署、批处理、稳定交付；优先找有系统建设职责的岗位。' },
  { role: 'AI 视频内容工程师', tier: '第一梯队', need: '分镜理解、镜头生成、剪辑、质量控制；警惕岗位名称是工程师但实际仅重复生成。' },
  { role: 'AIGC 全栈 / 工作流工程师', tier: '第一梯队', need: 'Python API、队列、任务状态、素材管理、模型接入；最容易发挥既有开发优势。' },
  { role: 'AI 视频生成组长', tier: '进阶目标', need: '管理、产能、质量、成本、SOP；先用真实作品及团队管理证明跨行业能力。' },
  { role: 'AI 导演 / 普通生成师', tier: '补充选择', need: '导演需要审美与成熟叙事能力；普通生成师可作为入门，但避免长期纯执行。' },
]

export const MARKET_CHECK =
  '公开招聘已经出现远程 AI 影视制作、ComfyUI 工作流、批量生产与带组职责。部分广告给出较高薪酬，但那是发布方报价，不是实际收入或市场平均薪资；有无空缺、合同主体、薪酬与劳动条件都要面试确认。'

export const MARKET_SOURCES: readonly string[] = [
  '远程 AI 视频创作与剪辑师（2026 年 12 月）',
  'AI 真人短剧工作流岗位分析',
  '远程 AIGC 视频导演岗位',
  '远程 AIGC 影视团队招聘',
]

export const JOB_CONDITIONS: readonly string[] = [
  '真实合同和稳定结算',
  '工作时段明确',
  '有完整项目可参与',
  '可接触自动化与质量体系',
  '合法内容与版权',
  '书面允许不冲突的个人项目',
]

export const JOB_WARNING =
  '宁可降低初期薪资预期，也不要接受长期超时或纯重复劳动。优先谈清交付指标、休息时间、设备成本和竞业条款。看到的招聘广告都未经核实，尤其警惕匿名 Telegram 招聘、押金、代收转账和要求安装不明软件。'

export interface WeekRow { weeks: string; learn: string; deliver: string }

/** 求职前 12 周，按每周 15–20 小时设计 */
export const TWELVE_WEEKS: readonly WeekRow[] = [
  { weeks: '1–2', learn: 'ComfyUI 安装、节点、采样、种子、模型管理；任选一类商用生图 / 视频服务。', deliver: '可复现的生图工作流；角色设定图、场景参考图各一组。' },
  { weeks: '3–4', learn: '图生视频、镜头运动、LoRA / 参考图、构图、光影、角色一致性。', deliver: '同一角色 5–8 个连贯镜头；30 秒视频，记录失败案例与重试。' },
  { weeks: '5–6', learn: '影视语言、剧本拆分、分镜、剪映或 DaVinci、TTS、配乐与音量混合。', deliver: '一条 60 秒原创剧情视频；一条财经解说视频。' },
  { weeks: '7–8', learn: 'Python、asyncio、FastAPI；ComfyUI API、模型适配、任务队列与 FFmpeg。', deliver: '文章或剧本输入 → 分镜 → 生成 → 合成；支持人工审核。' },
  { weeks: '9–10', learn: '任务重试、断点恢复、素材库、成本与质量统计；基础 Web 工作台。', deliver: '可演示的多媒体生产 MVP；输出成本、耗时、失败率。' },
  { weeks: '11–12', learn: '整理作品、项目说明、简历；模拟面试、岗位调研、真实投递。', deliver: '3 类作品、1 个工程演示、1 页成本质量复盘；开始求职。' },
]

export const STACK =
  'ComfyUI + Python / FastAPI + FFmpeg + PostgreSQL / Redis + React / Next.js。图像生成可研究 FLUX、Qwen Image 等；视频可研究 Wan、LTX 或商用平台（可灵、Seedance 等）；音频可研究 TTS、ACE-Step 与合法商用音乐服务。具体版本、授权和本地硬件兼容性在使用时核实。'

export const LEARN_LINKS: readonly { name: string; url: string }[] = [
  { name: 'ComfyUI 文档', url: 'https://docs.comfy.org/' },
  { name: 'FastAPI 文档', url: 'https://fastapi.tiangolo.com/' },
  { name: 'FFmpeg 文档', url: 'https://ffmpeg.org/documentation.html' },
  { name: 'Remotion 文档', url: 'https://www.remotion.dev/docs/' },
]

export interface PortfolioRow { name: string; deliver: string; shows: string }

export const PORTFOLIO: readonly PortfolioRow[] = [
  { name: '财经自动化视频', deliver: '60–90 秒；从研究文章到配音、图表、字幕及合成；标记资料来源。', shows: 'LLM 结构化输出、事实核验、程序化视频、发布能力。' },
  { name: '原创《雨雾追逐》MV', deliver: '先制作 60–90 秒片段，再完善完整 MV；统一画风、光影和节奏。', shows: '审美、角色一致性、镜头语言、音乐与画面协调。' },
  { name: '原创 AI 漫剧 / 短剧', deliver: '1–3 分钟；完整叙事，至少两个场景；保留分镜、角色设定和生成记录。', shows: '从剧本到成片的端到端交付与质量控制。' },
  { name: 'AI 内容生产工作台', deliver: '代码仓库、架构图、演示录屏、任务记录；同一流程支持本地和云端模型。', shows: '原有工程实力、系统可靠性、成本管理、复用能力。' },
]

export const PIPELINE: readonly string[] = [
  '文章 / 剧本 / 歌曲', '策划与分镜', '角色及素材库', '多模态生成', '质量审核与重试', '自动剪辑与混音', '人工终审', '发布', '数据反馈',
]

export const PIPELINE_CORE =
  '模型适配、工作流版本、队列并发、失败恢复、任务幂等、成本记录、素材授权、人工修改与审核。先完成可重复的小流程，再扩展为多 Agent 或复杂平台。'

export const REVIEW_METRICS =
  '记录每分钟合格成片的工时和费用、生成镜头一次通过率、平均重试次数、角色一致性、素材来源与可商用授权。比较优化前后的真实变化，不用未经验证的效率数字包装简历。'

export const EDGE =
  '不是只展示一条漂亮视频，而是证明能稳定、可控、可复现地生产一批合格视频，并能找出成本、质量与速度的瓶颈。'

export interface PhaseRow { months: string; job: string; own: string }

export const TWELVE_MONTHS: readonly PhaseRow[] = [
  { months: '第 1–3 月', job: '完成 12 周核心训练和作品集；开始投递与面试。', own: '完成财经、MV、短剧三个小样；用自己的内容测试工作台。' },
  { months: '第 4–6 月', job: '争取远程工程岗位；熟悉企业流程、产能和质量要求。没有合适岗位时保留全栈求职通道。', own: '选择一个内容主方向，以每周 1 条高质量作品为起点；其他方向低频实验。' },
  { months: '第 7–9 月', job: '参与完整商业项目，沉淀通用经验；尝试负责模块或小组，建立工作流优化证据。', own: '完善任务监控、素材管理和质量评估；争取首笔合法付费收入。' },
  { months: '第 10–12 月', job: '评估能否进阶组长、技术负责人；比较薪酬、学习价值和个人时间。', own: '选择反馈最好的内容与服务，尝试产品化；停止无效实验。' },
]

export interface TimeRow { part: string; hours: string; how: string }

export const WEEKLY_TIME: readonly TimeRow[] = [
  { part: '正式远程工作', hours: '约 40 小时', how: '按合同约定；拒绝长期无偿超时。' },
  { part: '个人内容与产品', hours: '6–8 小时', how: '工作日短时推进，周末集中制作。' },
  { part: '专项学习与复盘', hours: '2–4 小时', how: '优先解决实际制作和工程瓶颈。' },
  { part: '家庭、运动、休息', hours: '保留', how: '不以长期透支换取副业产量。' },
]

export const TIME_NOTE =
  '个人业务时间以每周 8–12 小时为起点，不强求每日发布。入职适应期可适当降低副业节奏；工作和家庭负荷提高时，优先保住休息与核心业务。'

export const FOCUS =
  '财经研究内容优先，复用已有积累；原创音乐与短剧作为创作训练和市场试验；技术底座共同演进，不同时启动多个大型产品。'

export interface IncomeRow { when: string; target: string; proof: string }

/** 个人经营目标，不是收益预测 */
export const INCOME_GOALS: readonly IncomeRow[] = [
  { when: '回国前或准备期', target: '首笔付费 / 1,000 元', proof: '有真实用户愿意付费。' },
  { when: '回国后半年', target: '3,000–5,000 元', proof: '可重复获客与交付。' },
  { when: '回国后一年', target: '10,000 元', proof: '建立更稳定的经营现金流。' },
  { when: '回国后两年', target: '20,000 元', proof: '验证规模化或持续付费。' },
]

export const MONTHLY_REVIEW: readonly string[] = [
  '个人可支配时间',
  '合格作品数及每分钟成本',
  '目标用户、收藏、完播和真实反馈',
  '经营收入、成本与净现金流',
  '新增可复用代码、数据、作品和知识资产',
]

export const EXIT_RULES: readonly string[] = [
  '个人业务净收入连续 6–12 个月具有稳定性',
  '生活现金储备覆盖至少 12 个月家庭缺口，并留有应急资金',
  '有可重复的获客渠道',
  '家庭达成共识',
  '收入不依赖单一平台或客户',
]

export const EXIT_NOTE = '未全部满足时继续双线经营或调整工作，不因单月收入高就辞职。'

export const BOUNDARIES =
  '核验招聘主体、业务合法性及合同；不支付入职押金或培训费，不代收款，不提供不必要的敏感信息。个人项目使用个人时间、账号、算力和合法素材，不搬运雇主代码、客户数据、内部工作流或未授权知识产权。财经内容注意事实准确、版权和平台合规；AI 作品遵守生成内容标识及相关授权要求。'

export const THIS_WEEK =
  '选定一个原创角色，用 ComfyUI 制作角色参考图；完成 5 个连续镜头与 30 秒成片；记录工时、生成费用与失败原因。每周交付比单纯学习更重要。'

export const ASSUMPTIONS =
  '路线图假设：准备期每周 15–20 小时，在职后副业及学习 8–12 小时；岗位和收入目标是规划值。实际进度取决于招聘、技能、合同以及家庭安排。每月更新一次。'
