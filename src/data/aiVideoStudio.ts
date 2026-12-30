// AI 全自动视频生产系统（工程蓝图 V1.0，资料核查 2026-12-14）。
// 来源：public/downloads/AI_Video_Studio_Local_and_Pro.pdf（13 页），整理成网页；只是设计方案，没有在任何设备上安装、实测或生成样片。

export const AVS_VERSION = 'V1.0'
export const AVS_CHECKED = '2026-12-14'
export const AVS_PDF = '/downloads/AI_Video_Studio_Local_and_Pro.pdf'

export const AVS_CORE = '先用结构化时间轴与可控渲染把完整生产闭环做出来，再让大模型与生成模型不断升级；不把全部工作交给一个视频模型。'

export const MODES = [
  { id: 'LOCAL', name: '纯本地', use: '日常批量生产、私密资料', rule: '推理、素材、存储、渲染、质检都在自有设备。模型预下载后断网验收；不允许自动回退到云端。' },
  { id: 'PRO', name: '商业旗舰', use: '重点精品、复杂镜头、广告', rule: '按任务调用商用 API；剪辑、混音、图表、审计仍由本地程序完成。' },
  { id: 'HYBRID', name: '推荐长期模式', use: '控制成本与质量', rule: '默认本地；只有质量门槛没达标且得到授权时，才把不敏感的任务送进商业 API。' },
] as const

export const SCOPE = [
  { name: '输入', text: 'Markdown、PDF、DOCX、HTML、结构化研究数据。保留源页、来源 URL 与数字证据。' },
  { name: '输出', text: '默认竖屏 1080×1920、30fps、60–180 秒；另支持横屏 1920×1080。' },
  { name: '质量目标', text: '旁白清晰、字幕同步、数据准确、配乐匹配、画面没有明显缺陷。' },
  { name: '内容策略', text: '财经解说以图表、排版与图片动效为主，少量生成式视频为辅。' },
] as const

export const WHY_NOT_T2V = '长视频的事实精度、字幕、角色一致性和可编辑性不能只靠生成模型。图表与关键数字必须程序化生成；生成式视频只负责气氛、概念镜头和特定叙事场景。'

/** 端到端流程：一行一个阶段，并列的分支放在 parts 里 */
export const PIPELINE: { no: string; name: string; parts?: { name: string; detail: string }[]; detail?: string }[] = [
  { no: '01', name: '文档导入', detail: '来源与数据证据' },
  { no: '02', name: 'Director Engine', detail: '提纲 → 脚本 → 分镜 → 风格规范' },
  { no: '03', name: '素材', parts: [{ name: '旁白', detail: 'TTS / 发音词典' }, { name: '视觉', detail: '图表 / 图片 / 视频' }, { name: '风格库', detail: '角色 / 色板 / 品牌' }] },
  { no: '04', name: 'Timeline Engine', detail: '实际旁白时长 → 镜头、字幕、转场' },
  { no: '05', name: '声音', parts: [{ name: '配乐', detail: '检索 / 生成' }, { name: '音效', detail: '时间点 / 音量' }, { name: '混音', detail: '闪避 / 响度 / 峰值' }] },
  { no: '06', name: 'Render Engine', detail: 'Remotion / FFmpeg / 本地编码' },
  { no: '07', name: 'Quality Engine', detail: '检测 → 局部重试 → MP4 + 项目 JSON' },
]

export const STACK = [
  { part: 'API 与界面', impl: 'FastAPI + Next.js；任务进度、镜头预览、手动修改、导出。' },
  { part: '工作流', impl: 'Python 状态机 + Pydantic；复杂分支再加 LangGraph。' },
  { part: '任务执行', impl: '单机 SQLite + 本地队列；扩展时 Redis + Celery / Dramatiq。' },
  { part: '存储', impl: '本地文件 / SQLite；多机器 PostgreSQL + pgvector + MinIO。' },
  { part: '推理网关', impl: '统一 Provider 接口：LLM、TTS、ASR、Image、Video、Music、SFX、VLM。' },
] as const

