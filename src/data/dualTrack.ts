// 回国后的双线发展：一边找远程工作，一边做自己的事。
// 市场依据和判断办法来自私有研究仓库 BizLode 的 docs/remote-job.md，那边改了再改这里；换不换主线由本人拍板，这里只写建议。
// 「原计划」一节来自个人规划 PDF「AI 远程就业与个人事业发展路线图」（6 页）。家庭收支数字不上公开页。
import type { Source } from './opportunities'

/** 市场情况查于哪天 */
export const DT_CHECKED = '2026-12-30'
export const OLD_VERSION = '2026-12-16'

export const NEXT = {
  title: '先看 20 份招聘，投 10 份简历，再决定学什么',
  why: '原计划第 11 周才开始投简历。按每周 15–20 小时算，前面要先花 150–200 小时，才知道有没有人要。',
  noReply: '可能是渠道不对，也可能是简历不对，先换了再投，不急着当成没人要我。累计投满 20 份还没有一家约聊，这个方向才停。',
} as const

export interface Direction {
  id: string
  name: string
  /** 建议怎么放 */
  place: string
  seen: string
  doubt: string
  go: string
  stop: string
  sources: readonly Source[]
}

/** 先后是建议。数字只写打开过原文的，说清是谁统计的 */
export const DIRECTIONS: readonly Direction[] = [
  {
    id: 'agent',
    name: 'AI Agent 应用开发',
    place: '建议当主线',
    seen: '脉脉统计的新经济行业里，2026 年 1–10 月招人最热的技术岗是 Agent 开发，岗位数比去年同期多了 397.7%。另一份对比看了 BOSS 直聘上北京、上海、杭州、深圳的 AI 影视岗位，招聘要求里提到 Agent 工作流的，从 9–10 月的 2.5% 升到 12 月活跃岗位的 6.6%。',
    doubt: '抢的人多不多不清楚：脉脉给整个 AI 应用开发的人才供需比是 1.32，按我的理解是人比岗位多，单看 Agent 的没给。1–7 月新发 AI 岗位最多的是北京、上海、深圳，肯远程的占多少，没查到。',
    go: '20 份招聘里，8 份以上的要求我已经会，或者三个月内补得上',
    stop: '换过渠道、改过简历，累计投满 20 份还没有一家约聊',
    sources: [
      { kind: 'report', label: '新京报：脉脉 2026 年度人才报告', url: 'https://www.bjnews.com.cn/detail/1797338495129228.html' },
      { kind: 'report', label: '光明网：脉脉 AI 人才流动报告', url: 'https://m.gmw.cn/toutiao/2026-09/17/content_39006024.htm' },
      { kind: 'report', label: '娱乐资本论：AI 影视岗位三个月对比', url: 'https://finance.sina.cn/2026-12-27/detail-inkfqufc0608885.d.html' },
    ],
  },
  {
    id: 'android',
    name: '安卓开发',
    place: '建议当保底',
    seen: '多年的老本行，不用重新学。没找到可靠的岗位统计；搜到一条写明可远程的，打开已经暂停招聘。',
    doubt: '写明可远程的可能很少。一条说明不了什么，要自己数。',
    go: '看招聘时顺手数，有 5 条以上写明可远程、现在还在招，才值得单独走一遍下面四关',
    stop: '找不到 5 条，就只当 AI Agent 岗位的加分项，不单独投',
    sources: [],
  },
  {
    id: 'video',
    name: 'AI 短剧、AI 视频制作',
    place: '建议降为兴趣',
    seen: '原来的主线。岗位不少，DataEye 8 月 10 日数了三大招聘平台，AI 剧和漫剧相关的超过 1.9 万个。工资却分成两头：同样那四个城市，抽卡、生成类的月薪中位数 9 月是 9500 元，12 月新挂出来的是 8000 元，剪辑也在降；负责人和评测岗在涨。活跃的 AI 漫剧承制方，一季度 1216 家，二季度 698 家。',
    doubt: '我能马上应聘的多半是执行岗，降薪的正是这一头。有报道说，学两周 ComfyUI 就能拿高薪的日子已经过去了，而原计划头两周学的正是它。',
    go: '搭工作流、写 Agent 的工程岗，有 5 条以上写明可远程、现在还在招，再拿出来重看，做不做由我定',
    stop: '这样的工程岗找不到 5 条；抽卡、剪辑这类按条出活的不算数',
    sources: [
      { kind: 'report', label: '娱乐资本论：AI 影视岗位三个月对比', url: 'https://finance.sina.cn/2026-12-27/detail-inkfqufc0608885.d.html' },
      { kind: 'report', label: '搜狐科技：AI 短剧的 2026', url: 'https://tech.ifeng.com/c/8zDqOyIFDWC' },
      { kind: 'report', label: 'DataEye：AI 短剧从业者数据', url: 'https://m.thepaper.cn/newsDetail_forward_33816090' },
    ],
  },
]

