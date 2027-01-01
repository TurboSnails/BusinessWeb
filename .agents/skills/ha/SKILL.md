---
name: ha
description: HA 中文总入口。用户用 ha 描述任务、指定 HA 快捷命令，或要求查看 HA 命令表时，选择适合的流程并保留原始限制。
---

# HA · 按任务选技能

用户只输入 `ha`、`帮助` 或询问用法时，按组列出可用命令和两条与当前项目相关的示例，停在说明。用户问「怎么做」「先给建议」时仅给建议。执行请求保留原话中的对象、限制、否定条件和交付形式。

1. 指定了快捷命令或原技能名就遵循指定。否则按用户需要的结果和下表选最少的入口。简单任务直接走一项。只有歧义会改变结果或权限时才提一个具体问题。
2. 在 BusinessWeb 优先读取项目里的 `.agents/skills/ha-名称/SKILL.md`。其他项目以本文件解析软链接后的真实目录为起点，读取相邻的 `../ha-名称/SKILL.md`。若只知道命令名，先查当前项目的技能目录，再查用户的 `~/.agents/skills/`。按入口给出的路径读取原技能，无需模拟第二条斜杠命令。只读本次需要的文件。缺少依赖时点明缺项并停止。
3. 只做已请求的步骤。路由本身不授予派工、创建 Issue、提交、推送、发布或交易权限。遵循用户的只读、草案和停止要求，以及项目协作规则。需要派发子助手时先按 subagent-routing 选档。原技能要求手动调用时，仅在用户明确要求该任务时进入，不能因流程的下一步自动执行。

<!-- routes:start -->
| 快捷命令 | 何时选用 | 原技能 |
| --- | --- | --- |
| ha-principles | 从已有决策提炼取舍规则，先给草案 | design-principles |
| ha-goals | 建立基线、目标、验收方法和不能退步的指标 | project-goals |
| ha-verify | 验证技术提案值不值得做，设计能推翻假设的小实验 | empirical-research |
| ha-deepen | 改写提示词，补证据和方法，保持原范围 | kf-deeper |
| ha-clarify | 通过逐项追问澄清需求、边界和取舍 | grill-me |
| ha-spec | 把已有讨论整理成规范或 PRD | to-spec |
| ha-tasks | 按依赖关系把规范拆成可验收的工单 | to-tickets |
| ha-workflow | 判断从需求到 PR 的下一步，按阶段推进 | matt-workflow |
| ha-fullstack | 协调跨端、接口、数据库和交付流程 | fullstack-workflow |
| ha-code | 实现或修复一个明确的小任务 | implement |
| ha-build | 按整份规范和多张关联工单组织实现 | implement-spec |
| ha-review | 审查代码差异是否符合规范和原始需求 | code-review |
| ha-pr | 起草合并请求说明、证据和风险 | pr |
| ha-retro | 复盘开发会话，找出返工原因和改进点 | retro |
| ha-team | 明确要求组织团队统一派工、协调交付 | dev-team |
| ha-swarm | 明确要求用 swarm 让多个助手直接协作 | dev-swarm |
| ha-route | 为子助手选择模型和推理强度 | subagent-routing |
| ha-stock | 研究公司、股票基本面、持仓或专家圆桌 | stock-analysis |
| ha-value | 估算合理价值、比较估值方法和现价 | comprehensive-equity-valuation |
| ha-trade | 从多种视角评估交易情景和风险 | trading-analysis-team |
| ha-strategy（项目专用） | 挖掘、登记或回测策略，调整参数或恢复研究环境 | strategy-mining |
| ha-weekly（项目专用） | 整理一周市场行情，撰写市场周报 | weekly-market-review |
| ha-business（项目专用） | 找生意、验证付费意愿或跟进已有商业机会 | opportunity-mining |
<!-- routes:end -->

## 容易混淆的请求

- “这个功能值得做吗”选 ha-verify，“谁愿意付钱”在 BusinessWeb 选 ha-business。股票策略的假设、调参和回测优先走 ha-strategy，不能用通用验证替代登记和冻结。
- “分析腾讯”选 ha-stock，“腾讯值多少钱”选 ha-value。旧名称 stock-research-expert 和 tencent-stock-research-team 都对应 ha-stock。市场周报选 ha-weekly，开发复盘选 ha-retro。
- “拆成任务”选 ha-tasks，“实现这一个”选 ha-code，“实现整份规范”选 ha-build。“运行一次构建”按项目常规构建命令处理。只在用户明确要求团队或 swarm 时选 ha-team 或 ha-swarm。ha-route 只选模型。
- 在其他项目里，遇到表中标为项目专用的任务，说明所需工作区，不去别的仓库执行。用户只要通用方法时可直接说明。

## 按需组合

- 从需求到开发，可按澄清 → 规范 → 工单 → 实现 → 审查衔接。已有规范就从缺少的一步开始。用户只要求审查时不改代码。遵守原流程的确认点。
- 用户同时要求公司研究和估值时，把 ha-stock 查到的报告期、币种和来源交给 ha-value。只有明确要求交易情景或策略时才继续。
- BusinessWeb 商机先走 ha-business 的查重和证据流程。用户还要求设计验证时，再用 ha-verify 检查关键假设。仅在需要时继续制定目标或起草规范。公开内容须遵守项目脱敏要求。
