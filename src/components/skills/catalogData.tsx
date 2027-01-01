import React from 'react'
import {
  BookOpen, Bot, Calculator, ChartLine, Clapperboard, Compass, FilePenLine, FlaskConical, GitBranch,
  Layers, MessagesSquare, NotebookPen, PenLine, ScanSearch, Scale, Target, Telescope,
  Waypoints, type LucideIcon,
} from 'lucide-react'
import { INVESTMENT_SKILLS, investmentSkillDownloadUrl } from '../../data/investmentSkills'
import { WRITING_SKILLS } from '../../data/writingSkills'
import commands from '../../data/haSkills.json'
import DevTeamSkillCard from './DevTeamSkillCard'
import MattWorkflowSkillCard from './MattWorkflowSkillCard'
import DeepenTaskSkillCard from './DeepenTaskSkillCard'
import KfDeeperSkillCard from './KfDeeperSkillCard'
import FullstackWorkflowSkillCard from './FullstackWorkflowSkillCard'
import SubagentRoutingSkillCard from './SubagentRoutingSkillCard'

export type CatalogSkill = {
  id: string
  name: string
  icon: LucideIcon
  summary: string
  example: string
  invoke?: string
  detail: React.ReactNode
  keywords?: string
}

export type CatalogGroup = {
  id: string
  title: string
  icon: LucideIcon
  items: CatalogSkill[]
  bundle?: { file: string, label: string, shared?: boolean }
  guide?: { href: string, label: string }
}

export const skillUrl = (file: string) => `${import.meta.env.BASE_URL}ai-skills/${file}`
export const downloadUrl = (group: CatalogGroup, file: string) =>
  group.id === 'investment-skills' ? investmentSkillDownloadUrl(file) : skillUrl(file)

const investment = {
  'stock-analysis': { icon: ChartLine, summary: '拆解公司的赚钱方式，核对财报、增长假设和风险。' },
  'comprehensive-equity-valuation': { icon: Calculator, summary: '用多种估值方法交叉验证，比较合理价值与现价。' },
  'trading-analysis-team': { icon: Scale, summary: '模拟多空辩论，列出交易风险和假设失效的条件。' },
}
const writing = {
  'novel-editor': { icon: BookOpen, summary: '梳理人物、时间线与伏笔，检查连载前后是否一致。' },
  'literary-writing-mentor': { icon: FilePenLine, summary: '对照原文打磨结构和语言，保留作者的叙事风格。' },
  'tomato-novel-coach': { icon: NotebookPen, summary: '推敲网文书名、简介、开篇三章和连载节奏。' },
}