/** 三个方向共同的疑问 */
export const REMOTE_DOUBT =
  '三个方向都押在「远程」上，这一环最没把握。我看了一个远程工作社区 2026 年 12 月 30 日最新的 25 帖：招人的 2 帖，没有一个招 AI 视频；找活的有 4 帖。只有一天，不能当结论，所以第一关就是自己去数。'

export interface Step { name: string; doing: string; pass: string; fail: string }

/** 过一关才许多花一份时间。人数是没验证过的初始值，跑一轮再调 */
export const STEPS: readonly Step[] = [
  { name: '看 20 份招聘', doing: '按主线找，只看写明可远程、查得到公司全名的，记下要求、薪资和平台。', pass: '8 份以上的要求，我已经会，或者三个月内补得上。', fail: '换平台再看一轮；还不够，就换下一个方向数。' },
  { name: '投 10 份简历', doing: '用现成的作品投。这时候不买课，不学新工具。', pass: '2 家以上约我聊。', fail: '换渠道、改简历，再投 10 份。累计 20 份一家都没有，这个方向停；约到 1 家也先去聊。' },
  { name: '聊满 3 家', doing: '问清做什么、谁发工资、几点上班、能不能做自己的项目，再问我还差什么。', pass: '有 1 家肯往下谈。中途拿到录用，直接进第 4 关。', fail: '只补被问到最多、我又不会的那一样；看不出缺哪样，就改简历、挑更对口的岗位。然后接着投，一个方向最多试 12 周。' },
  { name: '签合同', doing: '拿到录用，对照下面的六个条件。', pass: '六条都满足。', fail: '缺一条就不签，钱多也不签。' },
]

export interface Work { name: string; job: string; own: string }

/** 三个练习的名字和「做到什么算过」取自「找生意」页，这里只写两头各拿来干什么 */
export const WORK_USES: readonly Work[] = [
  { name: '自动录单', job: '断网、重试也不出错，证明能做真要用的东西，不只是演示。', own: '拿给想省人工的小公司看的样品。' },
  { name: '做进安卓应用', job: '安卓老本行加上 Agent，和只会其中一样的人拉开差别。', own: '接安卓活的时候，直接给对方看。' },
  { name: '接上飞书', job: '能接进公司每天在用的软件。', own: '对方不用换软件，就能试。' },
]

export const READY_WORK = '现在就能放进简历的：这个投资研究网站，网页、后端、每天自动采集数据都是自己做的。投第一批简历，用它就够。'

export const VIDEO_WORK = '财经视频、《雨雾追逐》MV 和 AI 短剧，建议当兴趣做，不当求职作品，也不占上面的时间。'

export interface PhaseRow { when: string; job: string; own: string; check: string }