export interface ModelRow { step: string; local: string; pro: string; why: string; refs: number[] }

export const MODELS_A: ModelRow[] = [
  { step: '文档解析 / OCR', local: 'Docling + RapidOCR；PaddleOCR / PyMuPDF', pro: 'Azure Document Intelligence Layout', why: '表格、标题和页码溯源；普通 Markdown 不调用模型。', refs: [1, 2] },
  { step: '导演 / 脚本 / 分镜', local: 'Qwen4-35B-A3B 量化；小模型做简单任务', pro: 'Claude Opus 5.5；Sonnet 5.5 经济档', why: '结构化输出、长文理解、叙事与约束；事实另行独立校验。', refs: [3, 4] },
  { step: '文本与知识检索', local: 'BGE-M3 + SQLite FTS / pgvector；可加 bge-reranker-v2-m3', pro: '同左；或托管向量检索服务', why: '已有素材和原文优先检索；不依赖联网搜索。', refs: [] },
  { step: '中文配音', local: 'Qwen3-TTS 1.7B CustomVoice / VoiceDesign；0.6B 轻量档', pro: 'MiniMax Speech 2.8 HD；ElevenLabs TTS 备选', why: '中文自然度与专业名词优先；固定 voice ID，按句重试。', refs: [5, 6] },
  { step: '语音识别 / 字幕对齐', local: 'Qwen3-ASR 1.7B + ForcedAligner 0.6B；whisper.cpp large-v3', pro: 'ElevenLabs Scribe 系列 / 商用 ASR API', why: '已知旁白文本做强制对齐，ASR 独立查漏读、错读。', refs: [6, 7] },
  { step: '语音检测', local: 'Silero VAD 或能量门限 + FFmpeg', pro: '同左，不需要云端模型', why: '旁白活动区间、静音检测与动态混音。', refs: [] },
]

export const MODELS_B: ModelRow[] = [
  { step: '图片 / 插画', local: 'Qwen-Image-2512 + Edit-2511（许可明确的基线）；Qwen-Image-2.1 Turbo 待核许可', pro: 'Gemini Nano Banana 2.1 / 3（按实际可用版本）', why: '图生图保持品牌视觉；文字和数据由程序叠加。', refs: [9, 10] },
  { step: '视频生成 / 动画', local: 'LTX-2.5 本地模型（优先 Mac）；Wan2.2 TI2V-5B / I2V-A14B', pro: 'Seedance 2.5 / Flash；复杂镜头另与 Kling 4 等盲测', why: '参考首帧，短镜头 3–8 秒；统一画幅和色彩。', refs: [11, 12, 13] },
  { step: '背景音乐', local: 'ACE-Step 1.5 Turbo / XL；本地音乐库优先', pro: 'ElevenLabs Music v2.5；MiniMax Music 可纳入测试', why: '生成纯音乐、限制歌词；按段落规划，不逐句换曲。', refs: [14, 15] },
  { step: '环境音与音效', local: '自建授权音效库；Stable Audio Open（核许可）', pro: 'ElevenLabs Sound Effects', why: '只给需要的动作、环境和转场加，避免过度。', refs: [15, 16] },
  { step: '图片超分 / 视频插帧', local: 'Real-ESRGAN / RIFE；FFmpeg 缩放作兼容回退', pro: '商业增强 API（可选，非必需）', why: '关键帧优先；高分辨率不等于原生生成。', refs: [] },
  { step: '视觉质检', local: 'Qwen4-35B-A3B 多模态；OpenCV / PySceneDetect', pro: 'Claude Opus 5.5 或 Gemini 视觉模型', why: '逐镜头抽帧评分；数值正确性由程序验证。', refs: [] },
]

export const VOICE_FLOW = ['原文数字与单位标准化', '生成发音词典（如 NVDA、EPS、3.5GW）', '按句生成 WAV', '测量真实长度', '对齐字幕', 'ASR 复核', '有错只重做对应的句子']

export const NON_GENERATIVE = '图表用 ECharts / SVG，复杂布局用 React / Remotion，字幕由项目 JSON 渲染；FFmpeg 处理拼接与音频。商业模式沿用这些工具，不必购买所谓「更强的剪辑模型」。'