export const groups: CatalogGroup[] = [
  {
    id: 'decision-skills', title: '项目决策', icon: Compass,
    bundle: { file: 'elemental-agent-skills.zip', label: '项目决策三件套', shared: true },
    items: [
      {
        id: 'design-principles', name: '设计原则', icon: Compass,
        summary: '回顾已有决策，明确两个方案冲突时优先保什么。',
        example: '回看首页最近的改动。加载速度和数据时效冲突时，我们怎么选？先给我看依据和草案。',
        detail: <p>从过去的决策中找出反复出现的取舍。每条原则都用一个反例检验，确认后写进 PRINCIPLES.md。</p>,
      },
      {
        id: 'project-goals', name: '项目目标', icon: Target,
        summary: '把模糊的目标变成能测量、有期限的验收标准。',
        example: '定义首页提速目标。先测首屏加载时间和数据延迟，再列出验收方法，缺的数据标为待测。',
        detail: <p>先测现状，再定目标值、期限和测量方法。把不能变差的指标也写进 GOALS.md。</p>,
      },
      {
        id: 'empirical-research', name: '实证研究', icon: FlaskConical,
        summary: '用一个小实验验证假设，判断新功能值不值得做。',
        example: '验证首页缓存能否提速。对照现有目标，先写出什么结果会让我们放弃缓存，再用相同样本测试。',
        detail: <p>先做成本最低、能推翻假设的测试。对照原则和目标记录证据，给出采纳、调整、否决或请人判断的结论。</p>,
      },
    ],
  },
  {
    id: 'thinking-skills', title: '需求与提问', icon: MessagesSquare,
    items: [
      {
        id: 'deepen-task', name: '任务深挖', icon: Telescope,
        summary: '为研究、分析和写作请求补上证据来源、方法与验收标准。',
        example: '把“分析这家公司近三年的盈利质量，写一页结论”改成研究提示词。补充一手资料、分析方法和验证标准，保留时间范围和篇幅。',
        keywords: '提示词改写 思考与提问', detail: <DeepenTaskSkillCard />,
      },
      {
        id: 'kf-deeper', name: '需求深挖', icon: ScanSearch,
        summary: '把功能需求写成可执行的提示词，保留已有接口和任务范围。',
        example: '把登录按钮的防重复提交做深一点，保持现有接口与用户流程，改写任务。',
        keywords: '更深，而不是更大 提示词改写 思考与提问', detail: <KfDeeperSkillCard />,
      },
    ],
  },
  {
    id: 'development-skills', title: '开发协作', icon: GitBranch,
    items: [
      {
        id: 'fullstack-workflow', name: '全栈 AI 开发工作流', icon: Layers,
        summary: '串起前端、后端和数据库改动，明确接口、测试与交付步骤。',
        example: '订单列表支持按状态筛选并导出 CSV，先澄清需求再提出方案。',
        keywords: 'OpenSpec Matt Superpowers Web App CI', detail: <FullstackWorkflowSkillCard />,
      },
      {
        id: 'matt-workflow', name: 'Matt Pocock 开发工作流', icon: GitBranch,
        summary: '从一个想法开始，逐步澄清需求、拆工单、写代码和审查 PR。',
        invoke: 'grill-me', example: '我想给 DCF 页面加一个“对比两家公司”的功能，请先帮我理清需求。',
        keywords: 'grill-me to-spec to-tickets implement implement-spec code-review 复盘 测试 v1.3', detail: <MattWorkflowSkillCard />,
      },
      {
        id: 'dev-team', name: 'Orca 开发团队', icon: Bot,
        summary: '让多个 AI 助手分工开发，统一验收和交接进度。需要 Orca。',
        example: '只读审查最近一次提交，重点看接口与授权，不要修改任何文件。',
        keywords: '多 Agent Android Codex Claude Cursor Kimi OpenCode', detail: <DevTeamSkillCard />,
      },
      {
        id: 'subagent-routing', name: '子 Agent 模型路由', icon: Waypoints,
        summary: '根据任务难度和出错代价，为子助手选择模型和推理强度。',
        example: '为查找旧接口、改写登录模块和审查支付回调这三项任务分别推荐模型和推理强度，先说明理由，不派任务。',
        keywords: '模型调度 Claude Code Codex', detail: <SubagentRoutingSkillCard />,
      },
    ],
  },
  {
    id: 'investment-skills', title: '投资分析', icon: ChartLine,
    bundle: { file: 'investment-analysis-skills.zip', label: '投资分析合集' },
    guide: { href: investmentSkillDownloadUrl('README.md'), label: '投资分析' },
    items: INVESTMENT_SKILLS.map(skill => ({
      id: skill.id, name: skill.name, example: skill.example, ...investment[skill.id],
      keywords: [skill.alias, skill.focus, skill.description, skill.outputs].join(' '),
      detail: <><p>{skill.alias}</p><p>{skill.description}</p><h3>你会得到</h3><p>{skill.outputs}</p></>,
    })),
  },
  {
    id: 'writing-skills', title: '小说与写作', icon: PenLine,
    bundle: { file: 'writing-skills.zip', label: '写作合集' },
    guide: { href: skillUrl('writing-skills-README.md'), label: '小说与写作' },
    items: WRITING_SKILLS.map(skill => ({
      id: skill.id, name: skill.name, example: skill.example, ...writing[skill.id],
      keywords: [skill.tag, skill.focus, skill.description, skill.outputs].join(' '),
      detail: <><p>{skill.description}</p><h3>你会得到</h3><p>{skill.outputs}</p>{'note' in skill && <p>{skill.note}</p>}</>,
    })),
  },
  {
    id: 'video-skills', title: '视频创作', icon: Clapperboard,
    items: [{
      id: 'video-prompt-builder', name: '视频提示词构建器', icon: Clapperboard,
      summary: '把短片创意拆成逐镜头的 Seedance 提示词，安排运镜、转场与节奏。',
      example: '为一双越野跑鞋写 15 秒视频提示词。场景为山地、日落、单人跑步，包含分镜、运镜、转场和节奏设计。',
      keywords: 'chatGPT_video_prompt_builder.skill 广告 分镜 特效',
      detail: <p>原包面向 Seedance 2.0，可输出镜头特效时间线、特效总清单、密度图和整体节奏弧线。生成视频需另用视频工具。</p>,
    }],
  },
]

export type Command = (typeof commands)[number]
