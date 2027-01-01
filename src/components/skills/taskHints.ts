// Keyed by original skill so a shortcut and its download share the same vocabulary.
// A space separates alternatives. A + requires both concepts, in either order.
export const taskHints: Record<string, string> = {
  'design-principles': '取舍 权衡 设计准则 方案+选 方案+比较 方案+优先 原则+冲突',
  'project-goals': '定目标 设目标 定个目标 目标+项目 衡量+成功 验收标准 验收指标 目标值 基线',
  'empirical-research': '值得做 值不值得 值得开发 要不要做 验证假设 验证想法 做实验 实验+验证 可行性',
  'deepen-task': '研究+提示词 写作+提示词 优化提示词 改写提示词 写提示词 研究问题 研究+深挖',
  'kf-deeper': '细化需求 细化+功能 需求+深入 需求+深挖 功能+提示词 开发+提示词',
  'grill-me': '澄清需求 理清需求 问清需求 梳理需求 需求+追问',
  'to-spec': 'prd 需求文档 写需求 需求规格 需求说明书',
  'to-tickets': '拆工单 拆任务 拆+工单 拆+任务 任务分解 任务拆分',
  'fullstack-workflow': '全栈 前后端 前端+后端 接口+数据库',
  'matt-workflow': '开发流程 开发工作流 从需求到',
  implement: '修复bug 修bug 修复问题 修复缺陷 写代码 改代码',
  'implement-spec': '按规范实现 按规范开发 按+工单+实现',
  'code-review': '审查代码 代码审查 代码评审 审核代码 检查代码 审查改动 review代码 codereview 审查pr',
  pr: 'pr说明 pr描述 pr正文 写pr 合并请求',
  retro: '复盘+开发 开发复盘 复盘+返工 复盘+会话',
  'dev-team': '开发团队 协作开发 团队开发 多个ai+开发 多个助手+开发 多人协作',
  'dev-swarm': '临时协作 临时团队 多个助手+并行',
  'subagent-routing': '选模型 选择模型 模型路由 模型调度 推理强度',
  'stock-analysis': '基本面 公司+赚钱 商业模式 研究公司 分析公司 看财报 财报分析 分析财报 分析+股票',
  'comprehensive-equity-valuation': '估值 值多少钱 值多少 合理股价 合理价值 市盈率 市净率',
  'trading-analysis-team': '交易+风险 交易+分析 多空辩论 交易+诊断',
  'strategy-mining': '回测 挖策略 交易策略',
  'weekly-market-review': '行情周报 市场周报 股市周报 一周行情 每周行情 市场复盘',
  'opportunity-mining': '找商机 挖商机 发现商机 找生意 生意+付费 付费意愿 副业点子 商业机会',
  'novel-editor': '伏笔 人物+矛盾 前后矛盾 人物+一致 小说+时间线 小说+穿帮 连载+检查',
  'literary-writing-mentor': '润色 改文笔 打磨语言 叙事风格 短篇小说',
  'tomato-novel-coach': '网文 取书名 起书名 书名 简介+小说 开篇三章 黄金三章',
  'video-prompt-builder': '分镜 运镜 视频提示词 视频+脚本 转场 短片+镜头',
}

// Keep examples short enough to select comfortably on a phone.
export const suggestions: Record<string, string[]> = {
  skills: ['定项目目标', '审查代码', '公司估值'],
  'ha-commands': ['拆工单', '写 PR 说明', '分析财报'],
  'decision-skills': ['方案取舍', '定个目标', '验证想法'],
  'thinking-skills': ['改写提示词', '细化需求'],
  'development-skills': ['全栈开发', '团队开发', '选模型'],
  'investment-skills': ['分析财报', '值多少钱', '交易风险'],
  'writing-skills': ['检查伏笔', '润色短篇', '起书名'],
  'video-skills': ['写分镜', '设计运镜', '视频脚本'],
}