export const MUSIC_PLAN = [
  { theme: 'AI 科技产业', style: '科技纪录片、极简电子', tempo: '95–115 BPM；合成器、柔和脉冲' },
  { theme: '财经研究', style: '克制、冷静、专业', tempo: '75–100 BPM；轻电子、钢琴' },
  { theme: '风险提示', style: '谨慎、低强度悬念', tempo: '65–85 BPM；低频氛围，避免恐慌式音乐' },
  { theme: '人生哲学', style: '留白、反思、温暖', tempo: '55–75 BPM；钢琴、轻弦乐' },
] as const

export const MUSIC_FLOW = [
  '文案与真实时间轴 → 主题 / BPM / 能量 / 章节情绪 / 无人声',
  '先查本地素材库（标签 + embedding）；没命中用 ACE-Step 生成 2–4 个候选；PRO 模式用 ElevenLabs Music 按章节规划',
  '音频分析 → 匹配打分 → 裁剪、循环、交叉淡化 → 混音',
]

export const MUSIC_META = 'music_id、路径、来源、许可证、BPM、调性、乐器、情绪标签、能量曲线、适合的内容类型、纯音乐检测、时长、响度、使用次数、人工评分。Librosa 提取节拍和能量；CLAP 可选，用来做文本到音频的检索。'

export const MUSIC_TASTE = '先攒 30–60 首好素材（每类 5–10 首），用真实视频评价是否抢戏、是否重复、是否适合频道；再扩容、做偏好排序，或用有权训练的数据做 LoRA。不必先训练音乐模型。'

export const MIX_PARAMS = [
  { name: '采样率 / 声道', value: '48 kHz；混音立体声', why: '统一音频格式再对齐时间轴。' },
  { name: '旁白预处理', value: '−18 至 −16 LUFS-I', why: '按实际配音整段测量，保留动态。' },
  { name: '配乐相对响度', value: '有旁白时比语音低约 15–22 dB', why: '语音可懂度优先；按频谱与实际段落校准。' },
  { name: '动态闪避', value: '额外衰减约 6–12 dB', why: '由 VAD 曲线控制；避免和初始增益叠加过度。' },
  { name: 'Attack / Release', value: '80 ms / 800 ms', why: '平滑恢复，短停顿不反复抬升。' },
  { name: '成片响度 / 峰值', value: '−16 至 −14 LUFS-I；≤ −1 dBTP', why: '按发布平台配置，不是行业统一值。' },
  { name: '淡入淡出', value: '1–2 秒 / 2–4 秒', why: '配乐循环点交叉淡化 0.5–2 秒。' },
] as const

export const FFMPEG_CHAIN = `voice.wav + music.wav + sfx.wav
  -> resample / trim / pad / gain
  -> sidechaincompress 或 VAD volume envelope
  -> amix (normalize=0) -> loudnorm 两遍
  -> ffprobe / ebur128 复核最终响度与峰值`

export const TIMELINE_DEMO = [
  { track: '画面', blocks: [{ label: '开场', from: 0, to: 15 }, { label: '图表解释', from: 15, to: 50 }, { label: '机会分析', from: 50, to: 90 }, { label: '风险总结', from: 90, to: 120 }] },
  { track: '旁白', blocks: [{ label: 'A', from: 0, to: 25 }, { label: 'B', from: 25, to: 60 }, { label: 'C', from: 60, to: 90 }, { label: 'D', from: 90, to: 120 }] },
  { track: '音乐', blocks: [{ label: '同主题氛围音乐', from: 0, to: 90 }, { label: '尾段变奏', from: 90, to: 120 }] },
] as const

