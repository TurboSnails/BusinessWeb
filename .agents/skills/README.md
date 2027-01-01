# BusinessWeb 项目技能

用 [ha 总入口](ha/SKILL.md) 加一句任务就能开始。在 Codex 输入 `$ha 审查当前改动，只给建议`，在 Claude Code 输入 `/ha 审查当前改动，只给建议`。只输入 `$ha` 或 `/ha` 查看帮助。

常用任务也可以直接输入短命令，例如 `$ha-review`、`$ha-stock`。查全部 23 个命令和中文示例，见 [HA 命令手册](../../docs/skills/README.md)。商机、策略和每周行情三个命令仅用于 BusinessWeb。

下表保留原技能名和完整步骤，原命令仍可使用。更多通用工具见[技能归档](../../agent-skills/README.md)，打包与分发见[维护说明](../../docs/ai-skills.md#ha-命令)。

## 项目决策

| 你要解决的问题 | 技能 | 产出 |
| --- | --- | --- |
| 两个方案冲突时，先保哪一项？ | [design-principles](design-principles/SKILL.md) | 用实例说明取舍，确认后写入 `PRINCIPLES.md` |
| 改到什么程度算成功？ | [project-goals](project-goals/SKILL.md) | 在 `GOALS.md` 记录基线、目标、期限、不能退步的指标和测量方法 |
| 这个功能值得做吗？ | [empirical-research](empirical-research/SKILL.md) | 用最小实验验证假设，记录证据和结论 |

第一次可以问「$ha-principles 回顾本项目反复出现的取舍，给出草案，先不改文件」。用 `$ha-goals` 明确目标，再用 `$ha-verify` 验证想法。BusinessWeb 的决策记录与已有的策略研究分开放，见[校验器使用说明](../../docs/ai-skills.md#项目决策三件套)。

## 需求与交付

| 任务 | 从这里开始 |
| --- | --- |
| 补足任务描述、追问需求 | [kf-deeper](kf-deeper/SKILL.md) 改写提示词，[grill-me](grill-me/SKILL.md) 逐项澄清 |
| 选开发流程 | [matt-workflow](matt-workflow/SKILL.md) 逐步交付，[fullstack-workflow](fullstack-workflow/SKILL.md) 协调多层改动 |
| 写规范和拆工单 | [to-spec](to-spec/SKILL.md) → [to-tickets](to-tickets/SKILL.md) |
| 落实开发任务 | [implement](implement/SKILL.md) 按任务执行，[implement-spec](implement-spec/SKILL.md) 按整份规范执行 |
| 审查、写 PR、复盘 | [code-review](code-review/SKILL.md) → [pr](pr/SKILL.md) → [retro](retro/SKILL.md) |
| 组织多助手协作 | [dev-team](dev-team/SKILL.md) 统一派工，[dev-swarm](dev-swarm/SKILL.md) 临时组队，[subagent-routing](subagent-routing/SKILL.md) 选择模型 |

## 业务与研究

| 任务 | 从这里开始 |
| --- | --- |
| 找生意、评估机会 | [opportunity-mining](opportunity-mining/SKILL.md) |
| 研究公司、独立估值 | [stock-analysis](stock-analysis/SKILL.md)、[comprehensive-equity-valuation](comprehensive-equity-valuation/SKILL.md) |
| 交易分析、每周市场复盘 | [trading-analysis-team](trading-analysis-team/SKILL.md)、[weekly-market-review](weekly-market-review/SKILL.md) |
| 挖策略、登记和回测 | [strategy-mining](strategy-mining/SKILL.md) |
| 旧版股票分析入口 | [stock-research-expert](stock-research-expert/SKILL.md)、[tencent-stock-research-team](tencent-stock-research-team/SKILL.md) 都转到 stock-analysis |

## 维护

每个可加载的技能保留在一级目录，入口为 `<名称>/SKILL.md`。在[命令清单](../../src/data/haSkills.json)维护名称、用途与示例，运行 `npm run skills:generate` 生成快捷命令，再运行 `npm run skills:check` 核对。原技能目录里的脚本和模板保留原路径。

- [sync-skills](sync-skills/README.md) 是同步工具。用 `--only` 指定需要跨项目使用的技能，先预览再加 `--apply`。
- [install-dev-swarm.sh](install-dev-swarm.sh) 是独立安装器，配有[测试](test_install_dev_swarm.py)。
