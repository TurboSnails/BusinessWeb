import React from 'react'
import { Download } from 'lucide-react'
import { Details } from '../ui'

export default function SubagentRoutingSkillCard(): JSX.Element {
  return (
    <article className="skill-card">
      <span className="tag">开发协作 Skill</span>
      <h3>子 Agent 模型路由</h3>
      <p className="skill-card__alias">subagent-routing · Claude Code + Codex</p>
      <p className="skill-card__focus">派子 Agent 前选模型档位与推理强度</p>
      <p>按任务本身选档，而不是因为“它是子 Agent”就一律用便宜或最强的模型。先问两件事：结果能不能低成本核对？判断错了代价多大？能用 grep、diff、编译、测试核对的检索和批量修改用轻量档 + low；边界清楚的实现、诊断、审查用标准档 + medium；难复现的并发问题、跨边界协议、安全决策且判错代价大时才用最强档 + high。</p>
      <p>档位不绑定型号：Claude Code 按 Agent 工具当前可选的 <code>model</code> 映射，Codex 按 <code>spawn_agent</code> 列出的模型和本地模型缓存的描述映射，并多一个看截图、操作界面用的视觉档。重派先找原因（环境、额度、brief 缺信息），确认是推理不足才升档。</p>
      <p><strong>产出：</strong>每次派发时的 <code>model</code> 与推理强度参数（Claude Code 为 <code>effort</code>，Codex 为 <code>reasoning_effort</code>），以及自带背景、失败现象和验收标准的 brief。</p>
      <Details foldId="try-SubagentRouting" className="skill-example">
        <summary>试一句提示词</summary>
        <p>派三个子 Agent 并行：一个全仓搜旧接口调用，一个改写登录模块，一个审查支付回调的幂等，按 subagent-routing 选档。</p>
      </Details>
      <details className="skill-example skill-install">
        <summary>安装与使用</summary>
        <ol>
          <li>解压 ZIP，把 <code>subagent-routing/</code> 放进全局 skills 目录（如 <code>~/.claude/skills/</code>、<code>~/.codex/skills/</code>），或用 sync-skills 同步到 <code>~/.agents/skills</code> 再软链接给各 agent。</li>
          <li>在 <code>~/.claude/CLAUDE.md</code> 与 <code>~/.codex/AGENTS.md</code> 各加一行指针：派子 Agent 前先加载 subagent-routing，并授权设置模型与推理强度。原文见包内 README。</li>
          <li>重新打开会话，确认 Skill 列表里有 subagent-routing。规则只改 skill 本身，全局文件不再写正文，避免出现两份。</li>
        </ol>
      </details>
      <div className="skill-download-actions">
        <a className="skill-download" href={`${import.meta.env.BASE_URL}ai-skills/subagent-routing.zip`} download="subagent-routing.zip" aria-label="下载子 Agent 模型路由完整 ZIP">
          <Download size={16} aria-hidden="true" /> 下载完整 ZIP
        </a>
      </div>
    </article>
  )
}
