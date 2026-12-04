---
name: subagent-routing
description: 派发子 Agent 前选模型档位与推理强度。用 Agent 工具（Claude Code）或 spawn_agent（Codex）派任何子 Agent、重派失败的子 Agent、子 Agent 再派子 Agent 时使用。
---

# 子 Agent 模型路由

按任务本身选档位与推理强度；"它是子 Agent"不决定档位。加载本 skill 即授权你为子 Agent 设置模型与推理强度参数。

先读所在平台的参数说明，里面写了参数名、可选模型从哪里看、fork 的限制：

- Claude Code（Agent 工具，`model` / `effort`）→ [references/claude-code.md](references/claude-code.md)
- Codex（`spawn_agent`，`model` / `reasoning_effort`）→ [references/codex.md](references/codex.md)

## 档位

档位不绑定型号：按平台说明列出的当前可选模型，把每个模型映射到下面的档位。判断不了某个模型属于哪一档时省略 `model`，用默认模型。

选档先问两件事：结果能不能低成本核对？判断错了代价多大？

- **轻量档 + `low`**：规则明确、能用 grep / diff / 编译 / 测试核对的检索、提取、格式化、批量修改。范围再大也属于这一档。
- **标准档 + `medium`**：边界清楚的实现、诊断、审查。文件数只作参考。
- **最强档 + `high`**：难复现的并发或生命周期问题、跨边界的协议约束、安全决策，且判错会造成重大返工或损失。

难核对又代价高时上一档；容易核对、能回滚时从低档起。

## 派发与重派

- 能用命令或脚本完成的步骤直接执行，不派 Agent。
- 验证失败先找原因：环境、额度、brief 缺信息，修好后同档重派；确认是推理不足才升档或提高推理强度。重派时带上失败现象、已排除项和验收标准。
- 子 Agent 再派子 Agent 时，按它自己的子任务重新选档。
- 指定档位的子 Agent 拿不到父会话历史（见平台说明的 fork 一节），brief 要自带全部所需背景。
