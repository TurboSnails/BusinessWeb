# Codex：spawn_agent

- 参数：`model` 选档位，`reasoning_effort` 选推理强度。`reasoning_effort` 总是显式传，取该模型 `supported_reasoning_levels` 里有的值；不依赖模型默认值。
- fork：指定 `model` 或 `reasoning_effort` 时必须同时传 `fork_turns: "none"`。完整历史的 fork 固定继承父会话配置，会忽略覆盖。

## 可选模型与档位映射

候选模型以 `spawn_agent` 工具说明里列出的为准，用本地缓存辅助判断档位：

```
jq -r '.models[] | select(.visibility=="list") | [.slug, .description, ([.supported_reasoning_levels[]?.effort] | join(",")), (.context_window|tostring)] | @tsv' ~/.codex/models_cache.json
```

按描述映射到 SKILL.md 的档位：

| 档位 | 模型描述 |
|---|---|
| 轻量档 | fast and affordable / easier tasks |
| 标准档 | go-to model for coding |
| 最强档 | most capable |
| **视觉档**（Codex 独有） | visual understanding / computer use；需要看截图或操作界面时选它，`reasoning_effort` 按任务难度定 |

- 同一档取最新一代；描述含 Previous generation / Legacy 的只在该档没有新型号时用。
- 缓存与工具说明冲突时以工具为准；映射不清时省略 `model`，用默认配置。
- 输入超过候选模型的 `context_window` 时先拆分任务，不靠换最强档硬塞（最强档的窗口可能更小）。
