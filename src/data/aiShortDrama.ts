// AI 短剧工作台（/life/ai-short-drama）：把 LibTV 桌面端放进 AI 视频工作室的短剧线。
// 资料核查 2026-12-21：LibTV 官网桌面页、首页、用户协议，官方 libtv-skills 仓库，两篇第三方测评，GitHub 上的开源替代仓库。
// 只是策划，没有安装 LibTV、没有跑本地模型、没有出样片。价格、模型名单和条款以使用当天的官网为准。

export const ASD_CHECKED = '2026-12-21'

export const ASD_CORE = 'LibTV 当短剧的创作台，不当生产系统的地基：剧本、角色卡、分镜表和成片工程留在自己手里，LibTV 负责出图、出镜头。'

/** 放在哪里：网站、代码、本地模型三层分开说 */
export const PLACEMENT = [
  {
    id: '网站',
    name: '自由之路 · 单独一页',
    where: '/life/ai-short-drama（本页）',
    why: '短剧要管角色一致性、分镜和对白，跟财经解说的流程不一样；塞进 AI 视频工作室蓝图会把那页撑散。双线发展原计划的作品集里有「原创 AI 漫剧 / 短剧」，也需要一个落地的地方。AI 视频工作室、双线发展、自由之路首页都链到这里。',
  },
  {
    id: '代码',
    name: '本机 video-studio 工程，不进本站',
    where: 'video-studio/providers/commercial/libtv（蓝图里的项目结构）',
    why: '生成要用 LibTV 账号密钥、要上传素材，一条镜头要几分钟。放进本站的 /api 或前端，密钥会暴露、函数也会超时，还白占 Vercel 额度。本站只放策划和成片展示。',
  },
  {
    id: '模型',
    name: 'LibTV 本地模型 + 工作室 LOCAL 路线并存',
    where: 'Mac 上的 LibTV 桌面端；LTX / Wan 照旧走工作室',
    why: '官网写桌面端可以「一键部署 H3 到本机，生成不耗积分」，但 H3 是什么模型、要多少内存没写，先实测再定分工。开源模型不依赖任何一家平台，作为退路保留。',
  },
] as const

export type FactStatus = '官网' | '官方仓库' | '第三方测评' | '没找到'

export interface FactRow { item: string; text: string; status: FactStatus }

export const FACTS: readonly FactRow[] = [
  { item: '谁在做', text: '北京演语科技有限公司运营，用户协议称是「哩布哩布AI关联平台」，和 LiblibAI 用同一个账号。', status: '官网' },
  { item: '桌面端功能', text: '灵感搜索、素材直连（本地 / NAS 文件夹实时同步）、软件调用（Agent 调工具、联动飞书）、本地模型、智能剪辑（自动字幕、去口头禅、导出）。网页端的节点画布、图像视频生成、剪辑配音桌面端都有。', status: '官网' },
  { item: '系统', text: '桌面页只给了 macOS 下载。有二手文章说也支持 Windows，没核实。', status: '官网' },
  { item: '本地模型', text: '一句话：「一键部署 H3 到本机，生成不耗积分」。H3 的底层模型、参数、内存和芯片要求都没写。', status: '没找到' },
  { item: '云端模型与价格', text: '首页列着 Seedance 2.6 / 2.6 Flash、Kling 4.5、HappyWan、PixVerse V7 等，按秒计价，例如 Kling 4.5 ¥0.07/秒起、2.6 Flash ¥0.05/秒起（2026-12-21 页面上的促销价）。12 月 30 日再看，Kling 4.5 已经是 ¥0.09/秒起。', status: '官网' },
  { item: '短剧能力', text: '画布上的文本、图片、视频、音频、脚本节点连线；九宫格 / 25 宫格连贯分镜；框选人脸当参考保持人物；Agent 一句话出剧本、角色、分镜、视频、剪辑。来自 2026 年 3 月的测评，官网没有短剧专门的说明。', status: '第三方测评' },
  { item: '接口', text: '官方 libtv-skills（MIT）走 OpenAPI：建会话、发生成指令、上传文件、查进度、批量下载结果；要设 LIBTV_ACCESS_KEY。', status: '官方仓库' },
  { item: '口型 / 工程导出', text: '口型同步、能不能导出画布工程或逐镜头素材，都没找到说明。', status: '没找到' },
]