export const PROJECT_JSON = `{
  "schema_version": "1.0", "mode": "LOCAL",
  "fps": 30, "size": [1080, 1920], "duration_ms": 120000,
  "scenes": [{"id": "s01", "start_ms": 0, "end_ms": 15000,
    "narration": "...", "source_refs": ["doc:page:3"],
    "visual": {"type": "chart", "asset_id": "a01"},
    "emotion": "curiosity"}],
  "music": [{"asset_id": "m01", "start_ms": 0, "end_ms": 120000,
    "style": "minimal tech", "instrumental": true}],
  "mix": {"target_lufs": -15, "true_peak_dbtp": -1,
    "duck_db": 10, "attack_ms": 80, "release_ms": 800},
  "provider_overrides": {}, "seed": 42
}`

export const TIMELINE_RULE = '所有素材带哈希、模型版本、参数、授权与源文档引用；改一个镜头只让相关节点的缓存失效。导出 MP4、SRT / ASS、旁白 WAV、配乐 WAV、工程 JSON 和 QA 报告。'

export const HARDWARE = [
  { part: '导演 / VLM', mac: 'MLX / llama.cpp；Q4 起步，内存允许再升 Q8', b60: 'llama.cpp SYCL / Vulkan 或 OpenVINO；量化和驱动需实测', nv: 'llama.cpp / CUDA；大模型量化或分层卸载' },
  { part: 'TTS / ASR', mac: 'MLX-Audio、whisper.cpp Metal', b60: 'ASR 用 OpenVINO / CPU；TTS 用 CPU 或验证 XPU', nv: 'PyTorch CUDA、faster-whisper 等' },
  { part: '音乐', mac: 'ACE-Step 官方 MLX 路径', b60: 'ACE-Step 官方 XPU 路径', nv: '官方 CUDA，优先测试训练' },
  { part: '图像', mac: 'ComfyUI MPS / 兼容 MLX 的工作流；逐模型测试', b60: 'ComfyUI XPU / Vulkan，兼容性需验证', nv: 'ComfyUI CUDA 生态较成熟' },
  { part: '视频', mac: 'LTX Desktop MLX 本地版优先；Wan 需验证', b60: '不承诺 Wan / LTX 全功能；不支持就回退静态动画', nv: 'Wan2.2 5B / LTX；14B 或高分辨率需量化 / 卸载' },
  { part: '渲染', mac: 'FFmpeg + VideoToolbox；Remotion Chromium', b60: 'FFmpeg QSV（验证驱动）或 CPU', nv: 'FFmpeg NVENC 或 CPU' },
] as const

export const HARDWARE_FACTS = [
  '如果 B60 是双 24GB，不能当成单卡 48GB 直接跑。统一内存也不等于全部能分给 GPU。35B 模型理论上 4bit 权重约 17.5GB、8bit 约 35GB，实际还要算 KV cache、量化元数据、框架和系统内存。',
  'LTX 官方硬件表给出了 Mac 本地视频生成的档位，这支持走 Apple 路线，但不是对计划中具体 M5 机型的实测。Wan2.2 官方 5B 模型支持 720p，不代表 Intel / Mac 的吞吐和 CUDA 一样。',
]

export const HARDWARE_PLAN = '先不买新电脑，过了「值不值得做」的第 4 关再说。真要做，先在 B60 上验证 LLM、音乐、图片与渲染；Mac 到位后承担音频、导演和视频。视频模型不兼容时，仍能完全离线输出图文动效视频。'

export const PROJECT_TREE = `video-studio/
  api/         # FastAPI / jobs / project schema
  director/    # 文档、提纲、脚本、分镜、MusicPlan
  providers/   # local/ commercial/ registry.py
  workers/     # llm, tts, asr, image, video, music
  timeline/    # compiler, align, audio automation
  renderer/    # Remotion templates, FFmpeg
  quality/     # checks, scoring, retry policy
  assets/      # content-addressed files, metadata
  tests/       # fixtures, offline, golden samples`

