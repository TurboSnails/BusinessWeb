import React from 'react'

export default function SubagentRoutingSkillCard(): JSX.Element {
  return (
    <>
      <p className="skill-card__focus">派子 Agent 前选模型档位与推理强度</p>
      <p>按任务本身选档，而不是因为“它是子 Agent”就一律用便宜或最强的模型。先问两件事：结果能不能低成本核对？判断错了代价多大？能用 grep、diff、编译、测试核对的检索和批量修改用轻量档 + low；边界清楚的实现、诊断、审查用标准档 + medium；难复现的并发问题、跨边界协议、安全决策且判错代价大时才用最强档 + high。</p>
      <p>档位不绑定型号：Claude Code 按 Agent 工具当前可选的 <code>model</code> 映射，Codex 按 <code>spawn_agent</code> 列出的模型和本地模型缓存的描述映射，并多一个看截图、操作界面用的视觉档。重派先找原因（环境、额度、brief 缺信息），确认是推理不足才升档。</p>
      <p><strong>产出：</strong>每次派发时的 <code>model</code> 与推理强度参数（Claude Code 为 <code>effort</code>，Codex 为 <code>reasoning_effort</code>），以及自带背景、失败现象和验收标准的 brief。</p>
      <p>如需自动启用，在助手读取的 <code>AGENTS.md</code> 或 <code>CLAUDE.md</code> 里写明派子 Agent 前先加载 subagent-routing，并授权设置模型与推理强度。规则正文只在技能中维护。</p>
    </>
  )
}