export interface StepRow { step: string; who: string; keep: string }

/** 短剧流程：每一步谁来做、留在自己手里的产物 */
export const STEPS: readonly StepRow[] = [
  { step: '故事与剧本', who: '自己定故事，Claude / 本地 Qwen 帮写对白；LibTV 剧本生成只拿来找灵感。', keep: '剧本 Markdown，进 Git 管版本。' },
  { step: '角色设定', who: 'LibTV 画布或本地 Qwen-Image 出正面、侧面、表情三张参考图。', keep: '角色卡：参考图、外貌描述模板、服装、配音音色 ID、禁用描述。' },
  { step: '分镜', who: 'LibTV 九宫格出草图；镜号、景别、时长、对白由自己定。', keep: '分镜表（CSV / JSON），镜号是主键，记下每镜选用的那一条。' },
  { step: '镜头生成', who: '人物表演、对白特写用 LibTV 云端旗舰（Seedance / Kling）；空镜、过场、环境用本地模型。', keep: '每镜 3–8 秒 MP4，附模型、参数、种子、秒数和花费。' },
  { step: '配音与音效', who: '本地 Qwen3-TTS 固定音色，按句生成（和工作室配音流程同一套）；LibTV 音频节点备用。', keep: '逐句 WAV 与对白文本。' },
  { step: '剪辑与字幕', who: '初剪可以用 LibTV 智能剪辑；定稿走工作室时间轴（FFmpeg）或剪映。', keep: '成片 MP4、SRT、工程文件。' },
  { step: '质检', who: '自己看，配合工作室的抽帧检查。', keep: 'QA 记录：角色是否认得出、穿帮、口型、字幕、AI 标识是否在。' },
]

/** 优化建议：每条都是规则，不是测出来的结论 */
export const TIPS = [
  { name: '先锁角色，再出镜头', text: '测评里人物一致性是最常见的问题。每个角色先定参考图和描述模板，每条镜头指令都带上，不要每次临时描述。' },
  { name: '分镜表才是工程', text: '没找到 LibTV 画布的导出格式，画布只当草稿。镜号、版本、选中的那一条都记在自己的表里，换平台也不丢。' },
  { name: '按镜头控预算', text: '每镜最多抽 4 次（初值）；还不行就改分镜或换景别，不硬抽卡。每条记录秒数 × 单价，月底按每分钟成片成本复盘。' },
  { name: '本地和云分工', text: '不耗积分的本地模型做空镜、过场和环境；要表演的人物镜头用云端旗舰。本地模型断网能生成 5 秒镜头才算能用。' },
  { name: '声音放本地', text: '测评提到批量生成时音色不统一，要在每个分镜里写「音色与某某保持一致」来补。配音用本地固定音色 ID 更稳，也方便改一句只重做一句。' },
  { name: '素材直连只连专用文件夹', text: '素材直连会同步整个本地 / NAS 文件夹。建一个只放短剧素材的目录，不要连投资笔记、私人资料或其他工作目录。' },
  { name: '批量用官方接口', text: '分镜表一行一条指令，用 libtv-skills 的脚本建会话、查进度、按镜号下载到对应目录。密钥只放本机环境变量，不进仓库，不进 Vercel。' },
] as const

/** 用户协议要点（2026-11-13 生效版） */
export const TERMS = [
  { clause: '2.3', text: '给你的是个人的、可撤销的、不可转让的使用许可。', act: '商用前确认账号类型和最新条款。' },
  { clause: '6.2.1 / 6.2.6', text: '生成内容归你，但你授予平台免费、非独家的权利做非商业展示、宣传和研究；输入和生成内容去标识化后可用于优化模型。', act: '没公开的原创剧本和角色，接受这一点再放进去；核心设定先留在本地。' },
  { clause: '6.2.4 / 5.4', text: '生成的图片和视频带「AI 生成」标识，不能遮挡或删除。', act: '发布平台本来也要求标注 AI 内容，照做。' },
  { clause: '6.2.5', text: '公开发行或商用前，自己审查是否合规，必要时问律师。', act: '发布清单加一项：肖像、声音、音乐、品牌有没有授权。' },
] as const