/** 从启动那天算起 */
export const PHASES: readonly PhaseRow[] = [
  { when: '第 1 周', job: '看 20 份主线的招聘，顺手数安卓岗和 AI 视频的工程岗。', own: '找生意照常。', check: '数完就能看出先投哪个，由我定。三个方向都换过平台还不够数，远程先不找，只做自己的事。' },
  { when: '第 2–4 周', job: '投 10 份，约聊。', own: '开始做「自动录单」。', check: '不到 2 家约聊：换渠道、改简历，再投 10 份。' },
  { when: '第 5–12 周', job: '接着投、接着聊。聊满 3 家，再决定补哪一样。', own: '做完「自动录单」，写一篇文章。', check: '累计投满 20 份一家都没约聊，或者试满 12 周还没聊满 3 家、也没拿到录用：换下一个方向，从第 1 关重新走，重新算 12 周。' },
  { when: '第 4–6 月', job: '继续投，或者走完换过的方向；拿到录用，对六个条件。', own: '做另外两个作品，各写一篇文章。', check: '满 6 个月没有合适的录用，不管试到哪个方向，远程这条停下，改看本地或部分远程的岗位。' },
  { when: '第 7–12 月', job: '在职：先站稳，不急着争取带组。', own: '每周留 6–8 小时。有陌生人来问，先做被问到的那件；没人问，接着写文章、找人聊。', check: '三个作品和文章都发出去满三个月，还没有一个陌生人来问：停下重想。' },
]

export const TIME_RULE = '不再另算一份每周 15–20 小时。找工作、做作品、找生意，合用现在一人公司的每周 8–10 小时；面试多的那几周，作品先停。家庭、运动和休息不挤。'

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

export interface IncomeRow { when: string; target: string; proof: string }

/** 个人经营目标，不是收益预测 */
export const INCOME_GOALS: readonly IncomeRow[] = [
  { when: '回国前或准备期', target: '首笔付费 / 1,000 元', proof: '有陌生人真的付了钱。' },
  { when: '回国后半年', target: '3,000–5,000 元', proof: '同一个办法能找来第二、第三个客户。' },
  { when: '回国后一年', target: '10,000 元', proof: '每个月都有，不靠一单大的。' },
  { when: '回国后两年', target: '20,000 元', proof: '有人一直在续费或回头再买。' },
]

export const INCOME_REALITY: { text: string; source: Source } = {
  text: '拿一个真实数字比一比：闲鱼公布的 2026 年上半年数据里，AI 类卖家平均每月成交 897 元。所以半年 3,000–5,000 元并不低，到时候没做到，先查是没人来问，还是问了没买。',
  source: { kind: 'report', label: 'IT之家：闲鱼 2026 上半年数据', url: 'https://www.ithome.com/0/983/021.htm' },
}

export const MONTHLY_REVIEW: readonly string[] = [
  '投了几份、几家约聊、几家肯往下谈',
  '做完几个作品、发了几篇文章',
  '和几个陌生人聊过、几个人付了钱',
  '经营收入、成本和净现金流',
  '每周实际用了几小时',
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

// ── 原计划（2026-12-16 版），留着备查 ──

export interface RoleRow { role: string; tier: string; need: string }

export const ROLES: readonly RoleRow[] = [
  { role: 'AI 短剧工程师', tier: '第一梯队', need: '工作流、人物一致性、模型部署、批处理、稳定交付；优先找有系统建设职责的岗位。' },
  { role: 'AI 视频内容工程师', tier: '第一梯队', need: '分镜理解、镜头生成、剪辑、质量控制；警惕岗位名称是工程师但实际仅重复生成。' },
  { role: 'AIGC 全栈 / 工作流工程师', tier: '第一梯队', need: 'Python API、队列、任务状态、素材管理、模型接入；最容易发挥既有开发优势。' },
  { role: 'AI 视频生成组长', tier: '进阶目标', need: '管理、产能、质量、成本、SOP；先用真实作品及团队管理证明跨行业能力。' },
  { role: 'AI 导演 / 普通生成师', tier: '补充选择', need: '导演需要审美与成熟叙事能力；普通生成师可作为入门，但避免长期纯执行。' },
]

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
