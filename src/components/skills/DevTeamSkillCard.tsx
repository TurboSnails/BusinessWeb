import React from 'react'
import { Link } from 'react-router-dom'

export default function DevTeamSkillCard(): JSX.Element {
  return (
    <>
      <p className="skill-card__focus">Android · Web 前端 · 后端 · 全栈协作</p>
      <Link className="skill-guide" to="/ai/dev-team">使用说明 README</Link>
      <p>当前对话的 agent 作为唯一管理入口，通过 Orca 协调 Codex、Claude、Cursor、Kimi、OpenCode MiniMax M3 与 Antigravity，负责拆任务、派工、核实结果和整合交付。Android、前端、后端与全栈分别组织流程，小任务可精简计划。</p>
      <p>执行器按能力分梯队：Codex / Claude 负责推理岗位，Cursor / Kimi 做辅助与替补，OpenCode M3（倒数第二）和 Antigravity（最后）只接步骤写死的流程性任务，不参与推理。</p>
      <p>技能可独立安装到其他项目，按检查点保存进度，用于恢复、交接与执行器替补。完整 ZIP 包含 dev-team 文件夹和独立 README，运行记录与账号凭据不随包迁移。</p>
      <p><strong>产出：</strong>任务计划、设计与接口契约、代码改动、审查与测试记录、交接检查点。</p>
      <p><strong>运行要求：</strong>Node 20+、支持 orchestration 的 Orca，以及至少一个已安装、已登录且有可用额度的执行器。打包另需 Python 3；Android 构建与设备验证需目标项目的 SDK 和设备环境。</p>
      <p>自检通过后核对 <code>.dev-team/config.json</code> 的 paths 与 checks，并补充 <code>.dev-team/PROJECT.md</code>。自检不派任务，登录状态和额度仍需实际派工确认。Kimi 可用 <code>/skill:dev-team</code>。</p>
      <details className="skill-example">
        <summary>验证范围</summary>
        <p>包内 README 记录：已验证打包、解压、空项目初始化与自检、前后端计划生成和 13 项技能单测；在 Android 项目中完成过 Codex 只读评审的派工、回执、核实与释放全流程。</p>
        <p>尚未验证前后端真实派工、代码修改任务、多任务并行、独立 worktree、额度耗尽后的接力，以及 Cursor、Kimi、OpenCode、Antigravity 的实际派工。</p>
      </details>
    </>
  )
}