/** cap 是最多花多少，没验证过的初始值，来自 BizLode 的 docs/video-tools.md */
export interface PilotRow { id: string; name: string; cap: string; scope: string; done: string }

export const PILOT: readonly PilotRow[] = [
  { id: 'P1', name: '摸底一个周末', cap: '一个周末、50 元', scope: 'Mac 装桌面端，部署本地模型；同一条提示词分别用本地和云端（Seedance、Kling）各出 5 秒镜头。', done: '记下机型、断网能不能生成、每条用时、内存占用、积分花费和主观评分；本地跑不起来就写「不可用」，不算成功。' },
  { id: 'P2', name: '30 秒小样', cap: '两个周末、100 元', scope: '1 个角色、5 个连续镜头、一句对白（双线发展原计划第 3–4 周的作业）。', done: '5 镜里角色认得出来；字幕对得上；记下总工时、生成次数和费用。' },
  { id: 'P3', name: '1–3 分钟短剧', cap: '四个周末、300 元', scope: '2 个场景、2 个角色（双线发展原计划作品集第 3 项）。', done: '剧本、角色卡、分镜表、生成记录齐全；和纯开源路线比合格镜头率、每分钟成本和人工小时，再定长期用哪条。' },
]

export interface AltRow { name: string; url: string; license: string; text: string }

/** 开源替代：许可证与简介取自 GitHub 仓库（2026-12-21） */
export const ALTERNATIVES: readonly AltRow[] = [
  { name: 'Toonflow', url: 'https://github.com/HBAI-Ltd/Toonflow-app', license: 'MIT', text: '最像 LibTV 的开源版：无限画布、AI Agent、剧本、分镜、角色与场景资产管理，可自选模型、本地部署。' },
  { name: 'Jellyfish', url: 'https://github.com/Forget-C/Jellyfish', license: 'Apache-2.0', text: '侧重剧本拆解和角色一致性管理，Docker 部署。' },
  { name: 'LocalMiniDrama', url: 'https://github.com/xuanyustudio/LocalMiniDrama', license: 'MIT', text: '数据留在本机，故事 → 分镜 → 视频；分镜可设景别、运镜、灯光；第三方文章说以 Windows 为主。' },
  { name: 'DiffuseCut', url: 'https://github.com/collective-thought-media/DiffuseCut', license: 'MIT', text: 'ComfyUI 的控制台，分镜、出图、LTX 视频、配乐、导出 MP4；还很早期，用户很少。' },
  { name: '火宝短剧', url: 'https://github.com/chatfire-AI/huobao-drama', license: '需自查', text: '一句话到成片的全自动流水线。GitHub 识别不出许可证，第三方文章说是 CC BY-NC-SA 4.0（不能商用），用之前看仓库原文。' },
]

export const ALT_NOTE = '开源不等于便宜：接云端 API 的花费和直接用平台差不多；全本地要显卡，而且第三方测评认为开源视频模型的人物细节还不如商业旗舰。所以先用 LibTV 把流程跑通，开源工具当备份和对照。'

export const REFERENCES: { no: number; name: string; url: string }[] = [
  { no: 1, name: 'LibTV 桌面端（官网）', url: 'https://www.libtv.com/desktop' },
  { no: 2, name: 'LibTV 首页：模型与价格', url: 'https://www.libtv.com/' },
  { no: 3, name: 'LibTV 用户协议（2026-11-13 生效）', url: 'https://www.libtv.com/statement/29a01291e3b54f5b999322cfe4fa8dee' },
  { no: 4, name: 'libtv-skills：官方 Agent 技能与 OpenAPI 脚本', url: 'https://github.com/libtv-labs/libtv-skills' },
  { no: 5, name: '十字路口 Crossing：LibTV 深度实测（腾讯新闻转载）', url: 'https://news.qq.com/rain/a/20260319A05XAY00' },
  { no: 6, name: 'Lynx：LibTV 的六个开源替代', url: 'https://blog.lynxflow.co/posts/open-source-libtv-alternatives-github/' },
]
