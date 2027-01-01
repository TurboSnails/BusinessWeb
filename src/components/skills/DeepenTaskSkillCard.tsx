import React from 'react'
import skillMarkdown from '../../../agent-skills/skills/deepen-task/SKILL.md?raw'

const ORIGINAL_PROMPT = skillMarkdown.split('## 原始提示词\n\n> ')[1].trim()

export default function DeepenTaskSkillCard(): JSX.Element {
  return (
    <>
      <p className="skill-card__focus">专家视角 · 一手材料 · 具体方法 · 独立验证</p>
      <p>在原有任务范围内提升专业深度：先找出专家会补上的关键工作，追溯最原始的材料，明确具体方法与工具，并用外部证据定义验收标准，最后重写成可直接使用的提示词。</p>
      <p><strong>产出：</strong>四项诊断和一份完整提示词。适合研究、分析、设计与写作任务；运行本 Skill 只改写请求，后续执行由你决定。</p>
      <details className="skill-example">
        <summary>英文原始提示词</summary>
        <p>{ORIGINAL_PROMPT}</p>
      </details>
    </>
  )
}