export const RUN_RULES = [
  { name: 'Provider 接口', text: 'generate(request) → asset + metadata；按能力声明 supports_i2v、supports_instrumental 等；模型 ID 可固定版本。' },
  { name: '严格离线', text: 'LOCAL 禁止所有外部域名；缓存模型、tokenizer、OCR 数据、字体、模板、Node / Python 依赖。' },
  { name: '队列与恢复', text: '任务依赖 DAG；每个节点 pending / running / succeeded / failed；断点续跑、幂等键、超时、重试上限。' },
  { name: '显存管理', text: '同一设备同时只跑一个重型生成任务；卸载模型后再切 worker。监控内存、显存、磁盘、温度与失败率。' },
  { name: '商业模式', text: '密钥只放本地后端；独立权限、内容脱敏、额度、预算、日志；API 失败不悄悄改走本地策略。' },
] as const

export const OFFLINE_CHECK = '模型下载完后断网跑一篇中文文档，检查解析、导演、TTS、图片、音乐、字幕、渲染都能完成；再单独测 5 秒视频生成。视频模型失败就标记该能力不可用，用图文动效回退，不能报告视频模型已成功。'

export const QA_CHECKS = [
  { name: '事实 / 数字', text: '所有财报数据和引述对得上 source_ref；原文不支持的结论阻止自动发布。' },
  { name: '字幕 / 旁白', text: 'ASR 与文案比对、强制对齐；标出错读、漏读、静音和时间越界。' },
  { name: '音乐 / 混音', text: '测响度与真峰值、人声段落里音乐相对响度；检查截断、音效过多、背景人声。' },
  { name: '视觉 / 排版', text: '黑屏、静帧、画幅、字幕安全区、图表单位、抽帧 VLM 语义一致性。' },
  { name: '版权 / 隐私', text: '素材来源、许可范围、生成模型条款、声音与肖像授权、AI 内容披露要求。' },
  { name: '异常处理', text: '最多重试 2 次（初值）；再降级为图文模板或转人工；保留失败现场。' },
] as const

export const COST_NOTES = [
  '商业路线（规划示例，不是报价）：假设成片 90 秒图表 / 图片动画 + 30 秒生成视频，视频重试倍率 1.5；生成视频按每秒 $0.10–0.60 做敏感性假设，45 秒 × 单价 = $4.50–27，另加 LLM、语音、图片、音乐、存储和税费。',
  '本地路线：变动成本 = 整机功率 × 运行小时 × 电价。例如 0.35 kW × 1.5 小时 × ¥0.8/kWh ≈ ¥0.42 电费，不含折旧、人工与存储；1.5 小时是假设，不是 B60 或 Mac 的实测。',
  '验证办法：同一批 10 篇文档分别用 LOCAL / PRO / HYBRID 跑，对比合格成片率、人工修正分钟数、总用时、每条合格成片成本；盲评准确度、声音、视觉、配乐和频道风格，再决定商业模型值不值得换。',
  '本地磁盘先预留 1–2 TB 可用空间（规划值）：模型权重、量化副本、视频素材和中间帧都占地方；可重建的缓存定期清，项目和成片长期保留。',
]

export const MILESTONES = [
  { id: 'M1', name: '最小闭环', scope: 'Markdown → Qwen 导演 → TTS → 字幕 → Remotion / FFmpeg', done: '一篇文档离线生成 60–120 秒 MP4；可重现、可追溯。' },
  { id: 'M2', name: '配乐混音', scope: 'ACE-Step、音乐库、VAD、自动闪避、响度', done: '自动选曲，旁白清楚；所有输出通过音频技术检查。' },
  { id: 'M3', name: '视觉扩展', scope: '图表模板、Qwen-Image、LTX / Wan 短镜头', done: '图表数字准确，镜头时长正确；视频失败自动降级。' },
  { id: 'M4', name: '商业路由', scope: 'Claude、商业 TTS、Nano Banana、Seedance、ElevenLabs Music', done: '同一份 JSON 能切换后端；限制预算、记录用量、隔离隐私。' },
  { id: 'M5', name: '生产工厂', scope: 'BusinessWeb 接入、素材库、批量任务、QA 与发布前审核', done: '10 篇测试文档批量成片；记录质量、耗时、成本并复盘。' },
] as const

