# Claude Code：Agent 工具

- 参数：`model` 选档位，`effort` 选推理强度（`low` / `medium` / `high`，按 SKILL.md 的档位配对）。
- 可选模型：看 Agent 工具 `model` 参数当前的可选值，按你对这些模型能力的了解映射到档位。
- fork：`subagent_type: "fork"` 沿用直接父会话的模型，不接受覆盖。要指定档位时派非 fork 的 Agent，并在 brief 里交代清楚背景。
