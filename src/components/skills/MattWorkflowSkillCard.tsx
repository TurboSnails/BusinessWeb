import React from 'react'

const FLOW = `grill-me ─ to-spec ─ to-tickets ─┬─ implement ──────┬─ code-review ─ pr ─ retro
                                 └─ implement-spec ─┘`

export default function MattWorkflowSkillCard(): JSX.Element {
  return (
    <>
      <p className="skill-card__focus">想法 → spec → tickets → 实现 → 审查 → PR → 复盘</p>
      <pre><code>{FLOW}</code></pre>
      <p>先被追问把设计想清楚，再把对话写成 spec、拆成带依赖关系的 tickets；可以逐个 ticket 实现，也可以用 v1.3 新增的 implement-spec 按依赖图并行派子代理实现到同一集成分支。之后做 Standards / Spec 双轴代码审查，用 pr 写带图示、证据和合并风险的 PR 描述，最后用 retro 复盘并改进 agent 的工作环境。</p>
      <p>完整 ZIP 含 9 个流程 Skill 与 grilling、tdd、setup-matt-pocock-skills 三个依赖，可独立安装。</p>
      <p><strong>产出：</strong>spec（PRD）、tickets、测试先行的代码提交、双轴审查报告、PR 描述、复盘建议。</p>
      <p><strong>运行要求：</strong>Claude Code 或其他支持 Skills 的助手；先用 setup-matt-pocock-skills 配置 issue tracker（GitHub、GitLab 或本地文件）。implement-spec 另需子代理与 git worktree。</p>
      <p>每一步都需要手动调用。小改动用 <code>implement</code> 一次做一个工单，多项关联任务可用 <code>implement-spec</code> 按依赖顺序推进。</p>
      <details className="skill-example">
        <summary>来源</summary>
        <p>翻译自 <a href="https://github.com/mattpocock/skills" target="_blank" rel="noreferrer">mattpocock/skills</a>（MIT 许可）。pr 的图示菜单来自 Dex Horthy 的 show-me，署名见包内 CREDITS.md。</p>
      </details>
    </>
  )
}