export const FIRST_APP = '以本站现有的研究文章为输入，用自有数据生成曲线图和关键指标；本地 Qwen 写旁白和章节，Qwen3-TTS 配音，ACE-Step 生成统一频道风格的背景音乐，Remotion 排版，FFmpeg 自动混音和输出。先攒 3 套模板：财报解读、产业趋势、风险观察；之后再做教学、故事与 MV 模板。'

export const FINAL_COMBOS = [
  { name: '本地默认', text: 'Qwen4 + Qwen3-TTS + Qwen3-ASR + Qwen-Image + LTX / Wan + ACE-Step + Remotion + FFmpeg' },
  { name: '商业高质量', text: 'Claude Opus + MiniMax Speech + Nano Banana + Seedance 2.5 + ElevenLabs Music + 同一套本地剪辑渲染' },
] as const

export const REFERENCES: { no: number; name: string; urls: string[] }[] = [
  { no: 1, name: 'Docling 文档解析与 OCR', urls: ['https://github.com/docling-project/docling', 'https://github.com/docling-project/docling/blob/main/docs/concepts/OCR.md'] },
  { no: 2, name: 'Azure Document Intelligence Layout', urls: ['https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout'] },
  { no: 3, name: 'Qwen4-35B-A3B 模型卡及 GGUF', urls: ['https://huggingface.co/Qwen/Qwen4-35B-A3B', 'https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF'] },
  { no: 4, name: 'Claude API 模型目录', urls: ['https://platform.claude.com/docs/en/models/overview'] },
  { no: 5, name: 'Qwen3-TTS 官方项目', urls: ['https://github.com/QwenLM/Qwen3-TTS'] },
  { no: 6, name: 'MiniMax 语音 API 与 ElevenLabs API 文档', urls: ['https://solutions.minimax.cn/debug/speech', 'https://elevenlabs.io/docs'] },
  { no: 7, name: 'Qwen3-ASR 与 whisper.cpp', urls: ['https://github.com/QwenLM/Qwen3-ASR', 'https://github.com/ggml-org/whisper.cpp'] },
  { no: 8, name: 'MLX-Audio 社区适配', urls: ['https://github.com/Neywa-Labs/mlx-audio'] },
  { no: 9, name: 'Qwen-Image 官方模型与 2.1 版本', urls: ['https://huggingface.co/Qwen/Qwen-Image-2512', 'https://github.com/QwenLM/Qwen-Image-2.1'] },
  { no: 10, name: 'Google Gemini 图像生成 API', urls: ['https://docs.cloud.google.com/gemini/platform/models/capabilities/image-generation'] },
  { no: 11, name: 'LTX 官方模型及本地硬件表', urls: ['https://github.com/Lightricks/LTX-2', 'https://github.com/Lightricks/LTX-Desktop/blob/main/docs/hardware-compatibility.md'] },
  { no: 12, name: 'Wan2.2 官方项目', urls: ['https://github.com/Wan-Video/Wan2.2'] },
  { no: 13, name: 'Seedance 2.5 API 与独立评测参考', urls: ['https://docs.byteplus.com/en/docs/modelark/create-video-generation-task-api', 'https://artificialanalysis.ai/video/leaderboard/text-to-video'] },
  { no: 14, name: 'ACE-Step 官方安装与 XPU 文档', urls: ['https://github.com/ACE-Music/ACE-Step-1.5', 'https://github.com/ace-step/ACE-Step-1.5/blob/main/README-XPU.md'] },
  { no: 15, name: 'ElevenLabs 音乐章节控制与音效', urls: ['https://elevenlabs.io/docs/eleven-api/guides/how-to/music/composition-plans', 'https://elevenlabs.io/docs/overview/capabilities/sound-effects'] },
  { no: 16, name: 'Stable Audio Open 部署与许可证参考', urls: ['https://github.com/vllm-project/recipes/blob/main/StabilityAI/Stable-Audio-Open.md'] },
  { no: 17, name: 'FFmpeg 滤镜官方文档', urls: ['https://ffmpeg.org/ffmpeg-filters.html'] },
  { no: 18, name: 'ComfyUI 工作流与 Remotion', urls: ['https://github.com/Comfy-Org/ComfyUI', 'https://www.remotion.dev/'] },
]
